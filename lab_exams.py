"""Teacher-controlled lab exams. All state transitions share the assignment lock.

Browser focus signals are advisory; authority, leases, answers and grading live
on the server. Exam evidence is retained independently of bounded file history.
"""
from __future__ import annotations

import copy
import json
import math
import re
import time
import uuid

from flask import jsonify, request

LEASE_SECONDS = 35
MANUAL_TYPES = {"written", "written_code", "coding_response", "image_upload", "diagram_response"}
DISPLAY_TYPES = {"text_box", "image", "video", "diagram"}
_catalog_cache = {}


def enabled(assignment):
    return assignment.get("assignmentType") == "lab_report" and assignment.get("examMode") is True


def normalize_options(assignment):
    """Exam admission and retests are explicit, independent of ordinary deadlines."""
    if enabled(assignment):
        assignment.update(dueAt='', dueLockOverride=False, allowFileSubmission=False,
                          allowMultiFileSubmission=False, allowGroupSubmission=False,
                          maxFileSubmissions=0, allowSubmissionAnyTime=True, submissionAccess='any')
        assignment['quizSettings'] = {**(assignment.get('quizSettings') or {}), 'maxSubmissions': 0}
    return assignment


def quiz_error(quiz):
    questions = quiz.get('questions', []) if isinstance(quiz, dict) else []
    if not isinstance(questions, list) or not any(isinstance(q, dict) and q.get('type', 'written') not in DISPLAY_TYPES for q in questions):
        return 'Add at least one response question before making an exam'
    return ''


def answered(question, answer):
    if question.get('type') in DISPLAY_TYPES:
        return False
    if question.get('type') == 'diagram_response':
        return isinstance(answer, dict) and bool(answer.get('nodes') or answer.get('wires'))
    if question.get('type') == 'procedure':
        return isinstance(answer, list) and len(answer) == len(question.get('steps', [])) and bool(answer) and all(a is True for a in answer)
    if question.get('type') == 'multiple_choice':
        return bool(answer) if question.get('multiSelect') else type(answer) is int
    return isinstance(answer, str) and bool(answer.strip())


def record(assignment, email):
    return (assignment.get("examStudents") or {}).get(email.lower(), {})


def current(assignment, email):
    attempts = record(assignment, email).get("attempts") or []
    return attempts[-1] if attempts else None


def pending(assignment, email):
    attempt = current(assignment, email)
    return attempt if attempt and attempt.get("status") in {"active", "paused"} else None


def access_error(assignment, email, client=None):
    state, attempt = record(assignment, email), current(assignment, email)
    if state.get("access") == "locked" or not (state.get("access") == "unlocked" or assignment.get("examOpen")):
        return "Exam access is closed. Ask your teacher to unlock it."
    if not attempt or attempt.get("status") not in {"active", "paused"}:
        return "Start a new exam attempt first."
    if attempt.get("status") == "paused":
        return "Exam paused: " + attempt.get("reason", "Teacher approval required")
    if time.time() - attempt.get("heartbeatAt", 0) > LEASE_SECONDS:
        return "Exam paused: connection heartbeat expired. Ask your teacher to resume."
    if client is not None and client != attempt.get("clientId"):
        return "This exam is open in another browser tab."
    return ""


def settle(attempt, now=None):
    now = time.time() if now is None else now
    if attempt.get("status") == "active":
        end = min(now, attempt.get("heartbeatAt", now) + LEASE_SECONDS)
        attempt["durationSeconds"] = round(attempt.get("durationSeconds", 0) + max(0, end - attempt.get("activeSince", end)), 2)
        attempt["activeSince"] = end


def pause(attempt, reason, now=None):
    if attempt.get("status") != "active":
        return
    now = time.time() if now is None else now
    settle(attempt, now)
    attempt.update(status="paused", reason=reason, pausedAt=now)
    attempt.setdefault("events", []).append({"reason": reason, "at": now})


def expire(assignment):
    changed = False
    for state in (assignment.get("examStudents") or {}).values():
        attempts = state.get("attempts") or []
        if attempts and attempts[-1].get("status") == "active" and time.time() - attempts[-1].get("heartbeatAt", 0) > LEASE_SECONDS:
            pause(attempts[-1], "Connection heartbeat expired")
            changed = True
    return changed


