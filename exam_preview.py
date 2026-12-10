"""Bounded, teacher-owned exam rehearsals, isolated from student records."""
from __future__ import annotations

import copy
import time
import uuid
import re
import json
from flask import jsonify, request
import exam_builder
import lab_exams


def resolve(eagle, identity, email=None):
    """Called under the assignment lock; HTTP and runner recheck live authority."""
    if email is None:
        actor = eagle._require_teacher(request)
        email = (actor or {}).get('email', '')
    item = eagle.app.extensions.get('exam_previews', {}).get(identity)
    user = eagle._find_user(email) if email else None
    if not item or item['owner'] != email.lower() or item['store'] != str(eagle.ASSIGNMENTS_DIR.resolve()) or time.time() > item['expiresAt']:
        return None
    if not user or user.get('role') != 'teacher' or not user.get('enabled', True) or not eagle._class_dashboard_access(email, item['assignment']['targetClassId']):
        return None
    return item['assignment']


def attempt(assignment):
    return assignment['_previewAttempt']


def active_for(eagle, email):
    for identity, item in eagle.app.extensions.get('exam_previews', {}).items():
        if item['owner'] == email.lower():
            assignment = resolve(eagle, identity, email)
            if assignment and check(assignment, eagle=eagle)['status'] in {'active', 'paused'}:
                return assignment
    return None


def check(assignment, client=None, *, eagle=None):
    a = attempt(assignment)
    if a.get('deadlineAt') and time.time() >= a['deadlineAt'] and a['status'] in {'active', 'paused'}:
        finish(assignment)
        a['timeExpired'] = True
    if lab_exams.pauses_enabled(assignment) and a['status'] == 'active' and time.time() - a['heartbeatAt'] > lab_exams.LEASE_SECONDS:
        lab_exams.pause(a, 'Connection heartbeat expired')
    if a['status'] != 'active' and eagle:
        for sid, info in list(eagle._socket_sid_info.items()):
            if info.get('email', '').lower() == assignment['createdByEmail'].lower():
                eagle._cancel_queued_execution(sid=sid)
                eagle._stop_active_execution(sid)
    if client is not None and client != a['clientId']:
        raise PermissionError('This preview belongs to another tab')
    return a


def finish(assignment):
    a = attempt(assignment)
    if a['status'] not in {'active', 'paused'}:
        return
    answers = {r['questionId']: r.get('answer') for r in a['responses']}
    a['score'] = sum(lab_exams.auto_score(q, answers.get(q['id'])) for q in a['quiz']['questions'] if q['type'] not in lab_exams.DISPLAY_TYPES)
    a['gradingPending'] = any(q['type'] in lab_exams.MANUAL_TYPES for q in a['quiz']['questions'])
    lab_exams.settle(a)
    a.update(status='submitted', submittedAt=time.time())


