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
            'assignmentType': 'lab_report', 'examMode': exam, 'quiz': {'questions': self.questions}, 'quizSettings': {'maxSubmissions': 1}})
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
        self.assertEqual(self.submit(a).json['quizScore'], 5)
        self.assertEqual(self.session(a).status_code, 403)
        saved = self.stored(a); attempt = lab_exams.current(saved, self.student_email)
        self.assertTrue(attempt['gradingPending'])
        grade = {'email': self.student_email, 'attemptId': attempt['id'], 'questionId': 'code', 'score': 5, 'revision': attempt.get('gradingRevision', 0)}
        url=f'/api/lab-exams/{a["id"]}/grade'
        self.assertEqual(self.client.post(url, headers=self.teacher_headers, json=grade).status_code, 200)
        self.assertEqual(self.client.post(url, headers=self.teacher_headers, json=grade).status_code, 409)
        self.control(a, 'retest', email=self.student_email)
        self.assertEqual(self.session(a).status_code, 200)
        view=self.client.get(f'/api/lab-reports/{a["id"]}/report',headers=self.exam_headers)
        self.assertEqual(view.json['savedResponses'],[])
        self.assertEqual(self.drafts.get(a['id'],self.student_email)['responses'],[])
        self.assertEqual(self.submit(a, self.responses([0])).json['quizScore'], 2)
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


if __name__ == '__main__':
    unittest.main()
