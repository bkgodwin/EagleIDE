"""Private, versioned whole-deployment archives and journaled startup recovery.

Only named data roots may be restored. No executable source, environment, Git
metadata, virtual environments, or server backup archives are extracted as code.
Importing this module needs only the standard library; credential validation uses
the installed cryptography runtime before any application stores are initialized.
"""
from __future__ import annotations

import hashlib
from contextlib import closing
import json
import math
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import stat
import tempfile
import time
import uuid
import zipfile

FORMAT = "eagleide-server-backup"
VERSION = 1
DIRECTORIES = (
    "assignments", "assignment_submissions", "notebooks", "user_files", "sandboxes",
    "lesson_plans", "background_assets", "wiki_data", "wiki_backups", "network_data",
    "lab_data", "tool_data", "group_projects", "file_provenance", "cleanup_data", "logs",
)
FILES = (
    "config.txt", ".admin_key", "users.json", "classes.json", "skills.json",
    "challenge_scores.json", "leaderboard.csv", "classroom_events.json",
    "classroom_signals.json", "sign_in_events.json", "server_events.json",
    "server_state.json", "server.log", ".server-backups.json", ".server-deployment.json",
    "challenges.csv", "exception_help.csv", "autocomplete_metadata.csv",
) + tuple("server.log." + str(i) for i in range(1, 6))
ROOTS = frozenset(DIRECTORIES + FILES)
PATH_ENV = {
    "EAGLEIDE_ASSIGNMENT_SUBMISSIONS_DIR": "assignment_submissions",
    "EAGLEIDE_GROUP_PROJECTS_DIR": "group_projects",
    "EAGLEIDE_WIKI_DATA_DIR": "wiki_data", "EAGLEIDE_WIKI_BACKUP_DIR": "wiki_backups",
    "EAGLEIDE_NETWORK_DATA_DIR": "network_data", "EAGLEIDE_LAB_DATA_DIR": "lab_data",
    "EAGLEIDE_LAB_REPORT_DATA_DIR": "assignments/.lab-reports",
    "EAGLEIDE_LESSON_PLAN_DATA_DIR": "lesson_plans",
    "EAGLEIDE_BACKGROUND_ASSETS_DIR": "background_assets",
    "EAGLEIDE_ADMIN_KEY_FILE": ".admin_key", "EAGLEIDE_TOOL_DATA_DIR": "tool_data",
    "EAGLEIDE_CLEANUP_DATA_DIR": "cleanup_data",
}
# Export only settings actually consumed by the application. Never dump the host
# environment, PATH, Python import hooks, bootstrap credentials, or process keys.
ENV_NAMES = frozenset({
    "HOST", "PORT", "EAGLEIDE_TRUSTED_PROXY_IPS", "EAGLEIDE_PUBLIC_ORIGIN",
    "EAGLEIDE_LAB_PROXY_DOMAIN", "EAGLEIDE_LAB_TRANSPORT", "EAGLEIDE_LAB_GATEWAY_PORT",
    "EAGLEIDE_REJECT_LEGACY_PASSWORDS", "EAGLE_REQUIRE_WINDOWS_JOB_LIMITS",
    "EAGLE_HTML_PREVIEW_ORIGIN", "EAGLE_HTML_PREVIEW_ISOLATED",
    "EAGLE_MAX_RUNNER_MEMORY_MB", "EAGLE_MAX_CONCURRENT_RUNS", "EAGLE_RUNNER_CPU_RESERVE",
    "EAGLE_MAX_GUEST_RUNS_PER_IP", "EAGLE_MAX_QUEUED_RUNS", "EAGLE_MAX_GUEST_QUEUED_RUNS_PER_IP",
    "EAGLE_MAX_RUN_STARTS_PER_10_SECONDS", "EAGLE_MAX_SOCKET_CONNECTIONS", "EAGLE_MAX_SOCKET_CONNECTIONS_PER_IP",
    "EAGLE_REGISTRATIONS_PER_HOUR_PER_IP", "EAGLE_MAX_CONCURRENT_PASSWORD_CHECKS",
    "EAGLE_MAX_CONCURRENT_AI_REQUESTS", "EAGLE_MAX_QUEUED_AI_REQUESTS", "EAGLE_AI_OVERLOAD_RETRY_ATTEMPTS",
    "EAGLE_AI_OVERLOAD_MIN_PAUSE_SECONDS", "EAGLE_AI_OVERLOAD_MAX_PAUSE_SECONDS", "EAGLE_MAX_AI_PROMPT_CHARS",
    "EAGLE_MAX_AI_RESPONSE_CHARS", "EAGLE_MAX_AI_HTTP_RESPONSE_BYTES", "EAGLE_ASSIGNMENT_AI_BATCH_SIZE",
    "EAGLE_AI_CIRCUIT_FAILURES", "EAGLE_AI_CIRCUIT_COOLDOWN_SECONDS",
} | set(PATH_ENV))
MAX_MANIFEST = 128 * 1024 * 1024
MAX_ENTRIES = 1_000_000
MAX_EXPANDED = 1024 ** 4
MANAGED_NAME = re.compile(r"(?:automatic|forced)_\d{8}T\d{6}Z_[0-9a-f]{12}\.zip\Z")
RESTORED_NAME = re.compile(r"restored \d{8}T\d{6}Z [0-9a-f]{12}\.zip\Z")
_deployment_locks = {}


