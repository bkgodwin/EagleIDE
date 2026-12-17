"""Question evidence, private routes and AI snapshot protections."""
import copy
import json
import unittest
from unittest.mock import patch

import exam_analytics as analytics
import lab_exam_reports
import test_exam_builder as fixtures
import test_openrouter_ai as router_fixtures
import openrouter_ai

eagle = fixtures.eagle


class CoverageMathTests(unittest.TestCase):
    def test_label_normalization_deduplicates_before_limit_and_names_change_atomically(self):
        names={'reasoning':'Reasoning'}
        self.assertEqual(analytics.parse_tags({'coverage':[' Reasoning ','reasoning','',{'label':'New topic'}]*3},names),['Reasoning','New topic'])
        self.assertEqual(analytics.parse_tags({'skills':['Reasoning']},names),['Reasoning'])
        self.assertEqual(analytics.parse_tags({'result':{'coverage':'New topic'}},names),['New topic'])
        before=dict(names)
        for value in ({'coverage':[]},{'coverage':[str(i) for i in range(9)]},{'coverage':['Valid',None]},{'coverage':['x'*81]}):
            with self.assertRaises(ValueError):analytics.parse_tags(value,names)
            self.assertEqual(names,before)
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
        skills = {x['name']:x for x in result['students'][0]['coverage']}
        self.assertEqual(skills['A']['percent'],100)
        self.assertEqual(skills['B']['status'],'pending')
        self.assertEqual(skills['C']['status'],'untested')
        self.assertIsNone(skills['C']['percent'])
        self.assertEqual(next(x for x in result['breakdown'] if x['name']=='C')['students'],0)
        attempt['voidedQuestions'] = ['a']
        result = analytics.analysis(assignment, students, report)
        self.assertEqual(result['students'][0]['coverage'][0]['status'], 'untested')
        assignment['quiz']['questions'][0]['question'] = 'Changed'
        self.assertTrue(analytics.analysis(assignment, students, report)['stale'])


    def test_legacy_tags_merge_once_and_profiles_keep_actual_question_scores(self):
        first={'id':'a','type':'multiple_choice','question':'First question','points':4,'difficulty':5}
        second={'id':'b','type':'written','question':'Second question','points':6,'difficulty':5}
        assignment={'name':'Exam','examCurve':{'strategy':'additive','shift':10},'quiz':{'questions':[first,second], 'totalPoints':10}}
        items=analytics.pool(assignment)
        assignment['examCoverage']={'signature':analytics.signature(assignment),'items':[
            {**{k:item[k] for k in ('id','fingerprint','question','difficulty')},'skills':['Reasoning'], 'topics':['reasoning','Foundations']} for item in items]}
        attempt={'id':'try','status':'submitted','score':2,'gradingPending':True,'totalPoints':10,
                 'quiz':{'questions':[first,second]},'responses':[{'questionId':'a','pointsEarned':2}, {'questionId':'b','pointsEarned':0,'manualScore':None}]}
        students=[{'name':'Learner','email':'learner@example.test','enrolled':True,'attempts':[attempt]}]
        report=lab_exam_reports.build(assignment,students)
        result=analytics.analysis(assignment,students,report)
        self.assertEqual([x['name'] for x in result['breakdown']],['Foundations','Reasoning'])
        self.assertEqual(result['questions'][0]['coverage'],['Reasoning','Foundations'])
        self.assertEqual(result['students'][0]['rawPercent'],20)
        self.assertEqual(result['students'][0]['percent'],30)
        self.assertEqual([(q['score'],q['status']) for q in result['students'][0]['questionResults']],[(2,'scored'),(None,'pending')])
        self.assertEqual(next(x for x in result['students'][0]['coverage'] if x['name']=='Reasoning')['scored'],1)
        self.assertEqual(assignment['examCoverage']['items'][0]['topics'],['reasoning','Foundations'])
        summary=analytics.analysis(assignment,students,report,include_questions=False)
        self.assertNotIn('questionResults',summary['students'][0])
        anonymous=lab_exam_reports.build(assignment,students,seed='a'*32)
        private=analytics.analysis(assignment,students,anonymous)
        self.assertEqual(private['students'][0]['name'],'Student 01')
        self.assertNotIn('attemptId', private['students'][0])
        self.assertNotIn('learner@example.test',json.dumps(private))

    def test_question_results_follow_the_selected_attempt_and_include_voids(self):
        first={'id':'a','type':'multiple_choice','question':'Original version','points':2}
        second={'id':'b','type':'multiple_choice','question':'Retake version','points':4}
        assignment={'name':'Exam','quiz':{'questions':[first,second], 'totalPoints':6}}
        attempts=[{'id':'first','status':'submitted','score':2,'totalPoints':2,'quiz':{'questions':[first]},'responses':[{'questionId':'a','pointsEarned':2}]},
                  {'id':'second','status':'submitted','score':0,'totalPoints':4,'voidedQuestions':['b'],'quiz':{'questions':[second]},'responses':[{'questionId':'b','pointsEarned':0}]}]
        students=[{'name':'Learner','email':'learner@example.test','enrolled':True,'attempts':attempts}]
        report=lab_exam_reports.build(assignment,students,options={'attemptSelection':{'learner@example.test':'second'}})
        result=analytics.analysis(assignment,students,report)
        self.assertEqual(result['students'][0]['attempt'],2)
        self.assertEqual(result['students'][0]['questionResults'][0]['question'],'Retake version')
        self.assertEqual(result['students'][0]['questionResults'][0]['status'],'voided')
        self.assertIsNone(result['students'][0]['questionResults'][0]['score'])
        with patch.object(analytics,'MAX_QUESTION_RESULTS',0):
            with self.assertRaisesRegex(ValueError,'smaller group'):
                analytics.analysis(assignment,students,report)
            self.assertNotIn('questionResults',analytics.analysis(assignment,students,report,include_questions=False)['students'][0])

    def test_pdf_has_one_individual_page_for_each_student_with_or_without_coverage(self):
        import re
        questions=[{'id':str(i),'type':'multiple_choice','question':'Question '+str(i),'points':1} for i in range(35)]
        assignment={'name':'Exam','quiz':{'questions':questions,'totalPoints':35}}
        items=analytics.pool(assignment)
        assignment['examCoverage']={'signature':analytics.signature(assignment),'items':[
            {**{k:item[k] for k in ('id','fingerprint','question','difficulty')},'coverage':['Topic '+str(i)]} for i,item in enumerate(items)]}
        students=[]
        for index in range(2):
            attempt={'id':'try'+str(index),'status':'submitted','score':35,'gradingPending':False,'totalPoints':35,
                     'quiz':{'questions':questions},'responses':[{'questionId':q['id'],'pointsEarned':1} for q in questions]}
            students.append({'name':'Learner '+str(index),'email':str(index)+'@example.test','enrolled':True,'attempts':[attempt]})
        def pages(group, prepared=True):
            exam=assignment if prepared else {k:v for k,v in assignment.items() if k!='examCoverage'}
            report=lab_exam_reports.build(exam,group)
            report['details']=analytics.analysis(exam,group,report)
            pdf=lab_exam_reports.pdf_bytes(report)
            return len(re.findall(rb'/Type\s*/Page\b',pdf))
        self.assertEqual(pages(students)-pages(students[:1]),1)
        self.assertEqual(pages(students,False)-pages(students[:1],False),1)


