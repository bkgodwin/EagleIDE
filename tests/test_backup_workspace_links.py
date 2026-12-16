"""Inert workspace links, large private reports, and complete account recovery."""
import copy
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid
import zipfile

from flask import Flask
from cryptography.fernet import Fernet
from credential_security import hash_password, ADMIN_HASH_SCHEME
import backup_archive as archive
from server_backups import register


class WorkspaceLinkBackupTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='eagle-workspace-link-test-')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = self.root / 'source'; self.source.mkdir()
        self.folder = self.source / 'backups'; self.folder.mkdir()
        self.sources = {name:str(self.source / name) for name in archive.DIRECTORIES + archive.FILES}
        self.expected = {}
        self.password_hash = hash_password('synthetic-workspace-password')
        self.write('config.txt', json.dumps({'admin_email':'admin@example.invalid',
            'admin_password_hash':self.password_hash, 'admin_password_scheme':ADMIN_HASH_SCHEME}).encode())
        self.write('.admin_key', Fernet.generate_key())
        self.outside = self.root / 'outside'; self.outside.mkdir()
        (self.outside / 'unrelated-secret.txt').write_text('OUTSIDE-TARGET-MUST-NEVER-BE-COPIED')

    def write(self, name, content):
        path = self.source / name
        path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(content)
        self.expected[name] = content
        return path

    def make_link(self, path, target, *, directory=True):
        path.parent.mkdir(parents=True, exist_ok=True)
        try:
            path.symlink_to(target, target_is_directory=directory)
        except OSError:
            if os.name != 'nt' or not directory:
                self.skipTest('Native link creation unavailable')
            import _winapi
            resolved = Path(target) if Path(target).is_absolute() else path.parent / target
            if not resolved.is_dir():
                self.skipTest('Dangling symbolic links require Linux or Windows developer mode')
            _winapi.CreateJunction(str(resolved.resolve()), str(path))
        return {'path':path.relative_to(self.source).as_posix(), 'source_path':str(path),
                'target':os.readlink(path), 'kind':'junction' if path.is_junction() else 'symlink'}

    def backup(self, sources=None):
        path = self.folder / ('forced_20261216T120000Z_' + uuid.uuid4().hex[:12] + '.zip')
        record = archive.create_archive(self.source, sources or self.sources, path,
            deployment={'environment':{},'constants':{}}, defaults={}, trigger='forced', commit='synthetic')
        return path, record

    def populate(self, accounts=128):
        users, records = [], []
        for index in range(accounts):
            account = 'account_' + str(index).zfill(3) + '_at_example_dot_invalid'
            user = {'email':f'account_{index:03}@example.invalid', 'name':f'Synthetic {index}', 'first_name':'Synthetic',
                    'last_name':str(index), 'student_id':str(index).zfill(6), 'role':'teacher' if index == 0 else 'student',
                    'enabled':index != accounts - 1, 'password_hash':self.password_hash, 'password_hash_scheme':ADMIN_HASH_SCHEME,
                    'class_ids':['synthetic-class'] if index else []}
            users.append(user)
            for suffix, content in [('Examples/code.py',f'print("work {index}")\n'.encode()),
                                    ('notes.md',f'# Student notes {index}\n'.encode()),
                                    ('.eagleide/trash.json',b'{"items":{}}'), ('Trash/kept.py',b'print("recoverable work")'),
                                    ('images/photo.png',b'\x89PNG\r\n\x1a\nsynthetic image bytes'),
                                    ('binary.bin',bytes(range(256)))]:
                self.write('user_files/' + account + '/' + suffix, content)
            self.write(f'notebooks/{account}.json', json.dumps({'revision':17,'tabs':[{'id':'notes','content':f'Saved notes {index}'}]}).encode())
            self.write(f'assignment_submissions/class/task/{account}/code.py',f'# immutable submission {index}\n'.encode())
            records.append(self.make_link(self.source / 'user_files' / account / 'Examples' / 'escape', '../../../../'))
            records.append(self.make_link(self.source / 'user_files' / account / 'outside', self.outside))
            records.append(self.make_link(self.source / 'user_files' / account / 'loop', self.source / 'user_files' / account))
        self.write('users.json', json.dumps({'users':users}, ensure_ascii=False).encode())
        self.write('classes.json', json.dumps({'classes':[{'id':'synthetic-class','name':'Synthetic class',
            'teacher_email':users[0]['email'], 'students':[u['email'] for u in users[1:]], 'join_code':'TEST'}]}).encode())
        self.write('assignments/task.json', json.dumps({'id':'task','name':'Saved task','targetClassId':'synthetic-class',
            'teacher_email':users[0]['email'], 'submissions':{u['email']:{'score':i,'feedback':'Keep feedback'} for i,u in enumerate(users)}}).encode())
        self.write('skills.json', b'{"skills":[{"id":"loops","name":"Loops"}]}')
        self.write('group_projects/synthetic.json', b'{"name":"Group work","members":["user1@example.invalid"]}')
        database = self.source / 'wiki_data' / 'wiki.db'; database.parent.mkdir()
        with closing(sqlite3.connect(database)) as db:
            db.execute('CREATE TABLE retained_work (account TEXT, content BLOB)')
            db.executemany('INSERT INTO retained_work VALUES (?,?)', [(u['email'],f'Wiki work {i}'.encode()) for i,u in enumerate(users)])
            db.commit()
        return users, records

    def test_complete_restore_preserves_128_accounts_all_work_and_384_inert_links(self):
        users, links = self.populate()
        path, record = self.backup()
        self.assertEqual((record['links_count'], record['link_accounts']), (384,128))
        with zipfile.ZipFile(path) as saved:
            manifest = json.loads(saved.read('manifest.json'))
            self.assertEqual(manifest['version'], 2)
            report = archive.decode_link_report(saved.read(archive.LINK_REPORT_PATH))
            self.assertCountEqual(report['links'], links)
            self.assertTrue(all(row['path'] not in saved.namelist() for row in links))
            for name in saved.namelist():
                self.assertNotIn(b'OUTSIDE-TARGET-MUST-NEVER-BE-COPIED', saved.read(name))
        target = self.root / 'restored'; (target / 'backups').mkdir(parents=True)
        existing = target / 'user_files' / 'old-account' / 'Examples' / 'escape'
        existing.parent.mkdir(parents=True)
        try: existing.symlink_to(self.outside, target_is_directory=True)
        except OSError:
            import _winapi
            _winapi.CreateJunction(str(self.outside), str(existing))
        shutil.copyfile(path, target / 'backups' / 'restore.zip')
        archive.restore_if_requested(target)
        for name, content in self.expected.items():
            self.assertEqual((target / name).read_bytes(), content, name)
        self.assertEqual(json.loads((target / 'users.json').read_text())['users'], users)
        restored_report = archive.decode_link_report((target / archive.LINK_REPORT_PATH).read_bytes())
        self.assertCountEqual(restored_report['links'], links)
        for row in links:
            restored_path = target / row['path']
            self.assertFalse(restored_path.is_symlink() or restored_path.is_junction() or restored_path.exists())
        self.assertEqual((self.outside / 'unrelated-secret.txt').read_text(), 'OUTSIDE-TARGET-MUST-NEVER-BE-COPIED')
        with closing(sqlite3.connect(target / 'wiki_data/wiki.db')) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM retained_work').fetchone()[0], 128)
            self.assertEqual(db.execute('SELECT account,content FROM retained_work ORDER BY account').fetchall(),
                             [(user['email'], f'Wiki work {index}'.encode()) for index,user in enumerate(users)])
            self.assertEqual(db.execute('PRAGMA integrity_check').fetchone(), ('ok',))
        # Restored metadata survives another complete backup, even if ordinary
        # student work later occupies an old link's original location.
        (target / links[0]['path']).write_text('new ordinary student work')
        sources = {name:str(target / name) for name in archive.DIRECTORIES + archive.FILES}
        next_path = target / 'backups' / ('forced_20261216T120001Z_' + uuid.uuid4().hex[:12] + '.zip')
        again = archive.create_archive(target, sources, next_path, deployment={'environment':{},'constants':{}}, defaults={}, trigger='forced', commit='synthetic')
        self.assertEqual(again['links_count'], 384)
        with zipfile.ZipFile(next_path) as saved:
            self.assertEqual(saved.read(links[0]['path']), b'new ordinary student work')
        # Start the actual restored application and exercise credentials and
        # authorized file access, in addition to byte-checking every account.
        repo = Path(__file__).resolve().parents[1]
        shutil.copytree(repo / 'static', target / 'static')
        for pattern in ('*.py','*.csv','*.html'):
            for source in repo.glob(pattern): shutil.copyfile(source, target / source.name)
        script = '''
import app
client = app.app.test_client()
users = app._load_users()['users']
assert len(users) == 128
for index in (0,1,126):
    email = f'account_{index:03}@example.invalid'
    response = client.post('/api/auth/login',json={'email':email,'password':'synthetic-workspace-password'})
    assert response.status_code == 200, (index,response.json)
    assert response.json['user']['student_id'] == str(index).zfill(6)
    header = 'X-Teacher-Token' if index == 0 else 'X-User-Token'
    opened = client.get('/api/files/read?path=Examples/code.py',headers={header:response.json['token']})
    assert opened.status_code == 200, (index,opened.json)
    assert opened.json['content'] == f'print("work {index}")\\n'
disabled = client.post('/api/auth/login',json={'email':'account_127@example.invalid','password':'synthetic-workspace-password'})
assert disabled.status_code == 403, disabled.json
admin = client.post('/api/admin/login',json={'email':'admin@example.invalid','password':'synthetic-workspace-password'})
assert admin.status_code == 200, admin.json
print('128 accounts retained; administrator, teacher and student access verified; disabled account stays disabled')
'''
        environment = {k:v for k,v in os.environ.items() if k not in archive.ENV_NAMES and not k.startswith('EAGLEIDE_BACKUP_')}
        boot = subprocess.run([sys.executable,'-c',script],cwd=target,env=environment,capture_output=True,text=True,timeout=30)
        self.assertEqual(boot.returncode,0,boot.stdout + boot.stderr)
        self.assertIn('128 accounts retained',boot.stdout)

    def test_private_warning_log_pages_and_search_cover_every_account(self):
        _, links = self.populate()
        path, record = self.backup(); record['seconds'] = 1
        eagle = SimpleNamespace(BASE_DIR=self.source, app=Flask(__name__), _require_admin=lambda req:req.headers.get('X-Admin-Token') == 'synthetic-admin')
        manager = register(eagle.app, eagle); self.addCleanup(manager.close)
        manager.catalog['backups'] = [record]
        client = eagle.app.test_client(); headers = {'X-Admin-Token':'synthetic-admin'}
        endpoint = '/api/admin/backups/links?name=' + path.name
        for auth in ({}, {'X-Teacher-Token':'synthetic-teacher'}, {'X-User-Token':'synthetic-student'}):
            self.assertEqual(client.get(endpoint, headers=auth).status_code, 401)
        found, offset = [], 0
        while offset is not None:
            response = client.get(endpoint + '&offset=' + str(offset), headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertIn('no-store', response.headers['Cache-Control'])
            data = response.json; found.extend(data['links']); offset = data['next_offset']
            self.assertLessEqual(len(data['links']), 100)
            self.assertEqual((data['total'],data['accounts']), (384,128))
        self.assertCountEqual(found, links)
        last_account = client.get(endpoint + '&search=account_127', headers=headers).json
        self.assertEqual(len(last_account['links']), 3)
        self.assertNotIn('links', client.get('/api/backup/status').json)
        self.assertEqual(client.get('/backups/' + path.name).status_code, 404)
        self.assertEqual(client.get('/api/admin/backups/links?name=../../users.json', headers=headers).status_code, 400)
        # Interrupted finalization and migrated archives can lack a sidecar.
        path.with_suffix('.links.json').unlink()
        self.assertEqual(client.get(endpoint + '&offset=300', headers=headers).json['offset'], 300)
        self.assertTrue(path.with_suffix('.links.json').exists())
        # A valid-looking but altered log is rebuilt from the checksummed ZIP.
        altered = json.loads(path.with_suffix('.links.json').read_text())
        altered['links'][0]['target'] = '/invented-target'
        archive.atomic_json(path.with_suffix('.links.json'),altered)
        repaired = client.get(endpoint,headers=headers).json
        self.assertNotEqual(repaired['links'][0]['target'],'/invented-target')

    def test_account_and_configuration_roots_still_reject_links(self):
        for relative in ('user_files/linked-account', 'assignments'):
            link = self.source / relative
            self.make_link(link, self.outside)
            with self.assertRaises(archive.BackupPathError): self.backup()
            link.rmdir() if link.is_junction() else link.unlink()

    def test_malformed_or_oversized_metadata_cannot_replace_live_accounts(self):
        self.write('user_files/account/code.py', b'print("preserve")')
        path, _ = self.backup()
        with zipfile.ZipFile(path) as saved:
            original = {name:saved.read(name) for name in saved.namelist()}
        for bad_path in ('../config.txt','user_files/account','assignments/link'):
            files = copy.deepcopy(original)
            report = archive.link_report([])
            report['links'] = [{'path':bad_path,'source_path':'/synthetic/link','target':'../../../../','kind':'symlink'}]
            files[archive.LINK_REPORT_PATH] = json.dumps(report).encode()
            manifest = json.loads(files['manifest.json'])
            manifest['files'][archive.LINK_REPORT_PATH] = {'size':len(files[archive.LINK_REPORT_PATH]),'sha256':hashlib.sha256(files[archive.LINK_REPORT_PATH]).hexdigest()}
            files['manifest.json'] = json.dumps(manifest).encode()
            target = self.root / uuid.uuid4().hex; (target / 'backups').mkdir(parents=True)
            (target / 'users.json').write_text('original account store')
            with zipfile.ZipFile(target / 'backups/restore.zip','w') as output:
                for name, content in files.items(): output.writestr(name,content)
            with self.assertRaises(ValueError): archive.restore_if_requested(target)
            self.assertEqual((target / 'users.json').read_text(), 'original account store')
        with patch.object(archive, 'MAX_LINK_REPORT', 1):
            with self.assertRaisesRegex(ValueError,'byte limit'): archive.validate_archive(path)

    def test_legacy_version_one_archives_remain_restorable(self):
        self.write('users.json',b'{"users":[{"email":"legacy@example.invalid","student_id":"00007"}]}')
        self.write('user_files/legacy/code.py',b'print("legacy work")')
        path, _ = self.backup()
        with zipfile.ZipFile(path) as saved: files = {name:saved.read(name) for name in saved.namelist()}
        manifest = json.loads(files['manifest.json']); manifest['version'] = 1
        manifest.pop('workspace_link_report'); manifest['files'].pop(archive.LINK_REPORT_PATH); files.pop(archive.LINK_REPORT_PATH)
        files['manifest.json'] = json.dumps(manifest).encode()
        target = self.root / 'legacy'; (target / 'backups').mkdir(parents=True)
        with zipfile.ZipFile(target / 'backups/restore.zip','w') as output:
            for name, content in files.items(): output.writestr(name,content)
        archive.restore_if_requested(target)
        self.assertEqual((target / 'users.json').read_bytes(), self.expected['users.json'])
        self.assertEqual((target / 'user_files/legacy/code.py').read_bytes(), b'print("legacy work")')

    def test_failed_restore_rolls_back_account_files_and_original_workspace_links(self):
        self.write('users.json', b'{"users":[{"email":"snapshot@example.invalid"}]}')
        self.write('user_files/snapshot/code.py', b'print("snapshot")')
        path, _ = self.backup()
        target = self.root / 'rollback'; (target / 'backups').mkdir(parents=True)
        original = target / 'user_files' / 'original' / 'kept.py'
        original.parent.mkdir(parents=True); original.write_bytes(b'current student work')
        link = original.with_name('escape')
        try: link.symlink_to(self.outside, target_is_directory=True)
        except OSError:
            import _winapi
            _winapi.CreateJunction(str(self.outside),str(link))
        target_link = os.readlink(link)
        users = b'{"users":[{"email":"original@example.invalid","student_id":"00009"}]}'
        (target / 'users.json').write_bytes(users)
        shutil.copyfile(path, target / 'backups/restore.zip')
        replace = os.replace
        def fail_during_publish(source, destination):
            source = Path(source)
            if source.name == 'users.json' and source.parent.name.startswith('.restore-stage-'):
                raise OSError('Synthetic interruption while publishing accounts')
            return replace(source,destination)
        with patch('backup_archive.os.replace',side_effect=fail_during_publish):
            with self.assertRaises(OSError): archive.restore_if_requested(target)
        self.assertEqual((target / 'users.json').read_bytes(),users)
        self.assertEqual(original.read_bytes(),b'current student work')
        self.assertEqual(os.readlink(link),target_link)
        self.assertEqual((self.outside / 'unrelated-secret.txt').read_text(),'OUTSIDE-TARGET-MUST-NEVER-BE-COPIED')
        self.assertTrue((target / 'backups/restore.zip').exists())
        self.assertFalse((target / '.restore-journal.json').exists())


if __name__ == '__main__': unittest.main()