class BackupPathError(ValueError):
    """A private operator diagnostic; never put this in public standby state."""
    def __init__(self, reason, path):
        self.path = str(path)
        super().__init__(reason + ": " + json.dumps(self.path, ensure_ascii=False))


def error_details(exc):
    """Keep actionable filesystem details without logging SQL or secret values."""
    if isinstance(exc, BackupPathError):
        return str(exc), exc.path
    if isinstance(exc, OSError):
        path = str(exc.filename) if exc.filename else None
        reason = os.strerror(exc.errno) if exc.errno else type(exc).__name__
        return reason + (": " + json.dumps(path, ensure_ascii=False) if path else ""), path
    if isinstance(exc, (ValueError, RuntimeError)):
        return str(exc), None
    return type(exc).__name__ + "; existing backups were retained", None


def lock_deployment(base):
    """A second server must never write while startup restoration is running."""
    if str(base) in _deployment_locks:
        return
    folder = private_path(base / "backups")
    folder.mkdir(mode=0o700, exist_ok=True)
    path = private_path(folder / ".deployment.lock")
    stream = path.open("a+b")
    try:
        stream.seek(0, 2)
        if stream.tell() == 0:
            stream.write(b"0"); stream.flush()
        stream.seek(0)
        if os.name == "nt":
            import msvcrt
            msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        stream.close()
        raise RuntimeError("Another EagleIDE process is using this deployment; stop it before startup or restoration") from None
    _deployment_locks[str(base)] = stream


def private_path(path: Path) -> Path:
    """Check the unresolved path, including junctions and parent links."""
    path = Path(os.path.abspath(path))
    for part in (path, *path.parents):
        if part.is_symlink() or part.is_junction():
            raise BackupPathError("Backup paths must not contain symbolic links or junctions", part)
    return path


def atomic_json(path: Path, data) -> None:
    private_path(path)
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = path.with_name(path.name + "." + uuid.uuid4().hex + ".tmp")
    try:
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, allow_nan=False)
            stream.flush()
            os.fsync(stream.fileno())
        # Windows readers can briefly deny delete sharing while opening status
        # and watchdog journals. Keep the old complete JSON until replacement
        # succeeds, with a bounded retry for that short sharing window.
        for attempt in range(41):
            try:
                os.replace(temporary, path)
                break
            except PermissionError:
                if attempt == 40:
                    raise
                time.sleep(0.025)
        sync_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)


