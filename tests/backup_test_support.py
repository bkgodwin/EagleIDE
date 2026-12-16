"""Read logical test fixtures independently of their ZIP payload layout."""
import json
import zipfile


def logical_files(path):
    with zipfile.ZipFile(path) as archive:
        manifest = json.loads(archive.read('manifest.json'))
        files = {name:archive.read(record['object'] if manifest['version']==3 else name)
                 for name,record in manifest['files'].items()}
    return manifest,files


def legacy_files(path, version=2):
    manifest,files = logical_files(path)
    manifest['version'] = version
    manifest.pop('path_semantics',None); manifest.pop('path_issue_count',None)
    for record in manifest['files'].values(): record.pop('object',None)
    if version==1:
        from backup_archive import LINK_REPORT_PATH
        manifest.pop('workspace_link_report',None)
        manifest['files'].pop(LINK_REPORT_PATH,None); files.pop(LINK_REPORT_PATH,None)
    files['manifest.json'] = json.dumps(manifest,ensure_ascii=True).encode()
    return files
