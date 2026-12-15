"""Use real OS suspension; kill its owner and prove the watchdog resumes writers."""
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest

from backup_archive import read_json
from backup_runtime import process_table


@unittest.skipUnless(sys.platform in {"linux", "win32"}, "OS process suspension needs Linux or Windows")
class BackupWatchdogTests(unittest.TestCase):
    def test_worker_crash_resumes_frozen_application(self):
        with tempfile.TemporaryDirectory(prefix="eagle-backup-watchdog-") as temporary:
            root = Path(temporary)
            fixture = Path(__file__).with_name("backup_runtime_fixture.py")
            writer = subprocess.Popen([sys._base_executable, str(fixture), "writer", str(root / "counter.json")])
            killer = None
            try:
                deadline = time.monotonic() + 10
                while not (root / "counter.json").exists() and time.monotonic() < deadline: time.sleep(0.02)
                actual = read_json(root / "counter.json")["pid"]
                journal_path = root / "pause.json"
                killer = subprocess.Popen([sys._base_executable, str(fixture), "freeze", str(journal_path), str(actual)])
                deadline = time.monotonic() + 15
                while not journal_path.with_suffix(".ready.json").exists() and time.monotonic() < deadline: time.sleep(0.02)
                self.assertTrue(journal_path.with_suffix(".ready.json").exists(), "Synthetic app did not pause")
                before = read_json(root / "counter.json")["index"]
                time.sleep(0.15)
                self.assertEqual(read_json(root / "counter.json")["index"], before, "Writer ran during the OS pause")
                owner = read_json(journal_path)["worker"]["pid"]
                os.kill(owner, signal.SIGTERM)
                killer.wait(timeout=10)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline and read_json(root / "counter.json")["index"] == before: time.sleep(0.05)
                self.assertGreater(read_json(root / "counter.json")["index"], before)
                self.assertFalse(read_json(journal_path.with_suffix(".result.json"))["ok"])
            finally:
                if killer and killer.poll() is None: killer.kill(); killer.wait(timeout=5)
                if writer.poll() is None: writer.kill(); writer.wait(timeout=5)


if __name__ == "__main__": unittest.main()
