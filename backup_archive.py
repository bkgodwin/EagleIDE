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
from backup_paths import (PathConflictError, logical_name, namespace, strict_json,
                          portability_issues, destination_issues)

FORMAT = "eagleide-server-backup"
VERSION = 3
LINK_REPORT_PATH = "user_files/.server-backup-links.json"
LINK_REPORT_FORMAT = "eagleide-workspace-link-metadata"
MAX_LINK_REPORT = 32 * 1024 * 1024
MAX_LINK_TEXT = 32768
MAX_LINK_RECORD = 128 * 1024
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
        super().__init__(reason + ": " + json.dumps(self.path, ensure_ascii=True))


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
            json.dump(data, stream, ensure_ascii=True, allow_nan=False)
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


def validate_link_records(records):
    """Validate inert text only. Link destinations are never filesystem paths here."""
    if not isinstance(records, list) or len(records) > MAX_ENTRIES:
        raise ValueError("Workspace link metadata exceeds its record limit")
    seen = set()
    for record in records:
        if not isinstance(record, dict) or set(record) != {"path", "source_path", "target", "kind"}:
            raise ValueError("Invalid workspace link metadata")
        if any(not isinstance(record[key], str) or not record[key] or "\x00" in record[key]
               or len(record[key].encode("utf-8", errors="surrogatepass")) > MAX_LINK_TEXT for key in ("path", "source_path", "target")):
            raise ValueError("Invalid workspace link text")
        path = safe_name(record["path"])
        if path.parts[0] != "user_files" or len(path.parts) < 3 or record["kind"] not in {"symlink", "junction"}:
            raise ValueError("Only links inside account workspaces may be stored as metadata")
        if len(json.dumps(record).encode("utf-8")) > MAX_LINK_RECORD:
            raise ValueError("Workspace link record exceeds its display byte limit")
        key = tuple(record[key] for key in ("path", "source_path", "target", "kind"))
        if key in seen:
            raise ValueError("Duplicate workspace link metadata")
        seen.add(key)
    return records


def link_summary(records):
    return {"count": len(records), "accounts": len({PurePosixPath(row["path"]).parts[1] for row in records})}


def link_report(records):
    return {"format": LINK_REPORT_FORMAT, "version": 1, "links": validate_link_records(records)}


def decode_link_report(raw):
    if len(raw) > MAX_LINK_REPORT:
        raise ValueError("Workspace link metadata exceeds its byte limit")
    report = strict_json(raw)
    if not isinstance(report, dict) or report.get("format") != LINK_REPORT_FORMAT or type(report.get("version")) is not int or report["version"] != 1:
        raise ValueError("Invalid workspace link report")
    validate_link_records(report.get("links"))
    return report


def workspace_entries(source, *, changing=False):
    """Walk real account directories; yield links as text without descending."""
    source = private_path(source)
    if not source.exists():
        return
    if not source.is_dir():
        raise BackupPathError("Workspace data root must be a real directory", source)
    pending = [source]
    link_bytes = link_count = 0
    while pending:
        directory = private_path(pending.pop())
        try:
            with os.scandir(directory) as entries:
                for entry in entries:
                    item = Path(entry.path)
                    try:
                        # DirEntry.stat omits link counts on Windows.
                        info = item.lstat()
                        junction = item.is_junction()
                        if stat.S_ISLNK(info.st_mode) or junction:
                            relative = item.relative_to(source)
                            if len(relative.parts) < 2:
                                raise BackupPathError("Account workspace roots must not be symbolic links or junctions", item)
                            record = {"path": "user_files/" + relative.as_posix(), "source_path": str(item),
                                      "target": os.readlink(item), "kind": "junction" if junction else "symlink"}
                            validate_link_records([record])
                            link_count += 1
                            link_bytes += len(json.dumps(record, ensure_ascii=True).encode("utf-8")) + 2
                            if link_count > MAX_ENTRIES or link_bytes > MAX_LINK_REPORT - 1024:
                                raise ValueError("Workspace link metadata exceeds its record or byte limit")
                            yield item, "link", record
                        elif stat.S_ISDIR(info.st_mode):
                            safe_name("user_files/" + item.relative_to(source).as_posix())
                            yield item, "directory", None
                            pending.append(item)
                        elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                            yield item, "file", None
                        else:
                            raise BackupPathError("Hard-linked or special workspace files cannot be backed up safely", item)
                    except FileNotFoundError:
                        if not changing:
                            raise
        except FileNotFoundError:
            if not changing:
                raise