def sync_directory(path):
    if os.name != "posix":
        return
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def read_json(path, default=None):
    private_path(path)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _walk_error(error):
    raise error


def walk(path, *, changing=False):
    private_path(path)
    if not path.exists():
        return
    if path.is_dir():
        def onerror(error):
            if not changing or not isinstance(error, FileNotFoundError):
                raise error
        for parent, dirs, files in os.walk(path, followlinks=False, onerror=onerror):
            for name in sorted(dirs + files):
                item = Path(parent) / name
                private_path(item)
                try:
                    info = item.stat()
                except FileNotFoundError:
                    if changing:
                        continue  # An atomic-save temporary file was renamed.
                    raise
                mode = info.st_mode
                if stat.S_ISREG(mode):
                    if info.st_nlink != 1:
                        raise BackupPathError("Hard-linked data cannot be backed up safely", item)
                    yield item
                elif not stat.S_ISDIR(mode):
                    raise BackupPathError("Special files cannot be included in a server backup", item)
    elif path.is_file() and path.stat().st_nlink == 1:
        yield path
    else:
        raise BackupPathError("Invalid backup data file", path)


def preflight_sources(sources, folder):
    """Read-only admission before standby; the frozen worker checks again."""
    estimate = 0
    for name, raw_source in sources.items():
        safe_name(name)
        source = private_path(Path(raw_source))
        directory = source.is_dir()
        for item in walk(source, changing=True):
            safe_name(name + "/" + item.relative_to(source).as_posix() if directory else name)
            try:
                with item.open("rb") as stream:
                    stream.read(1)
                    estimate += os.fstat(stream.fileno()).st_size
            except FileNotFoundError:
                continue  # Preflight is advisory; the frozen scan stays strict.
    if shutil.disk_usage(folder).free < estimate * 2 + 256 * 1024 ** 2:
        raise ValueError("Insufficient disk space for a complete backup and verification")
    return estimate


def safe_name(name):
    if not isinstance(name, str) or not name or "\\" in name or ":" in name or "\x00" in name:
        raise ValueError("Invalid archive path")
    path = PurePosixPath(name)
    if path.is_absolute() or path.as_posix() != name or any(p in {"", ".", ".."} for p in name.split("/")):
        raise ValueError("Invalid archive path")
    if path.parts[0] not in ROOTS:
        raise ValueError("Archive contains an unsupported data root")
    if len(path.parts) > 1 and path.parts[0] not in DIRECTORIES:
        raise ValueError("Archive path is not a data directory")
    # Portable extraction must never create Windows devices or alternate streams.
    for part in path.parts:
        if part.endswith((".", " ")) or re.fullmatch(r"(?i)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?", part):
            raise ValueError("Archive path is not portable")
    return path


def recover_databases(stage):
    """Recover copied SQLite journals, then produce self-contained DB snapshots.

All application writers are suspended before copying ANY data. Recovery runs
against the private copy, never a live connection or the frozen live database.
Student database files remain byte-for-byte unchanged.
"""
    excluded = {"user_files", "sandboxes", "assignment_submissions"}
    for directory in DIRECTORIES:
        if directory in excluded:
            continue
        for path in list(walk(stage / directory)):
            if not path.exists():  # Recovering a DB removes its copied sidecars.
                continue
            with path.open("rb") as stream:
                if stream.read(16) != b"SQLite format 3\0":
                    continue
            destination = path.with_name(path.name + ".snapshot")
            try:
                with closing(sqlite3.connect(path, timeout=5)) as source, closing(sqlite3.connect(destination)) as target:
                    source.backup(target)
                    if target.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                        raise ValueError("A copied database failed its integrity check")
                    target.commit()
                os.replace(destination, path)
                for suffix in ("-wal", "-shm", "-journal"):
                    path.with_name(path.name + suffix).unlink(missing_ok=True)
            finally:
                destination.unlink(missing_ok=True)


