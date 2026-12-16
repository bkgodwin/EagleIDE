"""Out-of-process backup worker and crash watchdog (Linux and Windows).

Suspending the application and its writers gives a crash-consistent filesystem
snapshot without trying to acquire SQLite locks held by a suspended thread.
Copied SQLite journals are recovered in private staging by backup_archive.
"""
from __future__ import annotations

import os
from pathlib import Path
import signal
import subprocess
import sys
import time

from backup_archive import atomic_json, create_archive, private_path, read_json, error_details
from backup_paths import PathConflictError


def process_table():
    if sys.platform == "linux":
        result = {}
        for path in Path("/proc").iterdir():
            if not path.name.isdecimal():
                continue
            try:
                fields = (path / "stat").read_text().rsplit(")", 1)[1].split()
                if fields[0] not in {"Z", "X"}:
                    result[int(path.name)] = {"parent": int(fields[1]), "identity": fields[19], "stopped": fields[0] in {"T", "t"}}
            except (OSError, IndexError, ValueError):
                continue
        return result
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)

        class Entry(ctypes.Structure):
            _fields_ = [("size", wintypes.DWORD), ("usage", wintypes.DWORD), ("pid", wintypes.DWORD),
                        ("heap", ctypes.c_size_t), ("module", wintypes.DWORD), ("threads", wintypes.DWORD),
                        ("parent", wintypes.DWORD), ("priority", wintypes.LONG), ("flags", wintypes.DWORD),
                        ("name", wintypes.WCHAR * 260)]

        kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(Entry)]
        kernel.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(Entry)]
        kernel.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
        kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        snapshot = kernel.CreateToolhelp32Snapshot(2, 0)
        if snapshot == wintypes.HANDLE(-1).value:
            raise OSError("Cannot enumerate application writers")
        result = {}
        try:
            item = Entry(); item.size = ctypes.sizeof(item)
            more = kernel.Process32FirstW(snapshot, ctypes.byref(item))
            while more:
                handle = kernel.OpenProcess(0x1000, False, item.pid)
                if handle:
                    try:
                        times = [wintypes.FILETIME() for _ in range(4)]
                        exit_code = wintypes.DWORD()
                        if kernel.GetProcessTimes(handle, *[ctypes.byref(value) for value in times]) and kernel.GetExitCodeProcess(handle, ctypes.byref(exit_code)) and exit_code.value == 259:
                            result[item.pid] = {"parent": item.parent, "identity": str((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime)}
                    finally:
                        kernel.CloseHandle(handle)
                more = kernel.Process32NextW(snapshot, ctypes.byref(item))
        finally:
            kernel.CloseHandle(snapshot)
        return result
    raise RuntimeError("Whole-server backups require Linux or Windows process suspension")


def change_process(record, pause):
    current = process_table().get(record["pid"])
    if not current or current["identity"] != record["identity"]:
        if pause:
            raise RuntimeError("An application writer exited while preparing the backup")
        return
    if sys.platform == "linux":
        os.kill(record["pid"], signal.SIGSTOP if pause else signal.SIGCONT)
        if pause:
            deadline = time.monotonic() + 10
            while time.monotonic() < deadline:
                item = process_table().get(record["pid"])
                if not item or item.get("stopped"):
                    return
                time.sleep(0.01)
            raise RuntimeError("An application writer could not be paused")
        return
    import ctypes
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    handle = kernel.OpenProcess(0x0800, False, record["pid"])
    if not handle:
        raise OSError("Cannot pause or resume an application writer")
    try:
        operation = getattr(ctypes.WinDLL("ntdll"), "NtSuspendProcess" if pause else "NtResumeProcess")
        operation.argtypes = [wintypes.HANDLE]
        operation.restype = wintypes.LONG
        if operation(handle) != 0:
            raise OSError("Cannot pause or resume an application writer")
    finally:
        kernel.CloseHandle(handle)


def resume(journal):
    # Resume descendants first; resume the application even if a child vanished.
    failures = []
    for record in reversed(journal.get("frozen", [])):
        try:
            change_process(record, False)
        except (OSError, RuntimeError):
            failures.append(record)
    if failures:
        raise RuntimeError("Some application writers could not be resumed")


def freeze(journal_path, journal, excluded):
    table = process_table()
    parent = journal["application"]
    if table.get(parent["pid"], {}).get("identity") != parent["identity"]:
        raise RuntimeError("Application process identity changed")
    pending = [parent["pid"]]
    visited = set()
    while pending:
        pid = pending.pop(0)
        if pid in excluded or pid in visited:
            continue
        visited.add(pid)
        table = process_table()
        current = table.get(pid)
        if not current:
            continue
        record = {"pid": pid, "identity": current["identity"]}
        # Persist the intent before suspending, so even immediate worker death is
        # recoverable. The watchdog verifies creation identities before resuming.
        journal["frozen"].append(record)
        atomic_json(journal_path, journal)
        change_process(record, True)
        pending.extend(child for child, value in process_table().items() if value["parent"] == pid)


def watchdog(journal_path):
    while True:
        journal = read_json(journal_path)
        if not journal or journal.get("finished"):
            return
        owner = process_table().get(journal["worker"]["pid"])
        if not owner or owner["identity"] != journal["worker"]["identity"] or time.time() > journal["expires"]:
            # If the worker exceeded the hard deadline, stop it before releasing
            # writers; no archive may continue copying after the pause is lifted.
            if owner and owner["identity"] == journal["worker"]["identity"]:
                os.kill(journal["worker"]["pid"], signal.SIGTERM)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline and process_table().get(journal["worker"]["pid"], {}).get("identity") == journal["worker"]["identity"]:
                    time.sleep(0.05)
                if process_table().get(journal["worker"]["pid"], {}).get("identity") == journal["worker"]["identity"]:
                    raise RuntimeError("Timed-out backup worker could not be stopped safely")
            resume(journal)
            atomic_json(Path(journal["result"]), {"ok": False, "error": "Backup worker stopped; the application was resumed safely.", "seconds": max(0, time.time() - journal["started"])})
            journal["finished"] = True
            atomic_json(journal_path, journal)
            return
        time.sleep(1)


def worker(job_path):
    job_path = private_path(job_path)
    job = read_json(job_path)
    journal_path = job_path.with_suffix(".pause.json")
    own = process_table()[os.getpid()]
    journal = {"application": job["application"], "worker": {"pid": os.getpid(), "identity": own["identity"]},
               "started": time.time(), "expires": time.time() + 6 * 3600,
               "result": job["result"], "frozen": [], "finished": False}
    atomic_json(journal_path, journal)
    flags = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
    guard = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "--watchdog", str(journal_path)], **flags)
    result = {"ok": False, "error": "Backup could not complete; existing backups were retained."}
    try:
        if job.get("notice_seconds", 3):
            time.sleep(job.get("notice_seconds", 3))
        freeze(journal_path, journal, set(job["excluded"]) | {os.getpid(), guard.pid})
        record = create_archive(Path(job["base"]), job["sources"], Path(job["destination"]),
                                deployment=job["deployment"], defaults=job["defaults"],
                                trigger=job["trigger"], commit=job["commit"])
        result = {"ok": True, "backup": record}
    except BaseException as exc:
        # This result is private. Public standby gets timing only.
        result["error"], result["error_path"] = error_details(exc)
        if isinstance(exc,PathConflictError): result['path_issues']=exc.issues
    finally:
        result["seconds"] = max(0.001, time.time() - journal["started"])
        # The result is durable before thaw. The application keeps maintenance
        # enabled until it has applied timer compensation and catalog changes.
        atomic_json(Path(job["result"]), result)
        resume(journal)
        journal["finished"] = True
        atomic_json(journal_path, journal)


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in {"--worker", "--watchdog"}:
        raise SystemExit("Private backup worker entry point")
    (worker if sys.argv[1] == "--worker" else watchdog)(Path(sys.argv[2]))