class CoverageRoutesTests(unittest.TestCase):
    setUp = fixtures.ExamBuilderTests.setUp
    tearDown = fixtures.ExamBuilderTests.tearDown
    create = fixtures.ExamBuilderTests.create
    teacher_headers = fixtures.ExamBuilderTests.teacher_headers
    student_headers = fixtures.ExamBuilderTests.student_headers

    def test_empty_coverage_gets_one_bounded_format_correction_with_atomic_failure(self):
        exam=self.create(quiz={'questions':[{'id':'one','type':'written','question':'Explain reasoning','points':1}]},examQuestionCount=1)
        path='/api/lab-exams/'+exam['id']+'/coverage'
        cfg={**eagle._load_config(),'ai_explainer_enabled':True}
        with patch.object(eagle,'_load_config',return_value=cfg),patch.object(eagle,'call_ollama_generate',side_effect=[{'ok':True,'text':'{"coverage":[]}'},{'ok':True,'text':'{"coverage":["Reasoning"]}'}]) as ai:
            result=self.client.post(path,headers=self.teacher_headers,json={})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(result.json['formatCorrections'],1)
        self.assertEqual(ai.call_count,2)
        self.assertEqual(ai.call_args.kwargs['response_schema']['properties']['coverage']['minItems'],1)
        saved=copy.deepcopy(eagle._load_assignment(exam['id'])['examCoverage'])
        with patch.object(eagle,'_load_config',return_value=cfg),patch.object(eagle,'call_ollama_generate',return_value={'ok':True,'text':'{"coverage":[]}'}) as ai:
            result=self.client.post(path,headers=self.teacher_headers,json={})
        self.assertEqual(result.status_code,400)
        self.assertIn('Question version 1 of 1',result.json['error'])
        self.assertEqual(ai.call_count,2)
        self.assertEqual(eagle._load_assignment(exam['id'])['examCoverage'],saved)

    def test_coverage_atomic_authorized_private_and_exported(self):
        exam = self.create()
        url = '/api/lab-exams/'+exam['id']
        self.assertEqual(self.client.post(url+'/coverage', headers=self.student_headers, json={}).status_code,403)
        cfg = {**eagle._load_config(), 'ai_explainer_enabled': True}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':json.dumps({'coverage':['Reasoning', 'Foundations']})}) as ai:
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(ai.call_count,7)
        saved = eagle._load_assignment(exam['id'])
        self.assertEqual(len(saved['examCoverage']['items']),7)
        self.assertNotIn('examCoverage', eagle._student_assignment_payload(saved, self.student_email))
        self.assertTrue(all('coverage' in q and 'skills' not in q and 'topics' not in q for q in saved['examCoverage']['items']))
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
            return {'ok':True,'text':'{"coverage":["Reasoning","Foundations"]}'}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', side_effect=edit):
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={})
        self.assertEqual(response.status_code,409)
        self.assertNotIn('examCoverage', eagle._load_assignment(exam['id']))

    def test_report_sends_aggregates_only_and_persists(self):
        exam = self.create()
        url = '/api/lab-exams/'+exam['id']
        cfg = {**eagle._load_config(), 'ai_explainer_enabled': True}
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':'{"coverage":["Reasoning","Foundations"]}'}):
            self.assertEqual(self.client.post(url+'/coverage',headers=self.teacher_headers,json={}).status_code,200)
        with patch.object(eagle, '_load_config', return_value=cfg), patch.object(eagle, 'call_ollama_generate', return_value={'ok':True,'text':'Focus on reasoning.'}) as ai:
            response=self.client.post(url+'/analysis-report',headers=self.teacher_headers,json={})
        self.assertEqual(response.status_code,200,response.json)
        self.assertNotIn(self.student_email, ai.call_args.args[2])
        context=json.loads(ai.call_args.args[2].split('\n',1)[1])
        self.assertEqual(set(context),{'examName','statistics','coverage','curve','method'})
        self.assertNotIn('questions',context)
        self.assertNotIn('Private question',ai.call_args.args[2])
        self.assertLess(len(ai.call_args.args[2]),6000)
        saved=eagle._load_assignment(exam['id'])
        self.assertEqual(saved['examAnalysisReport']['text'],'Focus on reasoning.')
        self.assertNotIn('examAnalysisReport',eagle._student_assignment_payload(saved,self.student_email))
        current=self.client.post(url+'/analytics',headers=self.teacher_headers,json={})
        self.assertFalse(current.json['analytics']['details']['narrative']['stale'])
        filtered=self.client.post(url+'/analytics',headers=self.teacher_headers,json={'studentEmails':[]})
        self.assertTrue(filtered.json['analytics']['details']['narrative']['stale'])
        anon=self.client.post(url+'/analytics',headers=self.teacher_headers,json={'presentation_seed':'a'*32})
        self.assertIsNone(anon.json['analytics']['details']['narrative'])