def create_archive(base, sources, destination, *, deployment, defaults, trigger, commit):
    base, destination = private_path(base), private_path(destination)
    if trigger not in {"automatic", "forced"} or not MANAGED_NAME.fullmatch(destination.name):
        raise ValueError("Invalid backup destination")
    estimate = sum(item.stat().st_size for source in sources.values() for item in walk(Path(source)))
    if shutil.disk_usage(destination.parent).free < estimate * 2 + 256 * 1024 ** 2:
        raise ValueError("Insufficient disk space for a complete backup and verification")
    with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=destination.parent) as temporary:
        stage = Path(temporary)
        os.chmod(stage, 0o700)
        for name, raw_source in sources.items():
            safe_name(name)
            source = private_path(Path(raw_source))
            if not source.exists():
                continue
            target = stage / name
            if source.is_dir():
                target.mkdir(mode=0o700, parents=True, exist_ok=True)
                for parent, directories, _ in os.walk(source, followlinks=False, onerror=_walk_error):
                    for directory in directories:
                        child = private_path(Path(parent) / directory)
                        (target / child.relative_to(source)).mkdir(mode=0o700, parents=True, exist_ok=True)
            for item in walk(source):
                output = target / item.relative_to(source) if source.is_dir() else target
                output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                shutil.copyfile(item, output)
                os.chmod(output, 0o600)
        config = dict(defaults)
        config.update(read_json(stage / "config.txt", {}))
        if not config.get("admin_email") or not (config.get("admin_password_hash") or config.get("admin_password_encrypted")):
            raise ValueError("The backup must contain the existing administrator credentials")
        atomic_json(stage / "config.txt", config)
        atomic_json(stage / ".server-deployment.json", deployment)
        recover_databases(stage)
        validate_state(stage)
        entries = {}
        present = []
        for root in sorted(ROOTS):
            if (stage / root).exists():
                present.append(root)
            for path in walk(stage / root):
                name = path.relative_to(stage).as_posix()
                safe_name(name)
                entries[name] = {"size": path.stat().st_size, "sha256": digest(path)}
        manifest = {"format": FORMAT, "version": VERSION, "created": time.time(),
                    "application_commit": commit, "trigger": trigger, "roots": present, "files": entries,
                    "directories": sorted(p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_dir())}
        raw = json.dumps(manifest, ensure_ascii=False).encode()
        if len(entries) > MAX_ENTRIES or len(raw) > MAX_MANIFEST:
            raise ValueError("Backup inventory is too large")
        incomplete = destination.with_suffix(".partial")
        try:
            with zipfile.ZipFile(incomplete, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=3, allowZip64=True) as archive:
                for name in sorted(entries):
                    archive.write(stage / name, name)
                archive.writestr("manifest.json", raw)
            os.chmod(incomplete, 0o600)
            validate_archive(incomplete)
            with incomplete.open("r+b") as stream:
                os.fsync(stream.fileno())
            os.replace(incomplete, destination)
            sync_directory(destination.parent)
        finally:
            incomplete.unlink(missing_ok=True)
        return {"name": destination.name, "created": manifest["created"], "kind": trigger,
                "bytes": destination.stat().st_size, "sha256": digest(destination)}


