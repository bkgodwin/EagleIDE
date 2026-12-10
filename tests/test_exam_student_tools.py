"""Authoritative reading preferences, practice policy and reduced heartbeat I/O."""
import time
import unittest
from unittest.mock import patch
import test_lab_exams as fixtures
import lab_exams

eagle = fixtures.eagle


class ExamStudentToolsTests(unittest.TestCase):
    setUp = fixtures.LabExamTests.setUp
    tearDown = fixtures.LabExamTests.tearDown
    teacher_headers = fixtures.LabExamTests.teacher_headers
    student_headers = fixtures.LabExamTests.student_headers
    create = fixtures.LabExamTests.create
    control = fixtures.LabExamTests.control
    session = fixtures.LabExamTests.session
    start = fixtures.LabExamTests.start
    stored = fixtures.LabExamTests.stored
    responses = fixtures.LabExamTests.responses
    submit = fixtures.LabExamTests.submit
    grade_code = fixtures.LabExamTests.grade_code

    def test_reading_preferences_are_validated_private_and_persist_during_exams(self):
        url = '/api/lab-exams/preferences'
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.client.get(url, headers=self.student_headers).json['preferences'], {'font': 'arial', 'size': 18})
        for data in ({'font': [], 'size': 20}, {'font': 'script', 'size': 20}, {'font': 'arial', 'size': True}, {'font': 'arial', 'size': 500}, {'font': 'arial', 'size': 20, 'email': self.teacher_email}):
            self.assertEqual(self.client.post(url, headers=self.student_headers, json=data).status_code, 400)
        a = self.create(); self.start(a)
        settings = {'font': 'verdana', 'size': 24}
        self.assertEqual(self.client.post(url, headers=self.exam_headers, json=settings).status_code, 200)
        self.assertEqual(self.client.get(url, headers=self.exam_headers).json['preferences'], settings)
        self.assertEqual(self.client.get(url, headers=self.teacher_headers).json['preferences'], {'font': 'arial', 'size': 18})
        self.assertEqual(lab_exams.current(self.stored(a), self.student_email)['status'], 'active')

    def test_start_bundles_only_selected_keyless_questions_and_own_draft(self):
        a = self.create(); self.start(a)
        result = self.session(a)
        self.assertTrue(result.json['examMode'])
        self.assertEqual(len(result.json['quiz']['questions']), 3)
        self.assertNotIn('correctAnswer', result.text)
        self.assertNotIn('acceptedAnswers', result.text)
        self.assertEqual(result.json['draft']['responses'], [])
        self.assertEqual(self.session(a, tab='b'*32).json['attempt']['status'], 'paused')
        self.assertNotIn('quiz', self.session(a).json)

    def test_heartbeats_share_checkpoint_without_weakening_expiry_or_tab_authority(self):
        a = self.create(); self.start(a)
        now = time.time()
        with patch.object(eagle, '_save_assignment', wraps=eagle._save_assignment) as save:
            for offset in (2, 4, 8, 12, 16, 19):
                with patch.object(lab_exams.time, 'time', return_value=now+offset):
                    self.assertEqual(self.session(a, 'heartbeat').status_code, 200)
            self.assertEqual(save.call_count, 0, 'No full exam rewrite for ordinary heartbeats')
            with patch.object(lab_exams.time, 'time', return_value=now+21):
                self.assertEqual(self.session(a, 'heartbeat').status_code, 200)
            self.assertEqual(save.call_count, 1)
        self.assertEqual(self.session(a, 'heartbeat', tab='b'*32).status_code, 403)
        with patch.object(lab_exams.time, 'time', return_value=now+60):
            self.assertEqual(self.session(a, 'heartbeat').json['attempt']['status'], 'paused')

    def test_practice_setting_ignores_focus_signals_but_preserves_manual_and_teacher_locks(self):
        a = self.create()
        self.assertEqual(self.client.post('/api/assignments/update', headers=self.teacher_headers, json={'assignmentId': a['id'], 'examPauseOnViolation': False}).status_code, 200)
        self.start(a)
        for reason in ('blur', 'hidden', 'offline', 'fullscreen', 'split_screen', 'pagehide', 'navigation', 'clipboard'):
            result = self.session(a, 'pause', reason=reason)
            self.assertEqual(result.json['attempt']['status'], 'active', reason)
            self.assertFalse(result.json['attempt']['pauseOnViolation'])
        self.assertEqual(self.client.get('/api/files/list', headers=self.exam_headers).status_code, 423)
        self.assertEqual(self.session(a, 'heartbeat', tab='c'*32).status_code, 403)
        self.assertEqual(self.session(a, 'pause', reason='leave').json['attempt']['status'], 'paused')
        self.assertEqual(self.control(a, 'lock', email=self.student_email).status_code, 200)
        self.assertEqual(self.session(a).status_code, 403)

    def test_expiring_another_student_forces_a_durable_checkpoint(self):
        import copy
        a = self.create(); self.start(a)
        assignment = self.stored(a)
        other = copy.deepcopy(lab_exams.current(assignment, self.student_email))
        other.update(id='f'*32, clientId='f'*32, heartbeatAt=time.time()-40)
        assignment['examStudents'][self.missing_email] = {'access': 'inherit', 'attempts': [other]}
        self.assertTrue(eagle._save_assignment(assignment))
        self.assertEqual(self.session(a, 'heartbeat').status_code, 200)
        self.assertEqual(lab_exams.current(self.stored(a), self.missing_email)['status'], 'paused')

    def test_released_review_discloses_correct_display_options_and_question_scores_only_after_release(self):
        a = self.create(); self.start(a); self.submit(a)
        attempt = lab_exams.current(self.stored(a), self.student_email)
        self.grade_code(a, 4)
        url = f'/api/lab-exams/{a["id"]}/review'
        self.assertEqual(self.client.get(url, headers=self.student_headers).status_code, 403)
        self.assertEqual(self.control(a, 'release_scores').status_code, 200)
        review = self.client.get(url, headers=self.student_headers)
        self.assertEqual(review.status_code, 200, review.json)
        questions = {q['id']: q for q in review.json['quiz']['questions']}
        self.assertEqual(questions['choice']['reviewCorrectOptions'], [0, 1])
        self.assertEqual(questions['single']['reviewCorrectOptions'], [0])
        self.assertNotIn('correctAnswer', review.text)
        self.assertTrue(all('pointsEarned' in r for r in review.json['savedResponses']))
