"""Admin-only scheduling and inventory for private whole-server backups."""
from __future__ import annotations

import atexit
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import uuid

from flask import jsonify, request, send_file

from backup_archive import (DIRECTORIES, FILES, ENV_NAMES, PATH_ENV, MANAGED_NAME, RESTORED_NAME,
                            atomic_json, digest, private_path, read_json, validate_archive, remove_tree,
                            preflight_sources, error_details, decode_link_report, archive_link_report, MAX_LINK_REPORT, archive_path_report)
from backup_paths import MAX_DIAGNOSTICS
from backup_runtime import process_table, resume


def pause_exams(eagle, identity, started):
    import lab_exams
    with eagle._assignment_lock:
        for path in eagle.ASSIGNMENTS_DIR.glob("*.json"):
            assignment = eagle._load_assignment(path.stem)
            if not assignment or not lab_exams.enabled(assignment):
                continue
            changed = False
            for state in (assignment.get("examStudents") or {}).values():
                for attempt in state.get("attempts", [])[-1:]:
                    if attempt.get("status") in {"active", "paused"} and not attempt.get("serverBackupPause"):
                        if attempt.get("status") == "active":
                            lab_exams.settle(attempt, started)
                        attempt["serverBackupPause"] = {"id": identity, "started": started}
                        changed = True
            if changed and not eagle._save_assignment(assignment):
                raise OSError("Could not protect exam time before backup")


def resume_exams(eagle):
    import lab_exams
    now = time.time()
    with eagle._assignment_lock:
        for path in eagle.ASSIGNMENTS_DIR.glob("*.json"):
            assignment = eagle._load_assignment(path.stem)
            if not assignment or not lab_exams.enabled(assignment):
                continue
            changed = False
            for state in (assignment.get("examStudents") or {}).values():
                for attempt in state.get("attempts", []):
                    pause = attempt.get("serverBackupPause")
                    if not isinstance(pause, dict):
                        continue
                    seconds = max(0, now - float(pause["started"]))
                    if attempt.get("deadlineAt") and not attempt.get("incidentSince"):
                        attempt["deadlineAt"] += seconds
                    if attempt.get("status") == "active":
                        attempt["activeSince"] = now
                        attempt["heartbeatAt"] = now
                        lab_exams.touch_heartbeat(attempt)
                    attempt.pop("serverBackupPause", None)
                    changed = True
            if changed and not eagle._save_assignment(assignment):
                raise OSError("Could not restore protected exam time")


