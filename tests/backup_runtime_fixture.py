"""Synthetic writer and deliberately killed backup owner for watchdog tests."""
import os
from pathlib import Path
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backup_archive import atomic_json
from backup_runtime import freeze, process_table

if sys.argv[1] == "writer":
    path = Path(sys.argv[2]); index = 0
    while True:
        atomic_json(path, {"pid": os.getpid(), "index": index})
        index += 1; time.sleep(0.02)
else:
    path, target = Path(sys.argv[2]), int(sys.argv[3])
    table = process_table()
    journal = {"application": {"pid": target, "identity": table[target]["identity"]},
               "worker": {"pid": os.getpid(), "identity": table[os.getpid()]["identity"]},
               "started": time.time(), "expires": time.time() + 60, "result": str(path.with_suffix(".result.json")), "frozen": [], "finished": False}
    atomic_json(path, journal)
    watchdog = subprocess.Popen([sys.executable, str(Path(__file__).resolve().parents[1] / "backup_runtime.py"), "--watchdog", str(path)])
    freeze(path, journal, {os.getpid(), watchdog.pid})
    atomic_json(path.with_suffix(".ready.json"), {"paused": True})
    time.sleep(60)
