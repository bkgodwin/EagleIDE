"""Bounded, stat-invalidated agenda metadata; never cache source or answer keys."""
import copy
import json
import re
import threading
from pathlib import Path
from collections import OrderedDict

_lock=threading.RLock()
_entries=OrderedDict()
_classes=OrderedDict()
MAX_BYTES=16*1024*1024
MAX_ENTRIES=512


def _project(raw):
    item={k:v for k,v in raw.items() if k in {'id','name','targetClassId','assignmentType','active','releasedAt','dueAt','fileControl','gradingCompletedAt','studentExtensions','sameDayExtensions','submissionAccess','allowSubmissionAnyTime','dueLockOverride','examMode','examOpen','examPausedAt','examReviewPolicy','examDate','examStudyMaterials','examTimeLimitMinutes','examPauseOnViolation','examAttemptLimit','examSettings','examCurve'}}
    quiz=raw.get('quiz') or {}
    item['quiz']={'questions':[], 'totalPoints':quiz.get('totalPoints',sum(q.get('points',0) for q in quiz.get('questions',[])))}
    students={}
    for email,state in (raw.get('examStudents') or {}).items():
        attempts=[]
        for attempt in state.get('attempts',[]):
            a={k:v for k,v in attempt.items() if k in {'id','status','score','totalPoints','effectiveTotalPoints','gradingPending','gradingExcluded','scoresReleasedAt','testReleasedAt','testReviewHidden','solutionsReleased','startedAt','submittedAt','endedAt','timeLimitSeconds','timeMultiplier','readAloud'}}
            q=attempt.get('quiz') or {}
            a['quiz']={'totalPoints':a.get('totalPoints',q.get('totalPoints',sum(v.get('points',0) for v in q.get('questions',[]))))}
            attempts.append(a)
        students[email]={k:v for k,v in state.items() if k in {'access','retest','reopenFrom','makeupRequest','removedAt'}}
        students[email]['attempts']=attempts
    item['examStudents']=students
    return item


def assignments(eagle,class_id):
    root=eagle.ASSIGNMENTS_DIR.resolve()
    result=[]
    with _lock:
        present=set()
        for path in root.glob('*.json'):
            key=str(path);present.add(key)
            try:
                stat=path.stat();signature=(stat.st_mtime_ns,stat.st_size)
                known=_classes.get(key)
                if known and known[0]==signature and known[1]!=class_id:continue
                entry=_entries.get(key)
                if not entry or entry[0]!=signature:
                    raw=json.loads(path.read_text(encoding='utf-8'))
                    if not isinstance(raw,dict):continue
                    _classes[key]=(signature,raw.get('targetClassId'))
                    _classes.move_to_end(key)
                    while len(_classes)>20000:_classes.popitem(last=False)
                    if raw.get('targetClassId')!=class_id:
                        _entries.pop(key,None)
                        continue
                    projection=_project(raw)
                    # Reuse legacy normalization without source hydration or filesystem migration.
                    item=eagle._normalize_assignment_schema(projection)
                    item['quiz']=projection['quiz']
                    if not re.fullmatch('[a-f0-9]{32}',item.get('id','')):item['id']=eagle._legacy_assignment_id(raw,path)
                    size=len(json.dumps(item,ensure_ascii=False).encode('utf8'))
                    entry=(signature,item,size)
                    _entries[key]=entry
                    _entries.move_to_end(key)
                    while len(_entries)>MAX_ENTRIES or sum(e[2] for e in _entries.values())>MAX_BYTES:
                        _entries.popitem(last=False)
                if entry[1].get('targetClassId')==class_id:result.append(copy.deepcopy(entry[1]))
            except (OSError,ValueError,TypeError,AttributeError):
                _entries.pop(key,None)
                eagle.app.logger.warning('Agenda skipped an unavailable assignment metadata file')
                continue
        for cache in (_entries,_classes):
            for key in list(cache):
                if str(root)==str(Path(key).parent) and key not in present:del cache[key]
    return sorted(result,key=lambda a:(a.get('name','').casefold(),a['id']))