class BackupManager:
    def __init__(self, eagle):
        self.eagle = eagle
        self.base = private_path(eagle.BASE_DIR)
        self.folder = private_path(self.base / "backups")
        self.folder.mkdir(mode=0o700, exist_ok=True)
        os.chmod(self.folder, 0o700)
        self.settings_path = self.base / ".server-backups.json"
        self.catalog_path = self.folder / ".catalog.json"
        self.status_path = self.folder / ".status.json"
        self.lock = threading.RLock()
        self.stop = threading.Event()
        self.active = False
        self.phase = None
        self.front_pids = []
        self.front_process = None
        self.worker = None
        self.settings = read_json(self.settings_path, {"revision": 0, "enabled": False, "interval_hours": 24, "keep": 7, "next_at": None})
        self.catalog = read_json(self.catalog_path, {"backups": [], "durations": [], "last_error": ""})
        atexit.register(self.close)

    def estimate(self):
        values = self.catalog.get("durations", [])[-5:]
        return round(sum(values) / len(values), 1) if values else None

    def inventory(self):
        e = self.eagle
        sources = {name: str(self.base / name) for name in DIRECTORIES + FILES}
        attributes = {"assignments": "ASSIGNMENTS_DIR", "assignment_submissions": "ASSIGNMENT_SUBMISSIONS_DIR",
                      "notebooks": "NOTEBOOKS_DIR", "user_files": "USER_FILES_DIR", "sandboxes": "SANDBOX_DIR",
                      "lesson_plans": "LESSON_PLAN_DATA_DIR", "background_assets": "BACKGROUND_ASSETS_DIR",
                      "wiki_data": "WIKI_DATA_DIR", "wiki_backups": "WIKI_BACKUP_DIR", "network_data": "NETWORK_DATA_DIR",
                      "lab_data": "EAGLE_LAB_DATA_DIR", "group_projects": "GROUP_PROJECTS_DIR", ".admin_key": "ADMIN_KEY_FILE",
                      "config.txt": "PERSIST_FILE", "users.json": "USERS_FILE", "classes.json": "CLASSES_FILE", "skills.json": "SKILLS_FILE"}
        for root, attribute in attributes.items():
            sources[root] = str(getattr(e, attribute, self.base / root))
        sources["tool_data"] = str(e._external_tools.store.path.parent)
        sources["cleanup_data"] = str(e._data_cleanup.store.root)
        if e.LAB_REPORT_DATA_DIR != e.ASSIGNMENTS_DIR / ".lab-reports":
            sources["assignments/.lab-reports"] = str(e.LAB_REPORT_DATA_DIR)
        history = e.app.extensions.get("eagle_wiki_history")
        if history and history.root != Path(sources["wiki_backups"]) / "history":
            sources["wiki_backups/history"] = str(history.root)
        for source in sources.values():
            path = private_path(Path(source))
            if path == self.base or path == self.folder or path in self.folder.parents:
                raise ValueError("A data directory cannot contain the server backups directory")
        return sources

    def save(self, body):
        if not isinstance(body, dict) or set(body) != {"revision", "enabled", "interval_hours", "keep"}:
            raise ValueError("Supply only backup schedule settings and their revision")
        if (type(body["revision"]) is not int or type(body["enabled"]) is not bool
                or type(body["interval_hours"]) is not int or not 1 <= body["interval_hours"] <= 8760
                or type(body["keep"]) is not int or not 1 <= body["keep"] <= 365):
            raise ValueError("Frequency must be 1–8760 hours; automatic backups to retain must be 1–365")
        with self.lock:
            if self.active or body["revision"] != self.settings["revision"]:
                raise RuntimeError("Backup settings changed or a backup is running; refresh and retry")
            self.settings = {**body, "revision": body["revision"] + 1,
                             "next_at": time.time() + body["interval_hours"] * 3600 if body["enabled"] else None}
            atomic_json(self.settings_path, self.settings)

    def snapshot(self):
        with self.lock:
            records = []
            for record in self.catalog["backups"]:
                path = private_path(self.folder / record["name"])
                if path.is_file():
                    info = path.stat()
                    records.append({**{k: record[k] for k in ("name", "created", "kind", "bytes", "seconds")},
                                    "links_count": record.get("links_count", 0), "link_accounts": record.get("link_accounts", 0),
                                    "path_issue_count": record.get("path_issue_count", 0),
                                    "bytes": info.st_size, "unchanged": info.st_size == record["bytes"] and info.st_mtime_ns == record.get("mtime_ns", info.st_mtime_ns)})
            records.sort(key=lambda r: (r["created"], r["name"]), reverse=True)
            return {"ok": True, "settings": self.settings, "backups": records,
                    "active": self.active, "phase": self.phase, "estimated_seconds": self.estimate(),
                    "last_seconds": self.catalog.get("last_seconds", self.catalog["durations"][-1] if self.catalog["durations"] else None),
                    "last_error": self.catalog.get("last_error", ""),
                    "last_error_path": self.catalog.get("last_error_path"),
                    "last_path_issue_count": self.catalog.get("last_path_issue_count",0),
                    "last_finished_at": self.catalog.get("last_finished_at"), "ready": bool(self.front_pids),
                    "free_bytes": shutil.disk_usage(self.folder).free,
                    "protected": next((r["name"] for r in records if r["unchanged"]), None)}

    def delete(self, name):
        if not (MANAGED_NAME.fullmatch(name) or RESTORED_NAME.fullmatch(name)):
            raise ValueError("Only completed server-created backups can be deleted")
        with self.lock:
            if self.active:
                raise RuntimeError("A backup is running")
            records = sorted(self.catalog["backups"], key=lambda r: (r["created"], r["name"]), reverse=True)
            valid = [row for row in records if private_path(self.folder / row["name"]).is_file()
                     and digest(self.folder / row["name"]) == row["sha256"]]
            record = next((row for row in records if row["name"] == name), None)
            if record is None:
                raise ValueError("Backup was not found")
            if not valid or valid[0]["name"] == name:
                raise RuntimeError("The most recent valid backup cannot be deleted")
            private_path(self.folder / name).unlink(missing_ok=True)
            private_path((self.folder / name).with_suffix(".links.json")).unlink(missing_ok=True)
            private_path((self.folder / name).with_suffix(".paths.json")).unlink(missing_ok=True)
            self.catalog["backups"] = [row for row in records if row["name"] != name]
            atomic_json(self.catalog_path, self.catalog)

    def link_page(self, name, offset=0, search=""):
        if (not isinstance(name, str) or not (MANAGED_NAME.fullmatch(name) or RESTORED_NAME.fullmatch(name))
                or type(offset) is not int or offset < 0 or not isinstance(search, str) or len(search) > 256):
            raise ValueError("Supply a stored backup name, nonnegative offset and search of at most 256 characters")
        # Serialize bounded report reads with deletion/rotation. The normal
        # inventory contains counts only, never hundreds of account paths.
        with self.lock:
            record = next((row for row in self.catalog["backups"] if row["name"] == name), None)
            if record is None:
                raise ValueError("Backup was not found")
            archive = private_path(self.folder / name)
            report_path = private_path(archive.with_suffix(".links.json"))
            if not archive.is_file():
                raise ValueError("Backup was not found")
            report = None
            if report_path.exists() and report_path.stat().st_size <= MAX_LINK_REPORT:
                try:
                    if digest(report_path) == record.get("link_report_sha256"):
                        report = decode_link_report(report_path.read_bytes())
                except (ValueError, OSError):
                    pass
            if report is None or report.get("archive_sha256") != record["sha256"]:
                if digest(archive) != record["sha256"]:
                    raise RuntimeError("Stored backup changed; its link report cannot be trusted")
                report = archive_link_report(archive)
                if report["archive_sha256"] != record["sha256"]:
                    raise RuntimeError("Stored backup changed while rebuilding its link report")
                atomic_json(report_path, report)
                record["link_report_sha256"] = digest(report_path)
                atomic_json(self.catalog_path, self.catalog)
            records = report["links"]
            query = search.casefold()
            matches = [row for row in records if not query or any(query in row[key].casefold() for key in ("path", "source_path", "target"))]
            rows, used = [], 0
            for row in matches[offset:offset + 100]:
                size = len(json.dumps(row).encode("utf-8"))
                if rows and used + size > 252 * 1024:
                    break
                rows.append(row); used += size
            next_offset = offset + len(rows)
            return {"ok": True, "name": name, "links": rows, "total": len(records), "matched": len(matches),
                    "accounts": len({row["path"].split("/")[1] for row in records}), "offset": offset,
                    "next_offset": next_offset if next_offset < len(matches) else None}

    def _log(self, message, level="INFO"):
        message = " ".join(str(message).splitlines())
        try:
            print("[EagleIDE backup] " + message, flush=True)
        except OSError:
            pass  # A closed console must not fail a backup.
        logger = getattr(self.eagle, "_append_server_log", None)
        if logger:
            logger(message, level)

    def _path_failure(self, issues):
        self.catalog['last_path_issue_count'] = 0
        if not issues:
            self.catalog.pop('last_path_report_sha256', None)
            return
        report = {'version':1,'issues':issues}
        if len(json.dumps(report).encode())>MAX_DIAGNOSTICS:
            raise ValueError('Path conflict report exceeds its byte limit; source data was retained')
        path = self.folder / '.last-path-errors.json'
        atomic_json(path,report)
        self.catalog['last_path_issue_count'] = len(issues)
        self.catalog['last_path_report_sha256'] = digest(path)
        self._log(f'Complete private path conflict report: {path} ({len(issues)} issues).','ERROR')

    def path_page(self, name, offset=0, search=''):
        if type(offset) is not int or offset<0 or len(search)>256:
            raise ValueError('Invalid path report page or search')
        with self.lock:
            if name=='last':
                path = private_path(self.folder / '.last-path-errors.json')
                if not path.exists() or digest(path)!=self.catalog.get('last_path_report_sha256'):
                    raise ValueError('Last path-conflict report is unavailable')
                report = read_json(path)
            else:
                if not (MANAGED_NAME.fullmatch(name or '') or RESTORED_NAME.fullmatch(name or '')):
                    raise ValueError('Supply a stored backup name')
                record = next((row for row in self.catalog['backups'] if row['name']==name),None)
                if record is None: raise ValueError('Backup was not found')
                archive = private_path(self.folder / name)
                path = private_path(archive.with_suffix('.paths.json'))
                report = None
                if path.exists() and path.stat().st_size<=MAX_DIAGNOSTICS and digest(path)==record.get('path_report_sha256'):
                    report = read_json(path)
                if report is None or report.get('archive_sha256')!=record['sha256']:
                    if digest(archive)!=record['sha256']: raise RuntimeError('Stored backup changed')
                    report = archive_path_report(archive)
                    if report['archive_sha256']!=record['sha256']: raise RuntimeError('Stored backup changed')
                    atomic_json(path,report); record['path_report_sha256']=digest(path)
                    atomic_json(self.catalog_path,self.catalog)
            query = search.casefold()
            matches = [row for row in report['issues'] if not query or any(query in str(value).casefold() for value in row.values())]
            rows,used = [],0
            for row in matches[offset:offset+100]:
                size = len(json.dumps(row).encode())
                if rows and used+size>252*1024: break
                rows.append(row); used+=size
            next_offset = offset+len(rows)
            return {'ok':True,'issues':rows,'total':len(report['issues']),'matched':len(matches),'offset':offset,
                    'next_offset':next_offset if next_offset<len(matches) else None}

    def _failure(self, exc, phase):
        detail, path = error_details(exc)
        message = "Backup failed during " + phase + ": " + detail
        self.catalog.update(last_error=message, last_error_path=path, last_finished_at=time.time())
        self._path_failure(getattr(exc,'issues',None))
        self._log(message, "ERROR")
        atomic_json(self.catalog_path, self.catalog)

    def _leave_standby(self):
        try:
            atomic_json(self.status_path, {"active": False})
        except OSError:
            # Removing an obsolete status file requires no additional free space.
            self.status_path.unlink(missing_ok=True)
        finally:
            self.phase = None
            self.active = False

    def request_backup(self, trigger="forced", *, notice_seconds=3):
        with self.lock:
            if self.active:
                raise RuntimeError("A backup is already running")
            if not self.front_pids:
                raise RuntimeError("Start the server normally to enable its standby listener before backing up")
            table = process_table()
            if any(pid not in table for pid in self.front_pids):
                raise RuntimeError("The standby listener is unavailable")
            self.active = True
            self.phase = "preparing"
            try:
                threading.Thread(target=self._prepare, args=(trigger, notice_seconds),
                                 name="server-backup-monitor", daemon=True).start()
            except BaseException:
                self.active = False
                self.phase = None
                raise

    def _prepare(self, trigger, notice_seconds):
        started = time.time()
        job_path = None
        try:
            self._log("Checking " + trigger + " backup inputs before standby.")
            sources = self.inventory()
            preflight_sources(sources, self.folder)
            if self.stop.is_set():
                raise RuntimeError("Backup canceled because the server is stopping")
            table = process_table()
            if any(pid not in table for pid in self.front_pids):
                raise RuntimeError("The standby listener is unavailable")
            identity, started = uuid.uuid4().hex, time.time()
            name = f"{trigger}_{time.strftime('%Y%m%dT%H%M%SZ', time.gmtime())}_{identity[:12]}.zip"
            job_path = self.folder / (".job-" + identity + ".json")
            deployment = {"environment": {name: value for name, value in os.environ.items() if name in ENV_NAMES},
                          "constants": {key: getattr(self.eagle, key) for key in ("SERVER_PORT", "DEBUG_MODE", "USER_STORAGE_LIMIT_MB")}}
            # Resolve data overrides into portable logical paths in the archive.
            for key in PATH_ENV:
                deployment["environment"][key] = PATH_ENV[key]
            job = {"base": str(self.base), "sources": sources, "destination": str(self.folder / name),
                   "result": str(job_path.with_suffix(".result.json")), "deployment": deployment,
                   "defaults": dict(self.eagle.DEFAULT_CONFIG), "trigger": trigger,
                   "application": {"pid": os.getpid(), "identity": table[os.getpid()]["identity"]},
                   "excluded": self.front_pids, "notice_seconds": notice_seconds, "commit": "unknown"}
            try:
                job["commit"] = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=self.base, stderr=subprocess.DEVNULL, text=True).strip()
            except (OSError, subprocess.CalledProcessError):
                pass
            atomic_json(job_path, job)
            self.phase = "copying"
            atomic_json(self.status_path, {"active": True, "started": started, "estimated_seconds": self.estimate()})
            pause_exams(self.eagle, identity, started)
            self.eagle._stop_all_runners()
            flags = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
            self._log("Standby started; creating " + name + ".")
            self.worker = subprocess.Popen([sys.executable, str(Path(__file__).parent / "backup_runtime.py"), "--worker", str(job_path)], **flags)
            self._finish(job_path, started, trigger)
        except Exception as exc:
            phase = self.phase or "preparing"
            try:
                resume_exams(self.eagle)
            except Exception as recovery:
                self._log("Exam-time recovery needs attention: " + error_details(recovery)[0], "ERROR")
            finally:
                with self.lock:
                    try:
                        self.catalog["last_seconds"] = round(time.time() - started, 3)
                        self._failure(exc, phase)
                    except OSError:
                        self._log("The backup failure could not be saved to the private catalog.", "ERROR")
                    finally:
                        try:
                            if trigger == "automatic":
                                self.settings["next_at"] = time.time() + 3600
                                atomic_json(self.settings_path, self.settings)
                        finally:
                            try:
                                if job_path:
                                    job_path.unlink(missing_ok=True)
                            finally:
                                self._leave_standby()

    def _finish(self, job_path, started, trigger):
        worker = self.worker
        pause_path = job_path.with_suffix(".pause.json")
        try:
            worker.wait()
            journal = read_json(pause_path)
            if journal and not journal.get("finished"):
                resume(journal)
            result = read_json(job_path.with_suffix(".result.json"), {"ok": False, "error": "Backup worker failed; existing backups were retained."})
            resume_exams(self.eagle)
            with self.lock:
                seconds = round(max(0.001, time.time() - started), 3)
                self.catalog["last_seconds"] = seconds
                if result.get("ok"):
                    record = {**result["backup"], "seconds": seconds}
                    record["mtime_ns"] = (self.folder / record["name"]).stat().st_mtime_ns
                    self.catalog["backups"].append(record)
                    self.catalog["durations"] = (self.catalog["durations"] + [seconds])[-20:]
                    self.catalog["last_error"] = ""
                    self.catalog["last_error_path"] = None
                    self.catalog["last_finished_at"] = time.time()
                    self.catalog['last_path_issue_count'] = 0
                    # Publish the verified record before considering old archives.
                    atomic_json(self.catalog_path, self.catalog)
                    self._log("Backup completed: " + record["name"] + f" ({record['bytes']} bytes, {seconds} seconds).")
                    if record.get("links_count"):
                        self._log(f"Preserved {record['links_count']} workspace links as metadata across {record['link_accounts']} account folders. "
                                  "Targets were not followed. Complete private warning log: " + (self.folder / record["name"]).with_suffix(".links.json").name, "WARNING")
                    if record.get('path_issue_count'):
                        self._log(f"Preserved all original filenames; {record['path_issue_count']} destination-compatibility warnings. Complete private report: "
                                  +(self.folder / record['name']).with_suffix('.paths.json').name,'WARNING')
                    if trigger == "automatic":
                        automatic = sorted((r for r in self.catalog["backups"] if r["kind"] == "automatic"), key=lambda r: r["created"], reverse=True)
                        for old in automatic[self.settings["keep"]:]:
                            private_path(self.folder / old["name"]).unlink(missing_ok=True)
                            private_path((self.folder / old["name"]).with_suffix(".links.json")).unlink(missing_ok=True)
                            private_path((self.folder / old["name"]).with_suffix(".paths.json")).unlink(missing_ok=True)
                            self.catalog["backups"].remove(old)
                else:
                    self.catalog.update(last_error="Backup failed during snapshot: " + result.get("error", "Backup worker failed"),
                                        last_error_path=result.get("error_path"), last_finished_at=time.time())
                    self._log(self.catalog["last_error"], "ERROR")
                    self._path_failure(result.get('path_issues'))
                if trigger == "automatic":
                    self.settings["next_at"] = time.time() + self.settings["interval_hours"] * 3600
                    atomic_json(self.settings_path, self.settings)
                atomic_json(self.catalog_path, self.catalog)
        except Exception as exc:
            with self.lock:
                try:
                    self._failure(exc, "finalization")
                except OSError:
                    pass
        finally:
            with self.lock:
                if trigger == "automatic" and (self.settings.get("next_at") or 0) <= time.time():
                    self.settings["next_at"] = time.time() + 3600
                    try:
                        atomic_json(self.settings_path, self.settings)
                    except OSError:
                        pass
                self._leave_standby()
            # The job contains private settings and keys. Never retain it as a log.
            for path in (job_path, pause_path, job_path.with_suffix(".result.json")):
                path.unlink(missing_ok=True)

    def listener(self, gateway, host, port):
        os.environ["EAGLEIDE_BACKUP_STATUS_FILE"] = str(self.status_path)
        os.environ["EAGLEIDE_BACKUP_ASSET_DIR"] = str(Path(__file__).parent / "static")
        if gateway.transport == "path":
            return gateway.application_listener(host, port)
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0)); private_port = reserved.getsockname()[1]
        from eagle_lab_gateway import _TrustedLabFront
        self.eagle.app.wsgi_app = _TrustedLabFront(self.eagle.app.wsgi_app, gateway.secret)
        environment = {**os.environ, "EAGLEIDE_BACKUP_BACKEND_PORT": str(private_port),
                       "EAGLEIDE_BACKUP_FRONT_KEY": gateway.secret, "EAGLEIDE_BACKUP_PUBLIC_HOST": host,
                       "EAGLEIDE_BACKUP_PUBLIC_PORT": str(port)}
        self.front_process = subprocess.Popen([shutil.which("node") or "node", str(Path(__file__).parent / "lab_gateway" / "backup-front.mjs")], env=environment, stdout=subprocess.PIPE, text=True)
        ready = threading.Event()
        process = self.front_process
        def read_status():
            with process.stdout as stream:
                for line in stream:
                    print(line.rstrip(), flush=True)
                    if line.strip() == "EagleIDE backup front listening.":
                        ready.set()
        threading.Thread(target=read_status, name="backup-front-status", daemon=True).start()
        if not ready.wait(5) or process.poll() is not None:
            self.close()
            raise RuntimeError("The standby listener could not start; check Node.js and the configured public address")
        return "127.0.0.1", private_port

    def start(self, gateway):
        resume_exams(self.eagle)
        known = {row["name"] for row in self.catalog["backups"]}
        for path in self.folder.glob("*.zip"):
            if path.name in known or not (MANAGED_NAME.fullmatch(path.name) or RESTORED_NAME.fullmatch(path.name)):
                continue
            try:
                manifest = validate_archive(path)
                self.catalog["backups"].append({"name": path.name, "created": manifest["created"], "bytes": path.stat().st_size,
                    "sha256": digest(path), "kind": "restored" if RESTORED_NAME.fullmatch(path.name) else manifest["trigger"],
                    "links_count": manifest.get("workspace_link_report", {}).get("count", 0),
                    "link_accounts": manifest.get("workspace_link_report", {}).get("accounts", 0),
                    "path_issue_count": manifest.get('path_issue_count',0),
                    "seconds": None, "mtime_ns": path.stat().st_mtime_ns})
            except Exception:
                self.catalog["last_error"] = "An unrecognized or damaged stored archive was preserved for private inspection."
        for path in self.folder.iterdir():
            if re.fullmatch(r"\.job-[0-9a-f]{32}(?:\.pause|\.result)?\.json", path.name):
                private_path(path).unlink(missing_ok=True)
            elif re.fullmatch(r"\.snapshot-[a-z0-9_]{8}", path.name):
                remove_tree(path)
            elif path.suffix == ".partial" and MANAGED_NAME.fullmatch(path.with_suffix(".zip").name):
                private_path(path).unlink(missing_ok=True)
        atomic_json(self.catalog_path, self.catalog)
        # A previous process may have stopped between thaw and finalization.
        atomic_json(self.status_path, {"active": False})
        self.front_pids = [p.pid for p in (self.front_process, gateway.process) if p and p.poll() is None]
        def schedule():
            while not self.stop.wait(10):
                self.run_due()
        threading.Thread(target=schedule, name="server-backup-scheduler", daemon=True).start()

    def run_due(self, now=None):
        now = time.time() if now is None else now
        with self.lock:
            if not (self.settings["enabled"] and self.settings.get("next_at") and now >= self.settings["next_at"] and not self.active):
                return False
            try:
                self.request_backup("automatic")
            except Exception as exc:
                self._failure(exc, "scheduled admission")
                self.settings["next_at"] = now + 3600
                atomic_json(self.catalog_path, self.catalog); atomic_json(self.settings_path, self.settings)
            return True

    def close(self):
        self.stop.set()
        if self.front_process and self.front_process.poll() is None:
            self.front_process.terminate()