def open_regular_source(path):
    private_path(path)
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_BINARY", 0))
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise BackupPathError("Backup source must remain a regular file", path)
        stream = os.fdopen(fd, "rb")
    except BaseException:
        os.close(fd)
        raise
    return stream


def source_inventory(sources, *, changing=False):
    files, directories, origins, links, issues, roots = {}, set(), {}, [], [], set()
    def claim(name, item, kind):
        safe_name(name)
        origin = str(item)
        previous = origins.get(name)
        if previous and previous != (origin, kind):
            issues.append({'path':name, 'source':origin, 'other':previous[0], 'reason':'Multiple sources claim one exact destination'})
        else:
            origins[name] = (origin, kind)
            if kind == 'directory': directories.add(name)
            else: files[name] = item
        if len(origins) > MAX_ENTRIES:
            raise ValueError('Backup namespace exceeds its entry limit')
    def ordinary_entries(source):
        pending = [source]
        while pending:
            parent = private_path(pending.pop())
            try:
                with os.scandir(parent) as entries:
                    for entry in entries:
                        item = private_path(Path(entry.path))
                        try:
                            info = item.lstat()
                        except FileNotFoundError:
                            if changing: continue
                            raise
                        if stat.S_ISDIR(info.st_mode):
                            yield item, 'directory', None
                            pending.append(item)
                        elif stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                            yield item, 'file', None
                        else:
                            raise BackupPathError('Hard-linked or special data cannot be backed up safely', item)
            except FileNotFoundError:
                if not changing: raise
    for name, raw in sources.items():
        safe_name(name)
        source = private_path(Path(raw))
        if not source.exists(): continue
        roots.add(name.split('/')[0])
        if source.is_dir():
            claim(name, source, 'directory')
            records = workspace_entries(source, changing=changing) if name == 'user_files' else ordinary_entries(source)
            for item, kind, record in records:
                logical = name + '/' + item.relative_to(source).as_posix()
                if kind == 'link':
                    links.append(record)
                else:
                    claim(logical, item, kind)
        else:
            info = source.lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise BackupPathError('Backup source must be a regular file',source)
            claim(name, source, 'file')
    if issues:
        issues.sort(key=lambda row: (row['path'], row['source'], row['other']))
        raise PathConflictError(issues, 'Conflicting backup source mappings')
    nodes = namespace(files, sorted(directories), ROOTS, DIRECTORIES, MAX_ENTRIES)
    if nodes.get(LINK_REPORT_PATH) == 'directory':
        raise PathConflictError([{'path':LINK_REPORT_PATH, 'other':'', 'reason':'A directory occupies the private link-report filename'}], 'Reserved metadata conflict')
    return {'files':files, 'directories':sorted(directories), 'links':links, 'roots':sorted(roots), 'nodes':nodes}


def preflight_sources(sources, folder, *, changing=True):
    """Read-only admission before standby; the frozen worker checks again."""
    estimate = 0
    inventory = source_inventory(sources, changing=changing)
    for item in inventory['files'].values():
        try:
            with open_regular_source(item) as stream:
                stream.read(1)
                estimate += os.fstat(stream.fileno()).st_size
        except FileNotFoundError:
            if not changing: raise
    if shutil.disk_usage(folder).free < estimate * 2 + 256 * 1024 ** 2:
        raise ValueError("Insufficient disk space for a complete backup and verification")
    return estimate


def safe_name(name, *, portable=False):
    path = logical_name(name, ROOTS, DIRECTORIES)
    # Portable extraction must never create Windows devices or alternate streams.
    if portable:
        if '\\' in name or ':' in name:
            raise ValueError('Legacy archive path is not portable')
        for part in path.parts:
            if part.endswith((".", " ")) or re.fullmatch(r"(?i)(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?", part):
                raise ValueError("Archive path is not portable")
    return path


