"""Native filename fidelity, real destination admission, and hostile indexes."""
from contextlib import closing
import copy
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid
import zipfile

import backup_archive as backup
from backup_paths import PathConflictError, namespace, portability_issues
from tests.backup_test_support import legacy_files, logical_files
from flask import Flask
from server_backups import register


class LosslessBackupPathsTests(unittest.TestCase):
    def setUp(self):
        temporary=tempfile.TemporaryDirectory(prefix='eagle-path-test-')
        self.addCleanup(temporary.cleanup)
        self.root=Path(temporary.name); self.base=self.root/'source'; self.base.mkdir()
        (self.base/'backups').mkdir()
        self.sources={name:str(self.base/name) for name in backup.DIRECTORIES+backup.FILES}
        backup.atomic_json(self.base/'config.txt',{'admin_email':'paths@example.invalid','admin_password_hash':'$2b$12$'+'A'*53})
        backup.atomic_json(self.base/'users.json',{'users':[{'email':'student@example.invalid','student_id':'00019'}]})
        self.expected={}

    def write(self,name,data):
        path=self.base.joinpath(*name.split('/')); path.parent.mkdir(parents=True,exist_ok=True)
        with path.open('xb') as output: output.write(data)
        self.expected[name]=data
        return path

    def archive(self):
        path=self.base/'backups'/('forced_20261216T120000Z_'+uuid.uuid4().hex[:12]+'.zip')
        record=backup.create_archive(self.base,self.sources,path,deployment={'environment':{},'constants':{}},defaults={},trigger='forced',commit='synthetic')
        return path,record

    def fixture(self, additions=None, directories=None):
        original,_=self.archive(); manifest,contents=logical_files(original)
        contents.update(additions or {})
        manifest['directories']=sorted(set(manifest['directories']+(directories or [])))
        nodes=namespace(contents,manifest['directories'],backup.ROOTS,backup.DIRECTORIES,backup.MAX_ENTRIES)
        manifest['directories']=sorted(name for name,kind in nodes.items() if kind=='directory')
        manifest['roots']=sorted({name.split('/')[0] for name in nodes})
        manifest['path_issue_count']=len(portability_issues(nodes))
        manifest['files']={name:{'object':f'objects/{index:012d}','size':len(data),'sha256':hashlib.sha256(data).hexdigest()}
                           for index,(name,data) in enumerate(sorted(contents.items()),1)}
        members={manifest['files'][name]['object']:data for name,data in contents.items()}
        return self.pack(manifest,members)

    def pack(self,manifest,members):
        path=self.root/(uuid.uuid4().hex+'.zip')
        with zipfile.ZipFile(path,'w',compression=zipfile.ZIP_DEFLATED) as archive:
            for name,data in members.items(): archive.writestr(name,data)
            archive.writestr('manifest.json',json.dumps(manifest,ensure_ascii=True))
        return path

    def restore(self,path):
        target=self.root/uuid.uuid4().hex; (target/'backups').mkdir(parents=True)
        shutil.copyfile(path,target/'backups/restore.zip')
        backup.restore_if_requested(target)
        return target

    def refused(self,path):
        target=self.root/uuid.uuid4().hex; (target/'backups').mkdir(parents=True)
        users=b'{"users":[{"email":"current@example.invalid","student_id":"00042"}]}'
        (target/'users.json').write_bytes(users)
        current=target/'user_files/current/kept.py'; current.parent.mkdir(parents=True); current.write_bytes(b'current work')
        copied=target/'backups/restore.zip'; shutil.copyfile(path,copied); checksum=backup.digest(copied)
        with self.assertRaises((ValueError,zipfile.BadZipFile)):
            backup.restore_if_requested(target)
        self.assertEqual((target/'users.json').read_bytes(),users)
        self.assertEqual(current.read_bytes(),b'current work')
        self.assertEqual(backup.digest(copied),checksum)
        self.assertFalse((target/'.restore-journal.json').exists())
        self.assertFalse(list(target.glob('.restore-stage-*')))
        return target

    @unittest.skipUnless(sys.platform=='linux','Real case-sensitive source filenames')
    def test_linux_preserves_case_unicode_reserved_and_raw_byte_filenames(self):
        names=['Main.py','main.py','Unit/a.py','unit/b.py','Straße.py','STRASSE.py','café.py','cafe\u0301.py',
               'CON.py','data:part.txt','question?.py','trailing.','space ','literal\\name.py','raw-\udcff.py']
        for index,name in enumerate(names): self.write('user_files/student/'+name,f'content {index}'.encode())
        (self.base/'user_files/student/Empty').mkdir(); (self.base/'user_files/student/empty').mkdir()
        path,record=self.archive()
        self.assertGreater(record['path_issue_count'],0)
        with zipfile.ZipFile(path) as archive:
            self.assertTrue(all(name=='manifest.json' or name.startswith('objects/') for name in archive.namelist()))
        restored=self.restore(path)
        for name,data in self.expected.items(): self.assertEqual(restored.joinpath(*name.split('/')).read_bytes(),data,name)
        self.assertTrue((restored/'user_files/student/Empty').is_dir())
        self.assertTrue((restored/'user_files/student/empty').is_dir())
        self.assertNotEqual((restored/'user_files/student/Unit').stat().st_ino,(restored/'user_files/student/unit').stat().st_ino)

    def test_compatible_roundtrip_preserves_files_accounts_and_empty_directories(self):
        self.write('user_files/student/Examples/main.py',b'print("preserve")\n')
        self.write('user_files/student/binary.bin',bytes(range(256)))
        (self.base/'user_files/student/empty').mkdir()
        path,_=self.archive(); restored=self.restore(path)
        for name,data in self.expected.items(): self.assertEqual((restored/name).read_bytes(),data)
        self.assertEqual((restored/'users.json').read_bytes(),(self.base/'users.json').read_bytes())
        self.assertTrue((restored/'user_files/student/empty').is_dir())

    @unittest.skipUnless(os.name=='nt','Real Windows case-insensitive restore volume')
    def test_windows_refuses_every_case_and_directory_alias_before_account_replacement(self):
        probe=self.root/'CaseProbe'; probe.write_bytes(b'original')
        self.assertTrue((self.root/'caseprobe').exists(),'This test must run on a real case-insensitive filesystem')
        additions={}
        for index in range(128):
            prefix=f'user_files/account_{index:03}/'
            additions.update({prefix+'Main.py':b'upper',prefix+'main.py':b'lower',prefix+'Unit/a.py':b'a',prefix+'unit/b.py':b'b'})
        path=self.fixture(additions)
        backup.validate_archive(path)  # The archive itself preserves all names.
        target=self.refused(path)
        report=json.loads((target/'backups/.restore-path-conflicts.json').read_text())
        self.assertGreaterEqual(len(report['issues']),256)
        self.assertTrue(any('account_127' in row['path'] for row in report['issues']))

    @unittest.skipUnless(os.name=='nt','Native Windows filename restrictions')
    def test_windows_refuses_reserved_characters_and_lengths_without_sanitizing_names(self):
        names=['CON.py','LPT1.txt','part:name.py','literal\\name.py','trailing.','space ','x'*260+'.py']
        path=self.fixture({'user_files/student/'+name:b'kept' for name in names})
        target=self.refused(path)
        issues=json.loads((target/'backups/.restore-path-conflicts.json').read_text())['issues']
        self.assertGreaterEqual(len(issues),len(names))

    def test_actual_filesystem_rules_do_not_use_unicode_casefold_as_an_extraction_rule(self):
        first=self.root/'Straße'; second=self.root/'STRASSE'; first.mkdir()
        try: second.mkdir(); distinct=True
        except FileExistsError: distinct=False
        path=self.fixture({'user_files/student/Straße/a.py':b'a','user_files/student/STRASSE/b.py':b'b'})
        if distinct:
            target=self.restore(path)
            self.assertEqual((target/'user_files/student/Straße/a.py').read_bytes(),b'a')
            self.assertEqual((target/'user_files/student/STRASSE/b.py').read_bytes(),b'b')
        else: self.refused(path)

    def test_exact_source_overlaps_are_all_reported_before_standby(self):
        parent=self.base/'assignments/.lab-reports'; external=self.root/'external'
        parent.mkdir(parents=True); external.mkdir()
        for index in range(150):
            (parent/f'{index:03}.json').write_bytes(b'first source')
            (external/f'{index:03}.json').write_bytes(b'second source')
        sources={**self.sources,'assignments/.lab-reports':str(external)}
        eagle=SimpleNamespace(BASE_DIR=self.base,app=Flask(__name__),_require_admin=lambda request:request.headers.get('X-Admin-Token')=='fixture')
        manager=register(eagle.app,eagle); self.addCleanup(manager.close)
        manager.active=True; manager.phase='preparing'
        with patch.object(manager,'inventory',return_value=sources),patch('server_backups.resume_exams'),patch('server_backups.subprocess.Popen') as process:
            manager._prepare('forced',0)
        process.assert_not_called(); self.assertFalse(manager.active)
        client=eagle.app.test_client(); endpoint='/api/admin/backups/path-issues?name=last'
        self.assertEqual(client.get(endpoint).status_code,401)
        headers={'X-Admin-Token':'fixture'}
        first=client.get(endpoint,headers=headers); self.assertIn('no-store',first.headers['Cache-Control'])
        self.assertEqual(len(first.json['issues']),100)
        last=client.get(endpoint+'&offset=100',headers=headers).json
        self.assertGreaterEqual(last['total'],151)
        self.assertTrue(any('149.json' in row['path'] for row in last['issues']))
        manager._failure(ValueError('A later non-path failure'), 'preparing')
        self.assertEqual(manager.catalog['last_path_issue_count'], 0)
        self.assertNotIn('last_path_report_sha256', manager.catalog)
        same={**self.sources,'assignments/.lab-reports':str(parent)}
        inventory=backup.source_inventory(same)
        self.assertEqual(len([name for name in inventory['files'] if '.lab-reports/' in name]),150)

    def test_legacy_versions_one_and_two_still_restore_native_stores_without_temporary_name_loss(self):
        self.write('user_files/student/work.py',b'original student work')
        db=self.base/'wiki_data/catalog.db'; db.parent.mkdir()
        with closing(sqlite3.connect(db)) as connection:
            connection.execute('CREATE TABLE work (value TEXT)'); connection.execute("INSERT INTO work VALUES ('kept')"); connection.commit()
        self.write('wiki_data/catalog.db.snapshot',b'ordinary file with formerly reserved temporary name')
        path,_=self.archive()
        for version in (1,2):
            archive=self.root/f'legacy-{version}.zip'
            with zipfile.ZipFile(archive,'w') as output:
                for name,data in legacy_files(path,version).items(): output.writestr(name,data)
            target=self.restore(archive)
            self.assertEqual((target/'wiki_data/catalog.db.snapshot').read_bytes(),self.expected['wiki_data/catalog.db.snapshot'])
            self.assertEqual((target/'user_files/student/work.py').read_bytes(),self.expected['user_files/student/work.py'])
            with closing(sqlite3.connect(target/'wiki_data/catalog.db')) as connection:
                self.assertEqual(connection.execute('SELECT value FROM work').fetchone(),('kept',))

    def test_malformed_indexes_duplicates_links_and_corruption_cannot_touch_live_data(self):
        path=self.fixture({'user_files/student/work.py':b'original'})
        with zipfile.ZipFile(path) as archive:
            original=json.loads(archive.read('manifest.json'))
            members={name:archive.read(name) for name in archive.namelist() if name!='manifest.json'}
        for mode in ('escape','prefix','payload-alias','payload-escape','checksum','directory-duplicate'):
            manifest=copy.deepcopy(original); contents=dict(members)
            if mode=='escape': manifest['files']['../users.json']=manifest['files'].pop('users.json')
            elif mode=='prefix': manifest['files']['user_files/student/work.py/child']=manifest['files'].pop('users.json')
            elif mode=='payload-alias': manifest['files']['users.json']['object']=manifest['files']['config.txt']['object']
            elif mode=='payload-escape': manifest['files']['users.json']['object']='../../users.json'
            elif mode=='checksum': contents[manifest['files']['users.json']['object']]=b'changed'
            else: manifest['directories'].append(manifest['directories'][0])
            self.refused(self.pack(manifest,contents))
        for mode in ('duplicate-zip','active-link','duplicate-json'):
            malformed=self.root/(mode+'.zip')
            with zipfile.ZipFile(malformed,'w') as output:
                selected=original['files']['users.json']['object']
                for name,data in members.items():
                    if mode=='active-link' and name==selected:
                        info=zipfile.ZipInfo(name); info.external_attr=0o120777<<16; output.writestr(info,data)
                    else: output.writestr(name,data)
                raw=json.dumps(original)
                if mode=='duplicate-json': raw=raw.replace('"files":','"files": {}, "files":',1)
                output.writestr('manifest.json',raw)
                if mode=='duplicate-zip': output.writestr(selected,b'extra')
            self.refused(malformed)

    def test_disk_and_publish_failures_keep_verified_archive_and_source_data(self):
        self.write('user_files/student/kept.py',b'original')
        good,_=self.archive(); checksum=backup.digest(good)
        with patch('backup_archive.shutil.disk_usage',return_value=SimpleNamespace(free=0)):
            with self.assertRaises(ValueError): self.archive()
        replace=os.replace
        def failed(source,destination):
            if Path(source).suffix=='.partial': raise PermissionError(13,'synthetic publication refusal',str(destination))
            return replace(source,destination)
        with patch('backup_archive.os.replace',side_effect=failed):
            with self.assertRaises(PermissionError): self.archive()
        self.assertEqual(backup.digest(good),checksum)
        self.assertEqual((self.base/'user_files/student/kept.py').read_bytes(),b'original')
        self.assertFalse(list((self.base/'backups').glob('*.partial')))


if __name__=='__main__': unittest.main()