def register(app, eagle):
    manager = BackupManager(eagle)

    def block_during_backup():
        if manager.active and manager.phase != "preparing" and request.path not in {"/api/backup/status", "/_eagle/backup/standby.js", "/_eagle/backup/standby.css"}:
            response = jsonify(ok=False, backup_in_progress=True, error="Backup in progress. Please Standby...")
            response.status_code = 503; response.headers["X-Eagle-Backup"] = "1"; response.headers["Retry-After"] = "3"
            return response
    app.before_request_funcs.setdefault(None, []).insert(0, block_during_backup)

    @app.get("/api/backup/status")
    def backup_status():
        data = read_json(manager.status_path, {"active": False})
        return jsonify(ok=True, **data, elapsed_seconds=max(0, time.time() - data.get("started", time.time())))

    for url, filename in (("standby.js", "backup-standby.js"), ("standby.css", "backup-standby.css")):
        app.add_url_rule("/_eagle/backup/" + url, "backup_" + url, lambda filename=filename: send_file(Path(__file__).parent / "static" / filename))

    @app.route("/api/admin/backups", methods=["GET", "POST", "DELETE"])
    def backup_admin():
        if not eagle._require_admin(request):
            return jsonify(ok=False, error="Administrator sign-in required"), 401
        try:
            if request.method == "POST":
                manager.save(request.get_json(silent=True))
            elif request.method == "DELETE":
                body = request.get_json(silent=True)
                if not isinstance(body, dict) or set(body) != {"name"} or not isinstance(body["name"], str):
                    raise ValueError("Supply only the stored backup name")
                manager.delete(body["name"])
            response = jsonify(**manager.snapshot()); response.headers["Cache-Control"] = "no-store"
            return response
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except RuntimeError as exc:
            return jsonify(ok=False, error=str(exc)), 409
        except OSError:
            return jsonify(ok=False, error="Backup storage is unavailable"), 503

    @app.post("/api/admin/backups/run")
    def backup_run():
        if not eagle._require_admin(request):
            return jsonify(ok=False, error="Administrator sign-in required"), 401
        if request.get_json(silent=True) != {}:
            return jsonify(ok=False, error="No backup paths or options are accepted"), 400
        try:
            manager.request_backup()
            return jsonify(ok=True), 202
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except RuntimeError as exc:
            return jsonify(ok=False, error=str(exc)), 409
        except OSError:
            return jsonify(ok=False, error="Backup could not start"), 503

    @app.get("/api/admin/backups/links")
    def backup_links():
        if not eagle._require_admin(request):
            return jsonify(ok=False, error="Administrator sign-in required"), 401
        try:
            offset = request.args.get("offset", "0")
            if not offset.isdecimal() or len(offset) > 9:
                raise ValueError("Supply a nonnegative report offset")
            response = jsonify(**manager.link_page(request.args.get("name"), int(offset), request.args.get("search", "")))
            response.headers["Cache-Control"] = "private, no-store"
            return response
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except RuntimeError as exc:
            return jsonify(ok=False, error=str(exc)), 409
        except OSError:
            return jsonify(ok=False, error="Private workspace link report is unavailable"), 503

    @app.get('/api/admin/backups/path-issues')
    def backup_path_issues():
        if not eagle._require_admin(request):
            return jsonify(ok=False,error='Administrator sign-in required'),401
        try:
            offset = request.args.get('offset','0')
            if not offset.isdecimal() or len(offset)>9: raise ValueError('Invalid report offset')
            response = jsonify(**manager.path_page(request.args.get('name','last'),int(offset),request.args.get('search','')))
            response.headers['Cache-Control']='private, no-store'
            return response
        except ValueError as exc:
            return jsonify(ok=False,error=str(exc)),400
        except RuntimeError as exc:
            return jsonify(ok=False,error=str(exc)),409
        except OSError:
            return jsonify(ok=False,error='Private filename report is unavailable'),503

    return manager
