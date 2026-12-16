"""Real Linux interactive start.sh, private preflight, archive and Ctrl+C checks."""
import json
import os
from pathlib import Path
import select
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from backup_archive import read_json, validate_archive
from backup_runtime import process_table

REPO = Path(__file__).resolve().parents[1]


@unittest.skipUnless(sys.platform == 'linux', 'Linux terminal job control')
class BackupLauncherTests(unittest.TestCase):
    def test_supervisor_forwards_service_termination_and_exit_status(self):
        with tempfile.TemporaryDirectory(prefix='eagle-launcher-signals-') as temporary:
            root = Path(temporary)
            shutil.copyfile(REPO / 'server_launcher.py', root / 'server_launcher.py')
            (root / 'app.py').write_text(
                'import signal,time\n'
                'signal.signal(signal.SIGTERM,lambda *_:exit(23))\n'
                'print("ready",flush=True)\n'
                'while True: time.sleep(.05)\n')
            process = subprocess.Popen([sys.executable, str(root / 'server_launcher.py')], stdout=subprocess.PIPE, text=True)
            try:
                self.assertTrue(select.select([process.stdout], [], [], 10)[0])
                self.assertEqual(process.stdout.readline().strip(), 'ready')
                process.terminate()
                self.assertEqual(process.wait(timeout=10), 23)
            finally:
                if process.poll() is None: process.kill(); process.wait()
                process.stdout.close()

    @unittest.skipUnless((REPO / '.venv/bin/python').exists(), 'Run setup-only start.sh first (CI does this)')
    def test_start_sh_keeps_foreground_through_rejected_and_successful_forced_backups(self):
        import pty
        from credential_security import hash_admin_password, ADMIN_HASH_SCHEME
        with tempfile.TemporaryDirectory(prefix='eagle-start-backup-') as temporary:
            root = Path(temporary)
            for pattern in ('*.py', '*.csv', '*.html', 'requirements*'):
                for source in REPO.glob(pattern): shutil.copyfile(source, root / source.name)
            (root / 'start.sh').write_text((REPO / 'start.sh').read_text(), encoding='utf-8')
            (root / 'start.sh').chmod(0o700)
            for name in ('static', 'lab_gateway', '.venv'):
                (root / name).symlink_to(REPO / name, target_is_directory=True)
            (root / 'config.txt').write_text(json.dumps({'admin_email':'backup@example.invalid',
                'admin_password_hash':hash_admin_password('synthetic-backup-test'), 'admin_password_scheme':ADMIN_HASH_SCHEME}))
            with socket.socket() as reserved:
                reserved.bind(('127.0.0.1', 0)); port = reserved.getsockname()[1]
            base = 'http://127.0.0.1:' + str(port)
            shell, terminal = pty.fork()
            if shell == 0:
                os.chdir(root)
                environment = {k:v for k,v in os.environ.items() if not k.startswith('EAGLE') and k not in {'HOST','PORT','PROMPT_COMMAND'}}
                environment.update(PS1='EAGLE-TEST-PROMPT> ', HISTFILE='/dev/null', HOST='127.0.0.1', PORT=str(port), EAGLEIDE_SKIP_SYSTEM_PACKAGES='1')
                os.execvpe('bash', ['bash','--noprofile','--norc','-i'], environment)
            output = ''
            def drain():
                nonlocal output
                while select.select([terminal], [], [], 0)[0]:
                    try: chunk = os.read(terminal, 65536)
                    except OSError: break
                    if not chunk: break
                    output += chunk.decode(errors='replace')
            def until(predicate, timeout=45):
                deadline = time.monotonic() + timeout
                while time.monotonic() < deadline:
                    drain()
                    try:
                        result = predicate()
                        if result: return result
                    except (OSError, URLError, ValueError): pass
                    time.sleep(.05)
                self.fail('Linux backup integration timed out. Console:\n' + output[-7000:])
            def api(path, body=None, token=None):
                headers = {'Content-Type':'application/json'}
                if token: headers['X-Admin-Token'] = token
                request = Request(base + path, data=json.dumps(body).encode() if body is not None else None, headers=headers)
                try: response = urlopen(request, timeout=2)
                except HTTPError as exc: response = exc
                with response: return response.status, json.loads(response.read())
            try:
                until(lambda: 'EAGLE-TEST-PROMPT> ' in output)
                output = ''
                os.write(terminal, b'./start.sh\n')
                until(lambda: api('/health')[0] == 200, timeout=60)
                app_pid = read_json(root / 'server_state.json')['pid']
                self.assertEqual(os.tcgetpgrp(terminal), app_pid)
                code, login = api('/api/admin/login', {'email':'backup@example.invalid','password':'synthetic-backup-test'})
                self.assertEqual(code, 200); token = login['token']
                blocked = root / 'user_files' / 'blocked-link.py'
                blocked.symlink_to(root / 'outside-synthetic.py')  # Dangling links block too.
                self.assertEqual(api('/api/admin/backups/run', {}, token)[0], 202)
                def completed():
                    code, state = api('/api/admin/backups', token=token)
                    return state if code == 200 and not state['active'] else None
                failed = until(completed)
                self.assertEqual(failed['last_error_path'], str(blocked))
                self.assertIn(str(blocked), failed['last_error'])
                self.assertFalse(api('/api/backup/status')[1]['active'])
                self.assertNotIn(str(blocked), json.dumps(api('/api/backup/status')[1]))
                self.assertFalse(list((root / 'backups').glob('*.zip')))
                self.assertNotIn('EAGLE-TEST-PROMPT> ', output)
                self.assertIn(str(blocked), (root / 'server.log').read_text())
                blocked.unlink()
                workspace = root / 'user_files' / 'link-account' / 'Examples'
                workspace.mkdir(parents=True)
                (workspace / 'escape').symlink_to('../../../../', target_is_directory=True)
                (workspace / 'missing').symlink_to('never-created.py')
                exact_work = {}
                for name in ('Main.py', 'main.py', 'Unit/a.py', 'unit/b.py'):
                    path = workspace / name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    content = ('Distinct launcher work: ' + name).encode()
                    with path.open('xb') as stream:
                        stream.write(content)
                    exact_work[path.relative_to(root).as_posix()] = content
                # Keep the real frozen interval observable even on fast CI disks.
                (root / 'user_files' / 'snapshot-probe.bin').write_bytes(os.urandom(8 * 1024 * 1024))
                for number in range(2):
                    self.assertEqual(api('/api/admin/backups/run', {}, token)[0], 202)
                    until(lambda: process_table().get(app_pid, {}).get('stopped'))
                    self.assertEqual(os.tcgetpgrp(terminal), app_pid)
                    self.assertNotIn('EAGLE-TEST-PROMPT> ', output)
                    self.assertTrue(api('/api/backup/status')[1]['active'])
                    saved = until(completed)
                    self.assertFalse(saved['last_error'], saved)
                    self.assertEqual(len(saved['backups']), number + 1)
                    self.assertEqual(saved['backups'][0]['links_count'], 2)
                    self.assertEqual(saved['backups'][0]['link_accounts'], 1)
                    self.assertEqual(saved['backups'][0]['path_issue_count'], 2)
                    for record in saved['backups']:
                        archive = root / 'backups' / record['name']
                        validate_archive(archive)
                        from backup_archive import read_archive_file
                        for name, content in exact_work.items():
                            self.assertEqual(read_archive_file(archive, name), content)
                    self.assertEqual(os.tcgetpgrp(terminal), app_pid)
                    self.assertNotIn('EAGLE-TEST-PROMPT> ', output)
                self.assertIn('Backup completed:', (root / 'server.log').read_text())
                # Keyboard termination during the OS pause must leave recovery
                # helpers alive until copying stops and the application thaws.
                self.assertEqual(api('/api/admin/backups/run', {}, token)[0], 202)
                until(lambda: process_table().get(app_pid, {}).get('stopped'))
                os.write(terminal, b'\x03')
                until(lambda: 'EAGLE-TEST-PROMPT> ' in output)
                self.assertNotIn(app_pid, process_table())
                self.assertEqual(os.tcgetpgrp(terminal), shell)
                self.assertIn('Server stopped.', output)
                saved_paths = list((root / 'backups').glob('*.zip'))
                self.assertEqual(len(saved_paths), 3)
                for path in saved_paths: validate_archive(path)
            finally:
                table = process_table()
                descendants, pending = [], [shell]
                while pending:
                    pid = pending.pop()
                    descendants.append(pid)
                    pending.extend(child for child,row in table.items() if row['parent'] == pid and child not in descendants)
                for pid in reversed(descendants):
                    try: os.kill(pid, signal.SIGKILL)
                    except ProcessLookupError: pass
                os.close(terminal)
                os.waitpid(shell, 0)


if __name__ == '__main__': unittest.main()
