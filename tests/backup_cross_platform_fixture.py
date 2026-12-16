"""Produce synthetic Linux archives for real Windows and Linux restore tests."""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import backup_archive as backup
from backup_paths import PathConflictError
from tests import test_backup_workspace_links as fixtures
from tests.backup_test_support import legacy_files


def hashes(path):
    manifest=backup.validate_archive(path)
    return {name:record['sha256'] for name,record in manifest['files'].items()
            if name!='wiki_data/wiki.db'}


def export(output):
    if sys.platform!='linux': raise RuntimeError('Cross-platform fixtures must be written by real Linux source code')
    output.mkdir(parents=True,exist_ok=True)
    case=fixtures.WorkspaceLinkBackupTests()
    case.setUp()
    try:
        case.populate()
        compatible,_=case.backup()
        shutil.copyfile(compatible,output/'compatible-v3.zip')
        expected={'compatible':hashes(compatible)}
        for version in (1,2):
            with zipfile.ZipFile(output/f'compatible-v{version}.zip','w',compression=zipfile.ZIP_DEFLATED) as archive:
                for name,data in legacy_files(compatible,version).items(): archive.writestr(name,data)
        for index in range(128):
            prefix=case.source/f'user_files/account_{index:03}_at_example_dot_invalid'
            for suffix in ('CaseFiles/Main.py','CaseFiles/main.py','Unit/a.py','unit/b.py'):
                path=prefix/suffix; path.parent.mkdir(parents=True,exist_ok=True)
                with path.open('xb') as target: target.write(f'case-sensitive work {index}: {suffix}'.encode())
            if (prefix/'Unit').stat().st_ino==(prefix/'unit').stat().st_ino:
                raise AssertionError('Linux fixture volume must preserve directory case')
        first=case.source/'user_files/account_000_at_example_dot_invalid'
        for name in ('Straße.py','STRASSE.py','café.py','cafe\u0301.py','CON.py','colon:name.txt','literal\\name.txt','raw-\udcff.txt'):
            with (first/name).open('xb') as target: target.write(('original '+repr(name)).encode())
        (first/'raw-\udcff-link').symlink_to('../../../../')
        sensitive,_=case.backup()
        shutil.copyfile(sensitive,output/'case-sensitive-v3.zip')
        expected['case-sensitive']=hashes(sensitive)
        (output/'expectations.json').write_text(json.dumps(expected,ensure_ascii=True),encoding='utf-8')
    finally:
        case.doCleanups()


def verify(directory, *, insensitive):
    expected=json.loads((directory/'expectations.json').read_text(encoding='utf-8'))
    with tempfile.TemporaryDirectory(prefix='eagle-cross-restore-') as temporary:
        root=Path(temporary)
        probe=root/'NativeCase'; probe.write_bytes(b'probe')
        aliases=(root/'nativecase').exists()
        if aliases!=insensitive: raise AssertionError('Fixture must run on the requested actual filesystem type')
        for version in (1,2,3):
            target=root/f'restored-{version}'; (target/'backups').mkdir(parents=True)
            shutil.copyfile(directory/f'compatible-v{version}.zip',target/'backups/restore.zip')
            backup.restore_if_requested(target)
            for name,checksum in expected['compatible'].items():
                if version==1 and name==backup.LINK_REPORT_PATH: continue
                if backup.digest(target.joinpath(*name.split('/')))!=checksum: raise AssertionError('Restored bytes changed: '+repr(name))
            users=json.loads((target/'users.json').read_text())['users']
            if len(users)!=128 or users[-1]['enabled'] or users[-1]['student_id']!='000127': raise AssertionError('Account state changed')
            with closing(sqlite3.connect(target/'wiki_data/wiki.db')) as database:
                rows=database.execute('SELECT account,content FROM retained_work ORDER BY account').fetchall()
                if rows!=[(user['email'],f'Wiki work {index}'.encode()) for index,user in enumerate(users)]: raise AssertionError('SQLite work changed')
                if database.execute('PRAGMA integrity_check').fetchone()!=('ok',): raise AssertionError('SQLite integrity failed')
            if version>1:
                report=backup.decode_link_report((target/backup.LINK_REPORT_PATH).read_bytes())
                if len(report['links'])!=384: raise AssertionError('Lost inert links')
                if any(target.joinpath(*row['path'].split('/')).exists() for row in report['links']): raise AssertionError('Recreated a workspace link')
        target=root/'case-sensitive'; (target/'backups').mkdir(parents=True)
        original=b'{"users":[{"email":"current@example.invalid","student_id":"00009"}]}'
        (target/'users.json').write_bytes(original)
        work=target/'user_files/current/work.py'; work.parent.mkdir(parents=True); work.write_bytes(b'current student work')
        archive=target/'backups/restore.zip'; shutil.copyfile(directory/'case-sensitive-v3.zip',archive)
        checksum=backup.digest(archive)
        if insensitive:
            try: backup.restore_if_requested(target)
            except PathConflictError: pass
            else: raise AssertionError('An incompatible restore was accepted')
            if (target/'users.json').read_bytes()!=original or work.read_bytes()!=b'current student work': raise AssertionError('Refused restore changed live data')
            if backup.digest(archive)!=checksum: raise AssertionError('Refused archive was changed')
            issues=json.loads((target/'backups/.restore-path-conflicts.json').read_text())['issues']
            if len(issues)<256 or not any('account_127' in row['path'] for row in issues): raise AssertionError('Incomplete path diagnostics')
        else:
            backup.restore_if_requested(target)
            for name,expected_hash in expected['case-sensitive'].items():
                if backup.digest(target.joinpath(*name.split('/')))!=expected_hash: raise AssertionError('Lost exact filename/data: '+repr(name))
            if len(backup.decode_link_report((target/backup.LINK_REPORT_PATH).read_bytes())['links'])!=385: raise AssertionError('Lost raw-byte link metadata')
    print('PASS: Linux-generated v1/v2/v3 archives preserve all 128 accounts and work; destination admission matches the native filesystem.')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export',type=Path)
    parser.add_argument('--verify',type=Path)
    parser.add_argument('--case-insensitive',action='store_true')
    args=parser.parse_args()
    if args.export: export(args.export)
    if args.verify: verify(args.verify,insensitive=args.case_insensitive)