def validate_archive(path, stage=None):
    private_path(path)
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_ENTRIES + 1:
            raise ValueError("Backup has too many entries")
        names = [i.filename for i in infos]
        if len(names) != len(set(names)) or len(names) != len({n.casefold() for n in names}):
            raise ValueError("Backup contains duplicate paths")
        info = archive.getinfo("manifest.json")
        if info.file_size > MAX_MANIFEST:
            raise ValueError("Backup manifest is too large")
        manifest = json.loads(archive.read(info))
        if manifest.get("format") != FORMAT or type(manifest.get("version")) is not int or manifest["version"] != VERSION:
            raise ValueError("Unsupported server backup format or version")
        if (type(manifest.get("created")) not in {int, float} or not math.isfinite(manifest["created"]) or manifest["created"] <= 0
                or manifest.get("trigger") not in {"forced", "automatic"} or not isinstance(manifest.get("application_commit"), str)):
            raise ValueError("Invalid backup metadata")
        roots, entries = manifest.get("roots"), manifest.get("files")
        if not isinstance(roots, list) or not set(roots) <= ROOTS or len(set(roots)) != len(roots) or not isinstance(entries, dict):
            raise ValueError("Invalid backup inventory")
        if set(names) != set(entries) | {"manifest.json"} or "config.txt" not in entries:
            raise ValueError("Backup is incomplete")
        directories = manifest.get("directories", [])
        if not isinstance(directories, list) or len(directories) > MAX_ENTRIES:
            raise ValueError("Invalid backup directories")
        for directory in directories:
            name = safe_name(directory)
            if name.parts[0] not in DIRECTORIES or name.parts[0] not in roots or directory in entries:
                raise ValueError("Invalid backup directory")
        total = 0
        for info in infos:
            if info.filename == "manifest.json":
                continue
            name = safe_name(info.filename)
            mode = info.external_attr >> 16
            if (stat.S_IFMT(mode) not in {0, stat.S_IFREG} or info.is_dir() or info.flag_bits & 1
                    or name.parts[0] not in roots):
                raise ValueError("Backup contains a link, directory, or unsupported entry")
            record = entries[info.filename]
            if (not isinstance(record, dict) or type(record.get("size")) is not int or record["size"] != info.file_size
                    or not re.fullmatch("[0-9a-f]{64}", str(record.get("sha256", "")))):
                raise ValueError("Invalid backup file metadata")
            total += info.file_size
            if total > MAX_EXPANDED:
                raise ValueError("Backup exceeds the expanded size limit")
        if stage is not None:
            if shutil.disk_usage(stage.parent).free < total + 256 * 1024 ** 2:
                raise ValueError("Insufficient disk space to restore this backup")
            for root in roots:
                if root in DIRECTORIES:
                    (stage / root).mkdir(mode=0o700, parents=True, exist_ok=True)
            for directory in directories:
                (stage / directory).mkdir(mode=0o700, parents=True, exist_ok=True)
        for info in infos:
            if info.filename == "manifest.json":
                continue
            checksum = hashlib.sha256()
            target = None
            try:
                if stage is not None:
                    path = stage / info.filename
                    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                    target = path.open("xb")
                    os.chmod(path, 0o600)
                with archive.open(info) as source:
                    copied = 0
                    while chunk := source.read(1024 * 1024):
                        copied += len(chunk)
                        if copied > info.file_size:
                            raise ValueError("Backup file exceeds its declared size")
                        checksum.update(chunk)
                        if target:
                            target.write(chunk)
                if checksum.hexdigest() != entries[info.filename]["sha256"]:
                    raise ValueError("Backup checksum verification failed")
            finally:
                if target:
                    target.flush()
                    os.fsync(target.fileno())
                    target.close()
        return manifest


