"""Real authenticated routes, private attempt evidence and isolated coding runs."""
import copy
import time
import unittest
from pathlib import Path
from unittest.mock import patch

import test_assignments as fixtures
import lab_exams
from lab_reports import LabReportDraftStore

eagle = fixtures.eagle


class LabExamTests(unittest.TestCase):
    teacher_headers = fixtures.AssignmentWorkflowTestCase.teacher_headers
    student_headers = fixtures.AssignmentWorkflowTestCase.student_headers

    def setUp(self):
        fixtures.AssignmentWorkflowTestCase.setUp(self)
        self.original_drafts = eagle.app.extensions['lab_report_drafts']
        self.drafts = self.original_drafts
        self.draft_patch = patch.object(self.drafts, 'base_dir', (self.root / 'drafts').resolve())
        self.draft_patch.start()
        self.tab = 'a' * 32
        self.exam_headers = {**self.student_headers, 'X-Exam-Client': self.tab}
        self.questions = [
            {'id': 'code', 'type': 'coding_response', 'question': 'Read input and print it', 'codeLanguage': 'python', 'starterCode': '# start here\n', 'points': 5},
            {'id': 'choice', 'type': 'multiple_choice', 'question': 'Select both languages', 'options': ['Python', 'JavaScript', 'Ethernet'], 'multiSelect': True, 'correctAnswers': [0, 1], 'points': 3},
            {'id': 'single', 'type': 'multiple_choice', 'question': 'Which is a language?', 'options': ['Python', 'Ethernet'], 'correctAnswer': 0, 'points': 2},
        ]

    def tearDown(self):
        self.draft_patch.stop()
        eagle.app.extensions['lab_report_drafts'] = self.original_drafts
        fixtures.AssignmentWorkflowTestCase.tearDown(self)

    def create(self, exam=True):
        response = self.client.post('/api/assignments/create', headers=self.teacher_headers, json={
            'name': 'Exam' if exam else 'Report', 'task': 'Complete the questions', 'classId': self.class_one,
            'assignmentType': 'lab_report', 'examMode': exam, 'examRandomizeQuestions': False, 'examRandomizeChoices': False, 'quiz': {'questions': self.questions}, 'quizSettings': {'maxSubmissions': 1}})
        self.assertEqual(response.status_code, 200, response.json)
        assignment = response.json['assignment']
        result = self.client.post('/api/assignments/update', headers=self.teacher_headers, json={'assignmentId': assignment['id'], 'active': True})
        self.assertEqual(result.status_code, 200, result.json)
        return assignment

    def control(self, a, action, **data):
        return self.client.post(f'/api/lab-exams/{a["id"]}/teacher', headers=self.teacher_headers, json={'action': action, **data})

    def session(self, a, action='start', tab=None, **data):
        return self.client.post(f'/api/lab-exams/{a["id"]}/session', headers=self.student_headers, json={'action': action, 'clientId': tab or self.tab, **data})

    def start(self, a):
        self.assertEqual(self.control(a, 'open').status_code, 200)
        result = self.session(a)
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.json['attempt']['status'], 'active')
        return result.json['attempt']

    def responses(self, choices=None):
        return [{'questionId': 'code', 'answer': 'print(input())'}, {'questionId': 'choice', 'answer': [0, 1] if choices is None else choices}, {'questionId': 'single', 'answer': 0}]

    def submit(self, a, responses=None):
        return self.client.post('/api/quiz/submit', headers=self.exam_headers, json={'assignmentId': a['id'], 'quizResponses': self.responses() if responses is None else responses})

    def stored(self, a):
        return eagle._load_assignment(a['id'])

    def test_closed_exam_hides_questions_answers_and_other_students(self):
        a = self.create()
        self.assertEqual(self.session(a).status_code, 403)
        self.assertEqual(self.client.get(f'/api/lab-reports/{a["id"]}/report', headers=self.student_headers).status_code, 403)
        self.assertEqual(self.client.get(f'/api/quiz/{a["id"]}', headers=self.student_headers).status_code, 403)
        self.start(a)
        view = self.client.get(f'/api/lab-reports/{a["id"]}/report', headers=self.exam_headers)
        self.assertEqual(view.status_code, 200, view.json)
        self.assertNotIn('correctAnswer', view.text)
        self.assertNotIn('examStudents', view.text)
        self.submit(a)
        listing = self.client.get('/api/assignments', headers=self.student_headers)
        self.assertNotIn('correctAnswer', listing.text)
        self.assertNotIn('examStudents', listing.text)
        own = eagle._student_assignment_payload(self.stored(a), self.student_email)
        self.assertIsNone(own['quiz'])

    def test_pausing_blocks_writes_and_other_resources_until_teacher_resume(self):
        a = self.create(); self.start(a)
        for path in ['/api/files', '/api/notebook', '/api/wiki/tree', '/api/assignments']:
            self.assertEqual(self.client.get(path, headers=self.student_headers).status_code, 423, path)
        paused = self.session(a, 'pause', reason='hidden', revision=0, responses=self.responses())
        self.assertEqual(paused.json['attempt']['status'], 'paused')
        self.assertEqual(len(self.drafts.get(a['id'], self.student_email)['responses']), 3)
        self.assertEqual(self.submit(a).status_code, 423)
        self.assertEqual(self.session(a, 'heartbeat').json['attempt']['status'], 'paused')
        self.assertEqual(self.control(a, 'resume', email=self.student_email).status_code, 200)
        self.assertEqual(self.session(a).json['attempt']['status'], 'active')
        self.assertEqual(self.submit(a).status_code, 200)

    def test_display_security_pause_reasons_are_durable_and_require_approval(self):
        a = self.create(); self.start(a)
        for reason, description in [('split_screen', 'possible split screen'), ('fullscreen', 'exited fullscreen')]:
            with self.subTest(reason=reason):
                paused = self.session(a, 'pause', reason=reason)
                self.assertEqual(paused.status_code, 200)
                self.assertIn(description, paused.json['attempt']['reason'])
                self.assertEqual(self.session(a).json['attempt']['status'], 'paused')
                saved = lab_exams.current(self.stored(a), self.student_email)
                self.assertIn(description, saved['events'][-1]['reason'])
                self.control(a, 'resume', email=self.student_email)
                self.assertEqual(self.session(a).json['attempt']['status'], 'active')

    def test_reloaded_or_competing_tab_pauses_and_requires_teacher_handoff(self):
        a = self.create(); self.start(a)
        self.assertEqual(self.session(a, tab='b'*32).json['attempt']['status'], 'paused')
        self.assertEqual(self.session(a, 'heartbeat', tab='b'*32).status_code, 403)
        self.control(a, 'resume', email=self.student_email)
        self.assertEqual(self.session(a, tab='b'*32).json['attempt']['status'], 'active')
        self.assertEqual(self.session(a, 'heartbeat').status_code, 403)

    def test_expired_heartbeat_is_durable_and_duration_excludes_pause(self):
        a = self.create(); self.start(a)
        saved = self.stored(a); attempt = lab_exams.current(saved, self.student_email)
        attempt['heartbeatAt'] = time.time()-100
        attempt['activeSince'] = time.time()-110
        eagle._save_assignment(saved)
        state = self.client.get('/api/lab-exams/session', headers=self.student_headers)
        self.assertEqual(state.json['exam']['status'], 'paused')
        attempt = lab_exams.current(self.stored(a), self.student_email)
        self.assertLess(attempt['durationSeconds'], 46)
        self.assertIn('heartbeat', attempt['events'][0]['reason'])

    def test_multi_select_exact_set_and_manual_grading_with_highest_retest(self):
        a = self.create(); self.start(a)
        self.assertIsNone(self.submit(a).json['quizScore'])
        self.assertEqual(lab_exams.current(self.stored(a), self.student_email)['score'], 5)
        self.assertEqual(self.session(a).status_code, 403)
        saved = self.stored(a); attempt = lab_exams.current(saved, self.student_email)
        self.assertTrue(attempt['gradingPending'])
        grade = {'email': self.student_email, 'attemptId': attempt['id'], 'questionId': 'code', 'score': 5, 'revision': attempt.get('gradingRevision', 0)}
        url=f'/api/lab-exams/{a["id"]}/grade'
        self.assertEqual(self.client.post(url, headers=self.teacher_headers, json=grade).status_code, 200)
        self.assertEqual(self.client.post(url, headers=self.teacher_headers, json=grade).status_code, 409)
        self.assertEqual(self.control(a, 'release_scores', email=self.student_email).status_code, 200)
        self.control(a, 'retest', email=self.student_email)
        self.assertEqual(self.session(a).status_code, 200)
        view=self.client.get(f'/api/lab-reports/{a["id"]}/report',headers=self.exam_headers)
        self.assertEqual(view.json['savedResponses'],[])
        self.assertEqual(self.drafts.get(a['id'],self.student_email)['responses'],[])
        self.assertIsNone(self.submit(a, self.responses([0])).json['quizScore'])
        self.assertEqual(lab_exams.current(self.stored(a), self.student_email)['score'], 2)
        saved = self.stored(a); summary=lab_exams.student_summary(saved, self.student_email)
        self.assertEqual(summary['bestScore'], 10)
        self.assertTrue(summary['gradingPending'])
        attempts=lab_exams.record(saved, self.student_email)['attempts']
        self.assertEqual(len(attempts), 2)
        self.assertEqual(attempts[0]['responses'][0]['answer'], 'print(input())')
        self.assertEqual(attempts[0]['score'], 10)

    def test_student_unlock_before_class_and_close_preserves_work(self):
        a=self.create()
        self.control(a,'unlock',email=self.student_email)
        self.assertEqual(self.session(a).status_code,200)
        result=self.client.put(f'/api/lab-reports/{a["id"]}/draft',headers=self.exam_headers,json={'revision':0,'responses':self.responses()})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.control(a,'close_student',email=self.student_email).status_code,200)
        self.assertEqual(self.session(a).status_code,403)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(attempt['status'],'closed')
        self.assertEqual(attempt['score'],5)
        self.assertEqual(len(attempt['responses']),3)
        self.assertEqual(self.client.get('/api/lab-exams/session',headers=self.student_headers).json['exam'],None)

    def test_class_close_closes_paused_attempt_and_revokes_individual_unlock(self):
        a=self.create();self.start(a);self.session(a,'pause',reason='blur')
        self.control(a,'unlock',email=self.student_email)
        self.assertEqual(self.control(a,'close').status_code,200)
        self.assertEqual(self.session(a).status_code,403)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['status'],'closed')

    def test_ownership_current_membership_and_server_validation(self):
        a=self.create()
        self.assertEqual(self.client.post(f'/api/lab-exams/{a["id"]}/teacher',headers=self.student_headers,json={'action':'open'}).status_code,403)
        self.assertEqual(self.control(a,'unlock',email='other@example.test').status_code,400)
        self.start(a)
        for bad in ([True], [0,0], [3], '0'):
            self.assertEqual(self.submit(a,self.responses(bad)).status_code,400)
        saved=self.stored(a)
        saved['quiz']['questions'][1]['correctAnswers']=[100]
        self.assertTrue(eagle._lab_report_quiz_error(saved['quiz']))
        unchanged=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':self.stored(a)['quiz'], 'task':'Updated description'})
        self.assertEqual(unchanged.status_code,200)
        changed=copy.deepcopy(self.questions);changed[0]['question']='A different exam question'
        update=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':{'questions':changed}})
        self.assertEqual(update.status_code,409)
        moved=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'classId':self.class_two})
        self.assertEqual(moved.status_code,409)

    def test_coding_run_isolated_and_main_ide_run_denied_during_exam(self):
        a=self.create();self.start(a)
        with eagle.app.test_request_context('/'):
            context,error=eagle._resolve_execution_context({'user_token':self.student_token,'language':'python','labReport':{'assignmentId':a['id'],'questionId':'code','clientId':self.tab}},'exam-fixture')
            self.assertIsNone(error)
            self.assertIsNone(context['allowed_root'])
            self.assertIsNone(context['run_dir'])
            context,error=eagle._resolve_execution_context({'user_token':self.student_token},'exam-fixture')
            self.assertIsNone(context)
            self.assertIn('exam',error)
        eagle._socket_sid_info.pop('exam-fixture',None)

    def test_summary_reports_saved_progress_without_polling_source_or_keys(self):
        a=self.create();self.start(a)
        self.drafts.save(a['id'],self.student_email,self.responses(),0)
        response=self.client.get(f'/api/lab-exams/{a["id"]}/teacher?summary=1',headers=self.teacher_headers)
        self.assertEqual(response.status_code,200,response.json)
        attempt=response.json['students'][0]['attempts'][0]
        self.assertEqual(attempt['answeredCount'],3)
        self.assertEqual(attempt['questionCount'],3)
        self.assertEqual(attempt['progress'],[True,True,True])
        self.assertNotIn('quiz',attempt);self.assertNotIn('responses',attempt)
        self.assertNotIn('starterCode',response.text);self.assertNotIn('correctAnswers',response.text)
        url=f'/api/lab-exams/{a["id"]}/attempts/{attempt["id"]}?student_email={self.student_email}'
        review=self.client.get(url,headers=self.teacher_headers)
        self.assertEqual(review.status_code,200)
        self.assertEqual(review.json['attempt']['responses'][0]['answer'],'print(input())')
        self.assertEqual(self.client.get(url,headers=self.student_headers).status_code,403)

    def test_resume_approval_does_not_consume_a_lease_before_student_returns(self):
        a=self.create();self.start(a);self.session(a,'pause',reason='hidden')
        self.control(a,'resume',email=self.student_email)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(attempt['status'],'paused');self.assertTrue(attempt['resumeAllowed'])
        later=time.time()+120
        with patch('lab_exams.time.time',return_value=later):
            resumed=self.session(a)
            self.assertEqual(resumed.json['attempt']['status'],'active')
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(attempt['heartbeatAt'],later)
        self.assertLess(attempt['durationSeconds'],2)

    def test_exam_options_are_server_normalized_and_standard_cannot_be_exam(self):
        bad=self.client.post('/api/assignments/create',headers=self.teacher_headers,json={'name':'Invalid standard exam','classId':self.class_one,'assignmentType':'standard','examMode':True})
        self.assertEqual(bad.status_code,400)
        standard=fixtures.AssignmentWorkflowTestCase.create_assignment(self)
        update=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':standard['id'],'examMode':True})
        self.assertEqual(update.status_code,400)
        a=self.create()
        update=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'dueAt':'2099-01-01T00:00:00Z','allowGroupSubmission':True,'allowMultiFileSubmission':True,'maxFileSubmissions':5,'quizSettings':{'maxSubmissions':8}})
        self.assertEqual(update.status_code,200,update.json)
        stored=self.stored(a)
        self.assertEqual(stored['dueAt'],'');self.assertEqual(stored['maxFileSubmissions'],0)
        self.assertEqual(stored['quizSettings']['maxSubmissions'],0)
        self.assertFalse(stored['allowGroupSubmission']);self.assertFalse(stored['allowMultiFileSubmission'])

    def test_diagram_code_runs_use_the_exam_question_and_no_personal_workspace(self):
        self.questions.append({'id':'drawing','type':'diagram_response','question':'Draw a process','points':4,'codeLanguage':'javascript','diagram':{'version':1,'nodes':[],'wires':[]}})
        a=self.create();self.start(a)
        payload={'user_token':self.student_token,'language':'python','labReport':{'assignmentId':a['id'],'questionId':'drawing','clientId':self.tab}}
        with eagle.app.test_request_context('/'):
            context,error=eagle._resolve_execution_context(payload,'exam-diagram')
            self.assertIsNone(error);self.assertIsNone(context['allowed_root']);self.assertIsNone(context['run_dir'])
            payload['file_path']='private.py'
            self.assertIsNone(eagle._resolve_execution_context(payload,'exam-diagram')[0])
        eagle._socket_sid_info.pop('exam-diagram',None)

    def test_invalid_exam_control_payloads_are_rejected_without_internal_errors(self):
        a=self.create()
        for path in ('session','teacher','grade'):
            headers=self.student_headers if path=='session' else self.teacher_headers
            response=self.client.post(f'/api/lab-exams/{a["id"]}/{path}',headers=headers,json=[])
            self.assertEqual(response.status_code,400,response.json)

    def test_previous_class_members_keep_reviewable_attempts_and_can_be_closed(self):
        a=self.create();self.start(a)
        classes=eagle._load_classes();classes['classes'][0]['students'].remove(self.student_email);eagle._save_classes(classes)
        result=self.client.get(f'/api/lab-exams/{a["id"]}/teacher?summary=1',headers=self.teacher_headers)
        student=next(s for s in result.json['students'] if s['email']==self.student_email)
        self.assertFalse(student['enrolled']);self.assertEqual(len(student['attempts']),1)
        self.assertEqual(self.control(a,'close_student',email=self.student_email).status_code,200)

    def test_pause_keeps_latest_work_when_an_autosave_just_committed(self):
        a=self.create();self.start(a)
        self.drafts.save(a['id'],self.student_email,self.responses(),0)
        newer=self.responses();newer[0]['answer']='print("latest work at focus loss")'
        paused=self.session(a,'pause',reason='blur',revision=0,responses=newer)
        self.assertEqual(paused.status_code,200,paused.json)
        saved=self.drafts.get(a['id'],self.student_email)
        self.assertEqual(saved['revision'],2)
        self.assertEqual(saved['responses'][0]['answer'],newer[0]['answer'])

    def grade_code(self, assignment, score=5):
        attempt = lab_exams.current(self.stored(assignment), self.student_email)
        result = self.client.post(f'/api/lab-exams/{assignment["id"]}/grade', headers=self.teacher_headers,
                                 json={'email': self.student_email, 'attemptId': attempt['id'], 'questionId': 'code', 'score': score, 'revision': attempt.get('gradingRevision', 0)})
        self.assertEqual(result.status_code, 200, result.json)

    def test_scores_are_private_until_release_and_review_is_read_only_without_keys(self):
        a = self.create(); self.start(a); self.submit(a)
        review = f'/api/lab-exams/{a["id"]}/review'
        self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 403)
        self.assertEqual(self.control(a, 'release_scores').status_code, 400)
        self.grade_code(a)
        private = eagle._student_assignment_payload(self.stored(a), self.student_email, include_submission=True)
        self.assertIsNone(private['exam']['bestScore'])
        self.assertIsNone(private['studentSubmissionSummary']['quizScore'])
        self.assertIsNone(private['studentSubmission']['totalScore'])
        self.assertEqual(self.client.get(f'/api/quiz/report/{a["id"]}', headers=self.student_headers).status_code, 403)
        self.assertEqual(self.control(a, 'release_scores').status_code, 200)
        released = self.client.get(review, headers=self.student_headers)
        self.assertEqual(released.status_code, 200, released.json)
        self.assertTrue(released.json['readOnly']); self.assertEqual(released.json['score'], 10)
        self.assertNotIn('correctAnswer', released.text); self.assertNotIn('acceptedAnswers', released.text)
        self.assertEqual(released.json['savedResponses'][0]['answer'], 'print(input())')
        self.assertEqual(released.json['savedResponses'][0]['pointsEarned'], 5)
        self.assertEqual(self.client.put(f'/api/lab-reports/{a["id"]}/draft', headers=self.exam_headers, json={'revision': 0, 'responses': self.responses()}).status_code, 403)
        self.assertEqual(self.client.get(review, headers=self.teacher_headers).status_code, 403)

    def test_hiding_or_editing_released_grades_revokes_student_results(self):
        a = self.create(); self.start(a); self.submit(a); self.grade_code(a)
        review = f'/api/lab-exams/{a["id"]}/review'
        self.control(a, 'release_scores')
        self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 200)
        self.grade_code(a, 4)
        self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 403)
        self.assertIsNone(lab_exams.student_summary(self.stored(a), self.student_email)['bestScore'])
        self.control(a, 'release_scores'); self.control(a, 'hide_scores')
        self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 403)
        self.assertEqual(self.client.get(f'/api/quiz/report/{a["id"]}', headers=self.student_headers).status_code, 403)

    def test_release_controls_score_lists_and_mastery_even_with_cached_teacher_reports(self):
        a = self.create()
        saved = self.stored(a); saved['skillTags'] = ['Exam mastery']; eagle._save_assignment(saved)
        self.start(a); self.submit(a); self.grade_code(a)
        # Seed the teacher cache with private, fully graded work first.
        teacher = self.client.get(f'/api/teacher/classes/{self.class_one}/mastery', headers=self.teacher_headers)
        self.assertEqual(teacher.status_code, 200)
        scores = lambda: self.client.post('/api/assignments/student-scores', headers=self.student_headers).json['scores']
        mastery = lambda: next(s for s in self.client.get(f'/api/student/mastery?classId={self.class_one}', headers=self.student_headers).json['report']['skills'] if s['name'] == 'Exam mastery')['score']
        self.assertFalse(any(s['assignmentId'] == a['id'] for s in scores()))
        self.assertIsNone(mastery())
        self.control(a, 'release_scores')
        self.assertEqual(next(s for s in scores() if s['assignmentId'] == a['id'])['quizScore'], 10)
        self.assertEqual(mastery(), 100)
        self.control(a, 'hide_scores')
        self.assertIsNone(mastery())
        self.assertFalse(any(s['assignmentId'] == a['id'] for s in scores()))

    def test_unsubmit_returns_answers_and_preserves_the_original_attempt(self):
        a = self.create(); self.start(a); self.submit(a); self.grade_code(a)
        original = copy.deepcopy(lab_exams.current(self.stored(a), self.student_email))
        self.assertEqual(self.control(a, 'unsubmit', email=self.student_email).status_code, 200)
        self.assertIsNone(lab_exams.pending(self.stored(a), self.student_email))
        self.assertTrue(lab_exams.student_summary(self.stored(a), self.student_email)['returnedForChanges'])
        availability = self.client.get(f'/api/lab-exams/{a["id"]}/availability', headers=self.student_headers)
        self.assertTrue(availability.json['exam']['returnedForChanges'])
        self.assertNotIn('responses', availability.text); self.assertNotIn('quiz', availability.text)
        resumed = self.session(a)
        self.assertEqual(resumed.status_code, 200, resumed.json)
        self.assertEqual(resumed.json['attempt']['status'], 'active')
        draft = self.drafts.get(a['id'], self.student_email)
        self.assertEqual(draft['responses'][0]['answer'], original['responses'][0]['answer'])
        self.assertNotIn('manualScore', draft['responses'][0])
        self.assertEqual(self.control(a, 'unsubmit', email=self.student_email).status_code, 400)
        self.submit(a)
        attempts = lab_exams.record(self.stored(a), self.student_email)['attempts']
        self.assertEqual(attempts[0], original)
        self.assertNotEqual(attempts[1]['id'], original['id'])
        self.assertEqual(attempts[1]['returnedFromAttemptId'], original['id'])
        self.assertTrue(attempts[1]['gradingPending'])

    def test_released_review_checks_membership_ownership_and_pending_attempts(self):
        a = self.create(); self.start(a); self.submit(a); self.grade_code(a); self.control(a, 'release_scores')
        review = f'/api/lab-exams/{a["id"]}/review'
        self.assertEqual(self.client.get(review+'?attemptId='+('f'*32), headers=self.student_headers).status_code, 403)
        self.assertEqual(self.client.post(f'/api/lab-exams/{a["id"]}/teacher', headers=self.student_headers, json={'action': 'release_scores'}).status_code, 403)
        self.control(a, 'retest', email=self.student_email); self.session(a)
        self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 423)
        self.control(a, 'close')
        with patch.object(eagle, '_user_in_class', return_value=False):
            self.assertEqual(self.client.get(review, headers=self.student_headers).status_code, 403)

    def test_an_exam_requires_a_response_question(self):
        for quiz in (None,{'questions':[]},{'questions':[{'id':'intro','type':'text_box','question':'Instructions only'}]}):
            result=self.client.post('/api/assignments/create',headers=self.teacher_headers,json={'name':'Empty exam','classId':self.class_one,'assignmentType':'lab_report','examMode':True,'quiz':quiz})
            self.assertEqual(result.status_code,400,result.json)

    def test_incomplete_exam_accepts_missing_questions_and_empty_diagrams(self):
        self.questions.append({'id':'diagram','type':'diagram_response','question':'Draw a process','points':4})
        a=self.create();self.start(a)
        result=self.submit(a,[{'questionId':'single','answer':None},{'questionId':'diagram','answer':None}])
        self.assertEqual(result.status_code,200,result.json)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(len(attempt['responses']),4)
        self.assertEqual(attempt['score'],0)
        self.assertTrue(attempt['gradingPending'])

    def test_randomized_choice_mapping_stays_private_and_survives_draft_submit_and_review(self):
        a=self.create();saved=self.stored(a)
        saved.update(examRandomizeQuestions=True,examRandomizeChoices=True)
        eagle._save_assignment(saved)
        class Reverse:
            def shuffle(self,values):values.reverse()
        with patch.object(lab_exams.secrets,'SystemRandom',return_value=Reverse()):
            self.start(a)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual([q['id'] for q in attempt['quiz']['questions']],['single','choice','code'])
        view=self.client.get(f'/api/lab-reports/{a["id"]}/report',headers=self.exam_headers)
        self.assertEqual(view.json['quiz']['questions'][0]['options'],['Ethernet','Python'])
        self.assertNotIn('correctAnswer',view.text);self.assertNotIn('choiceOrder',view.text)
        answers=lab_exams.mapped_responses(attempt,self.responses(),display=True)
        draft=self.client.put(f'/api/lab-reports/{a["id"]}/draft',headers=self.exam_headers,json={'revision':0,'responses':answers})
        self.assertEqual(draft.status_code,200,draft.json)
        self.assertEqual(draft.json['data']['responses'],self.client.get(f'/api/lab-reports/{a["id"]}/draft',headers=self.exam_headers).json['data']['responses'])
        self.assertEqual(self.submit(a,answers).status_code,200)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],5)
        self.grade_code(a);self.control(a,'release_scores')
        review=self.client.get(f'/api/lab-exams/{a["id"]}/review',headers=self.student_headers)
        response=next(r for r in review.json['savedResponses'] if r['questionId']=='single')
        question=next(q for q in review.json['quiz']['questions'] if q['id']=='single')
        self.assertEqual(question['options'][response['answer']],'Python')
        original=copy.deepcopy(lab_exams.current(self.stored(a),self.student_email))
        self.control(a,'unsubmit',email=self.student_email);self.session(a)
        returned=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(returned['choiceOrder'],original['choiceOrder'])
        self.assertEqual(returned['quiz'],original['quiz'])

    def test_pause_log_counts_only_actual_pauses_and_reports_are_owner_only(self):
        a=self.create();self.start(a)
        self.session(a,'pause',reason='blur');self.control(a,'resume',email=self.student_email);self.session(a)
        self.session(a,'pause',reason='leave');self.control(a,'close')
        log=f'/api/lab-exams/{a["id"]}/pause-log?student_email={self.student_email}'
        result=self.client.get(log,headers=self.teacher_headers)
        self.assertEqual(result.json['total'],2);self.assertEqual(len(result.json['events']),2)
        for path in [log,f'/api/lab-exams/{a["id"]}/export.csv',f'/api/lab-exams/{a["id"]}/export.pdf']:
            self.assertEqual(self.client.get(path,headers=self.student_headers).status_code,403)
        exported=self.client.get(f'/api/lab-exams/{a["id"]}/export.csv',headers=self.teacher_headers)
        self.assertEqual(exported.status_code,200);self.assertIn('attachment;',exported.headers['Content-Disposition'])
        self.assertIn('no-store',exported.headers['Cache-Control']);self.assertIn(self.student_email,exported.text)
        anonymous=self.client.get(f'/api/lab-exams/{a["id"]}/export.csv?presentation_seed='+('a'*32),headers=self.teacher_headers)
        self.assertNotIn(self.student_email,anonymous.text)
        invalid=self.client.get(f'/api/lab-exams/{a["id"]}/export.csv?presentation_seed=invalid',headers=self.teacher_headers)
        self.assertEqual(invalid.status_code,400)

    def test_filtered_analytics_and_export_validate_owner_roster_and_attempt(self):
        a=self.create();self.start(a);self.submit(a);self.grade_code(a)
        base=f'/api/lab-exams/{a["id"]}'
        options={'studentEmails':[self.student_email],'scopeLabel':'Submitted students'}
        result=self.client.post(base+'/analytics',headers=self.teacher_headers,json=options)
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(result.json['analytics']['statistics']['count'],1)
        self.assertNotIn('responses',result.text);self.assertNotIn('correctAnswer',result.text)
        self.assertIn('no-store',result.headers['Cache-Control'])
        self.assertEqual(self.client.post(base+'/analytics',headers=self.student_headers,json=options).status_code,403)
        empty=self.client.post(base+'/analytics',headers=self.teacher_headers,json={'studentEmails':[]})
        self.assertEqual(empty.json['analytics']['statistics']['count'],0)
        csv=self.client.post(base+'/export.csv',headers=self.teacher_headers,json={'studentEmails':[]})
        self.assertNotIn(self.student_email,csv.text)
        for invalid in [{'studentEmails':['other@example.test']},{'studentEmails':{}},{'status':[]},{'attemptSelection':[]},{'attemptSelection':{self.student_email:'unknown'}},{'presentation_seed':[]},{'includeHistory':'yes'}]:
            result=self.client.post(base+'/analytics',headers=self.teacher_headers,json=invalid)
            self.assertEqual(result.status_code,400,(invalid,result.text))

    def test_student_pdf_is_scoped_to_a_completed_attempt_and_grading_access(self):
        import re
        import lab_exam_reports

        exam = self.create()
        attempt = self.start(exam)
        base = f'/api/lab-exams/{exam["id"]}'
        options = {'studentEmail': self.student_email, 'attemptId': attempt['id']}
        path = base + '/student-report.pdf'
        self.assertEqual(self.client.post(path, headers=self.teacher_headers, json=options).status_code, 409)
        self.assertEqual(self.client.post(path, headers=self.student_headers, json=options).status_code, 403)
        self.assertEqual(self.submit(exam).status_code, 200)
        self.assertEqual(self.client.post(path, headers=self.teacher_headers, json={**options, 'studentEmail': 'elsewhere@example.test'}).status_code, 404)
        self.assertEqual(self.client.post(path, headers=self.teacher_headers, json={**options, 'presentation_seed': 'a'*32}).status_code, 400)

        analytics = self.client.post(base+'/analytics', headers=self.teacher_headers, json={}).json['analytics']['details']
        self.assertFalse(analytics['prepared'])
        self.assertGreater(sum(item['graded'] for item in analytics['questions']), 0)

        with patch.object(lab_exam_reports, 'pdf_bytes', wraps=lab_exam_reports.pdf_bytes) as render:
            result = self.client.post(path, headers=self.teacher_headers, json=options)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.mimetype, 'application/pdf')
        self.assertIn('attempt-1.pdf', result.headers['Content-Disposition'])
        self.assertIn('no-store', result.headers['Cache-Control'])
        self.assertTrue(result.data.startswith(b'%PDF-'))
        self.assertEqual(len(re.findall(rb'/Type\s*/Page\b', result.data)), 1)
        self.assertTrue(render.call_args.kwargs['student_only'])
        report = render.call_args.args[0]
        self.assertIsNone(report['details']['narrative'])
        student, = report['details']['students']
        self.assertEqual(student['attemptId'], attempt['id'])
        self.assertTrue(any(question['status'] == 'pending' for question in student['questionResults']))
        self.assertTrue(all('answer' not in question for question in student['questionResults']))


if __name__ == '__main__':
    unittest.main()