class CoverageProviderTests(unittest.TestCase):
    setUp = router_fixtures.OpenRouterTests.setUp
    tearDown = router_fixtures.OpenRouterTests.tearDown
    connect = router_fixtures.OpenRouterTests.connect
    get = router_fixtures.OpenRouterTests.get
    completion = router_fixtures.OpenRouterTests.completion
    create = fixtures.ExamBuilderTests.create
    teacher_headers = fixtures.ExamBuilderTests.teacher_headers
    student_headers = fixtures.ExamBuilderTests.student_headers

    def test_openrouter_reasoning_budget_schema_and_unusable_output(self):
        self.connect()
        exam = self.create()
        endpoint = '/api/lab-exams/' + exam['id'] + '/coverage'
        metadata = openrouter_ai.model_metadata('fixture/questions')
        metadata['supported_parameters'].append('reasoning')
        output = json.dumps({'coverage':['Reasoning', 'Foundations']})
        for enabled in (False, True):
            with patch.object(eagle.requests, 'post', return_value=self.completion(output)) as post:
                response = self.client.post(endpoint, headers=self.teacher_headers, json={'thinking': enabled})
            self.assertEqual(response.status_code, 200, response.json)
            self.assertEqual(post.call_count, 7)
            for call in post.call_args_list:
                payload = call.kwargs['json']
                self.assertEqual(payload['max_tokens'], 4096)
                self.assertEqual(payload['reasoning'], {'enabled': enabled, 'exclude': True})
                self.assertEqual(payload['response_format']['type'], 'json_schema')
                self.assertEqual(payload['response_format']['json_schema']['schema']['required'], ['coverage'])
                self.assertIn('examOutline', payload['messages'][-1]['content'])
                self.assertIn('one unified coverage list', payload['messages'][-1]['content'])
                self.assertIn('skill-based assessments', payload['messages'][-1]['content'])
            self.assertTrue(response.json['thinkingNote'])
        saved = copy.deepcopy(eagle._load_assignment(exam['id'])['examCoverage'])
        truncated = router_fixtures.Response({'choices':[{'message':{'content':output, 'reasoning':'private trace'}, 'finish_reason':'length'}]})
        with patch.object(eagle.requests, 'post', side_effect=[self.completion(output), truncated]) as post:
            response = self.client.post(endpoint, headers=self.teacher_headers, json={'thinking': True})
        self.assertEqual(response.status_code, 422)
        self.assertEqual(post.call_count, 2)
        self.assertNotIn('private trace', response.text)
        self.assertEqual(eagle._load_assignment(exam['id'])['examCoverage'], saved)

    def test_mandatory_reasoning_note_and_invalid_toggles(self):
        self.connect()
        exam = self.create()
        url = '/api/lab-exams/' + exam['id']
        metadata = openrouter_ai.model_metadata('fixture/questions')
        metadata['reasoning'] = {'mandatory':True, 'supported_efforts':['low', 'high']}
        output = json.dumps({'coverage':['Reasoning', 'Foundations']})
        with patch.object(eagle.requests, 'post', return_value=self.completion(output)) as post:
            response = self.client.post(url+'/coverage', headers=self.teacher_headers, json={'thinking':False})
        self.assertEqual(response.status_code,200,response.json)
        self.assertIn('requires thinking', response.json['thinkingNote'])
        self.assertEqual(post.call_args.kwargs['json']['reasoning'], {'exclude':True, 'effort':'low'})
        with patch.object(eagle.requests, 'post', return_value=self.completion('Focus on reasoning.')) as post:
            report = self.client.post(url+'/analysis-report', headers=self.teacher_headers, json={'thinking':True})
        self.assertEqual(report.status_code,200,report.json)
        self.assertEqual(post.call_args.kwargs['json']['max_tokens'],4096)
        self.assertEqual(post.call_args.kwargs['json']['reasoning'],{'enabled':True,'exclude':True})
        with patch.object(eagle.requests, 'post') as post:
            for route in ('coverage','analysis-report'):
                response=self.client.post(url+'/'+route, headers=self.teacher_headers, json={'thinking':'false'})
                self.assertEqual(response.status_code,400)
            post.assert_not_called()

    def test_ollama_thinking_is_explicit_and_never_saves_truncation(self):
        exam=self.create()
        endpoint='/api/lab-exams/'+exam['id']+'/coverage'
        result=router_fixtures.Response({'response':'{"coverage":["Reasoning","Foundations"]}', 'done_reason':'stop'})
        for enabled in (False, True):
            with patch.object(eagle.requests,'post',return_value=result) as post:
                response=self.client.post(endpoint,headers=self.teacher_headers,json={'thinking':enabled})
            self.assertEqual(response.status_code,200,response.json)
            self.assertEqual(post.call_args.kwargs['json']['think'],enabled)
            self.assertEqual(post.call_args.kwargs['json']['options']['num_predict'],4096)
        saved=copy.deepcopy(eagle._load_assignment(exam['id'])['examCoverage'])
        with patch.object(eagle.requests,'post',return_value=router_fixtures.Response({'response':'{"coverage":[]','done_reason':'length'})):
            response=self.client.post(endpoint,headers=self.teacher_headers,json={})
        self.assertEqual(response.status_code,400)
        self.assertEqual(eagle._load_assignment(exam['id'])['examCoverage'],saved)

if __name__ == '__main__':
    unittest.main()