def validate_state(stage):
    config = read_json(stage / "config.txt")
    if not isinstance(config, dict) or not isinstance(config.get("admin_email"), str) or not config["admin_email"].strip():
        raise ValueError("Backup administrator configuration is missing")
    password_hash = config.get("admin_password_hash")
    if password_hash:
        if not isinstance(password_hash, str) or not re.fullmatch(r"\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}", password_hash):
            raise ValueError("Backup administrator password hash is invalid")
        if config.get("admin_password_scheme", "bcrypt") not in {"bcrypt", "bcrypt-sha256-v1"}:
            from credential_security import ADMIN_HASH_SCHEME
            if config.get("admin_password_scheme") != ADMIN_HASH_SCHEME:
                raise ValueError("Backup administrator password scheme is unsupported")
    elif not config.get("admin_password_encrypted"):
        raise ValueError("Backup administrator credentials are missing")
    encrypted = [config[key] for key in ("admin_password_encrypted", "ai_openrouter_key_encrypted") if config.get(key)]
    if encrypted:
        try:
            from cryptography.fernet import Fernet
            cipher = Fernet((stage / ".admin_key").read_bytes())
            for value in encrypted:
                cipher.decrypt(value.encode("utf-8"))
        except Exception:
            raise ValueError("Backup credentials cannot be decrypted with the included key") from None
    catalog = read_json(stage / "lab_data" / "catalog.json")
    if catalog is not None:
        try:
            from cryptography.fernet import Fernet
            servers = catalog.get("servers", [])
            if servers:
                cipher = Fernet((stage / "lab_data" / "secret.key").read_bytes())
                for server in servers:
                    token = server.get("password", "")
                    if not isinstance(token, str) or not token.startswith("v1:"):
                        raise ValueError("Invalid PVE credential")
                    cipher.decrypt(token[3:].encode("ascii"))
        except Exception:
            raise ValueError("Backup PVE credentials cannot be decrypted with the included key") from None
    for name, key in (("users.json", "users"), ("classes.json", "classes")):
        data = read_json(stage / name)
        if data is not None and (not isinstance(data, dict) or not isinstance(data.get(key), list)):
            raise ValueError("Backup account or classroom data is invalid")
    deployment = read_json(stage / ".server-deployment.json", {})
    environment, constants = deployment.get("environment", {}), deployment.get("constants", {})
    if not isinstance(environment, dict) or any(k not in ENV_NAMES or not isinstance(v, str) or len(v) > 8192 for k, v in environment.items()):
        raise ValueError("Invalid restored deployment settings")
    if not isinstance(constants, dict) or set(constants) - {"SERVER_PORT", "USER_STORAGE_LIMIT_MB", "DEBUG_MODE"}:
        raise ValueError("Invalid restored server constants")
    for name, value in constants.items():
        if type(value) is not (bool if name == "DEBUG_MODE" else int) or (name != "DEBUG_MODE" and value < 1):
            raise ValueError("Invalid restored server constant")
    if not 1 <= constants.get("SERVER_PORT", 8000) <= 65535 or ("PORT" in environment and (not environment["PORT"].isdigit() or not 1 <= int(environment["PORT"]) <= 65535)):
        raise ValueError("Invalid restored listener port")
    return deployment


def remove_tree(path):
    private_path(path)
    # Refuse links throughout an old data tree before any recursive removal.
    list(walk(path))
    if path.is_dir():
        shutil.rmtree(path)
    else:
        path.unlink(missing_ok=True)


def finish_restore(base, journal):
    identity = journal.get("id", "")
    if not re.fullmatch("[0-9a-f]{32}", identity) or journal.get("roots") != sorted(ROOTS):
        raise ValueError("Invalid restore recovery journal")
    stage, old = base / (".restore-stage-" + identity), base / (".restore-old-" + identity)
    private_path(stage); private_path(old)
    if journal.get("committed"):
        source = base / "backups" / journal["source"]
        target = base / "backups" / journal["archive"]
        if journal["source"] not in {"restore", "restore.zip"} or not re.fullmatch(r"restored \d{8}T\d{6}Z [0-9a-f]{12}\.zip", journal["archive"]):
            raise ValueError("Invalid restored archive name")
        private_path(source); private_path(target)
        if source.exists():
            if digest(source) != journal["sha256"] or target.exists():
                raise ValueError("Restore archive changed during recovery")
            os.replace(source, target)
            sync_directory(target.parent)
    else:
        for root in reversed(journal.get("started", [])):
            if root not in ROOTS:
                raise ValueError("Invalid restore recovery root")
            target, original, pending = base / root, old / root, stage / root
            if original.exists():
                remove_tree(target)
                os.replace(original, target)
            elif root not in journal["original"] and not pending.exists():
                remove_tree(target)
    remove_tree(stage); remove_tree(old)
    (base / ".restore-journal.json").unlink()
    sync_directory(base)


