"""Released HTML reports, private ZIP exports, and continuously adjusted curves."""
import io
import json
import re
import unittest
import zipfile
from unittest.mock import patch

import lab_exams
import lab_exam_reports
import test_exam_builder as fixtures

eagle = fixtures.eagle


class ExamReportReleaseTests(unittest.TestCase):
    setUp = fixtures.ExamBuilderTests.setUp
    tearDown = fixtures.ExamBuilderTests.tearDown
    create = fixtures.ExamBuilderTests.create
    teacher_headers = fixtures.ExamBuilderTests.teacher_headers
    student_headers = fixtures.ExamBuilderTests.student_headers
    stored = fixtures.ExamBuilderTests.stored
    control = fixtures.ExamBuilderTests.control

    def exam(self, name='Report exam'):
        return self.create(name=name, examQuestionCount=2, quiz={'questions': [
            {'id': name, 'type': 'multiple_choice', 'question': 'Question '+name,
             'options': ['Correct', 'Incorrect'], 'correctAnswer': 0, 'points': 1}
            for name in ('a', 'b')]})

    def submit(self, exam, correct, email=None):
        email = email or self.student_email
        token = self.student_token if email == self.student_email else 'report-second'
        if email != self.student_email:
            eagle._student_tokens[token] = {**eagle._student_tokens[self.student_token], 'email': email, 'name': 'Student Two'}
            self.addCleanup(eagle._student_tokens.pop, token, None)
        headers = {'X-User-Token': token, 'X-Exam-Client': self.tab}
        base = '/api/lab-exams/'+exam['id']
        result = self.client.post(base+'/session', headers=headers, json={'action':'start', 'clientId':self.tab})
        self.assertEqual(result.status_code, 200, result.json)
        attempt = lab_exams.current(self.stored(exam), email)
        responses = [{'questionId':q['id'], 'answer':attempt['choiceOrder'][q['id']].index(0 if q['id'] in correct else 1)}
                     for q in attempt['quiz']['questions']]
        result = self.client.post('/api/quiz/submit', headers=headers, json={'assignmentId':exam['id'], 'quizResponses':responses})
        self.assertEqual(result.status_code, 200, result.json)
        return attempt['id']

    def post(self, exam, route, data=None, headers=None):
        return self.client.post('/api/lab-exams/'+exam['id']+'/'+route, headers=headers or self.teacher_headers, json=data or {})

    def test_zip_contains_separate_single_page_pdfs_for_selected_completed_group(self):
        exam = self.exam(); self.control(exam, 'open')
        first = self.submit(exam, ['a'])
        self.submit(exam, ['a','b'], self.missing_email)
        with patch.object(lab_exam_reports, 'pdf_bytes', wraps=lab_exam_reports.pdf_bytes) as render:
            result = self.post(exam, 'student-reports.zip')
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.mimetype, 'application/zip')
        self.assertIn('no-store', result.headers['Cache-Control'])
        with zipfile.ZipFile(io.BytesIO(result.data)) as archive:
            self.assertEqual(len(archive.namelist()), 2)
            for name in archive.namelist():
                pdf = archive.read(name)
                self.assertTrue(pdf.startswith(b'%PDF-'))
                self.assertEqual(len(re.findall(rb'/Type\s*/Page\b', pdf)), 1)
        for call in render.call_args_list:
            self.assertTrue(call.kwargs['student_only'])
            self.assertEqual(len(call.args[0]['details']['students']), 1)
            self.assertIsNone(call.args[0]['details']['narrative'])
        selected = self.post(exam, 'student-reports.zip', {'studentEmails':[self.student_email], 'attemptSelection':{self.student_email:first}})
        with zipfile.ZipFile(io.BytesIO(selected.data)) as archive:
            self.assertEqual(len(archive.namelist()), 1)
        self.assertEqual(self.post(exam, 'student-reports.zip', {'studentEmails':[]}).status_code, 400)
        self.assertEqual(self.post(exam, 'student-reports.zip', {'presentation_seed':'a'*32}).status_code, 400)
        self.assertEqual(self.post(exam, 'student-reports.zip', headers=self.student_headers).status_code, 403)

    def test_released_report_exposes_own_evidence_and_anonymous_distribution_then_revokes(self):
        exam = self.exam(); self.control(exam, 'open')
        own = self.submit(exam, ['a'])
        peer = self.submit(exam, ['a','b'], self.missing_email)
        path = '/api/lab-exams/'+exam['id']+'/student-report'
        self.assertEqual(self.client.get(path, headers=self.student_headers).status_code, 403)
        self.assertEqual(self.post(exam, 'release-reports', {'release':True}, self.student_headers).status_code, 403)
        self.assertEqual(self.post(exam, 'release-reports', {'release':True,'presentation_seed':'a'*32}).status_code, 400)
        result = self.post(exam, 'release-reports', {'release':True,'studentEmails':[self.student_email]})
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(result.json['count'], 1)
        self.post(exam, 'curve', {'revision':0,'curve':{'strategy':'additive','amount':10},'preview':False})
        result = self.client.get(path, headers=self.student_headers)
        self.assertEqual(result.status_code, 200, result.json)
        report = result.json
        self.assertIn('no-store', result.headers['Cache-Control'])
        self.assertEqual(report['student']['rawPercent'], 50)
        self.assertEqual(report['student']['percent'], 60)
        self.assertEqual(report['student']['recordedPercent'], 60)
        self.assertEqual(len(report['student']['questionResults']), 2)
        self.assertEqual(len(report['distribution']['cohort']), 2)
        self.assertEqual(sum(row['isOwn'] for row in report['distribution']['cohort']), 1)
        self.assertEqual(report['distribution']['statistics']['mean'], 80)
        serialized = json.dumps(report)
        for secret in [self.missing_email, 'Student Two', peer, 'correctAnswer', 'choiceOrder']:
            self.assertNotIn(secret, serialized)
        self.assertTrue(lab_exams.student_summary(self.stored(exam), self.student_email)['reportAvailable'])
        self.assertEqual(self.client.get(path+'?attemptId='+peer, headers=self.student_headers).status_code, 403)
        self.assertEqual(self.post(exam, 'release-reports', {'release':False,'attemptSelection':{self.student_email:own},'studentEmails':[self.student_email]}).status_code, 200)
        self.assertEqual(self.client.get(path, headers=self.student_headers).status_code, 403)
        self.assertFalse(lab_exams.student_summary(self.stored(exam), self.student_email)['reportAvailable'])

    def test_curve_recalculates_and_analytics_mean_changes_on_new_submission(self):
        for strategy in ('target_mean', 'scale_highest'):
            exam = self.exam(strategy); self.control(exam, 'open')
            self.submit(exam, ['a'])
            applied = self.post(exam, 'curve', {'revision':0,'curve':{'strategy':strategy,'target':70},'preview':False})
            self.assertEqual(applied.status_code, 200, applied.json)
            before = self.post(exam, 'analytics').json['analytics']['statistics']
            self.assertEqual(before['mean'], 70 if strategy=='target_mean' else 100)
            revision = self.stored(exam)['curveRevision']
            self.submit(exam, ['a','b'], self.missing_email)
            current = self.stored(exam)
            self.assertGreater(current['curveRevision'], revision)
            self.assertEqual(current['examCurve'].get('shift', current['examCurve'].get('factor')), -5 if strategy=='target_mean' else 1)
            after = self.post(exam, 'analytics').json['analytics']['statistics']
            self.assertEqual(after['count'], 2)
            self.assertEqual(after['mean'], 70 if strategy=='target_mean' else 75)
            self.control(exam, 'close')

    def test_active_exam_allows_class_metadata_needed_for_execution_session_restore(self):
        exam = self.exam(); self.control(exam, 'open')
        started = self.client.post('/api/lab-exams/'+exam['id']+'/session', headers=self.student_headers, json={'action':'start','clientId':self.tab})
        self.assertEqual(started.status_code, 200)
        result = self.client.get('/api/classes/current', headers=self.student_headers)
        self.assertEqual(result.status_code, 200, result.json)
        self.assertEqual(self.client.get('/api/files', headers=self.student_headers).status_code, 423)


if __name__ == '__main__':
    unittest.main()
