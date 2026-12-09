"""Real dispatcher/route regressions using synthetic final answers only."""
import json
import unittest
from unittest.mock import patch

import exam_question_ai as questions
import openrouter_ai
import test_openrouter_ai as fixtures

eagle=fixtures.eagle


class QuestionReliabilityTests(unittest.TestCase):
    teacher_headers=fixtures.OpenRouterTests.teacher_headers
    student_headers=fixtures.OpenRouterTests.student_headers
    setUp=fixtures.OpenRouterTests.setUp
    tearDown=fixtures.OpenRouterTests.tearDown
    get=fixtures.OpenRouterTests.get
    connect=fixtures.OpenRouterTests.connect
    proposal=fixtures.OpenRouterTests.proposal
    question=fixtures.OpenRouterTests.question
    completion=fixtures.OpenRouterTests.completion

    def local(self,text,**data):
        with patch.object(eagle.requests,'post',return_value=fixtures.Response({'response':text})) as post:
            response=self.proposal(**data)
        return response,post.call_args.kwargs['json']

    def test_coding_handles_irrelevant_blank_fields_and_language_aliases(self):
        raw={**self.question(),'question':'Write a function that combines a loop and a condition.',
             'starterCode':'def select(values):\n    pass','codeLanguage':'Python 3','responseLength':'','options':None}
        result,payload=self.local(json.dumps(raw),type='coding_response',focus='synthesize')
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(result.json['question']['codeLanguage'],'python')
        self.assertEqual(result.json['question']['starterCode'],raw['starterCode'])
        self.assertNotIn('options',result.json['question'])
        self.assertNotIn('responseLength',payload['format']['properties'])
        self.assertNotIn('points',payload['format']['properties'])
        self.assertEqual(payload['format']['properties']['codeLanguage']['enum'],['python','javascript'])
        self.assertIn('ONE self-contained task',payload['prompt'])
        self.assertFalse(payload['think'])
        self.assertLess(payload['options']['num_predict'],2500)

    def test_each_format_and_every_focus_has_a_usable_proposal(self):
        for kind in questions.TYPES:
            for focus in questions.FOCUSES:
                with self.subTest(kind=kind,focus=focus):
                    result,payload=self.local(json.dumps({**self.question(),'acceptedAnswers':['42'],'steps':['Verify the result.']}),type=kind,focus=focus,includeCode=False)
                    self.assertEqual(result.status_code,200,result.json)
                    self.assertEqual(result.json['question']['type'],kind)
                    self.assertNotIn('Leave unused',payload['prompt'])
        self.assertEqual(list(eagle.ASSIGNMENTS_DIR.glob('*.json')),[])

    def test_known_json_wrappers_prose_trailing_commas_and_literal_code_newlines(self):
        raw={'question':'Write a function.','starterCode':'def total(values):\n    pass','codeLanguage':'python'}
        for text in ('```json\n'+json.dumps(raw)+'\n```','Here is the question:\n'+json.dumps(raw)+'\nEnd.',
                     json.dumps({'question':raw}),json.dumps({'questions':[raw]}),
                     json.dumps(raw)[:-1]+',}',json.dumps(raw).replace('\\n','\n')):
            with self.subTest(text=text):
                response,_=self.local(text,type='coding_response')
                self.assertEqual(response.status_code,200,response.json)
                self.assertEqual(response.json['question']['starterCode'],raw['starterCode'])

    def test_multiple_choice_normalizes_explicit_answers_without_guessing(self):
        for fields,expected in [({'correctAnswers':['B']},[1]),({'correctAnswers':['42']},[0]),
                                ({'correctAnswers':['0','1']},[0,1]),({'correctAnswers':None,'correctAnswer':'B'},[1])]:
            response,_=self.local(json.dumps({**self.question(),**fields}))
            self.assertEqual(response.status_code,200,response.json)
            self.assertEqual(response.json['question']['correctAnswers'],expected)
            self.assertEqual(response.json['question']['multiSelect'],len(expected)>1)
        for fields in ({'correctAnswers':[],'correctAnswer':None},{'correctAnswer':88},
                       {'options':['42','42']},{'correctAnswers':[0,0]},
                       {'options':['1','2','3'],'correctAnswers':['1']}):
            response,_=self.local(json.dumps({**self.question(),**fields}))
            self.assertEqual(response.status_code,422,response.json)
            self.assertTrue(response.json['diagnostic']['reason'])

    def test_invalid_output_exposes_bounded_plain_final_answer_not_provider_envelope(self):
        text='<img src=x onerror="alert(1)"> sk-or-v1-fixture-only '+('x'*20000)
        response,_=self.local(text)
        self.assertEqual(response.status_code,422)
        self.assertIn('no-store',response.headers['Cache-Control'])
        detail=response.json['diagnostic']
        self.assertIn('<img',detail['rawOutput'])
        self.assertNotIn('sk-or-v1-fixture-only',detail['rawOutput'])
        self.assertEqual(len(detail['rawOutput']),16000)
        self.assertTrue(detail['truncated'])
        self.assertIn('JSON question object',detail['reason'])
        self.assertNotIn('question',response.json)

    def test_ambiguous_or_incomplete_json_cannot_become_an_accepted_question(self):
        for text in ('{} {}',json.dumps({'questions':[self.question(),self.question()]}),'{"question":"incomplete',
                     json.dumps(self.question())+'\n'+json.dumps(self.question())):
            response,_=self.local(text)
            self.assertEqual(response.status_code,422,response.json)

    def test_requested_code_is_required_and_remix_language_is_preserved(self):
        response,_=self.local('{"question":"Write a function.","codeLanguage":"python"}',type='coding_response')
        self.assertEqual(response.status_code,422)
        self.assertIn('requested code',response.json['diagnostic']['reason'])
        source={'type':'coding_response','question':'Write a loop.','points':12,'codeLanguage':'javascript','starterCode':'function total() {}'}
        response,_=self.local('{"question":"Write a function.","codeLanguage":"Python","starterCode":"pass"}',type='coding_response',source=source)
        self.assertEqual(response.status_code,422)
        self.assertIn('changed the programming language',response.json['diagnostic']['reason'])

    def test_revision_sends_only_previous_question_and_keeps_remix_constraints(self):
        source={'type':'multiple_choice',**self.question(),'points':12}
        previous={**source,'question':'An alternate tracing problem.'}
        response,payload=self.local(json.dumps({**self.question(),'question':'What does the changed expression print?','codeSnippet':'print(6*8)','options':['48','24']}),source=source,proposal=previous,feedback='Use smaller values')
        self.assertEqual(response.status_code,200,response.json)
        context=json.loads(payload['prompt'].split('\n',1)[1])
        self.assertNotIn('sourceQuestion',context)
        self.assertEqual(context['remixConstraints'],{'points':12,'codeLanguage':'python','originalAnswers':['42']})
        self.assertEqual(context['previousProposal']['question'],previous['question'])
        self.assertEqual(response.json['question']['points'],12)
        self.assertNotIn('level',context['difficulty'])

    def test_remix_changes_answer_content_instead_of_just_reordering_or_rewording(self):
        source={'type':'multiple_choice',**self.question(),'points':3}
        for raw in ({**self.question(),'question':'A reworded prompt.'},
                    {**self.question(),'question':'A different example.','options':['24','42'],'correctAnswer':1}):
            response,_=self.local(json.dumps(raw),source=source)
            self.assertEqual(response.status_code,422,response.json)
            self.assertIn('original correct answer',response.json['diagnostic']['reason'])
        changed={**self.question(),'question':'What is printed after changing the multiplier?','codeSnippet':'print(6*8)','options':['48','24']}
        response,payload=self.local(json.dumps(changed),source=source)
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(response.json['question']['options'][0],'48')
        self.assertEqual(response.json['question']['points'],3)
        self.assertIn('DIFFERENT CORRECT ANSWER',payload['prompt'])
        self.assertIn('originalAnswers',payload['prompt'])

    def test_fill_remix_disallows_overlapping_answers_and_manual_remix_keeps_guidance_private(self):
        source={'type':'fill_blank','question':'The capital of France is ___.','points':1,'acceptedAnswers':['Paris']}
        response,_=self.local(json.dumps({'question':'The capital of this French country is ___.','acceptedAnswers':['PARIS.','Paris']}),type='fill_blank',source=source,includeCode=False)
        self.assertEqual(response.status_code,422,response.json)
        source={'type':'written','question':'Explain evaporation.','points':2,'responseLength':'short'}
        raw={'question':'Explain condensation.','responseLength':'short','remixAnswers':{'original':'Liquid becomes gas.','alternate':'Gas becomes liquid.'}}
        response,payload=self.local(json.dumps(raw),type='written',source=source,includeCode=False)
        self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(response.json['remixAnswers'],raw['remixAnswers'])
        self.assertNotIn('remixAnswers',response.json['question'])
        self.assertIn('remixAnswers',payload['format']['required'])
        for answers in (None,{'original':'Same answer.','alternate':'same answer'}):
            response,_=self.local(json.dumps({**raw,'remixAnswers':answers}),type='written',source=source,includeCode=False)
            self.assertEqual(response.status_code,422,response.json)

    def test_each_difficulty_sends_distinct_concrete_calibration(self):
        prompts=[]
        for level,guidance in questions.RIGOR.items():
            response,payload=self.local(json.dumps(self.question()),rigor=level)
            self.assertEqual(response.status_code,200,response.json)
            prompt=payload['prompt'];prompts.append(prompt)
            context=json.loads(prompt.split('\n',1)[1])
            self.assertEqual(context['difficulty'],{'level':level,'guidance':guidance})
            self.assertIn('not vocabulary obscurity or verbosity',prompt)
            self.assertIn('response format',prompt)
        self.assertEqual(len(set(prompts)),10)
        self.assertIn('no inference',prompts[0])
        self.assertIn('competing constraints',prompts[-1])
        for invalid in (0,11,4.5,True):self.assertEqual(self.proposal(rigor=invalid).status_code,400)

    def test_thinking_is_validated_and_applies_only_to_requests_that_opt_in(self):
        response,payload=self.local(json.dumps(self.question()),thinking=True)
        self.assertEqual(response.status_code,200,response.json)
        self.assertTrue(payload['think']);self.assertEqual(payload['options']['num_predict'],4096)
        with patch.object(eagle.requests,'post',return_value=fixtures.Response({'response':'local answer'})) as post:
            eagle.call_ollama_generate('http://127.0.0.1:11434','local','Other feature',request_identity='teacher:test')
        self.assertFalse(post.call_args.kwargs['json']['think'])
        self.assertEqual(self.proposal(thinking='false').status_code,400)

    def test_subject_scope_default_points_and_study_material_exclusion(self):
        for topic in ('World history', 'Quadratic equations', 'Python encapsulation'):
            response,payload=self.local(json.dumps(self.question()),examTopics=topic,includeCode=False,examDefaultPoints=3,examStudyMaterials=['private-study-page'])
            self.assertEqual(response.status_code,200,response.json)
            self.assertEqual(response.json['question']['points'],3)
            self.assertIn(topic,payload['prompt'])
            self.assertNotIn('private-study-page',payload['prompt'])
            self.assertNotIn('points',payload['format']['properties'])
        for data in ({'name':''},{'examTopics':''},{'examDefaultPoints':0},{'examDefaultPoints':True}):
            with patch.object(eagle.requests,'post') as post:
                self.assertEqual(self.proposal(**data).status_code,400)
                post.assert_not_called()

    def test_admin_thinking_applies_to_other_features_but_teacher_controls_exam_ai(self):
        config={**eagle._load_config(),'ai_thinking':{'default':False,'grading':True,'notebook':True,'explain':True,'chat':False}}
        with patch.object(eagle,'_load_config',return_value=config),patch.object(eagle.requests,'post',return_value=fixtures.Response({'response':'answer'})) as post:
            for feature,expected in [('grading',True),('notebook',True),('explain',True),('chat',False),('default',False),('exam_questions',False)]:
                result=eagle.call_ollama_generate('http://127.0.0.1:11434','local','Thinking '+feature,feature=feature,thinking=False,use_cache=False,request_identity='teacher:fixture')
                self.assertTrue(result['ok'],result)
                self.assertEqual(post.call_args.kwargs['json']['think'],expected)

    def test_openrouter_thinking_controls_and_schema_are_sent_without_duplicate_schema_prompt(self):
        self.connect()
        metadata=openrouter_ai.model_metadata('fixture/questions')
        metadata['supported_parameters'].append('reasoning')
        for thinking in (False,True):
            with patch.object(eagle.requests,'post',return_value=self.completion(json.dumps(self.question()))) as post:
                response=self.proposal(thinking=thinking)
            self.assertEqual(response.status_code,200,response.json)
            payload=post.call_args.kwargs['json']
            self.assertEqual(payload['reasoning'],{'enabled':thinking,'exclude':True})
            self.assertEqual(payload['response_format']['type'],'json_schema')
            self.assertNotIn('properties',payload['messages'][0]['content'])
            self.assertNotIn('think',payload)
        metadata['reasoning']={'mandatory':True,'supported_efforts':['high','medium','low']}
        with patch.object(eagle.requests,'post',return_value=self.completion(json.dumps(self.question()))) as post:
            response=self.proposal(thinking=False)
        self.assertEqual(post.call_args.kwargs['json']['reasoning'],{'exclude':True,'effort':'low'})
        self.assertIn('requires thinking',response.json['thinkingNote'])
        metadata['reasoning']={};metadata['supported_parameters'].remove('reasoning')
        with patch.object(eagle.requests,'post',return_value=self.completion(json.dumps(self.question()))) as post:
            response=self.proposal(thinking=True)
        self.assertNotIn('reasoning',post.call_args.kwargs['json'])
        self.assertIn('does not advertise',response.json['thinkingNote'])

    def test_truncated_final_outputs_are_inspectable_only_for_teacher_question_requests(self):
        self.connect()
        for text in ('{"question":"partial',''):
            data={'choices':[{'message':{'content':text,'reasoning':'private thinking trace'},'finish_reason':'length'}]}
            with patch.object(eagle.requests,'post',return_value=fixtures.Response(data)):
                response=self.proposal()
            self.assertEqual(response.status_code,422)
            self.assertEqual(response.json['diagnostic']['rawOutput'],text)
            self.assertNotIn('private thinking trace',response.text)
            eagle._reset_ai_runtime_state()
            with patch.object(eagle.requests,'post',return_value=fixtures.Response(data)):
                response=eagle.call_ollama_generate('','','General feature',request_identity='teacher:test',use_cache=False)
            self.assertNotIn('raw_output',response)
            eagle._reset_ai_runtime_state()
        with patch.object(eagle.requests,'post',return_value=fixtures.Response({'response':'{"question":"partial','done_reason':'length'})):
            eagle._update_config({'ai_provider':'ollama'})
            response=self.proposal()
        self.assertEqual(response.status_code,422)
        self.assertIn('output limit',response.json['diagnostic']['reason'])

    def test_output_is_withheld_when_class_access_is_revoked_during_generation(self):
        with patch.object(eagle,'_class_dashboard_access',side_effect=[True,False]),patch.object(eagle.requests,'post',return_value=fixtures.Response({'response':'not JSON'})):
            response=self.proposal()
        self.assertEqual(response.status_code,403)
        self.assertNotIn('diagnostic',response.json)


if __name__=='__main__':unittest.main()
