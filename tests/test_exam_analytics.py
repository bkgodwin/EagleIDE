"""Question evidence, private routes and AI snapshot protections."""
import copy
import json
import unittest
from unittest.mock import patch

import exam_analytics as analytics
import lab_exam_reports
import test_exam_builder as fixtures

eagle = fixtures.eagle


class CoverageMathTests(unittest.TestCase):
    def test_hard_success_and_failure_have_asymmetric_weight(self):
        self.assertGreater(analytics.weighted([(1, 10), (0, 5)]), 50)
        self.assertGreater(analytics.weighted([(0, 10), (1, 5)]), 50)
        self.assertLess(analytics.weighted([(0, 1), (1, 5)]), 50)
        self.assertEqual(analytics.weighted([(0.5, 5)]), 50)

    def test_ungraded_untested_and_voided_never_count_as_zero(self):
        qs = [{'id': 'a', 'type': 'multiple_choice', 'question': 'A', 'points': 1, 'difficulty': 8},
              {'id': 'b', 'type': 'written', 'question': 'B', 'points': 1, 'difficulty': 5},
              {'id': 'c', 'type': 'multiple_choice', 'question': 'C', 'points': 1, 'difficulty': 5}]
        assignment = {'name': 'Exam', 'quiz': {'questions': qs}}
        entries = [{**{k: x[k] for k in ('id','fingerprint','question','difficulty')}, 'skills':[x['question']], 'topics':['Topic']} for x in analytics.pool(assignment)]
        assignment['examCoverage'] = {'signature': analytics.signature(assignment), 'items': entries}
        attempt = {'id':'try','status':'submitted','gradingPending':True,'score':1,'totalPoints':3,
                   'quiz':{'questions':qs[:2]}, 'responses':[{'questionId':'a','pointsEarned':1}, {'questionId':'b','pointsEarned':0,'manualScore':None}]}
        students = [{'name':'Learner','email':'learner@example.test','enrolled':True,'attempts':[attempt]}]
        report = lab_exam_reports.build(assignment, students)
        result = analytics.analysis(assignment, students, report)
        skills = {x['name']:x for x in result['students'][0]['skills']}
        self.assertEqual(skills['A']['percent'],100)
        self.assertEqual(skills['B']['status'],'pending')
        self.assertEqual(skills['C']['status'],'untested')
        self.assertIsNone(skills['C']['percent'])
        self.assertEqual(result['breakdown']['skills'][2]['students'],0)
        attempt['voidedQuestions'] = ['a']
        result = analytics.analysis(assignment, students, report)
        self.assertEqual(result['students'][0]['skills'][0]['status'], 'untested')
        assignment['quiz']['questions'][0]['question'] = 'Changed'
        self.assertTrue(analytics.analysis(assignment, students, report)['stale'])


class CoverageRoutesTests(unittest.TestCase):
    setUp = fixtures.ExamBuilderTests.setUp
    tearDown = fixtures.ExamBuilderTests.tearDown
    create = fixtures.ExamBuilderTests.create
    teacher_headers = fixtures.ExamBuilderTests.teacher_headers
    student_headers = fixtures.ExamBuilderTests.student_headers

    def test_coverage_atomic_authorized_private_and_exported(self):
        exam = self.create()
        url = '/api/lab-exams/'+exam['id']
        self.assertEqual(self.client.post(url+'/coverage', headers=self.student_headers, json={}).status_code,403)
        cfg = {**eagle._load_config(), 'ai_explainer_enabled': True}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':json.dumps({'skills':['Reasoning'], 'topics':['Foundations']})}) as ai:
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(ai.call_count,7)
        saved = eagle._load_assignment(exam['id'])
        self.assertEqual(len(saved['examCoverage']['items']),7)
        self.assertNotIn('examCoverage', eagle._student_assignment_payload(saved, self.student_email))
        response = self.client.post(url+'/analytics', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,200,response.json)
        self.assertTrue(response.json['analytics']['details']['prepared'])
        original = copy.deepcopy(saved['examCoverage'])
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':'invalid'}):
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,400)
        self.assertEqual(eagle._load_assignment(exam['id'])['examCoverage'],original)

    def test_coverage_rejects_exam_edits_during_generation(self):
        exam = self.create()
        url = '/api/lab-exams/'+exam['id']
        cfg = {**eagle._load_config(), 'ai_explainer_enabled': True}
        def edit(*args, **kwargs):
            current = eagle._load_assignment(exam['id'])
            current['name'] = 'Edited exam'
            self.assertTrue(eagle._save_assignment(current))
            return {'ok':True,'text':'{"skills":["Reasoning"],"topics":["Foundations"]}'}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', side_effect=edit):
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,409)
        self.assertNotIn('examCoverage', eagle._load_assignment(exam['id']))

    def test_report_sends_aggregates_only_and_persists(self):
        exam = self.create()
        url = '/api/lab-exams/'+exam['id']
        cfg = {**eagle._load_config(), 'ai_explainer_enabled': True}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':'{"skills":["Reasoning"],"topics":["Foundations"]}'}):
            self.assertEqual(self.client.post(url+'/coverage',headers=self.teacher_headers,json={}).status_code,200)
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':'Focus on reasoning.'}) as ai:
            response=self.client.post(url+'/analysis-report',headers=self.teacher_headers,json={})
        self.assertEqual(response.status_code,200,response.json)
        self.assertNotIn(self.student_email, ai.call_args.args[2])
        saved=eagle._load_assignment(exam['id'])
        self.assertEqual(saved['examAnalysisReport']['text'],'Focus on reasoning.')
        self.assertNotIn('examAnalysisReport',eagle._student_assignment_payload(saved,self.student_email))
        current=self.client.post(url+'/analytics',headers=self.teacher_headers,json={})
        self.assertFalse(current.json['analytics']['details']['narrative']['stale'])
        filtered=self.client.post(url+'/analytics',headers=self.teacher_headers,json={'studentEmails':[]})
        self.assertTrue(filtered.json['analytics']['details']['narrative']['stale'])
        anon=self.client.post(url+'/analytics',headers=self.teacher_headers,json={'presentation_seed':'a'*32})
        self.assertIsNone(anon.json['analytics']['details']['narrative'])

if __name__ == '__main__':
    unittest.main()