def recover_databases(stage):
    """Recover native stores without borrowing any student or data filename."""
    payloads = {}
    for directory in DIRECTORIES:
        if directory in {'user_files','sandboxes','assignment_submissions'}:
            continue
        for path in walk(stage / directory):
            payloads[path.relative_to(stage).as_posix()] = path
    recover_payload_databases(stage,payloads)


def recover_payload_databases(stage, payloads):
    """Recover native stores under neutral temporary names, never student DBs."""
    excluded = {'user_files', 'sandboxes', 'assignment_submissions'}
    for name, payload in list(payloads.items()):
        if name.split('/')[0] in excluded or name not in payloads:
            continue
        with payload.open('rb') as stream:
            if stream.read(16) != b'SQLite format 3\0':
                continue
        with tempfile.TemporaryDirectory(prefix='.sqlite-', dir=stage) as temporary:
            work = Path(temporary)
            database, snapshot = work / 'database', work / 'snapshot'
            # Moving the private copies keeps peak staging near two data copies.
            os.replace(payload, database)
            sidecars = []
            for suffix in ('-wal', '-shm', '-journal'):
                key = name + suffix
                if key in payloads:
                    os.replace(payloads[key], work / ('database' + suffix))
                    sidecars.append(key)
            with closing(sqlite3.connect(database, timeout=5)) as source, closing(sqlite3.connect(snapshot)) as target:
                source.backup(target)
                if target.execute('PRAGMA integrity_check').fetchone() != ('ok',):
                    raise ValueError('A copied database failed its integrity check')
                target.commit()
            os.replace(snapshot, payload)
            for key in sidecars:
                payloads.pop(key)


