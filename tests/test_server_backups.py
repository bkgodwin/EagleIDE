"""Whole-deployment recovery, hostile archives, scheduling and admin boundaries."""
import copy
from contextlib import closing
import hashlib
import io
from contextlib import redirect_stdout
import json
import os
from pathlib import Path
import shutil
import subprocess
import sqlite3
import tempfile
import threading
import time
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid
import zipfile

from cryptography.fernet import Fernet
from flask import Flask
import backup_archive as archive
from server_backups import BackupManager, register, pause_exams, resume_exams


class ServerBackupTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="eagle-backup-test-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = self.root / "source"; self.source.mkdir()
        self.folder = self.source / "backups"; self.folder.mkdir()
        self.key = Fernet.generate_key()
        (self.source / ".admin_key").write_bytes(self.key)
        self.config = {"admin_email": "backup@example.invalid", "admin_password_hash": "$2b$12$" + "A" * 53,
                       "ai_openrouter_key_encrypted": Fernet(self.key).encrypt(b"synthetic-ai-key").decode()}
        archive.atomic_json(self.source / "config.txt", self.config)
        archive.atomic_json(self.source / "users.json", {"users": [{"email": "student@example.invalid"}]})
        self.work = self.source / "user_files" / "student" / ".eagleide"
        self.work.mkdir(parents=True); (self.work / "trash.json").write_text('{"kept": true}')
        self.wiki = self.root / "external-wiki"; self.wiki.mkdir()
        self.db = sqlite3.connect(self.wiki / "wiki.db")
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE bookmarks (name TEXT)")
        self.db.execute("INSERT INTO bookmarks VALUES ('private bookmark')"); self.db.commit()
        self.addCleanup(self.db.close)
        self.sources = {name: str(self.source / name) for name in archive.DIRECTORIES + archive.FILES}
        self.sources["wiki_data"] = str(self.wiki)
        self.deployment = {"environment": {"PORT": "8123", "EAGLEIDE_WIKI_DATA_DIR": "wiki_data"}, "constants": {"SERVER_PORT": 8123}}

    def backup(self, trigger="forced"):
        name = trigger + "_20261215T120000Z_" + uuid.uuid4().hex[:12] + ".zip"
        path = self.folder / name
        record = archive.create_archive(self.source, self.sources, path, deployment=self.deployment,
                                       defaults={"custom_default": "preserved"}, trigger=trigger, commit="fixture-commit")
        return path, record

    def forge(self, source, name, transform):
        path = self.folder / name
        with zipfile.ZipFile(source) as original:
            files = {i.filename: original.read(i) for i in original.infolist()}
        transform(files)
        with zipfile.ZipFile(path, "w") as output:
            for key, value in files.items(): output.writestr(key, value)
        return path

    def test_complete_restore_preserves_secrets_bookmarks_hidden_data_and_external_roots(self):
        path, record = self.backup()
        target = self.root / "migrated"; (target / "backups").mkdir(parents=True)
        shutil.copyfile(path, target / "backups" / "restore")
        (target / "users.json").write_text("obsolete account data")
        (target / "network_data").mkdir(); (target / "network_data" / "stale.json").write_text("obsolete")
        with patch.dict(os.environ, {}, clear=True):
            constants = archive.restore_if_requested(target)
            self.assertEqual(os.environ["EAGLEIDE_WIKI_DATA_DIR"], str(target / "wiki_data"))
            self.assertEqual(os.environ["PORT"], "8123")
        self.assertEqual(constants["SERVER_PORT"], 8123)
        self.assertEqual((target / ".admin_key").read_bytes(), self.key)
        config = archive.read_json(target / "config.txt")
        self.assertEqual(Fernet(self.key).decrypt(config["ai_openrouter_key_encrypted"].encode()), b"synthetic-ai-key")
        self.assertEqual(config["custom_default"], "preserved")
        self.assertEqual((target / "user_files/student/.eagleide/trash.json").read_text(), '{"kept": true}')
        with closing(sqlite3.connect(target / "wiki_data/wiki.db")) as restored:
            self.assertEqual(restored.execute("SELECT name FROM bookmarks").fetchone()[0], "private bookmark")
            self.assertEqual(restored.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        self.assertFalse((target / "network_data").exists())
        self.assertFalse((target / "backups/restore").exists())
        self.assertEqual(len(list((target / "backups").glob("restored *.zip"))), 1)
        self.assertEqual(record["sha256"], archive.digest(path))
        with zipfile.ZipFile(path) as saved:
            self.assertFalse(any("backups/" in n for n in saved.namelist()))
        with patch.dict(os.environ, {}, clear=True): archive.restore_if_requested(target)

    def test_corrupt_or_unsupported_restore_does_not_touch_live_data(self):
        path, _ = self.backup()
        for mode in ("checksum", "version", "path", "symlink", "duplicate", "source"):
            with self.subTest(mode=mode):
                target = self.root / ("invalid-" + mode); (target / "backups").mkdir(parents=True)
                (target / "users.json").write_text("preserve me")
                def change(files):
                    manifest = json.loads(files["manifest.json"])
                    if mode == "checksum": files["users.json"] = b"tampered"
                    elif mode == "version": manifest["version"] = 999
                    elif mode in {"path", "source"}:
                        name = "../users.json" if mode == "path" else "app.py"
                        files[name] = b"forbidden"
                        manifest["files"][name] = {"size": 9, "sha256": hashlib.sha256(b"forbidden").hexdigest()}
                    files["manifest.json"] = json.dumps(manifest).encode()
                invalid = self.forge(path, mode + ".zip", change)
                if mode in {"symlink", "duplicate"}:
                    with zipfile.ZipFile(invalid, "a") as output:
                        info = zipfile.ZipInfo("users.json"); info.external_attr = (0o120777 << 16)
                        output.writestr(info if mode == "symlink" else "users.json", b"duplicate")
                shutil.copyfile(invalid, target / "backups/restore.zip")
                with self.assertRaises((ValueError, zipfile.BadZipFile)):
                    archive.restore_if_requested(target)
                self.assertEqual((target / "users.json").read_text(), "preserve me")
                self.assertTrue((target / "backups/restore.zip").exists())
                self.assertFalse(list((target / "backups").glob("restored *.zip")))
                self.assertFalse((target / ".restore-journal.json").exists())

    def test_interrupted_replacement_rolls_back_before_retry(self):
        target = self.root / "interrupted"; target.mkdir()
        identity = uuid.uuid4().hex
        stage, old = target / (".restore-stage-" + identity), target / (".restore-old-" + identity)
        stage.mkdir(); old.mkdir()
        (target / "users.json").write_text("replacement")
        (old / "users.json").write_text("original")
        archive.atomic_json(target / ".restore-journal.json", {"id": identity, "roots": sorted(archive.ROOTS),
            "started": ["users.json"], "original": ["users.json"], "committed": False})
        with self.assertRaisesRegex(RuntimeError, "rolled back"):
            archive.restore_if_requested(target)
        self.assertEqual((target / "users.json").read_text(), "original")
        self.assertFalse(stage.exists()); self.assertFalse(old.exists())

    def test_duplicate_restore_triggers_are_rejected(self):
        for name in ("restore", "restore.zip"): (self.folder / name).write_text("invalid")
        with self.assertRaisesRegex(ValueError, "only one"):
            archive.restore_if_requested(self.source)

    def test_failed_backup_and_link_sources_preserve_previous_archive(self):
        path, _ = self.backup()
        original = archive.digest(path)
        with patch("backup_archive.shutil.disk_usage", return_value=SimpleNamespace(free=0)):
            with self.assertRaisesRegex(ValueError, "disk space"): self.backup()
        self.assertEqual(archive.digest(path), original)
        self.assertFalse(list(self.folder.glob("*.partial")))
        link = self.work / "linked-secret"
        try: link.symlink_to(self.source / ".admin_key")
        except OSError: return  # Windows installations may deny symlink creation.
        linked_backup, linked_record = self.backup()
        self.assertEqual(linked_record["links_count"], 1)
        with zipfile.ZipFile(linked_backup) as saved:
            report = json.loads(saved.read(archive.LINK_REPORT_PATH))
            self.assertEqual(report["links"][0]["source_path"], str(link))
            self.assertNotIn(link.relative_to(self.source).as_posix(), saved.namelist())

    def test_missing_pve_key_is_rejected_before_creating_a_backup(self):
        lab = self.source / "lab_data"; lab.mkdir()
        key = Fernet.generate_key()
        archive.atomic_json(lab / "catalog.json", {"servers": [{"password": "v1:" + Fernet(key).encrypt(b"synthetic-pve-password").decode()}]})
        with self.assertRaisesRegex(ValueError, "PVE credentials"): self.backup()
        (lab / "secret.key").write_bytes(key)
        path, _ = self.backup()
        self.assertTrue(path.exists())

    def test_atomic_status_replacement_survives_a_brief_windows_reader(self):
        path = self.folder / ".status.json"
        archive.atomic_json(path, {"active": True})
        replace, attempts = os.replace, []
        def blocked(source, target):
            attempts.append(1)
            if len(attempts) < 3: raise PermissionError("Temporary reader sharing violation")
            return replace(source, target)
        with patch("backup_archive.os.replace", side_effect=blocked), patch("backup_archive.time.sleep"):
            archive.atomic_json(path, {"active": False})
        self.assertEqual(archive.read_json(path), {"active": False})
        self.assertEqual(len(attempts), 3)

    def fake_eagle(self):
        return SimpleNamespace(BASE_DIR=self.source, app=Flask(__name__), _assignment_lock=threading.RLock(),
            ASSIGNMENTS_DIR=self.source / "assignments", DEFAULT_CONFIG={}, SERVER_PORT=8000, DEBUG_MODE=False,
            USER_STORAGE_LIMIT_MB=250, _require_admin=lambda req: req.headers.get("X-Admin-Token") == "fixture-admin")

    def test_admin_auth_policy_validation_revision_and_no_download_routes(self):
        eagle = self.fake_eagle(); manager = register(eagle.app, eagle); self.addCleanup(manager.close)
        client = eagle.app.test_client(); headers = {"X-Admin-Token": "fixture-admin"}
        for headers_bad in ({}, {"X-Teacher-Token": "teacher"}, {"X-User-Token": "student"}):
            self.assertEqual(client.get("/api/admin/backups", headers=headers_bad).status_code, 401)
            self.assertEqual(client.post("/api/admin/backups/run", json={}, headers=headers_bad).status_code, 401)
            self.assertEqual(client.delete("/api/admin/backups", json={"name": "any"}, headers=headers_bad).status_code, 401)
        self.assertFalse(client.get("/api/admin/backups", headers=headers).json["settings"]["enabled"])
        policy = {"revision": 0, "enabled": True, "interval_hours": 12, "keep": 3}
        self.assertEqual(client.post("/api/admin/backups", headers=headers, json=policy).status_code, 200)
        self.assertEqual(client.post("/api/admin/backups", headers=headers, json=policy).status_code, 409)
        for field, value in (("keep", True), ("keep", 0), ("interval_hours", 0), ("enabled", "yes")):
            bad = {**policy, "revision": 1, field: value}
            self.assertEqual(client.post("/api/admin/backups", headers=headers, json=bad).status_code, 400)
        self.assertEqual(client.post("/api/admin/backups/run", headers=headers, json={"path": ".."}).status_code, 400)
        self.assertEqual(client.post("/api/admin/backups/run", headers=headers, json={}).status_code, 409)
        self.assertEqual(client.get("/backups/test.zip", headers=headers).status_code, 404)
        self.assertEqual(client.get("/api/backup/status").json, {"ok": True, "active": False, "elapsed_seconds": 0})

    def test_retention_protects_newest_valid_and_manual_backups(self):
        manager = BackupManager(self.fake_eagle()); self.addCleanup(manager.close)
        rows = []
        for index, kind in enumerate(("automatic", "forced", "automatic")):
            path, record = self.backup(kind); record.update(created=index, seconds=index + 1); rows.append(record)
        manager.catalog["backups"] = rows
        with self.assertRaisesRegex(RuntimeError, "most recent"): manager.delete(rows[-1]["name"])
        manager.delete(rows[0]["name"])
        self.assertTrue((self.folder / rows[1]["name"]).exists())
        (self.folder / rows[-1]["name"]).write_text("corrupted newest")
        with self.assertRaisesRegex(RuntimeError, "most recent"): manager.delete(rows[1]["name"])
        with self.assertRaises(ValueError): manager.delete("../config.txt")

    def test_exam_pause_excludes_backup_time_and_preserves_incident_pause(self):
        import lab_exams
        eagle = self.fake_eagle(); eagle.ASSIGNMENTS_DIR.mkdir()
        (eagle.ASSIGNMENTS_DIR / "exam.json").write_text("{}")
        now = time.time()
        attempt = {"id": "attempt", "clientId": "client", "startedAt": now - 10, "status": "active",
                   "heartbeatAt": now, "activeSince": now - 5, "deadlineAt": now + 60, "durationSeconds": 0}
        assignment = {"id": "exam", "examStudents": {"student": {"attempts": [attempt]}}}
        eagle._load_assignment = lambda _: assignment
        eagle._save_assignment = lambda _: True
        with patch.object(lab_exams, "enabled", return_value=True):
            pause_exams(eagle, "backup", now)
            self.assertIn("serverBackupPause", attempt)
            self.assertFalse(lab_exams.expire(assignment, eagle))
            with patch("server_backups.time.time", return_value=now + 20): resume_exams(eagle)
            self.assertAlmostEqual(attempt["deadlineAt"], now + 80)
            self.assertEqual(attempt["durationSeconds"], 5)
            self.assertNotIn("serverBackupPause", attempt)

    def test_overdue_schedule_runs_once_and_failed_start_backs_off(self):
        manager = BackupManager(self.fake_eagle()); self.addCleanup(manager.close)
        manager.settings.update(enabled=True, next_at=1)
        def start(trigger):
            self.assertEqual(trigger, "automatic"); manager.active = True
        with patch.object(manager, "request_backup", side_effect=start) as run:
            self.assertTrue(manager.run_due(10000)); self.assertFalse(manager.run_due(10000))
            self.assertEqual(run.call_count, 1)
        manager.active = False
        with patch.object(manager, "request_backup", side_effect=OSError("full")):
            self.assertTrue(manager.run_due(10000)); self.assertEqual(manager.settings["next_at"], 13600)
            self.assertFalse(manager.run_due(10001))

    def test_automatic_rotation_follows_success_and_keeps_forced_archives(self):
        manager = BackupManager(self.fake_eagle()); self.addCleanup(manager.close)
        rows = []
        for index, kind in enumerate(("automatic", "forced", "automatic")):
            _, record = self.backup(kind); record.update(created=index, seconds=1); rows.append(record)
        manager.catalog["backups"] = rows; manager.settings["keep"] = 1
        forced_name, oldest_name = rows[1]["name"], rows[0]["name"]
        path, latest = self.backup("automatic"); latest["created"] = 4
        job = self.folder / ".job-fixture.json"
        archive.atomic_json(job, {})
        archive.atomic_json(job.with_suffix(".result.json"), {"ok": True, "backup": latest})
        manager.worker = SimpleNamespace(wait=lambda: None); manager.active = True
        manager._finish(job, time.time() - 4, "automatic")
        self.assertEqual({row["name"] for row in manager.catalog["backups"]}, {forced_name, latest["name"]})
        self.assertTrue((self.folder / forced_name).exists())
        self.assertFalse((self.folder / oldest_name).exists())
        previous = copy.deepcopy(manager.catalog["backups"])
        archive.atomic_json(job, {})
        archive.atomic_json(job.with_suffix(".result.json"), {"ok": False, "error": "Synthetic failure"})
        manager.active = True
        manager._finish(job, time.time() - 5, "automatic")
        self.assertEqual(manager.catalog["backups"], previous)
        self.assertIn("Synthetic failure", manager.catalog["last_error"])
        self.assertGreaterEqual(manager.snapshot()["last_seconds"], 5)

    def test_non_workspace_link_preflight_reports_exact_path_without_standby_or_worker(self):
        eagle = self.fake_eagle()
        logs = []
        eagle._append_server_log = lambda message, level: logs.append((message, level))
        eagle.app.add_url_rule('/ping', 'ping', lambda: 'available')
        manager = register(eagle.app, eagle); self.addCleanup(manager.close)
        manager.active, manager.phase = True, 'preparing'
        blocked = self.source / 'assignments' / 'linked-data.py'
        blocked.parent.mkdir()
        blocked.write_text('synthetic')
        original = Path.is_symlink
        def linked(path):
            self.assertEqual(eagle.app.test_client().get('/ping').status_code, 200)
            return path == blocked or original(path)
        output = io.StringIO()
        with patch.object(manager, 'inventory', return_value=self.sources), patch.object(Path, 'is_symlink', linked), \
                patch('server_backups.pause_exams') as pause, patch('server_backups.subprocess.Popen') as launch, redirect_stdout(output):
            manager._prepare('forced', 0)
        pause.assert_not_called(); launch.assert_not_called()
        self.assertFalse(manager.active)
        self.assertEqual(manager.catalog['last_error_path'], str(blocked))
        self.assertIn(str(blocked).replace('\\', '\\\\'), manager.catalog['last_error'])
        self.assertIn('symbolic links', output.getvalue())
        self.assertEqual(logs[-1][1], 'ERROR')
        self.assertFalse(archive.read_json(manager.status_path)['active'])
        self.assertFalse(list(self.folder.glob('*.zip')))
        client = eagle.app.test_client()
        self.assertNotIn('last_error_path', client.get('/api/backup/status').json)
        self.assertEqual(client.get('/api/admin/backups', headers={'X-Admin-Token':'fixture-admin'}).json['last_error_path'], str(blocked))

    def test_preflight_disk_and_unreadable_tree_fail_before_suspension(self):
        manager = BackupManager(self.fake_eagle()); self.addCleanup(manager.close)
        for failure in (PermissionError(13, 'denied', str(self.work)), ValueError('Insufficient disk space')):
            manager.active, manager.phase = True, 'preparing'
            with patch.object(manager, 'inventory', return_value=self.sources), \
                    patch('server_backups.preflight_sources', side_effect=failure), patch('server_backups.pause_exams') as pause:
                manager._prepare('automatic', 0)
            pause.assert_not_called()
            self.assertFalse(manager.active)
            self.assertIn('preparing', manager.catalog['last_error'])
            self.assertGreater(manager.settings['next_at'], time.time())

    def test_walk_never_silently_omits_unreadable_directories(self):
        def denied(path, **options):
            options['onerror'](PermissionError(13, 'denied', str(path)))
        with patch('backup_archive.os.walk', side_effect=denied):
            with self.assertRaises(PermissionError): list(archive.walk(self.work))

    def test_preflight_tolerates_atomic_save_renames_but_frozen_scan_is_strict(self):
        disappearing = self.work / 'atomic-save.tmp'
        disappearing.write_text('temporary')
        original = Path.stat
        def changed(path, *args, **kwargs):
            if path == disappearing:
                raise FileNotFoundError(2, 'renamed', str(path))
            return original(path, *args, **kwargs)
        with patch.object(Path, 'stat', changed):
            archive.preflight_sources(self.sources, self.folder)
            with self.assertRaises(FileNotFoundError): list(archive.walk(self.work))

    def test_application_boot_restores_before_configuration_and_admin_setup(self):
        from wiki_store import WikiStore
        wiki = WikiStore(self.root / "real-wiki", backup_dir=self.root / "real-wiki-backups", managed_retention=True)
        page = wiki.create_page("Restored page", "# Portable classroom", status="published")
        self.sources["wiki_data"] = str(wiki.base_dir)
        path, _ = self.backup()
        target = self.root / "fresh-clone"; (target / "backups").mkdir(parents=True)
        shutil.copyfile(path, target / "backups/restore.zip")
        repo = Path(__file__).resolve().parents[1]
        shutil.copytree(repo / "static", target / "static")
        for pattern in ("*.py", "*.csv", "*.html"):
            for source in repo.glob(pattern): shutil.copyfile(source, target / source.name)
        script = (
            "import app,openrouter_ai,sqlite3; "
            "assert app.ADMIN_ACCOUNT_EMAIL=='backup@example.invalid'; "
            "assert openrouter_ai.key_for(app)=='synthetic-ai-key'; "
            "db=sqlite3.connect(app._wiki_store.db_path); "
            "assert db.execute('SELECT count(*) FROM nodes WHERE id=?',(" + repr(page["id"]) + ",)).fetchone()[0]==1; db.close(); "
            "assert not (app.BASE_DIR/'backups/restore.zip').exists(); print('Restored before setup')"
        )
        environment = {k: v for k, v in os.environ.items() if k not in archive.ENV_NAMES and not k.startswith("EAGLEIDE_BACKUP_")}
        result = subprocess.run([sys.executable, "-c", script], cwd=target, env=environment, capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("Restored before setup", result.stdout)


if __name__ == "__main__": unittest.main()
