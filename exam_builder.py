"""Dedicated exam authoring, private reusable questions and attempt selection."""
from __future__ import annotations

import copy
import hashlib
import json
import re
import secrets
import exam_system
import exam_archive
import exam_csv
from datetime import date

from flask import jsonify, request

DISPLAY = {'text_box', 'image', 'video', 'diagram'}
MAX_QUESTIONS = 200
MAX_VERSIONS = 12
_archived = {}


def authoring_settings(data):
    name, topics = data.get('name', ''), data.get('examTopics', '')
    if not isinstance(name, str) or not name.strip() or len(name) > 180:
        raise ValueError('Enter an exam name before creating questions')
    if not isinstance(topics, str) or not topics.strip() or len(topics) > 4000:
        raise ValueError('Enter exam topics (up to 4,000 characters) before creating questions')
    points = data.get('examDefaultPoints', 1)
    if type(points) is not int or not 1 <= points <= 10000:
        raise ValueError('Default points must be a whole number from 1 to 10,000')
    materials = data.get('examStudyMaterials', [])
    if not isinstance(materials, list) or len(materials) > 500 or any(not isinstance(item, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', item) for item in materials):
        raise ValueError('Select at most 500 wiki study pages or folders')


def validate(data, eagle):
    """Validate the complete authored pool, including every private variant."""
    authoring_settings(data)
    exam_system.validate_settings(data)
    if not isinstance(data.get('quiz'), dict):
        raise ValueError('An exam needs a question pool')
    questions = data['quiz'].get('questions', [])
    if not isinstance(questions, list) or not 1 <= len(questions) <= MAX_QUESTIONS:
        raise ValueError('An exam needs 1–200 pool items')
    seen = set()
    response_count = 0
    for question in questions:
        if not isinstance(question, dict):
            raise ValueError('Invalid question')
        identity = question.get('id')
        if not isinstance(identity, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', identity) or identity in seen:
            raise ValueError('Question IDs must be unique')
        seen.add(identity)
        if type(question.get('required', False)) is not bool:
            raise ValueError('Mandatory questions must be enabled or disabled')
        variants = question.get('versions', [])
        if not isinstance(variants, list) or len(variants) > MAX_VERSIONS - 1:
            raise ValueError('Use at most 12 versions per question')
        if question.get('type') in DISPLAY and variants:
            raise ValueError('Instruction items cannot have versions')
        for version in [question, *variants]:
            if not isinstance(version, dict) or (version is not question and ('versions' in version or version.get('type') != question.get('type'))):
                raise ValueError('Versions must use the same response format')
            error = eagle._lab_report_quiz_error({'questions': [version]})
            if error:
                raise ValueError(error)
            if version.get('type') not in DISPLAY:
                if not isinstance(version.get('question'), str) or not version['question'].strip() or len(version['question']) > 20000:
                    raise ValueError('Every question needs instructions of at most 20,000 characters')
                if type(version.get('points')) is not int or not 1 <= version['points'] <= 10000:
                    raise ValueError('Points must be whole numbers from 1 to 10,000')
            if not isinstance(version.get('codeSnippet', ''), str) or len(version.get('codeSnippet', '')) > 20000:
                raise ValueError('Reference code must fit within 20,000 characters')
            if version.get('codeLanguage', 'python') not in {'python', 'javascript'} or type(version.get('shellEnabled', False)) is not bool:
                raise ValueError('Choose Python or JavaScript and a valid Shell setting')
            if version.get('shellEnabled') and (version.get('type') not in {'written', 'multiple_choice', 'fill_blank'} or not version.get('codeSnippet', '').strip()):
                raise ValueError('Shell requires reference code on a response question')
        response_count += question.get('type') not in DISPLAY
    if type(data.get('examAttemptLimit', 1)) is not int or not 1 <= data.get('examAttemptLimit', 1) <= 100:
        raise ValueError('Class attempts must be a whole number from 1 to 100')
    count = data.get('examQuestionCount', 0)
    if type(count) is not int or not 0 <= count <= response_count:
        raise ValueError('Questions per attempt must fit within the response pool (0 means all)')
    if not response_count or sum(q.get('required', False) and q.get('type') not in DISPLAY for q in questions) > (count or response_count):
        raise ValueError('The question count must include every starred question')
    for section in data.get('examSections', []):
        group=[q for q in questions if q.get('sectionId')==section['id'] and q.get('type') not in DISPLAY]
        draw=section.get('draw',0) or len(group)
        if draw>len(group) or sum(q.get('required',False) for q in group)>draw:raise ValueError('Section draws must fit their pools and mandatory questions')
    if data.get('examSections') and count:
        drawn=sum(section.get('draw') or sum(q.get('sectionId')==section['id'] and q.get('type') not in DISPLAY for q in questions) for section in data['examSections'])
        remaining=[q for q in questions if not q.get('sectionId') and q.get('type') not in DISPLAY]
        if not sum(q.get('required',False) for q in remaining)<=count-drawn<=len(remaining):
            raise ValueError('The total draw must fit section quotas, unassigned questions and mandatory questions')
    minutes = data.get('examTimeLimitMinutes', 0)
    if type(data.get('examPauseOnViolation', True)) is not bool:
        raise ValueError('Pause on security violations must be enabled or disabled')
    if type(minutes) is not int or not 0 <= minutes <= 480:
        raise ValueError('Time limit must be 0–480 whole minutes (0 means untimed)')
    try:
        exam_date = data.get('examDate', '')
        if not isinstance(exam_date, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', exam_date):
            raise ValueError()
        date.fromisoformat(exam_date)
    except (ValueError, TypeError):
        raise ValueError('Choose an Exam Date') from None
    if len(json.dumps(questions).encode('utf-8')) > 2 * 1024 * 1024:
        raise ValueError('The exam pool must fit within 2 MB')


def select_quiz(assignment, previous=None):
    """Draw a balanced blueprint, keeping shared section context together."""
    rng = secrets.SystemRandom()
    pool = assignment['quiz']['questions']
    sections = assignment.get('examSections', [])
    history = previous or []
    avoid = exam_system.settings(assignment)['avoidRepeats']
    used_ids = {q['id'] for a in history for q in a['quiz']['questions']} if avoid else set()
    used_variants = {exam_system.variant(q) for a in history for q in a['quiz']['questions']} if avoid else set()
    def choose(responses, count):
        count = len(responses) if count is None else count
        required = [q for q in responses if q.get('required')]
        if count > len(responses) or count < len(required):
            raise ValueError('Each section draw must fit its pool and include its mandatory questions')
        others = [q for q in responses if not q.get('required')]
        fresh = [q for q in others if q['id'] not in used_ids]
        need = count-len(required)
        selected = rng.sample(fresh, min(need,len(fresh))) if avoid else []
        selected += rng.sample([q for q in others if q not in selected], need-len(selected))
        return {q['id'] for q in [*required,*selected]}
    groups = [(section['id'], section, [q for q in pool if q.get('sectionId') == section['id']]) for section in sections]
    if sections:
        drawn = sum(section.get('draw') or sum(q.get('type') not in DISPLAY for q in items) for _,section,items in groups)
        unassigned = [q for q in pool if not q.get('sectionId')]
        remaining = assignment.get('examQuestionCount',0)-drawn if assignment.get('examQuestionCount') else 0
        if remaining < 0:raise ValueError('The total question count is smaller than the section draws')
        groups.append(('',{},unassigned))
    else:
        groups = [('',{},pool)]
        remaining = assignment.get('examQuestionCount',0)
    questions = []
    selected_sections = []
    for section_id, section, items in groups:
        candidates = [q for q in items if q.get('type') not in DISPLAY]
        chosen = choose(candidates, (section.get('draw') or None) if section_id else (remaining if assignment.get('examQuestionCount') else None)) if candidates else set()
        if section_id and chosen:
            questions.append({'id':'section-'+section_id,'type':'text_box','question':section['title'],'points':0,'sectionId':section_id})
            selected_sections.append({'id':section_id,'title':section['title'],'shuffle':section.get('shuffle',True)})
        for authored in items:
            if authored.get('type') not in DISPLAY and authored['id'] not in chosen:continue
            versions = [authored,*authored.get('versions',[])]
            fresh = [q for q in versions if exam_system.variant(q) not in used_variants]
            question = copy.deepcopy(rng.choice(fresh or versions))
            question['id'] = authored['id']
            for key in ('sectionId','topic','difficulty'):
                if key in authored:question[key]=authored[key]
            for key in ('versions','required','archiveId','archiveClasses','archiveTags'):question.pop(key,None)
            questions.append(question)
    return {'questions':questions,'totalPoints':sum(q.get('points',0) for q in questions), **({'sections':selected_sections} if sections else {})}


def support(eagle, assignment, email):
    cls = eagle._find_class_by_id(assignment.get('targetClassId')) or {}
    return eagle.assignment_workflow.accommodation((cls.get('accommodations') or {}).get(email.lower()))


def timing(eagle, assignment, email):
    attempts = (assignment.get('examStudents') or {}).get(email.lower(), {}).get('attempts') or []
    if attempts and attempts[-1].get('status') in {'active', 'paused'} and 'timeLimitSeconds' in attempts[-1]:
        return {key: attempts[-1][key] for key in ('timeLimitSeconds', 'timeMultiplier', 'readAloud')}
    settings = support(eagle, assignment, email)
    minutes = assignment.get('examTimeLimitMinutes', 0)
    return {'timeLimitSeconds': round(minutes * 60 * settings['examTimeMultiplier']),
            'timeMultiplier': settings['examTimeMultiplier'], 'readAloud': settings['examReadAloud']}


def percent(attempt, assignment=None):
    total = attempt.get('effectiveTotalPoints', attempt.get('totalPoints'))
    if total is None:
        total = attempt.get('quiz', {}).get('totalPoints', 0)
    value = 100 * attempt.get('score', 0) / total if total else 0.0
    if assignment and assignment.get('examCurve'):
        from exam_curves import apply_percent
        return apply_percent(value, assignment)
    return round(value, 1)


def letter(value):
    return 'A' if value >= 90 else 'B' if value >= 80 else 'C' if value >= 70 else 'D' if value >= 60 else 'F'


def media_access(eagle, assignment, path, source_class):
    owner = str(assignment.get('createdByEmail') or '').lower()
    return bool(assignment.get('assignmentType') == 'exam' and path and
                path.parent.name == hashlib.sha256(owner.encode()).hexdigest() and
                eagle._class_dashboard_access(owner, source_class) and
                eagle._class_dashboard_access(owner, assignment.get('targetClassId')))


def archive_path(eagle, owner):
    return eagle.ASSIGNMENTS_DIR / '.question-archive' / (hashlib.sha256(owner.lower().encode()).hexdigest() + '.json')


def archive(eagle, assignment):
    with exam_archive.lock:
        return _archive_locked(eagle,assignment)


def _archive_locked(eagle, assignment):
    owner = assignment.get('createdByEmail')
    if assignment.get('assignmentType') != 'exam' or not owner:
        return
    path = archive_path(eagle, owner)
    class_id=assignment.get('targetClassId') or assignment.get('classId') or ''
    cls=eagle._find_class_by_id(class_id) or {}
    class_info={'id':class_id,'name':str(cls.get('name') or assignment.get('targetClassName') or 'Unknown class')[:180]} if class_id else None
    fingerprint = hashlib.sha256(json.dumps([assignment['quiz']['questions'],class_info], sort_keys=True).encode()).hexdigest()
    cache_key = (str(path.resolve()), fingerprint)
    if cache_key in _archived and path.exists():
        return
    entries = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
    changed = False
    for q in assignment['quiz']['questions']:
        question = {k: copy.deepcopy(v) for k, v in q.items() if k not in {'id', 'required', 'archiveId', 'archiveClasses', 'archiveTags'}}
        key = hashlib.sha256(json.dumps(question, sort_keys=True).encode()).hexdigest()
        if key not in entries:
            entries[key] = question
            changed = True
        if class_info:
            classes=entries[key].setdefault('archiveClasses',[])
            prior=next((c for c in classes if c['id']==class_id),None)
            if prior!=class_info:
                if prior:classes.remove(prior)
                classes.append(class_info)
                changed=True
    if changed:
        if len(entries) > 3000 or len(json.dumps(entries).encode('utf-8')) > 32 * 1024 * 1024:
            raise ValueError('Your question archive is full (3,000 entries / 32 MB). Existing questions are retained.')
        path.parent.mkdir(parents=True, exist_ok=True)
        eagle._write_json_file_atomic(path, entries)
    if len(_archived) >= 128:
        _archived.pop(next(iter(_archived)))
    _archived[cache_key] = True


def linked_exams(eagle, assignment):
    batch = assignment.get('examBatchId')
    if not batch:
        return [assignment]
    owner = assignment.get('createdByEmail', '').lower()
    return [a for a in eagle._list_assignments() if a.get('assignmentType') == 'exam'
            and a.get('examBatchId') == batch and a.get('createdByEmail', '').lower() == owner
            and str((eagle._find_class_by_id(a.get('targetClassId')) or {}).get('teacher_email', '')).lower() == owner]


def register(app, eagle):
    exam_csv.register(app,eagle)
    @app.post('/api/exams/save')
    def save_classes():
        """Publish shared authoring to linked class exams; retain private attempts."""
        actor=eagle._assignment_actor(request)
        if not actor or actor.get('role')!='teacher' or actor.get('is_coteacher'):
            return jsonify(ok=False,error='Class owner required'),403
        data=request.get_json(silent=True)
        if not isinstance(data,dict):return jsonify(ok=False,error='Exam settings required'),400
        class_ids=data.get('classIds')
        batch_id=data.get('batchId','')
        if not isinstance(class_ids,list) or not 1<=len(class_ids)<=50 or any(not isinstance(c,str) or not c or len(c)>100 for c in class_ids) or len(set(class_ids))!=len(class_ids):
            return jsonify(ok=False,error='Select 1–50 distinct classes'),400
        if not isinstance(batch_id,str) or not re.fullmatch('[a-f0-9]{32}',batch_id):return jsonify(ok=False,error='A valid draft batch ID is required'),400
        try:
            validate(data,eagle)
            if not isinstance(data.get('task',''),str) or len(data.get('task',''))>20000:raise ValueError('Student instructions must fit within 20,000 characters')
        except (ValueError,TypeError) as exc:return jsonify(ok=False,error=str(exc)),400
        with eagle._assignment_lock:
            for class_id in class_ids:
                cls=eagle._find_class_by_id(class_id)
                if not cls or str(cls.get('teacher_email','')).lower()!=actor['email'].lower():return jsonify(ok=False,error='You must own every selected class'),403
            anchor=None
            if data.get('assignmentId'):
                anchor=eagle._load_assignment(data['assignmentId'])
                if not anchor or not eagle._assignment_access(actor,anchor):return jsonify(ok=False,error='Exam not found or unavailable'),404
                if anchor.get('assignmentType') not in {'exam','lab_report'} or not anchor.get('examMode'):return jsonify(ok=False,error='Select an exam'),400
                if anchor.get('targetClassId') not in class_ids:return jsonify(ok=False,error='Keep this exam’s current class selected.'),409
                batch_id=anchor.get('examBatchId') or batch_id
            linked=linked_exams(eagle,anchor) if anchor else []
            revisions=data.get('linkedRevisions',{})
            if not isinstance(revisions,dict):return jsonify(ok=False,error='Invalid linked exam revisions'),400
            for member in linked:
                expected=data.get('expectedRevision') if member['id']==(anchor or {}).get('id') else revisions.get(member['id'])
                if (expected is not None and (type(expected) is not int or expected!=member.get('examRevision',0))) or (member['id']!=anchor['id'] and expected is None):
                    return jsonify(ok=False,error='A linked class exam changed. Reopen the builder before saving.'),409
            existing={a['targetClassId']:a for a in eagle._list_assignments() if a.get('examBatchId')==batch_id and a.get('createdByEmail','').lower()==actor['email'].lower()}
            prepared=[]
            for class_id in class_ids:
                prior=anchor if anchor and class_id==anchor['targetClassId'] else existing.get(class_id)
                payload={**data,'classId':class_id,'assignmentType':'exam','examMode':True}
                if prior:
                    payload['assignmentId']=prior['id']
                    if prior is not anchor:payload['expectedRevision']=prior.get('examRevision',0)
                    result=eagle._update_assignment_locked(payload,prepare_only=True)
                else:
                    payload.pop('assignmentId',None)
                    result=eagle._create_assignment_locked(payload,prepare_only=True)
                if not isinstance(result,dict):return result
                result['examBatchId']=batch_id
                prepared.append(result)
            for member in linked:
                if member['targetClassId'] not in class_ids:
                    detached=copy.deepcopy(member)
                    detached.pop('examBatchId',None)
                    detached['examRevision']=detached.get('examRevision',0)+1
                    prepared.append(detached)
            saved=[]
            for assignment in prepared:
                if not eagle._save_assignment(assignment):
                    return jsonify(ok=False,error='Could not save every class exam. Your draft is retained; retrying safely reuses any copies already saved.',saved=saved,revisions={a['id']:a.get('examRevision',0) for a in prepared if a['id'] in {item['id'] for item in saved}}),503
                if assignment['targetClassId'] in class_ids:saved.append({'id':assignment['id'],'classId':assignment['targetClassId']})
            return jsonify(ok=True,assignments=saved,revisions={a['id']:a.get('examRevision',0) for a in prepared})

    @app.route('/api/exams/questions', methods=['GET','POST','DELETE','PATCH'])
    def questions():
        actor = eagle._assignment_actor(request)
        if not actor or actor.get('role') != 'teacher' or (eagle._find_user(actor['email']) or {}).get('role') != 'teacher':
            return jsonify(ok=False, error='Teacher access required'), 403
        path=archive_path(eagle,actor['email'])
        if request.method=='GET':return exam_archive.query(path)
        if request.method in {'DELETE','PATCH'}:return exam_archive.mutate(eagle,path)
        query = str(request.args.get('q', ''))[:200].casefold()
        with eagle._assignment_lock:
            if request.method == 'POST':
                data = request.get_json(silent=True)
                if not isinstance(data, dict) or not eagle._class_dashboard_access(actor['email'], data.get('classId')):
                    return jsonify(ok=False, error='Class access required'), 403
                try:
                    draft = {**data, 'targetClassId':data['classId'], 'assignmentType': 'exam', 'createdByEmail': actor['email'], 'examDate': '2000-01-01', 'examQuestionCount': 0, 'examTimeLimitMinutes': 0}
                    validate(draft, eagle)
                    archive(eagle, draft)
                except (ValueError, TypeError) as exc:
                    return jsonify(ok=False, error=str(exc)), 400
                except OSError:
                    return jsonify(ok=False, error='Could not save the question archive'), 503
            path = archive_path(eagle, actor['email'])
            entries = json.loads(path.read_text(encoding='utf-8')) if path.exists() else {}
            selected=str(request.args.get('classId',''))[:100]
            classes={c['id']:c for entry in entries.values() for c in entry.get('archiveClasses',[])}
            matches = [{'archiveId': key, **value} for key, value in reversed(list(entries.items())) if query in json.dumps(value).casefold() and
                       (not selected or selected=='unclassified' and not value.get('archiveClasses') or selected in [c['id'] for c in value.get('archiveClasses',[])])]
            response = jsonify(ok=True, questions=matches[:100], total=len(matches),classes=sorted(classes.values(),key=lambda c:c['name'].casefold()))
            response.headers['Cache-Control'] = 'private, no-store'
            return response