def sync_grade(assignment, submission):
    attempt = next((a for a in record(assignment, submission.get("email", "")).get("attempts", []) if a["id"] == submission.get("examAttemptId")), None)
    if attempt:
        attempt.pop('scoresReleasedAt', None)
        attempt["responses"] = copy.deepcopy(submission.get("quizResponses", []))
        attempt["score"] = submission.get("quizScore", 0)
        attempt["gradingRevision"] = attempt.get("gradingRevision", 0) + 1
        scored = {r["questionId"]: r for r in attempt["responses"]}
        attempt["gradingPending"] = any(q.get("type") in MANUAL_TYPES and scored.get(q["id"], {}).get("manualScore") is None for q in attempt["quiz"]["questions"])


def finish(assignment, email, submission):
    attempt = current(assignment, email)
    settle(attempt)
    attempt.update(status="submitted", submittedAt=time.time(), elapsedSeconds=round(time.time()-attempt["startedAt"], 2))
    submission["examAttemptId"] = attempt["id"]
    submission["examDurationSeconds"] = attempt["durationSeconds"]
    sync_grade(assignment, submission)


def student_summary(assignment, email):
    attempts = record(assignment, email).get("attempts") or []
    completed = [a for a in attempts if a.get("status") in {"submitted", "closed"} and "score" in a]
    results = [a for a in completed if a.get('scoresReleasedAt')]
    best = max(reversed(results), key=lambda a: a.get('score', 0), default=None)
    state = record(assignment, email)
    return {"enabled": True, "open": record(assignment, email).get("access", "inherit") != "locked" and bool(assignment.get("examOpen") or record(assignment, email).get("access") == "unlocked"),
            "status": attempts[-1]["status"] if attempts else "not_started",
            "bestScore": max((a.get("score", 0) for a in results), default=None),
            "totalPoints": (assignment.get("quiz") or {}).get("totalPoints", 0),
            "gradingPending": any(a.get("gradingPending") for a in completed), "attemptCount": len(attempts),
            "awaitingRelease": any(not a.get('scoresReleasedAt') and not a.get('gradingPending') for a in completed),
            "reviewAvailable": bool(results), "reviewAttemptId": best['id'] if best else None,
            "returnedForChanges": bool(state.get('reopenFrom')), "mayAttempt": not attempts or bool(state.get('retest') or state.get('reopenFrom'))}