def create_archive(base, sources, destination, *, deployment, defaults, trigger, commit):
    base, destination = private_path(base), private_path(destination)
    if trigger not in {'automatic','forced'} or not MANAGED_NAME.fullmatch(destination.name):
        raise ValueError('Invalid backup destination')
    inventory = source_inventory(sources)
    estimate = sum(item.stat().st_size for item in inventory['files'].values())
    if estimate > MAX_EXPANDED or shutil.disk_usage(destination.parent).free < estimate * 2 + 256 * 1024 ** 2:
        raise ValueError('Insufficient disk space or data exceeds the complete backup size limit')
    with tempfile.TemporaryDirectory(prefix='.snapshot-', dir=destination.parent) as temporary:
        stage = Path(temporary); os.chmod(stage,0o700)
        objects = stage / 'objects'; objects.mkdir(mode=0o700)
        payloads = {}
        serial = 0
        def slot(name):
            nonlocal serial
            if name not in payloads:
                serial += 1
                payloads[name] = objects / f'{serial:012d}'
            return payloads[name]
        def put(name, data):
            if inventory['nodes'].get(name) == 'directory':
                raise PathConflictError([{'path':name,'other':'','reason':'Directory occupies a generated metadata filename'}], 'Reserved metadata conflict')
            path = slot(name)
            path.write_bytes(json.dumps(data,ensure_ascii=True,allow_nan=False).encode('utf-8'))
            os.chmod(path,0o600)
        for name,item in sorted(inventory['files'].items()):
            output = slot(name)
            with open_regular_source(item) as incoming, output.open('xb') as outgoing:
                shutil.copyfileobj(incoming,outgoing,1024*1024)
            os.chmod(output,0o600)
        links = inventory['links']
        if LINK_REPORT_PATH in payloads:
            old = payloads[LINK_REPORT_PATH]
            if old.stat().st_size > MAX_LINK_REPORT:
                raise ValueError('Workspace link metadata exceeds its byte limit')
            links.extend(decode_link_report(old.read_bytes())['links'])
        unique = {tuple(row[key] for key in ('path','source_path','target','kind')):row for row in links}
        links = [unique[key] for key in sorted(unique)]
        report = link_report(links)
        if len(json.dumps(report,ensure_ascii=True).encode()) > MAX_LINK_REPORT - 1024:
            raise ValueError('Workspace link metadata exceeds its byte limit')
        put(LINK_REPORT_PATH,report)
        config = dict(defaults)
        config.update(strict_json(payloads['config.txt'].read_bytes()) if 'config.txt' in payloads else {})
        if not config.get('admin_email') or not (config.get('admin_password_hash') or config.get('admin_password_encrypted')):
            raise ValueError('The backup must contain the existing administrator credentials')
        put('config.txt',config)
        put('.server-deployment.json',deployment)
        recover_payload_databases(stage,payloads)
        validation = stage / '.state'; validation.mkdir(mode=0o700)
        for name in ('config.txt','.admin_key','users.json','classes.json','.server-deployment.json','lab_data/catalog.json','lab_data/secret.key'):
            if name in payloads:
                output = validation / name; output.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
                shutil.copyfile(payloads[name],output)
        validate_state(validation)
        directories = inventory['directories']
        nodes = namespace(payloads,directories,ROOTS,DIRECTORIES,MAX_ENTRIES)
        directories = sorted(name for name,kind in nodes.items() if kind == 'directory')
        issues = portability_issues(nodes)
        entries = {name:{'object':'objects/'+payload.name,'size':payload.stat().st_size,'sha256':digest(payload)}
                   for name,payload in sorted(payloads.items())}
        roots = sorted({name.split('/')[0] for name in nodes})
        manifest = {'format':FORMAT,'version':VERSION,'created':time.time(),'application_commit':commit,
                    'trigger':trigger,'roots':roots,'files':entries,'directories':directories,
                    'path_semantics':'exact-posix-components','path_issue_count':len(issues),
                    'workspace_link_report':{'path':LINK_REPORT_PATH,**link_summary(links)}}
        raw = json.dumps(manifest,ensure_ascii=True).encode()
        if len(entries)>MAX_ENTRIES or len(raw)>MAX_MANIFEST:
            raise ValueError('Backup inventory is too large')
        incomplete = destination.with_suffix('.partial')
        try:
            with zipfile.ZipFile(incomplete,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=3,allowZip64=True) as archive:
                for name,payload in sorted(payloads.items()):
                    archive.write(payload,entries[name]['object'])
                archive.writestr('manifest.json',raw)
            os.chmod(incomplete,0o600)
            validate_archive(incomplete)
            with incomplete.open('r+b') as stream: os.fsync(stream.fileno())
            os.replace(incomplete,destination); sync_directory(destination.parent)
        finally:
            incomplete.unlink(missing_ok=True)
        checksum = digest(destination)
        sidecar = destination.with_suffix('.links.json')
        atomic_json(sidecar,{**report,'archive_sha256':checksum})
        diagnostics = destination.with_suffix('.paths.json')
        atomic_json(diagnostics,{'version':1,'archive_sha256':checksum,'issues':issues})
        return {'name':destination.name,'created':manifest['created'],'kind':trigger,'bytes':destination.stat().st_size,
                'sha256':checksum,'links_count':len(links),'link_accounts':link_summary(links)['accounts'],
                'link_report_sha256':digest(sidecar),'path_issue_count':len(issues),'path_report_sha256':digest(diagnostics)}


