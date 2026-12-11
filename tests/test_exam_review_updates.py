"""Release privacy, class attempt admission and refresh recovery with private fixtures."""
import unittest

import exam_preview
import lab_exams
import test_exam_workflows as workflows

eagle = workflows.eagle


class ExamReviewUpdatesTests(unittest.TestCase):
    setUp = workflows.ExamWorkflowTests.setUp
    tearDown = workflows.ExamWorkflowTests.tearDown
    teacher_headers = workflows.ExamWorkflowTests.teacher_headers
    student_headers = workflows.ExamWorkflowTests.student_headers
    create = workflows.ExamWorkflowTests.create
    control = workflows.ExamWorkflowTests.control
    session = workflows.ExamWorkflowTests.session
    start = workflows.ExamWorkflowTests.start
    stored = workflows.ExamWorkflowTests.stored
    preview = workflows.ExamWorkflowTests.preview

    def test_solutions_stay_private_until_explicit_release_and_grade_changes_update_it(self):
        questions = [
            {'id': 'code', 'type': 'coding_response', 'question': 'Print two.', 'points': 1,
             'codeLanguage': 'python', 'solutionExplanation': 'print(2)'},
            {'id': 'written', 'type': 'written', 'question': 'Explain two.', 'points': 1,
             'solutionExplanation': 'Two is one plus one.'},
            {'id': 'choice', 'type': 'multiple_choice', 'question': 'Select two.', 'points': 1,
             'options': ['Two', 'One', 'Three'], 'correctAnswer': 0},
            {'id': 'blank', 'type': 'fill_blank', 'question': 'One plus one is ___.', 'points': 1,
             'acceptedAnswers': ['two', '2']},
        ]
        a = self.create(quiz={'questions': questions}, examQuestionCount=4)
        started = self.start(a)
        self.assertNotIn('solutionExplanation', str(started))
        for path in (f'/api/lab-reports/{a["id"]}/report', f'/api/quiz/{a["id"]}'):
            response = self.client.get(path, headers=self.exam_headers)
            self.assertEqual(response.status_code, 423 if '/api/quiz/' in path else 200, response.json)
            self.assertNotIn('solutionExplanation', response.text)
        private = lab_exams.current(self.stored(a), self.student_email)
        responses = [{'questionId': q['id'], 'answer': private['choiceOrder']['choice'].index(0) if q['id'] == 'choice' else 'original response'} for q in private['quiz']['questions']]
        result = self.client.post('/api/quiz/submit', headers=self.exam_headers, json={'assignmentId': a['id'], 'quizResponses': responses})
        self.assertEqual(result.status_code, 200, result.json)
        for qid in ('code', 'written'):
            private = lab_exams.current(self.stored(a), self.student_email)
            result = self.client.post(f'/api/lab-exams/{a["id"]}/grade', headers=self.teacher_headers,
                                     json={'email': self.student_email, 'attemptId': private['id'], 'revision': private['gradingRevision'], 'questionId': qid, 'score': 1})
            self.assertEqual(result.status_code, 200, result.json)
        teacher = self.client.get(f'/api/lab-exams/{a["id"]}/attempts/{private["id"]}?student_email={self.student_email}', headers=self.teacher_headers)
        self.assertIn('print(2)', teacher.text)
        url = f'/api/lab-exams/{a["id"]}/review'
        self.control(a,'close')
        self.assertEqual(self.control(a, 'release_test', includeSolutions='yes').status_code, 400)
        for include in (False, True, False):
            self.assertEqual(self.control(a, 'release_test', includeSolutions=include).status_code, 200)
            view = self.client.get(url, headers=self.student_headers)
            self.assertEqual(view.status_code, 200, view.json)
            quiz = {q['id']: q for q in view.json['quiz']['questions']}
            self.assertEqual('solutionExplanation' in quiz['code'], include)
            self.assertEqual('reviewCorrectOptions' in quiz['choice'], include)
            self.assertEqual('reviewAcceptedAnswers' in quiz['blank'], include)
            if include:
                shown = quiz['choice']['reviewCorrectOptions'][0]
                self.assertEqual(quiz['choice']['options'][shown], 'Two')
                self.assertEqual(quiz['blank']['reviewAcceptedAnswers'], ['two', '2'])
            self.assertIn('original response', view.text)
            self.assertNotIn('correctAnswer', view.text)
        self.assertEqual(self.control(a, 'release_test', includeSolutions=True).status_code, 200)
        private = lab_exams.current(self.stored(a), self.student_email)
        changed = self.client.post(f'/api/lab-exams/{a["id"]}/grade', headers=self.teacher_headers,
                                  json={'email': self.student_email, 'attemptId': private['id'], 'revision': private['gradingRevision'], 'questionId': 'code', 'score': 0})
        self.assertEqual(changed.status_code, 200, changed.json)
        updated=self.client.get(url, headers=self.student_headers)
        self.assertEqual(updated.status_code,200,updated.json)
        self.assertTrue(lab_exams.current(self.stored(a), self.student_email)['solutionsReleased'])

    def test_class_attempt_limit_is_enforced_without_deleting_work_or_individual_retests(self):
        a = self.create()
        self.start(a)
        workflows.ExamWorkflowTests.submit(self, a)
        self.assertEqual(self.session(a).status_code, 403)
        for limit in (True, 0, -1, 101, '2'):
            self.assertEqual(self.control(a, 'set_attempts', attemptLimit=limit).status_code, 400)
        updated = self.control(a, 'set_attempts', attemptLimit=2)
        self.assertEqual(updated.status_code, 200, updated.json)
        self.assertEqual(updated.json['attemptLimit'], 2)
        self.assertTrue(lab_exams.student_summary(self.stored(a), self.student_email)['mayAttempt'])
        self.assertEqual(self.session(a).status_code, 200)
        # Reducing the total preserves the second active attempt and every answer.
        self.assertEqual(self.control(a, 'set_attempts', attemptLimit=1).status_code, 200)
        self.assertEqual(self.session(a, 'heartbeat').json['attempt']['status'], 'active')
        workflows.ExamWorkflowTests.submit(self, a)
        self.assertEqual(len(lab_exams.record(self.stored(a), self.student_email)['attempts']), 2)
        self.assertEqual(self.session(a).status_code, 403)
        self.assertEqual(self.control(a, 'retest', email=self.student_email).status_code, 200)
        self.assertEqual(self.session(a).status_code, 200)
        denied = self.client.post(f'/api/lab-exams/{a["id"]}/teacher', headers=self.student_headers, json={'action': 'set_attempts', 'attemptLimit': 100})
        self.assertEqual(denied.status_code, 403)

    def test_refresh_pauses_preview_restores_auth_and_allows_explicit_resume_or_exit(self):
        a = self.create(examPauseOnViolation=False)
        identity = self.preview(a)
        url = '/api/exams/preview/' + identity
        old = {**self.teacher_headers, 'X-Exam-Client': self.tab}
        self.assertEqual(self.client.get('/api/teacher/classes', headers=self.teacher_headers).status_code, 423)
        new_tab = 'b' * 32
        fresh = {**self.teacher_headers, 'X-Exam-Client': new_tab}
        recovered = self.client.get('/api/exams/preview/session', headers=fresh)
        self.assertEqual(recovered.status_code, 200, recovered.json)
        self.assertEqual(recovered.json['exam']['status'], 'paused')
        self.assertNotIn('quiz', recovered.text)
        self.assertNotIn('responses', recovered.text)
        self.assertEqual(self.client.get('/api/auth/me', headers=self.teacher_headers).status_code, 200)
        self.assertEqual(self.client.get('/api/teacher/classes', headers=self.teacher_headers).status_code, 200)
        resumed = self.client.post(url, headers=fresh, json={'action': 'start', 'clientId': new_tab})
        self.assertEqual(resumed.status_code, 200, resumed.json)
        self.assertEqual(resumed.json['attempt']['status'], 'active')
        self.assertEqual(self.client.post(url, headers=old, json={'action': 'heartbeat', 'clientId': self.tab}).status_code, 403)
        self.assertEqual(self.client.get('/api/teacher/classes', headers=self.teacher_headers).status_code, 423)
        # Pagehide is a pause even for practice previews with focus pauses disabled.
        hidden = self.client.post(url, headers=fresh, json={'action': 'pause', 'reason': 'pagehide', 'clientId': new_tab})
        self.assertEqual(hidden.json['attempt']['status'], 'paused')
        self.assertEqual(self.client.delete(url, headers=fresh).status_code, 200)
        self.assertEqual(self.client.get('/api/teacher/classes', headers=self.teacher_headers).status_code, 200)
        self.assertFalse(self.stored(a).get('examStudents'))
        self.assertIsNone(exam_preview.active_for(eagle, self.teacher_email))

    def test_solution_validation_covers_private_versions(self):
        for solution in (42, 'x' * 20001):
            data = {'name': 'Exam', 'examTopics': 'Math', 'classId': self.class_one, 'assignmentType': 'exam', 'examDate': '2026-12-09',
                    'quiz': {'questions': [{'id': 'q', 'type': 'written', 'question': 'Explain.', 'points': 1,
                                           'versions': [{'type': 'written', 'question': 'Explain differently.', 'points': 1, 'solutionExplanation': solution}]}]}}
            result = self.client.post('/api/assignments/create', headers=self.teacher_headers, json=data)
            self.assertEqual(result.status_code, 400, result.json)

    def test_legacy_exam_creation_also_validates_attempt_limit(self):
        for limit in ('2', True, 0, 101):
            result = self.client.post('/api/assignments/create', headers=self.teacher_headers,
                                     json={'name': 'Legacy exam', 'classId': self.class_one, 'assignmentType': 'lab_report', 'examMode': True,
                                           'examAttemptLimit': limit, 'quiz': {'questions': self.questions}})
            self.assertEqual(result.status_code, 400, result.json)