def restore_if_requested(base, *, acquire_lock=False):
    """Run before importing application configuration, stores, or credentials."""
    base = private_path(base)
    if acquire_lock:
        lock_deployment(base)
        # Reconcile a worker left behind by a terminated application before any
        # new process can write its live stores. Verify process creation IDs.
        from backup_runtime import process_table, resume
        for path in (base / "backups").glob(".job-*.pause.json"):
            journal = read_json(path)
            if not journal or journal.get("finished"):
                continue
            owner = journal["worker"]
            current = process_table().get(owner["pid"])
            if current and current["identity"] == owner["identity"]:
                import signal
                os.kill(owner["pid"], signal.SIGTERM)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline and process_table().get(owner["pid"], {}).get("identity") == owner["identity"]:
                    time.sleep(0.05)
                if process_table().get(owner["pid"], {}).get("identity") == owner["identity"]:
                    raise RuntimeError("Previous backup worker could not be stopped safely")
            resume(journal)
            journal["finished"] = True
            atomic_json(path, journal)
    journal_path = base / ".restore-journal.json"
    journal = read_json(journal_path)
    if journal:
        finish_restore(base, journal)
        # An interrupted uncommitted transaction rolls back and stops this boot.
        if not journal.get("committed"):
            raise RuntimeError("Interrupted restore rolled back. Restart to retry the retained restore archive.")
    folder = private_path(base / "backups")
    candidates = [folder / name for name in ("restore", "restore.zip") if (folder / name).exists()]
    if len(candidates) > 1:
        raise ValueError("Keep only one restore or restore.zip file in backups")
    if candidates:
        source = private_path(candidates[0])
        identity = uuid.uuid4().hex
        stage, old = base / (".restore-stage-" + identity), base / (".restore-old-" + identity)
        stage.mkdir(mode=0o700); old.mkdir(mode=0o700)
        try:
            manifest = validate_archive(source, stage)
            recover_databases(stage)
            validate_state(stage)
            for directory in sorted((p for p in stage.rglob("*") if p.is_dir()), key=lambda p: len(p.parts), reverse=True):
                sync_directory(directory)
            sync_directory(stage)
            for root in ROOTS:
                list(walk(base / root))
            journal = {"id": identity, "roots": sorted(ROOTS), "started": [],
                       "original": [r for r in ROOTS if (base / r).exists()], "source": source.name,
                       "archive": "restored " + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime()) + " " + identity[:12] + ".zip",
                       "sha256": digest(source), "committed": False}
            atomic_json(journal_path, journal)
            for root in sorted(ROOTS):
                journal["started"].append(root)
                atomic_json(journal_path, journal)
                if (base / root).exists():
                    os.replace(base / root, old / root)
                if (stage / root).exists():
                    os.replace(stage / root, base / root)
                sync_directory(base); sync_directory(old); sync_directory(stage)
            journal["committed"] = True
            atomic_json(journal_path, journal)
            finish_restore(base, journal)
            print("[EagleIDE] Full server restore completed and archived.", flush=True)
        except BaseException:
            if journal_path.exists():
                finish_restore(base, read_json(journal_path))
            else:
                remove_tree(stage); remove_tree(old)
            raise
    deployment = read_json(base / ".server-deployment.json", {})
    environment = deployment.get("environment", {})
    if not isinstance(environment, dict) or any(k not in ENV_NAMES or not isinstance(v, str) or len(v) > 8192 for k, v in environment.items()):
        raise ValueError("Invalid restored deployment settings")
    for name, value in environment.items():
        os.environ.setdefault(name, str(base / PATH_ENV[name]) if name in PATH_ENV else value)
    return deployment.get("constants", {})
