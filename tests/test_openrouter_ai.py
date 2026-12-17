"""Authenticated configuration, bounded transport, routing, costs and proposals."""
import json
import threading
import unittest
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor

from cryptography.fernet import Fernet
import test_assignments as fixtures
import openrouter_ai
from security_controls import AttemptLimiter

eagle=fixtures.eagle
KEY='fixture-only-'+('key-'*8)
MODELS=[{'id':'fixture/'+name,'name':name,'context_length':65536,'supported_parameters':['response_format','structured_outputs'],
         'architecture':{'output_modalities':['text']},'pricing':{'prompt':'0.000001','completion':'0.000002'}} for name in ('fast','grading','notebook','explain','chat','questions')]


class Response:
    def __init__(self,data,status=200,headers=None):self.data=data;self.status_code=status;self.headers=headers or {};self.closed=False
    def iter_content(self,chunk_size=16384):yield json.dumps(self.data).encode()
    def close(self):self.closed=True


class OpenRouterTests(unittest.TestCase):
    teacher_headers=fixtures.AssignmentWorkflowTestCase.teacher_headers
    student_headers=fixtures.AssignmentWorkflowTestCase.student_headers
    def setUp(self):
        fixtures.AssignmentWorkflowTestCase.setUp(self)
        for name,value in [('PERSIST_FILE',self.root/'config.txt'),('_cfg_cache',None),('_cfg_cache_mtime_ns',None),
                           ('_ai_request_limits',AttemptLimiter(8,60)),('_ASSISTANT_LAST',{})]:
            context=patch.object(eagle,name,value);context.start();self.addCleanup(context.stop)
        cipher=Fernet(Fernet.generate_key());context=patch.object(eagle,'_admin_cipher',return_value=cipher);context.start();self.addCleanup(context.stop)
        self.admin_token='router-fixture-admin';eagle._admin_tokens.add(self.admin_token)
        self.admin={'X-Admin-Token':self.admin_token}
        eagle._save_config({**eagle.DEFAULT_CONFIG,'ai_explainer_enabled':True})
        eagle._reset_ai_runtime_state()
        with eagle._ai_lock:eagle._ai_request_history.clear()
        openrouter_ai._catalogs.clear()
    def tearDown(self):
        eagle._admin_tokens.discard(self.admin_token)
        fixtures.AssignmentWorkflowTestCase.tearDown(self)
    def get(self,url,**kwargs):
        self.assertFalse(kwargs['allow_redirects']);self.assertEqual(kwargs['headers']['Authorization'],'Bearer '+KEY)
        return Response({'data':MODELS} if url.endswith('/models/user') else {'data':{'is_free_tier':False}})
    def connect(self):
        models={feature:'fixture/'+model for feature,model in [('default','fast'),('grading','grading'),('notebook','notebook'),('explain','explain'),('chat','chat'),('exam_questions','questions')]}
        with patch.object(eagle.requests,'get',side_effect=self.get):
            result=self.client.post('/api/admin/ai/openrouter',headers=self.admin,json={'apiKey':KEY,'provider':'openrouter','models':models})
        self.assertEqual(result.status_code,200,result.json);return result
    def completion(self,text='Provider reply'):
        return Response({'choices':[{'message':{'content':text},'finish_reason':'stop'}]})
    def proposal(self,**data):
        return self.client.post('/api/exams/questions/ai',headers=self.teacher_headers,json={'name':'Subject exam','examTopics':'Python','classId':self.class_one,'type':'multiple_choice','description':'A Python tracing question','includeCode':True,'rigor':5,'focus':'analyze',**data})
    def question(self):
        return {'solutionExplanation':'The answer is 42.','question':'What is printed?','points':5,'options':['42','24'],'correctAnswer':0,'correctAnswers':[],
                'multiSelect':False,'codeSnippet':'print(6*7)','starterCode':'','codeLanguage':'python','responseLength':'long',
                'steps':[],'acceptedAnswers':[]}

    def test_key_is_encrypted_and_redacted_from_every_config_response(self):
        result=self.connect();self.assertNotIn(KEY,result.text)
        stored=eagle.PERSIST_FILE.read_text();self.assertNotIn(KEY,stored);self.assertIn(openrouter_ai.SECRET,stored)
        for path,headers in [('/api/config',{}),('/api/admin/ai/openrouter',self.admin)]:
            response=self.client.get(path,headers=headers)
            self.assertNotIn(KEY,response.text);self.assertNotIn(openrouter_ai.SECRET,response.text)
        save=self.client.post('/api/config/save',headers=self.admin,json={'data':{'ai_request_timeout_seconds':60}})
        self.assertNotIn(openrouter_ai.SECRET,save.text)
        forbidden=self.client.post('/api/config/save',headers=self.admin,json={'data':{openrouter_ai.SECRET:'replacement'}})
        self.assertEqual(forbidden.status_code,400)

    def test_catalog_and_configuration_are_admin_only_and_key_filtered(self):
        for path in ('/api/admin/ai/openrouter','/api/admin/ai/openrouter/models'):
            self.assertEqual(self.client.post(path,headers=self.student_headers,json={'apiKey':KEY}).status_code,401)
            self.assertEqual(self.client.post(path,headers=self.teacher_headers,json={'apiKey':KEY}).status_code,401)
        with patch.object(eagle.requests,'get',side_effect=self.get) as get:
            result=self.client.post('/api/admin/ai/openrouter/models',headers=self.admin,json={'apiKey':KEY})
        self.assertEqual(result.status_code,200);self.assertEqual(len(result.json['models']),6)
        self.assertTrue(get.call_args_list[-1].args[0].endswith('/models/user'))
        self.assertIn('no-store',result.headers['Cache-Control'])

    def test_per_application_routes_use_the_configured_models_in_one_dispatcher(self):
        self.connect()
        with patch.object(eagle.requests,'post',side_effect=lambda *a,**k:self.completion()) as post:
            for feature,expected in [('grading','grading'),('notebook','notebook'),('explain','explain'),('chat','chat'),('exam_questions','questions')]:
                result=eagle.call_ollama_generate('http://ignored.local','old-model','Test '+feature,feature=feature,request_identity='teacher:fixture',use_cache=False)
                self.assertTrue(result['ok'],result);self.assertEqual(post.call_args.kwargs['json']['model'],'fixture/'+expected)
                self.assertEqual(post.call_args.args[0],openrouter_ai.BASE+'/chat/completions')
                self.assertNotIn('keep_alive',post.call_args.kwargs['json'])
            json_result=eagle.call_ollama_generate('','', 'JSON response',feature='grading',response_schema={'type':'object','properties':{},'additionalProperties':False},request_identity='teacher:fixture')
            self.assertTrue(json_result['ok']);self.assertEqual(post.call_args.kwargs['json']['response_format']['type'],'json_schema')
        self.assertNotIn(KEY,repr(eagle._ai_jobs))

    def test_switching_back_to_ollama_keeps_both_configurations(self):
        self.connect()
        switch=self.client.post('/api/admin/ai/openrouter',headers=self.admin,json={'provider':'ollama'})
        self.assertEqual(switch.status_code,200);self.assertTrue(switch.json['connected'])
        with patch.object(eagle.requests,'post',return_value=Response({'response':'Local reply'})) as post:
            result=eagle.call_ollama_generate('http://127.0.0.1:11434','local-model','Local test',request_identity='teacher:fixture')
        self.assertTrue(result['ok']);self.assertTrue(post.call_args.args[0].endswith('/api/generate'))
        self.assertEqual(post.call_args.kwargs['json']['model'],'local-model')
        self.assertTrue(eagle._load_config().get(openrouter_ai.SECRET))

    def test_http_errors_never_expose_provider_bodies_or_credentials(self):
        self.connect()
        for code in (401,402,403,404,400):
            with patch.object(eagle.requests,'post',return_value=Response({'error':{'message':KEY+' private source'}},code)):
                result=eagle.call_ollama_generate('','','Error '+str(code),request_identity='teacher:fixture',use_cache=False)
            self.assertFalse(result['ok']);self.assertIn('OpenRouter',result['error']);self.assertNotIn(KEY,str(result));self.assertNotIn('private source',str(result))
            eagle._reset_ai_runtime_state()

    def test_partial_truncated_and_embedded_errors_fail_without_score_text(self):
        self.connect()
        for data in [{'choices':[{'message':{'content':'Partial'},'finish_reason':'length'}]}, {'choices':[{'error':{'message':KEY}}]}, {'error':{'code':402,'message':KEY}}]:
            with patch.object(eagle.requests,'post',return_value=Response(data)):
                result=eagle.call_ollama_generate('','','Invalid completion',request_identity='teacher:fixture',use_cache=False)
            self.assertFalse(result['ok']);self.assertNotIn('text',result);self.assertNotIn(KEY,str(result))

    def test_student_rate_limit_is_shared_and_teacher_is_exempt(self):
        with patch.object(eagle.requests,'post',return_value=Response({'response':'okay'})) as post:
            for i in range(9):
                result=eagle.call_ollama_generate('http://127.0.0.1:11434','local','Student '+str(i),request_identity='student:fixture',use_cache=False)
                self.assertEqual(result['ok'],i<8,result)
            self.assertEqual(result['status'],429)
            for i in range(12):self.assertTrue(eagle.call_ollama_generate('http://127.0.0.1:11434','local','Teacher '+str(i),request_identity='teacher:fixture',use_cache=False)['ok'])
            self.assertEqual(post.call_count,20)

    def test_teachers_can_use_chat_and_explain_repeatedly_without_ui_cooldowns(self):
        with patch.object(eagle,'call_ollama_generate',return_value={'ok':True,'text':'Teacher reply'}):
            for i in range(10):
                result=self.client.post('/api/explain',headers=self.teacher_headers,json={'classId':self.class_one,'code':'print(1)'})
                self.assertEqual(result.status_code,200);self.assertEqual(result.json['cooldown'],0)
                result=self.client.post('/api/assistant/chat',headers=self.teacher_headers,json={'classId':self.class_one,'messages':[{'role':'user','content':'Explain a loop'}]})
                self.assertEqual(result.status_code,200);self.assertEqual(result.json['cooldown'],0)

    def test_question_proposal_is_teacher_only_reviewed_and_format_validated(self):
        self.connect()
        with patch.object(eagle.requests,'post',return_value=self.completion(json.dumps(self.question()))) as post:
            result=self.proposal()
        self.assertEqual(result.status_code,200,result.json);self.assertEqual(result.json['question']['correctAnswer'],0)
        self.assertEqual(post.call_args.kwargs['json']['model'],'fixture/questions')
        self.assertEqual(list(eagle.ASSIGNMENTS_DIR.glob('*.json')),[])
        self.assertEqual(self.client.post('/api/exams/questions/ai',headers=self.student_headers,json={'classId':self.class_one}).status_code,403)
        for kind in ('diagram','diagram_response','image','video','image_upload'):
            self.assertEqual(self.proposal(type=kind).status_code,400)

    def test_question_maker_also_uses_selected_ollama_and_preserves_remix_weight(self):
        source={'id':'original','type':'multiple_choice',**self.question(),'points':12}
        proposed={**self.question(),'question':'What does print(6*8) output?','codeSnippet':'print(6*8)','options':['48','24'],'points':999}
        with patch.object(eagle.requests,'post',return_value=Response({'response':json.dumps(proposed)})) as post:
            result=self.proposal(source=source,description='Use different numbers')
        self.assertEqual(result.status_code,200,result.json);self.assertEqual(result.json['question']['points'],12)
        self.assertTrue(post.call_args.args[0].endswith('/api/generate'))

    def test_malformed_model_questions_are_visible_errors_and_not_saved(self):
        for text in ('not JSON',json.dumps({**self.question(),'correctAnswer':88})):
            with patch.object(eagle.requests,'post',return_value=Response({'response':text})):
                result=self.proposal()
            self.assertEqual(result.status_code,422,result.json);self.assertIn('No changes were saved',result.json['error'])

    def test_background_integrations_select_their_application_models(self):
        self.connect()
        with patch.object(eagle.requests,'post',return_value=self.completion()) as post:
            for kind,model in [('assignment-rubric','grading'),('assignment-grading','grading'),('notebook-practice','notebook')]:
                result=eagle.call_ollama_generate('','','Background '+kind,request_kind=kind,request_identity='teacher:fixture',use_cache=False)
                self.assertTrue(result['ok']);self.assertEqual(post.call_args.kwargs['json']['model'],'fixture/'+model)

    def test_student_cannot_stack_parallel_paid_requests(self):
        started,release=threading.Event(),threading.Event()
        def slow(*args,**kwargs):started.set();release.wait(3);return Response({'response':'finished'})
        with patch.object(eagle.requests,'post',side_effect=slow) as post,ThreadPoolExecutor(2) as pool:
            first=pool.submit(eagle.call_ollama_generate,'http://127.0.0.1:11434','local','First',request_identity='student:parallel',use_cache=False)
            self.assertTrue(started.wait(2))
            try:
                second=eagle.call_ollama_generate('http://127.0.0.1:11434','local','Second',request_identity='student:parallel',use_cache=False)
                self.assertEqual(second['status'],429);self.assertEqual(post.call_count,1)
            finally:release.set()
            self.assertTrue(first.result()['ok'])

    def test_configuration_updates_do_not_overwrite_concurrent_connection_fields(self):
        self.connect()
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(lambda n:eagle._update_config({'fixture_setting_'+str(n):n}),range(20)))
        config=eagle._load_config()
        self.assertTrue(config.get(openrouter_ai.SECRET))
        self.assertTrue(all(config['fixture_setting_'+str(n)]==n for n in range(20)))

    def test_rejected_key_keeps_previous_connection_and_redirects_do_not_forward_it(self):
        self.connect();before=eagle._load_config()[openrouter_ai.SECRET]
        with patch.object(eagle.requests,'get',return_value=Response({'error':{'message':KEY}},401)):
            response=self.client.post('/api/admin/ai/openrouter',headers=self.admin,json={'apiKey':'fixture-rejected-replacement','provider':'openrouter','refresh':True})
        self.assertFalse(response.json['ok']);self.assertNotIn(KEY,response.text);self.assertEqual(eagle._load_config()[openrouter_ai.SECRET],before)
        with patch.object(eagle.requests,'post',return_value=Response({},302,{'Location':'https://example.invalid/steal'})) as post:
            result=eagle.call_ollama_generate('','','Redirect',request_identity='teacher:fixture',use_cache=False)
        self.assertFalse(result['ok']);self.assertFalse(post.call_args.kwargs['allow_redirects'])

    def test_array_rubrics_use_object_root_for_native_structured_output(self):
        self.connect()
        with patch.object(eagle.requests,'post',return_value=self.completion('{"result":[1,2]}')) as post:
            result=eagle.call_ollama_generate('','','Array schema',feature='grading',response_schema={'type':'array','items':{'type':'integer'}},request_identity='teacher:fixture',use_cache=False)
        self.assertTrue(result['ok'],result);self.assertEqual(json.loads(result['text']),[1,2])
        self.assertEqual(post.call_args.kwargs['json']['response_format']['json_schema']['schema']['type'],'object')

    def test_challenges_use_configured_router_grader_with_thinking_forced_off(self):
        self.connect()
        eagle._update_config({'ai_thinking': {'grading': True}})
        metadata = {'supported_parameters': ['reasoning', 'structured_outputs'], 'reasoning': {'mandatory': False}}
        with patch.object(openrouter_ai, 'model_metadata', return_value=metadata), \
             patch.object(eagle.requests, 'post', return_value=self.completion()) as post:
            result = eagle.call_ollama_generate('', '', 'Challenge provider check', feature='grading',
                request_kind='challenge-grading', thinking=True, request_identity='teacher:fixture', use_cache=False)
        self.assertTrue(result['ok'], result)
        payload = post.call_args.kwargs['json']
        self.assertEqual(payload['model'], 'fixture/grading')
        self.assertEqual(payload['reasoning'], {'enabled': False, 'exclude': True})
        with patch.object(openrouter_ai, 'model_metadata', return_value={'reasoning': {'mandatory': True}}), \
             patch.object(eagle.requests, 'post') as post:
            result = eagle.call_ollama_generate('', '', 'Mandatory thinking', feature='grading',
                request_kind='challenge-grading', request_identity='teacher:fixture', use_cache=False)
        self.assertEqual(result['status'], 422)
        post.assert_not_called()

    def test_challenges_force_ollama_thinking_off_without_changing_other_grading(self):
        eagle._update_config({'ai_thinking': {'grading': True}})
        with patch.object(eagle.requests, 'post', return_value=Response({'response': 'Grade', 'done': True})) as post:
            result = eagle.call_ollama_generate('http://127.0.0.1:11434', 'fixture', 'Challenge local check',
                feature='grading', request_kind='challenge-grading', request_identity='teacher:fixture', use_cache=False)
            self.assertTrue(result['ok'], result)
            self.assertIs(post.call_args.kwargs['json']['think'], False)
            result = eagle.call_ollama_generate('http://127.0.0.1:11434', 'fixture', 'Ordinary local check',
                feature='grading', request_identity='teacher:fixture', use_cache=False)
            self.assertTrue(result['ok'], result)
            self.assertIs(post.call_args.kwargs['json']['think'], True)


if __name__=='__main__':unittest.main()