def register(app, eagle):
    previews = app.extensions.setdefault('exam_previews', {})

    @app.before_request
    def preview_guard():
        if not request.path.startswith('/api/') or not request.headers.get('X-Teacher-Token'):
            return
        teacher = eagle._require_teacher(request)
        if not teacher:
            return
        with eagle._assignment_lock:
            for identity, item in list(previews.items()):
                if item['owner'] != teacher['email'].lower():
                    continue
                assignment = resolve(eagle, identity, teacher['email'])
                if not assignment or check(assignment, eagle=eagle)['status'] not in {'active', 'paused'}:
                    continue
                if attempt(assignment).get('detached') and attempt(assignment)['status'] == 'paused':
                    continue
                path = request.path
                allowed = path.startswith('/api/exams/preview') or path in {'/api/auth/me', '/api/auth/logout', '/api/config', '/api/logout', '/api/autocomplete/catalog', '/api/lab-exams/preferences'}
                own = f'/api/lab-reports/{identity}/'
                if path.startswith(own+'responses/') or path in {'/api/lab-diagrams/python/check', '/api/lab-diagrams/python/parse'} or path.startswith(('/api/lab-reports/images/', '/api/lab-reports/videos/')):
                    allowed = attempt(assignment)['clientId'] == request.headers.get('X-Exam-Client', '') and attempt(assignment)['status'] == 'active' and (not path.startswith(('/api/lab-reports/images/', '/api/lab-reports/videos/')) or request.args.get('assignment_id') == identity)
                if not allowed:
                    return jsonify(ok=False, error='End the exam preview before using other resources.'), 423


    def discard(identity):
        item = previews.pop(identity)
        images = app.extensions['lab_report_response_images']
        directory = images.directory(item['assignment'], 'teacher:' + item['owner'])
        # Only files created by the bounded preview upload store. No recursive delete.
        with images.lock:
            if directory.is_dir() and not directory.is_symlink():
                for path in directory.iterdir():
                    if re.fullmatch(r'[a-f0-9]{32}\.(jpg|json)', path.name):
                        path.unlink()
                if not any(directory.iterdir()):
                    directory.rmdir()

    def actor():
        teacher = eagle._require_teacher(request)
        if not teacher or (eagle._find_user(teacher['email']) or {}).get('role') != 'teacher':
            raise PermissionError('Teacher access required')
        return teacher

    @app.get('/api/exams/preview/session')
    def recover():
        try:
            with eagle._assignment_lock:
                teacher = actor()
                client = request.headers.get('X-Exam-Client', '')
                if not re.fullmatch(r'[a-zA-Z0-9_-]{16,80}', client):
                    raise ValueError('Invalid preview tab identifier')
                assignment = active_for(eagle, teacher['email'])
                if not assignment:
                    return jsonify(ok=True, exam=None)
                a = attempt(assignment)
                if client != a['clientId']:
                    lab_exams.pause(a, 'Preview page reloaded or opened in another tab')
                    a['detached'] = True
                    a['events'] = a['events'][-200:]
                    check(assignment, eagle=eagle)
                return jsonify(ok=True, exam={**{k: a.get(k) for k in ('id', 'status', 'reason', 'deadlineAt', 'timeLimitSeconds')},
                                             'assignmentId': assignment['id'], 'name': assignment['name'], 'preview': True,
                                             'pauseOnViolation': lab_exams.pauses_enabled(assignment)})
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400

    @app.post('/api/exams/preview')
    def create():
        try:
            with eagle._assignment_lock:
                teacher = actor()
                data = request.get_json(silent=True)
                if not isinstance(data, dict):
                    raise ValueError('Provide exam settings')
                source = eagle._load_assignment(data.get('assignmentId', '')) if data.get('assignmentId') else data
                if not source or not eagle._class_dashboard_access(teacher['email'], source.get('targetClassId') or source.get('classId')):
                    raise PermissionError('Current class teacher access required')
                if data.get('assignmentId') and not lab_exams.enabled(source):
                    raise ValueError('Choose an exam')
                # Old exams can be rehearsed while their new topics field is being completed.
                draft = {**source, 'name': source.get('name', ''), 'examTopics': source.get('examTopics') or source.get('name', ''),
                         'examDate': source.get('examDate') or '2000-01-01'}
                exam_builder.validate(draft, eagle)
                if not isinstance(draft.get('task', ''), str) or len(draft.get('task', '')) > 20000:
                    raise ValueError('Use at most 20,000 instruction characters')
                client = data.get('clientId', '')
                if not isinstance(client, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{16,80}', client):
                    raise ValueError('Invalid preview tab identifier')
                for identity, item in list(previews.items()):
                    if item['expiresAt'] < time.time() or item['owner'] == teacher['email'].lower():
                        discard(identity)
                if len(previews) >= 32:
                    return jsonify(ok=False, error='Preview capacity is full. Try again later.'), 429
                identity, now = uuid.uuid4().hex, time.time()
                assignment = {k: copy.deepcopy(draft[k]) for k in ('name', 'task', 'quiz', 'examQuestionCount', 'examTimeLimitMinutes', 'examPauseOnViolation', 'examRandomizeQuestions', 'examRandomizeChoices','examSections','examSettings') if k in draft}
                assignment.update(id=identity, assignmentType='exam', examMode=True, targetClassId=source.get('targetClassId') or source.get('classId'), createdByEmail=teacher['email'])
                a = {'id': uuid.uuid4().hex, 'quiz': exam_builder.select_quiz(assignment), 'status': 'active', 'clientId': client,
                     'startedAt': now, 'heartbeatAt': now, 'activeSince': now, 'durationSeconds': 0, 'events': [], 'responses': [], 'revision': 0,
                     'timeLimitSeconds': assignment.get('examTimeLimitMinutes', 0)*60, 'timeMultiplier': 1, 'readAloud': False}
                a['deadlineAt'] = now+a['timeLimitSeconds'] if a['timeLimitSeconds'] else None
                lab_exams.randomize_attempt(a, assignment)
                assignment['_previewAttempt'] = a
                assignment['quiz'] = a['quiz']
                previews[identity] = {'owner': teacher['email'].lower(), 'store': str(eagle.ASSIGNMENTS_DIR.resolve()), 'expiresAt': now+12*3600, 'assignment': assignment}
                return jsonify(ok=True, assignment={k: assignment[k] for k in ('id', 'name', 'task', 'targetClassId', 'assignmentType', 'examMode') if k in assignment})
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (ValueError, TypeError) as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except OSError:
            return jsonify(ok=False, error='Preview storage is unavailable'), 503

    @app.route('/api/exams/preview/<identity>', methods=['GET', 'POST', 'PUT', 'DELETE'])
    def control(identity):
        try:
            with eagle._assignment_lock:
                teacher = actor()
                assignment = resolve(eagle, identity, teacher['email'])
                if not assignment:
                    raise PermissionError('Preview expired or access changed. Start another preview.')
                if request.method == 'DELETE':
                    discard(identity)
                    return jsonify(ok=True)
                data = request.get_json(silent=True) or {}
                if not isinstance(data, dict):
                    raise ValueError('Provide preview settings')
                action = data.get('action')
                client = data.get('clientId') or request.headers.get('X-Exam-Client', '')
                if action == 'start' and request.method == 'POST' and attempt(assignment).get('detached') and attempt(assignment)['status'] == 'paused':
                    if not isinstance(client, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{16,80}', client):
                        raise ValueError('Invalid preview tab identifier')
                    attempt(assignment)['clientId'] = client
                a = check(assignment, client, eagle=eagle)
                if request.method in {'POST', 'PUT'}:
                    if a['status'] not in {'active', 'paused'} and action != 'heartbeat':
                        raise PermissionError('This preview has ended')
                    if action == 'start':
                        a.update(status='active', heartbeatAt=time.time(), activeSince=time.time(), reason='', detached=False)
                    elif action == 'pause':
                        if lab_exams.pauses_enabled(assignment) or data.get('reason') in {'leave', 'pagehide'}:
                            lab_exams.pause(a, 'Security test: '+str(data.get('reason', 'focus lost'))[:80])
                        a['events'] = a['events'][-200:]
                        for sid, info in list(eagle._socket_sid_info.items()):
                            if info.get('email', '').lower() == teacher['email'].lower():
                                eagle._cancel_queued_execution(sid=sid)
                                eagle._stop_active_execution(sid)
                    elif a['status'] != 'active' and action != 'heartbeat':
                        raise PermissionError('Resume the preview before continuing')
                    elif action == 'heartbeat' and a['status'] == 'active':
                        a['heartbeatAt'] = time.time()
                    if 'responses' in data:
                        if a['status'] != 'active' and action != 'pause':
                            raise PermissionError('Resume the preview before continuing')
                        if type(data.get('revision')) is not int or (action != 'pause' and data['revision'] != a['revision']):
                            return jsonify(ok=False, error='Preview answers changed. Reopen the preview.'), 409
                        from lab_reports import _clean_responses
                        responses = _clean_responses(assignment, lab_exams.mapped_responses(a, data['responses']))
                        if len(json.dumps(responses).encode('utf-8')) > 512000:
                            raise ValueError('Preview responses must fit within 512 KB')
                        app.extensions['lab_report_response_images'].validate(assignment, 'teacher:'+teacher['email'].lower(), responses)
                        a['responses'] = responses
                        a['revision'] += 1
                    if action == 'submit':
                        finish(assignment)
                draft = {'responses': lab_exams.mapped_responses(a, a['responses'], display=True), 'revision': a['revision']}
                if request.method == 'PUT':
                    return jsonify(ok=True, data=draft)
                if action == 'heartbeat':
                    return jsonify(ok=True, serverNow=time.time(), attempt={k: a.get(k) for k in ('id', 'status', 'reason')}, percent=exam_builder.percent(a) if 'score' in a else None, gradingPending=a.get('gradingPending', False))
                return jsonify(ok=True, serverNow=time.time(), attempt={**{k: a.get(k) for k in ('id', 'status', 'reason', 'durationSeconds', 'deadlineAt', 'timeLimitSeconds', 'timeMultiplier', 'readAloud')}, 'pauseOnViolation': lab_exams.pauses_enabled(assignment)},
                               quiz=lab_exams.projected_quiz(a), name=assignment['name'], task=assignment.get('task', ''), examMode=True,
                               draft=draft,
                               percent=exam_builder.percent(a) if 'score' in a else None, gradingPending=a.get('gradingPending', False))
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (ValueError, TypeError) as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except OSError:
            return jsonify(ok=False, error='Preview storage is unavailable'), 503

    @app.after_request
    def private(response):
        if request.path.startswith('/api/exams/preview'):
            response.headers['Cache-Control'] = 'private, no-store'
        return response
