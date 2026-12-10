"""Bounded teacher-owned exam/media packages, without paths or student records."""
import base64
import copy
import hashlib
import json
import os
import re
import threading
import uuid
from pathlib import Path

MAX_MEDIA = 64 * 1024 * 1024
MAX_JSON = 96 * 1024 * 1024
slots = threading.BoundedSemaphore(2)
lock = threading.RLock()
FIELDS = ('name','task','examTopics','examDate','examDefaultPoints','examQuestionCount','examTimeLimitMinutes','examPauseOnViolation','examSettings','examSections','quiz')


def references(exam):
    found = set()
    def visit(value):
        if isinstance(value, dict):
            if value.get('type') in {'image','video'} and re.fullmatch('[a-f0-9]{32}',str(value.get('mediaId',''))):
                found.add((value['type'],value['mediaId']))
            for child in value.values():visit(child)
        elif isinstance(value,list):
            for child in value:visit(child)
        elif isinstance(value,str):
            found.update(('image',m) for m in re.findall(r'lab-image:([a-f0-9]{32})',value))
    visit(exam)
    return found


def roots(eagle, owner):
    digest=hashlib.sha256(owner.lower().encode()).hexdigest()
    return {'image':Path(eagle.app.extensions['lab_report_media_base'])/digest,
            'video':Path(eagle.app.extensions['lab_report_response_images'].base)/'videos'/digest}


def export(eagle, assignment):
    exam={key:copy.deepcopy(assignment[key]) for key in FIELDS if key in assignment}
    directories=roots(eagle,assignment['createdByEmail'])
    media=[];size=0
    for kind,identity in sorted(references(exam)):
        path=directories[kind]/(identity+('.jpg' if kind=='image' else '.video'))
        if path.is_symlink() or not path.is_file() or path.parent.is_symlink():
            raise ValueError('A referenced illustration/video is unavailable for export')
        metadata=json.loads(path.with_suffix('.json').read_text(encoding='utf-8'))
        if not eagle._class_dashboard_access(assignment['createdByEmail'],metadata.get('class_id')):
            raise PermissionError('Current access to the original media class is required')
        size+=path.stat().st_size
        if size>MAX_MEDIA:raise ValueError('Portable exam media must fit within 64 MB')
        payload=path.read_bytes()
        media.append({'id':identity,'kind':kind,'mime':'image/jpeg' if kind=='image' else metadata['mime'],'sha256':hashlib.sha256(payload).hexdigest(),'data':base64.b64encode(payload).decode('ascii')})
    return {'format':'EagleIDEExam','version':1,'exam':exam,'media':media}


def import_draft(eagle, package, owner, class_id):
    import exam_builder
    from lab_report_uploads import clean_response_image
    if not isinstance(package,dict) or package.get('format')!='EagleIDEExam' or package.get('version')!=1 or not isinstance(package.get('exam'),dict):
        raise ValueError('Choose an EagleIDE exam package, version 1')
    draft={key:copy.deepcopy(package['exam'][key]) for key in FIELDS if key in package['exam']}
    draft.update(assignmentType='exam',examMode=True,classId=class_id,targetClassId=class_id)
    exam_builder.validate(draft,eagle)
    media=package.get('media',[])
    if not isinstance(media,list) or len(media)>120:raise ValueError('A package may contain at most 120 media files')
    expected=references(draft);prepared=[];seen=set();size=0
    for item in media:
        if not isinstance(item,dict) or item.get('kind') not in {'image','video'} or not isinstance(item.get('id'),str) or not re.fullmatch('[a-f0-9]{32}',item['id']):
            raise ValueError('Invalid package media identity')
        key=(item['kind'],item['id'])
        if key in seen or key not in expected:raise ValueError('Package media must be unique and referenced by the exam')
        seen.add(key)
        encoded=item.get('data')
        if not isinstance(encoded,str) or len(encoded)>70*1024*1024:raise ValueError('Media encoding is oversized')
        try:payload=base64.b64decode(encoded,validate=True)
        except (ValueError,TypeError):raise ValueError('Media encoding is invalid') from None
        size+=len(payload)
        if size>MAX_MEDIA or hashlib.sha256(payload).hexdigest()!=item.get('sha256'):raise ValueError('Media size or checksum is invalid')
        if item['kind']=='image':
            payload=clean_response_image(payload)
            mime='image/jpeg'
        else:
            mp4=len(payload)>=16 and payload[4:8]==b'ftyp' and payload[8:12] in {b'isom',b'iso2',b'mp41',b'mp42',b'avc1',b'M4V ',b'qt  '}
            webm=payload.startswith(b'\x1a\x45\xdf\xa3') and b'webm' in payload[:4096]
            mime=item.get('mime')
            if len(payload)>50*1024*1024 or not ((mp4 and mime=='video/mp4') or (webm and mime=='video/webm')):raise ValueError('Invalid MP4/WebM video')
        prepared.append((key,uuid.uuid4().hex,payload,mime))
    if seen!=expected:raise ValueError('The package is missing referenced media')
    directories=roots(eagle,owner)
    written=[]
    with lock:
        if not eagle._class_dashboard_access(owner,class_id):raise PermissionError('Class access changed during import')
        for kind in ('image','video'):
            directory=directories[kind]
            if directory.is_symlink():raise ValueError('Invalid media directory')
            files=list(directory.glob('*.jpg' if kind=='image' else '*.video'))
            added=[p for p in prepared if p[0][0]==kind]
            limit,count=(50*1024*1024,100) if kind=='image' else (250*1024*1024,20)
            if len(files)+len(added)>count or sum(p.stat().st_size for p in files)+sum(len(p[2]) for p in added)>limit:raise ValueError('Imported media exceeds the author storage quota')
        try:
            mapping={}
            for (kind,old),identity,payload,mime in prepared:
                directory=directories[kind];directory.mkdir(parents=True,exist_ok=True)
                path=directory/(identity+('.jpg' if kind=='image' else '.video'))
                path.write_bytes(payload);written.append(path)
                metadata=path.with_suffix('.json');metadata.write_text(json.dumps({'class_id':class_id,'mime':mime}),encoding='utf-8');written.append(metadata)
                os.chmod(directory,0o700);os.chmod(path,0o600);os.chmod(metadata,0o600)
                mapping[old]=identity
            def rewrite(value):
                if isinstance(value,dict):return {k:(mapping.get(v,v) if k=='mediaId' and isinstance(v,str) else rewrite(v)) for k,v in value.items()}
                if isinstance(value,list):return [rewrite(v) for v in value]
                if isinstance(value,str):return re.sub(r'lab-image:([a-f0-9]{32})',lambda m:'lab-image:'+mapping.get(m[1],m[1]),value)
                return value
            return rewrite(draft)
        except Exception:
            for path in written:path.unlink(missing_ok=True)
            raise