def archive_layout(archive):
    infos = archive.infolist()
    if len(infos)>MAX_ENTRIES+1:
        raise ValueError('Backup has too many entries')
    names = [item.filename for item in infos]
    if len(names)!=len(set(names)):
        raise ValueError('Backup contains exact duplicate ZIP paths')
    if 'manifest.json' not in names:
        raise ValueError('Backup manifest is missing')
    for info in infos:
        mode = info.external_attr >> 16
        if stat.S_IFMT(mode) not in {0,stat.S_IFREG} or info.is_dir() or info.flag_bits & 1:
            raise ValueError('Backup contains an active link, directory entry or encrypted payload')
    header = archive.getinfo('manifest.json')
    if header.file_size>MAX_MANIFEST:
        raise ValueError('Backup manifest is too large')
    manifest = strict_json(archive.read(header))
    if not isinstance(manifest,dict) or manifest.get('format')!=FORMAT or type(manifest.get('version')) is not int or manifest['version'] not in {1,2,3}:
        raise ValueError('Unsupported server backup format or version')
    version = manifest['version']
    if version<3 and len(names)!=len({name.casefold() for name in names}):
        raise ValueError('Legacy backup contains duplicate portable paths')
    if (type(manifest.get('created')) not in {int,float} or not math.isfinite(manifest['created']) or manifest['created']<=0
            or manifest.get('trigger') not in {'forced','automatic'} or not isinstance(manifest.get('application_commit'),str)):
        raise ValueError('Invalid backup metadata')
    roots, entries, directories = manifest.get('roots'),manifest.get('files'),manifest.get('directories',[])
    if (not isinstance(roots,list) or any(not isinstance(root,str) or root not in ROOTS for root in roots)
            or len(roots)!=len(set(roots)) or not isinstance(entries,dict) or len(entries)>MAX_ENTRIES
            or not isinstance(directories,list) or any(not isinstance(name,str) for name in directories) or len(directories)>MAX_ENTRIES):
        raise ValueError('Invalid backup inventory')
    if 'config.txt' not in entries:
        raise ValueError('Backup administrator configuration is missing')
    if version==3 and (manifest.get('path_semantics')!='exact-posix-components' or type(manifest.get('path_issue_count')) is not int or manifest['path_issue_count']<0):
        raise ValueError('Invalid format-3 path semantics')
    expected, objects, issues, total = {'manifest.json'}, {}, [], 0
    for name,record in entries.items():
        parsed = safe_name(name,portable=version<3)
        if parsed.parts[0] not in roots:
            raise ValueError('Backup path is outside its declared data roots')
        if not isinstance(record,dict) or set(record)!=({'object','size','sha256'} if version==3 else {'size','sha256'}):
            raise ValueError('Invalid backup file record')
        member = record.get('object') if version==3 else name
        if version==3 and (not isinstance(member,str) or not re.fullmatch(r'objects/[0-9]{12}',member)):
            raise ValueError('Invalid format-3 payload ID')
        previous = objects.setdefault(member,name)
        if previous!=name:
            issues.append({'path':name,'other':previous,'reason':'Multiple logical files reference one payload ID'})
        expected.add(member)
        if type(record.get('size')) is not int or record['size']<0 or not re.fullmatch('[0-9a-f]{64}',str(record.get('sha256',''))):
            raise ValueError('Invalid backup file metadata')
        total += record['size']
        if total>MAX_EXPANDED:
            raise ValueError('Backup exceeds the expanded size limit')
    if issues:
        raise PathConflictError(issues,'Invalid backup payload mapping')
    if set(names)!=expected:
        raise ValueError('Backup is incomplete or contains unexpected ZIP paths')
    for member,name in objects.items():
        if archive.getinfo(member).file_size!=entries[name]['size']:
            raise ValueError('Backup payload size differs from its index')
    for name in directories:
        parsed = safe_name(name,portable=version<3)
        if parsed.parts[0] not in DIRECTORIES or parsed.parts[0] not in roots:
            raise ValueError('Invalid backup directory')
    # Version 1 could omit its list of empty root directories.
    all_directories = directories + [root for root in roots if root in DIRECTORIES and root not in directories]
    nodes = namespace(entries,all_directories,ROOTS,DIRECTORIES,MAX_ENTRIES)
    summary = manifest.get('workspace_link_report')
    if version==1:
        if summary is not None:
            raise ValueError('Legacy format 1 cannot declare workspace link metadata')
    elif (not isinstance(summary,dict) or set(summary)!={'path','count','accounts'} or summary['path']!=LINK_REPORT_PATH
          or LINK_REPORT_PATH not in entries or any(type(summary[key]) is not int or summary[key]<0 for key in ('count','accounts'))):
        raise ValueError('Invalid workspace link report declaration')
    if summary is not None and entries[LINK_REPORT_PATH]['size']>MAX_LINK_REPORT:
        raise ValueError('Workspace link metadata exceeds its byte limit')
    if version==3 and len(portability_issues(nodes))!=manifest['path_issue_count']:
        raise ValueError('Backup path diagnostics differ from its index')
    return manifest,nodes,total