def active_for(eagle, email):
    # Include unreleased/closed reports: hiding a card cannot release an attempt.
    # Cache only exam IDs, never student answers. Atomic replacements change the
    # file signature; every authority check still reloads the current exam.
    root = eagle.ASSIGNMENTS_DIR.resolve()
    paths = sorted(root.glob('*.json')) if root.exists() else []
    signature = tuple((p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in paths)
    cached = _catalog_cache.get(root)
    if not cached or cached[0] != signature:
        ids = []
        for path in paths:
            item = json.loads(path.read_text(encoding='utf-8'))
            if isinstance(item, dict) and enabled(item):
                ids.append(item.get('id') or path.stem)
        # Tests and class changes use separate stores. Bound retained catalogs.
        if len(_catalog_cache) > 8:
            _catalog_cache.clear()
        _catalog_cache[root] = (signature, ids)
    for assignment_id in _catalog_cache[root][1]:
        assignment = eagle._load_assignment(assignment_id)
        if assignment is None:
            raise OSError('Exam state is unavailable')
        if enabled(assignment) and pending(assignment, email):
            if expire(assignment) and not eagle._save_assignment(assignment):
                raise OSError("Could not persist expired exam lease")
            return assignment
    return None


def register(app, eagle):
    def save(assignment):
        if not eagle._save_assignment(assignment):
            raise OSError("Could not save exam state")

    def payload():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise ValueError('A JSON object is required')
        return data

    def student_assignment(assignment_id):
        user = eagle._require_user(request)
        assignment = eagle._load_assignment(assignment_id)
        if not user:
            raise PermissionError("Student login required")
        if not assignment or not enabled(assignment) or not (assignment.get("releasedAt") or assignment.get("active")) or not eagle._user_in_class(eagle._find_user(user["email"]) or {}, assignment.get("targetClassId")):
            raise PermissionError("Exam is unavailable for this class")
        return user, assignment

    @app.before_request
    def exam_access_guard():
        if not request.path.startswith('/api/') or not request.headers.get('X-User-Token'):
            return
        user = eagle._require_user(request)
        if not user:
            return
        try:
            with eagle._assignment_lock:
                active = active_for(eagle, user['email'])
                if not active:
                    return
                path = request.path
                allowed = path.startswith('/api/lab-exams/') or path in {'/api/user/me', '/api/config', '/api/logout', '/api/autocomplete/catalog'}
                own = f'/api/lab-reports/{active["id"]}/'
                if path in {own+'report', own+'draft'} or path == '/api/quiz/submit':
                    allowed = not access_error(active, user['email'], request.headers.get('X-Exam-Client', ''))
                    if path == '/api/quiz/submit':
                        reference, hint = eagle._assignment_request_reference(request.get_json(silent=True) or {})
                        target = eagle._load_assignment(reference, hint)
                        allowed = allowed and bool(target and target['id'] == active['id'])
                # Authenticated images belonging to the active report retain their
                # own binding checks. Other study/document APIs fail closed.
                if path.startswith('/api/lab-reports/images/') or path.startswith('/api/lab-reports/videos/'):
                    allowed = request.args.get('assignment_id') == active['id'] and not access_error(active, user['email'], request.headers.get('X-Exam-Client', ''))
                if path.startswith(own+'responses/') or path in {'/api/lab-diagrams/python/check', '/api/lab-diagrams/python/parse'}:
                    allowed = not access_error(active, user['email'], request.headers.get('X-Exam-Client', ''))
                if not allowed:
                    return jsonify(ok=False, error='Complete your exam or ask your teacher to close it.', examId=active['id']), 423
        except (OSError, ValueError):
            return jsonify(ok=False, error='Exam access is temporarily unavailable'), 503

    @app.get('/api/lab-exams/session')
    def session():
        user = eagle._require_user(request)
        if not user:
            return jsonify(ok=False, error='Student login required'), 401
        with eagle._assignment_lock:
            assignment = active_for(eagle, user['email'])
            attempt = current(assignment, user['email']) if assignment else None
            return jsonify(ok=True, exam=None if not assignment else {'assignmentId': assignment['id'], 'name': assignment['name'], 'attemptId': attempt['id'], 'status': attempt['status'], 'reason': attempt.get('reason', '')})

    @app.post('/api/lab-exams/<assignment_id>/session')
    def transition(assignment_id):
        try:
            with eagle._assignment_lock:
                user, assignment = student_assignment(assignment_id)
                email = user['email'].lower()
                data = payload()
                action, client = data.get('action'), data.get('clientId')
                if not isinstance(client, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{16,80}', client):
                    raise ValueError('Invalid exam tab identifier')
                expire(assignment)
                state = assignment.setdefault('examStudents', {}).setdefault(email, {'access': 'inherit', 'attempts': []})
                attempt = current(assignment, email)
                if action == 'start':
                    other = active_for(eagle, email)
                    if other and other['id'] != assignment_id:
                        raise PermissionError('Finish your current exam first')
                    if pending(assignment, email):
                        if attempt.pop('resumeAllowed', False):
                            attempt.update(clientId=client, status='active', reason='', activeSince=time.time(), heartbeatAt=time.time())
                            attempt.setdefault('events', []).append({'reason': 'Student resumed with teacher approval', 'at': time.time()})
                        elif attempt['clientId'] != client:
                            pause(attempt, 'Exam opened in a different tab or reloaded')
                        save(assignment)
                    else:
                        if state.get('access') == 'locked' or not (state.get('access') == 'unlocked' or assignment.get('examOpen')):
                            raise PermissionError('Your teacher has not opened this exam')
                        source = next((a for a in state['attempts'] if a['id'] == state.get('reopenFrom') and a.get('status') in {'submitted', 'closed'}), None)
                        if state['attempts'] and not state.get('retest') and not source:
                            raise PermissionError('Ask your teacher to grant a retest')
                        now = time.time()
                        attempt = {'id': uuid.uuid4().hex, 'clientId': client, 'status': 'active', 'startedAt': now, 'heartbeatAt': now, 'activeSince': now, 'durationSeconds': 0, 'events': [], 'quiz': copy.deepcopy(source['quiz'] if source else assignment['quiz'])}
                        if source:
                            attempt['returnedFromAttemptId'] = source['id']
                            attempt['events'].append({'reason': 'Returned for changes by teacher', 'at': now})
                        state['attempts'].append(attempt)
                        state['retest'] = False
                        state.pop('reopenFrom', None)
                        eagle.app.extensions['lab_report_drafts'].delete(assignment_id, email)
                        if source:
                            from lab_reports import _clean_responses
                            responses = _clean_responses(assignment, [{'questionId': r['questionId'], 'answer': r.get('answer')} for r in source.get('responses', [])])
                            eagle.app.extensions['lab_report_drafts'].save(assignment_id, email, responses, 0)
                        save(assignment)
                        # Stop any pre-existing IDE/notebook/queued execution.
                        stop_runs(email)
                elif action in {'heartbeat', 'pause'}:
                    if not attempt or attempt.get('status') not in {'active', 'paused'}:
                        raise PermissionError('This attempt has ended')
                    if attempt['clientId'] != client:
                        raise PermissionError('This exam is open in another tab')
                    if action == 'pause':
                        if attempt['status'] == 'active' and isinstance(data.get('responses'), list) and type(data.get('revision')) is int:
                            from lab_reports import _clean_responses
                            try:
                                responses = _clean_responses(assignment, data['responses'])
                                app.extensions['lab_report_response_images'].validate(assignment, email, responses)
                                drafts = app.extensions['lab_report_drafts']
                                try:
                                    drafts.save(assignment_id, email, responses, data['revision'])
                                except ValueError as exc:
                                    existing = getattr(exc, 'current', None)
                                    if existing is None:
                                        raise
                                    # One leased tab owns this active attempt.
                                    # Its focus-loss snapshot is newer than an
                                    # autosave that just committed under this lock.
                                    drafts.save(assignment_id, email, responses, existing['revision'])
                            except ValueError:
                                # Invalid/over-quota work must not suppress a pause.
                                pass
                        reasons = {'hidden': 'Browser tab hidden or app switched', 'blur': 'Browser lost focus', 'leave': 'Student left the exam', 'pagehide': 'Page closed or navigated', 'offline': 'Connection lost', 'split_screen': 'Safari window no longer fills the screen (possible split screen)', 'fullscreen': 'Student exited fullscreen'}
                        pause(attempt, reasons.get(data.get('reason'), 'Exam left focus'))
                        stop_runs(email)
                    elif attempt['status'] == 'active':
                        attempt.pop('resumeAllowed', None)
                        attempt['heartbeatAt'] = time.time()
                    save(assignment)
                else:
                    raise ValueError('Unknown exam action')
                return jsonify(ok=True, attempt={k: attempt.get(k) for k in ('id', 'status', 'reason', 'durationSeconds')})
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except OSError:
            return jsonify(ok=False, error='Could not save exam state'), 503

    def stop_runs(email):
        for sid, info in list(eagle._socket_sid_info.items()):
            if info.get('email', '').lower() == email:
                eagle._cancel_queued_execution(sid=sid)
                eagle._stop_active_execution(sid)

    def teacher_assignment(assignment_id):
        actor = eagle._assignment_actor(request)
        assignment = eagle._load_assignment(assignment_id)
        if not actor or not assignment or not enabled(assignment) or not eagle._assignment_access(actor, assignment, owner_only=True):
            raise PermissionError('Class owner access required')
        return assignment

    def teacher_students(assignment, cls):
        enrolled = cls.get('students', [])
        roster = list(dict.fromkeys([*enrolled, *(assignment.get('examStudents') or {})]))
        rows = []
        for email in roster:
            state = copy.deepcopy(record(assignment, email))
            if request.args.get('summary') == '1':
                summaries = []
                for attempt in state.get('attempts', []):
                    questions = [q for q in attempt['quiz']['questions'] if q.get('type') not in DISPLAY_TYPES]
                    responses = attempt.get('responses', [])
                    if attempt['status'] in {'active', 'paused'}:
                        responses = app.extensions['lab_report_drafts'].get(assignment['id'], email)['responses']
                    answers = {r['questionId']: r.get('answer') for r in responses}
                    progress = [answered(q, answers.get(q['id'])) for q in questions]
                    summary = {key: attempt.get(key) for key in ('id', 'status', 'reason', 'startedAt', 'submittedAt', 'endedAt', 'heartbeatAt', 'elapsedSeconds', 'durationSeconds', 'score', 'gradingPending', 'gradingRevision', 'resumeAllowed', 'scoresReleasedAt', 'returnedFromAttemptId')}
                    if attempt['status'] == 'active':
                        summary['durationSeconds'] = round((attempt.get('durationSeconds') or 0) + max(0, min(time.time(), attempt['heartbeatAt'] + LEASE_SECONDS) - attempt['activeSince']), 2)
                    summary.update(questionCount=len(questions), answeredCount=sum(progress), progress=progress, pauseCount=len([e for e in attempt.get('events', []) if e.get('reason') not in {'Teacher approved resume', 'Student resumed with teacher approval'}]))
                    summaries.append(summary)
                state['attempts'] = summaries
            rows.append({'email': email, 'name': (eagle._find_user(email) or {}).get('name', email), 'enrolled': email in enrolled, **state})
        return rows

    @app.get('/api/lab-exams/<assignment_id>/attempts/<attempt_id>')
    def teacher_attempt(assignment_id, attempt_id):
        try:
            with eagle._assignment_lock:
                assignment = teacher_assignment(assignment_id)
                email = str(request.args.get('student_email') or '').strip().lower()
                attempt = next((a for a in record(assignment, email).get('attempts', []) if a['id'] == attempt_id), None)
                if not attempt:
                    return jsonify(ok=False, error='Exam attempt not found'), 404
                result = copy.deepcopy(attempt)
                if attempt['status'] in {'active', 'paused'}:
                    result['responses'] = app.extensions['lab_report_drafts'].get(assignment_id, email)['responses']
                return jsonify(ok=True, attempt=result)
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (OSError, ValueError):
            return jsonify(ok=False, error='Exam attempt is temporarily unavailable'), 503

    @app.get('/api/lab-exams/<assignment_id>/availability')
    def student_availability(assignment_id):
        try:
            with eagle._assignment_lock:
                user, assignment = student_assignment(assignment_id)
                return jsonify(ok=True, exam=student_summary(assignment, user['email']))
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (OSError, ValueError):
            return jsonify(ok=False, error='Exam access is temporarily unavailable'), 503

    @app.get('/api/lab-exams/<assignment_id>/review')
    def student_review(assignment_id):
        try:
            with eagle._assignment_lock:
                user, assignment = student_assignment(assignment_id)
                if active_for(eagle, user['email']):
                    return jsonify(ok=False, error='Finish your current exam before reviewing results'), 423
                attempts = [a for a in record(assignment, user['email']).get('attempts', []) if a.get('status') in {'submitted', 'closed'} and a.get('scoresReleasedAt')]
                reference = request.args.get('attemptId')
                attempt = next((a for a in attempts if a['id'] == reference), None) if reference else max(reversed(attempts), key=lambda a: a.get('score', 0), default=None)
                if not attempt:
                    return jsonify(ok=False, error='Your teacher has not released these results'), 403
                quiz = copy.deepcopy(attempt['quiz'])
                for question in quiz.get('questions', []):
                    for key in ('correctAnswer', 'correctAnswers', 'acceptedAnswers'):
                        question.pop(key, None)
                responses = [{key: r.get(key) for key in ('questionId', 'questionType', 'answer', 'pointsEarned')} for r in attempt.get('responses', [])]
                return jsonify(ok=True, quiz=quiz, name=assignment.get('name'), task=assignment.get('task'), readOnly=True, examMode=False,
                               examReview=True, savedResponses=responses, score=attempt.get('score'), totalPoints=quiz.get('totalPoints', 0), attemptId=attempt['id'],
                               attempts=[{'id': a['id'], 'score': a.get('score'), 'submittedAt': a.get('submittedAt') or a.get('endedAt')} for a in attempts])
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (OSError, ValueError):
            return jsonify(ok=False, error='Exam results are temporarily unavailable'), 503

    @app.route('/api/lab-exams/<assignment_id>/teacher', methods=['GET', 'POST'])
    def teacher_control(assignment_id):
        try:
            with eagle._assignment_lock:
                assignment = teacher_assignment(assignment_id)
                if expire(assignment):
                    save(assignment)
                cls = eagle._find_class_by_id(assignment['targetClassId']) or {}
                roster = cls.get('students', [])
                if request.method == 'POST':
                    data = payload()
                    action, email = data.get('action'), str(data.get('email') or '').strip().lower()
                    if action in {'release_scores', 'hide_scores'}:
                        targets = [record(assignment, email)] if email else list((assignment.get('examStudents') or {}).values())
                        if email and email not in roster and email not in (assignment.get('examStudents') or {}):
                            raise ValueError('Student is not in this class')
                        changed = 0
                        for target in targets:
                            for item in target.get('attempts', []):
                                if data.get('attemptId') and item['id'] != data['attemptId']:
                                    continue
                                if action == 'hide_scores':
                                    item.pop('scoresReleasedAt', None)
                                    changed += 1
                                elif item.get('status') in {'submitted', 'closed'} and not item.get('gradingPending'):
                                    item['scoresReleasedAt'] = time.time()
                                    changed += 1
                        if not changed:
                            raise ValueError('No fully graded completed attempts are ready to release' if action == 'release_scores' else 'No matching attempts found')
                    elif action in {'open', 'close'}:
                        assignment['examOpen'] = action == 'open'
                        if action == 'open':
                            reason = quiz_error(assignment.get('quiz'))
                            if reason:
                                raise ValueError(reason)
                            assignment['active'] = True
                            assignment['releasedAt'] = assignment.get('releasedAt') or eagle._current_timestamp()
                        else:
                            for member in (assignment.get('examStudents') or {}):
                                close_attempt(assignment, member)
                                record(assignment, member)['access'] = 'locked'
                    else:
                        if email not in roster and (action not in {'lock', 'close_student'} or email not in (assignment.get('examStudents') or {})):
                            raise ValueError('Student is not in this class')
                        state = assignment.setdefault('examStudents', {}).setdefault(email, {'access': 'inherit', 'attempts': []})
                        attempt = current(assignment, email)
                        if action in {'lock', 'close_student'}:
                            close_attempt(assignment, email)
                            state['access'] = 'locked'
                        elif action == 'unlock':
                            state['access'] = 'unlocked'
                        elif action == 'retest':
                            if pending(assignment, email):
                                raise ValueError('Close the current attempt before granting a retest')
                            state.update(access='unlocked', retest=True)
                            state.pop('reopenFrom', None)
                        elif action == 'unsubmit':
                            if not attempt or attempt.get('status') not in {'submitted', 'closed'}:
                                raise ValueError('There is no completed attempt to return')
                            state.update(access='unlocked', retest=False, reopenFrom=attempt['id'])
                        elif action == 'resume':
                            if not attempt or attempt.get('status') != 'paused':
                                raise ValueError('There is no paused attempt')
                            # The next start binds the resumed attempt to its tab.
                            attempt.update(resumeAllowed=True)
                            attempt.setdefault('events', []).append({'reason': 'Teacher approved resume', 'at': time.time()})
                            state['access'] = 'unlocked'
                        else:
                            raise ValueError('Unknown exam control')
                    save(assignment)
                    if action == 'close':
                        for member in roster:
                            stop_runs(member)
                    elif action in {'lock', 'close_student'}:
                        stop_runs(email)
                return jsonify(ok=True, open=bool(assignment.get('examOpen')), questionCount=sum(q.get('type') not in DISPLAY_TYPES for q in (assignment.get('quiz') or {}).get('questions', [])), students=teacher_students(assignment, cls))
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except OSError:
            return jsonify(ok=False, error='Could not save exam state'), 503

    def close_attempt(assignment, email):
        attempt = pending(assignment, email)
        if not attempt:
            return
        settle(attempt)
        draft = app.extensions['lab_report_drafts'].get(assignment['id'], email)
        answers = {r['questionId']: r for r in draft['responses']}
        responses, score = [], 0
        for q in attempt['quiz']['questions']:
            if q['type'] in DISPLAY_TYPES:
                continue
            response = copy.deepcopy(answers.get(q['id'], {'questionId': q['id'], 'answer': None, 'questionType': q['type']}))
            earned = auto_score(q, response.get('answer'))
            response.update(pointsEarned=earned, manualScore=None)
            score += earned
            responses.append(response)
        attempt.update(status='closed', endedAt=time.time(), elapsedSeconds=round(time.time()-attempt['startedAt'], 2), responses=responses, score=score, gradingRevision=0,
                       gradingPending=any(q['type'] in MANUAL_TYPES for q in attempt['quiz']['questions']))

    @app.post('/api/lab-exams/<assignment_id>/grade')
    def grade_attempt(assignment_id):
        try:
            with eagle._assignment_lock:
                assignment = teacher_assignment(assignment_id)
                data = payload()
                attempt = next((a for a in record(assignment, str(data.get('email') or '')).get('attempts', []) if a['id'] == data.get('attemptId')), None)
                if not attempt or attempt['status'] not in {'submitted', 'closed'}:
                    raise ValueError('Completed attempt not found')
                if type(data.get('revision')) is not int or data['revision'] != attempt.get('gradingRevision', 0):
                    return jsonify(ok=False, error='Scores changed. Reopen this attempt.'), 409
                q = next((q for q in attempt['quiz']['questions'] if q['id'] == data.get('questionId') and q['type'] not in DISPLAY_TYPES), None)
                score = data.get('score')
                if not q or type(score) not in {int, float} or not math.isfinite(score) or not 0 <= score <= q.get('points', 0):
                    raise ValueError('Score must be between zero and the question maximum')
                response = next(r for r in attempt['responses'] if r['questionId'] == q['id'])
                response.update(manualScore=score, pointsEarned=score)
                attempt.pop('scoresReleasedAt', None)
                attempt['score'] = sum(r.get('pointsEarned', 0) for r in attempt['responses'])
                attempt['gradingRevision'] = attempt.get('gradingRevision', 0) + 1
                scored = {r['questionId']: r for r in attempt['responses']}
                attempt['gradingPending'] = any(q['type'] in MANUAL_TYPES and scored.get(q['id'], {}).get('manualScore') is None for q in attempt['quiz']['questions'])
                sub = next((s for s in assignment.get('submissions', []) if s.get('examAttemptId') == attempt['id']), None)
                if sub:
                    sub.update(quizResponses=copy.deepcopy(attempt['responses']), quizScore=attempt['score'], totalScore=attempt['score'])
                save(assignment)
                return jsonify(ok=True, revision=attempt['gradingRevision'])
        except PermissionError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (ValueError, StopIteration) as exc:
            return jsonify(ok=False, error=str(exc) or 'Response not found'), 400
        except OSError:
            return jsonify(ok=False, error='Could not save score'), 503


def auto_score(question, answer):
    kind = question['type']
    if kind in {'multiple_choice', 'multiple_choice_code'}:
        correct = sorted(answer) == sorted(question.get('correctAnswers', [])) if question.get('multiSelect') and isinstance(answer, list) else not question.get('multiSelect') and type(answer) is int and answer == question.get('correctAnswer')
    elif kind == 'fill_blank':
        correct = isinstance(answer, str) and answer.strip().casefold() in {s.strip().casefold() for s in question.get('acceptedAnswers', [])}
    elif kind == 'procedure':
        correct = isinstance(answer, list) and len(answer) == len(question.get('steps', [])) and bool(answer) and all(v is True for v in answer)
    else:
        correct = False
    return question.get('points', 0) if correct else 0
