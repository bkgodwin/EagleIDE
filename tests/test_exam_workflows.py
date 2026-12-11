"""Score-only disclosure, one-use makeup decisions and isolated rehearsals."""
import copy
import time
import unittest
from unittest.mock import patch
import test_exam_builder as fixtures
import lab_exams
import exam_preview

eagle = fixtures.eagle


class ExamWorkflowTests(unittest.TestCase):
    setUp = fixtures.ExamBuilderTests.setUp
    tearDown = fixtures.ExamBuilderTests.tearDown
    create = fixtures.ExamBuilderTests.create
    teacher_headers = fixtures.ExamBuilderTests.teacher_headers
    student_headers = fixtures.ExamBuilderTests.student_headers
    control = fixtures.ExamBuilderTests.control
    session = fixtures.ExamBuilderTests.session
    start = fixtures.ExamBuilderTests.start
    stored = fixtures.ExamBuilderTests.stored

    def submit(self, a):
        attempt=lab_exams.current(self.stored(a),self.student_email)
        answers=[{'questionId':q['id'],'answer':attempt.get('choiceOrder',{}).get(q['id'],list(range(len(q.get('options',[]))))).index(q['correctAnswer']) if q['type']=='multiple_choice' else 'Student explanation'} for q in attempt['quiz']['questions']]
        result=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':answers})
        self.assertEqual(result.status_code,200,result.json)
        return lab_exams.current(self.stored(a),self.student_email)

    def test_pending_score_final_score_and_independent_test_release(self):
        questions=[{'id':'choice','type':'multiple_choice','question':'Pick A','points':1,'options':['A','B'],'correctAnswer':0},
                   {'id':'essay','type':'written','question':'Explain','points':1}]
        a=self.create(quiz={'questions':questions},examQuestionCount=2)
        self.start(a);attempt=self.submit(a)
        summary=lab_exams.student_summary(self.stored(a),self.student_email)
        self.assertEqual(summary['latestScore'],50)
        self.assertTrue(summary['latestGradingPending'])
        self.assertIsNone(summary['bestScore'])
        url=f'/api/lab-exams/{a["id"]}/review'
        self.assertEqual(self.client.get(url,headers=self.student_headers).status_code,403)
        grade=self.client.post(f'/api/lab-exams/{a["id"]}/grade',headers=self.teacher_headers,json={'email':self.student_email,'attemptId':attempt['id'],'revision':attempt['gradingRevision'],'questionId':'essay','score':1})
        self.assertEqual(grade.status_code,200,grade.json)
        self.assertEqual(self.control(a,'release_scores').status_code,200)
        self.assertEqual(self.client.get(url,headers=self.student_headers).status_code,403)
        self.control(a,'close')
        self.assertEqual(self.control(a,'release_test').status_code,200)
        view=self.client.get(url,headers=self.student_headers)
        self.assertEqual(view.status_code,200,view.json)
        self.assertNotIn('correctAnswer',view.text)
        self.assertNotIn('manualScore',view.text)
        summary=lab_exams.student_summary(self.stored(a),self.student_email)
        self.assertEqual(summary['latestScore'],100)
        self.assertFalse(summary['latestGradingPending'])
        self.assertEqual(self.control(a,'hide_test').status_code,200)
        self.assertEqual(self.client.get(url,headers=self.student_headers).status_code,403)
        self.assertEqual(lab_exams.student_summary(self.stored(a),self.student_email)['bestScore'],100)

    def test_makeup_before_first_attempt_stale_approval_and_one_use(self):
        a=self.create()
        url=f'/api/lab-exams/{a["id"]}/makeup'
        req=self.client.post(url,headers=self.student_headers)
        self.assertEqual(req.status_code,200,req.json)
        request_id=req.json['exam']['makeupRequest']['id']
        self.assertEqual(self.client.post(url,headers=self.student_headers).json['exam']['makeupRequest']['id'],request_id)
        self.assertEqual(self.session(a).status_code,403)
        self.assertEqual(self.control(a,'approve_makeup',email=self.student_email,requestId='stale').status_code,409)
        approved=self.control(a,'approve_makeup',email=self.student_email,requestId=request_id)
        self.assertEqual(approved.status_code,200,approved.json)
        attempt=self.session(a)
        self.assertEqual(attempt.status_code,200,attempt.json)
        self.assertEqual(attempt.json['attempt']['timeLimitSeconds'],600)
        self.assertEqual(self.client.post(url,headers=self.student_headers).status_code,409)
        self.submit(a)
        self.assertEqual(self.session(a).status_code,403)
        self.assertEqual(self.control(a,'approve_makeup',email=self.student_email,requestId=request_id).status_code,409)
        self.assertNotIn('makeupRequest',self.client.get('/api/assignments',headers=self.student_headers).json['assignments'][0].get('examStudents',{}))

    def test_authoring_requires_name_topics_and_valid_default_and_study_ids(self):
        a=self.create()
        for data in ({'examTopics':''},{'name':''},{'examDefaultPoints':True},{'examDefaultPoints':0},{'examStudyMaterials':['../private']}):
            response=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],**data})
            self.assertEqual(response.status_code,400,response.json)
        self.assertEqual(self.stored(a)['examTopics'],'Foundations')

    def test_coteacher_cannot_change_auth_header_to_escape_an_active_exam(self):
        a=self.create();self.start(a)
        classes=eagle._load_classes();classes['classes'][0]['coteachers']=[self.student_email];eagle._save_classes(classes)
        headers={'X-Teacher-Token':self.student_token}
        self.assertEqual(self.client.get('/api/auth/me',headers=headers).status_code,200)
        for path in ('/api/wiki/tree','/api/assignments/folders?classId='+self.class_one):
            self.assertEqual(self.client.get(path,headers=headers).status_code,423)
        self.assertEqual(self.client.post('/api/exams/preview',headers=headers,json={'assignmentId':a['id'],'clientId':self.tab}).status_code,423)

    def preview(self,a):
        result=self.client.post('/api/exams/preview',headers=self.teacher_headers,json={'assignmentId':a['id'],'clientId':self.tab})
        self.assertEqual(result.status_code,200,result.json)
        return result.json['assignment']['id']

    def test_preview_is_owner_and_tab_bound_randomized_immutable_and_never_a_submission(self):
        a=self.create();identity=self.preview(a)
        url='/api/exams/preview/'+identity
        headers={**self.teacher_headers,'X-Exam-Client':self.tab}
        view=self.client.get(url,headers=headers)
        self.assertEqual(view.status_code,200,view.json)
        self.assertEqual(len(view.json['quiz']['questions']),3)
        self.assertNotIn('correctAnswer',view.text)
        self.assertEqual(self.client.get(url,headers=self.student_headers).status_code,403)
        self.assertEqual(self.client.get(url,headers={**headers,'X-Exam-Client':'b'*32}).status_code,403)
        entry=eagle.app.extensions['exam_previews'][identity]['assignment']
        attempt=exam_preview.attempt(entry)
        self.assertEqual(self.client.post(url,headers=headers,json={'action':'pause','clientId':self.tab,'reason':'fullscreen'}).json['attempt']['status'],'paused')
        answer=[{'questionId':q['id'],'answer':attempt['choiceOrder'][q['id']].index(q['correctAnswer'])} for q in attempt['quiz']['questions']]
        self.assertEqual(self.client.put(url,headers=headers,json={'revision':0,'responses':answer}).status_code,403)
        self.assertEqual(self.client.post(url,headers=headers,json={'action':'start','clientId':self.tab}).json['attempt']['status'],'active')
        result=self.client.post(url,headers=headers,json={'action':'submit','clientId':self.tab,'revision':0,'responses':answer})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(result.json['percent'],100)
        self.assertNotIn('examStudents',self.stored(a))
        self.assertEqual(self.stored(a)['submissions'],[])
        self.assertEqual(len(list(eagle.ASSIGNMENTS_DIR.glob('*.json'))),1)
        self.assertEqual(self.client.delete(url,headers=headers).status_code,200)

    def test_preview_deadline_and_class_revocation_fail_closed(self):
        a=self.create();identity=self.preview(a)
        entry=eagle.app.extensions['exam_previews'][identity]['assignment']
        entry['_previewAttempt']['deadlineAt']=time.time()-1
        headers={**self.teacher_headers,'X-Exam-Client':self.tab}
        url='/api/exams/preview/'+identity
        result=self.client.post(url,headers=headers,json={'action':'heartbeat','clientId':self.tab})
        self.assertEqual(result.json['attempt']['status'],'submitted')
        self.assertEqual(self.client.post(url,headers=headers,json={'action':'start','clientId':self.tab}).status_code,403)
        with patch.object(eagle,'_class_dashboard_access',return_value=False):
            self.assertEqual(self.client.get(url,headers=headers).status_code,403)

    def test_preview_runner_rejects_other_execution_and_uses_selected_source_without_files(self):
        q={'id':'reference','type':'written','question':'Explain','points':1,'codeSnippet':'print(42)','codeLanguage':'python','shellEnabled':True}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1);identity=self.preview(a)
        self.assertEqual(self.client.get('/api/auth/me',headers=self.teacher_headers).status_code,200)
        payload={'teacher_token':self.teacher_token,'language':'python','code':'print(42)','labReport':{'assignmentId':identity,'questionId':'reference','clientId':self.tab}}
        with eagle.app.test_request_context('/'):
            context,error=eagle._resolve_execution_context(payload,'preview-runner')
            self.assertIsNone(error);self.assertIsNone(context['allowed_root'])
            context,error=eagle._resolve_execution_context({**payload,'code':'print(43)'},'preview-runner')
            self.assertIsNone(context);self.assertIn('cannot be changed',error)
            context,error=eagle._resolve_execution_context({k:v for k,v in payload.items() if k!='labReport'},'preview-runner')
            self.assertIsNone(context);self.assertIn('exam',error)
        url='/api/exams/preview/'+identity
        headers={**self.teacher_headers,'X-Exam-Client':self.tab}
        self.client.post(url,headers=headers,json={'action':'pause','clientId':self.tab})
        with eagle.app.test_request_context('/'):
            context,error=eagle._resolve_execution_context(payload,'preview-runner')
            self.assertIsNone(context);self.assertIn('Resume',error)

    def test_preview_accepts_current_unsaved_pool_without_publishing_an_exam(self):
        a=self.create();data={**copy.deepcopy(a),'classId':self.class_one,'clientId':self.tab}
        data.pop('assignmentId',None)
        data['quiz']['questions'][0]['question']='Unsaved preview change'
        result=self.client.post('/api/exams/preview',headers=self.teacher_headers,json=data)
        self.assertEqual(result.status_code,200,result.json)
        self.assertNotEqual(self.stored(a)['quiz']['questions'][0]['question'],'Unsaved preview change')


if __name__=='__main__':
    unittest.main()