def payload_member(manifest,name):
    return manifest['files'][name]['object'] if manifest['version']==3 else name


def read_archive_file(path,name):
    with zipfile.ZipFile(path) as archive:
        manifest,_,_ = archive_layout(archive)
        return archive.read(payload_member(manifest,name))


def validate_archive(path, stage=None):
    private_path(path)
    with zipfile.ZipFile(path) as archive:
        manifest,nodes,total = archive_layout(archive)
        if stage is not None:
            private_path(stage)
            if shutil.disk_usage(stage.parent).free<total+256*1024**2:
                raise ValueError('Insufficient disk space to restore this backup')
            issues = destination_issues(stage,nodes)
            if issues:
                raise PathConflictError(issues,'Restore filesystem cannot preserve all original filenames')
            for name in sorted(nodes,key=lambda item:(item.count('/'),item)):
                if nodes[name]=='directory':
                    target = stage.joinpath(*name.split('/'))
                    target.mkdir(mode=0o700)
        for name,record in manifest['files'].items():
            target = None
            checksum = hashlib.sha256()
            try:
                if stage is not None:
                    path = stage.joinpath(*name.split('/'))
                    target = path.open('xb'); os.chmod(path,0o600)
                with archive.open(payload_member(manifest,name)) as source:
                    copied = 0
                    while chunk := source.read(1024*1024):
                        copied += len(chunk)
                        if copied>record['size']:
                            raise ValueError('Backup file exceeds its declared size')
                        checksum.update(chunk)
                        if target: target.write(chunk)
                if copied!=record['size'] or checksum.hexdigest()!=record['sha256']:
                    raise ValueError('Backup checksum verification failed')
            finally:
                if target:
                    try:
                        target.flush(); os.fsync(target.fileno())
                    finally:
                        target.close()
        summary = manifest.get('workspace_link_report')
        if summary is not None:
            report = decode_link_report(archive.read(payload_member(manifest,LINK_REPORT_PATH)))
            if link_summary(report['links'])!={key:summary[key] for key in ('count','accounts')}:
                raise ValueError('Workspace link report counts do not match its contents')
        return manifest


def archive_link_report(path):
    manifest = validate_archive(path)
    with zipfile.ZipFile(path) as archive:
        report = decode_link_report(archive.read(payload_member(manifest,LINK_REPORT_PATH))) if manifest.get('workspace_link_report') else link_report([])
    return {**report,'archive_sha256':digest(path)}


def archive_path_report(path):
    manifest = validate_archive(path)
    nodes = namespace(manifest['files'],manifest.get('directories',[]),ROOTS,DIRECTORIES,MAX_ENTRIES)
    return {'version':1,'archive_sha256':digest(path),'issues':portability_issues(nodes)}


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


def remove_tree(path, *, restored_roots=False):
    private_path(path)
    # Refuse links throughout an old data tree before any recursive removal.
    if restored_roots and path.is_dir():
        for root in path.iterdir():
            entries = workspace_entries(root) if root.name == "user_files" else walk(root)
            for _ in entries:
                pass
    else:
        for _ in walk(path):
            pass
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
    # Live workspace links may be in the replaced old tree. rmtree unlinks
    # their directory entries; the validated walker never visits their targets.
    remove_tree(stage, restored_roots=True); remove_tree(old, restored_roots=True)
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
                entries = workspace_entries(base / root) if root == "user_files" else walk(base / root)
                for _ in entries:
                    pass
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
        except BaseException as exc:
            if isinstance(exc,PathConflictError):
                report = folder / '.restore-path-conflicts.json'
                atomic_json(report,{'version':1,'issues':exc.issues})
                print(f'[EagleIDE] Restore stopped before account replacement. Complete path report: {report}',flush=True)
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
