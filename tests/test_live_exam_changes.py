import copy
import unittest
from unittest.mock import patch
import test_exam_builder as fixtures
import lab_exams
import exam_records
eagle=fixtures.eagle


class LiveExamTests(unittest.TestCase):
    setUp=fixtures.ExamBuilderTests.setUp
    tearDown=fixtures.ExamBuilderTests.tearDown
    create=fixtures.ExamBuilderTests.create
    start=fixtures.ExamBuilderTests.start
    control=fixtures.ExamBuilderTests.control
    stored=fixtures.ExamBuilderTests.stored
    session=fixtures.ExamBuilderTests.session
    teacher_headers=fixtures.ExamBuilderTests.teacher_headers
    student_headers=fixtures.ExamBuilderTests.student_headers

    def test_live_question_edit_preserves_evidence_and_rescores_selected_answer(self):
        q={'id':'q','type':'multiple_choice','question':'Which value?','options':['42','48'],'correctAnswer':1,'points':2}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1);self.start(a)
        before=lab_exams.current(self.stored(a),self.student_email)
        answer=before['choiceOrder']['q'].index(0)
        self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'q','answer':answer}]})
        self.control(a,'close');self.control(a,'release_test')
        changed=copy.deepcopy(self.stored(a)['quiz']);changed['questions'][0].update(question='Corrected: which value?',correctAnswer=0)
        result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':changed})
        self.assertEqual(result.status_code,200,result.json)
        after=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(after['score'],2);self.assertEqual(after['contentRevision'],1)
        self.assertEqual(after['responses'][0]['answer'],0)
        self.assertEqual(after['quiz']['questions'][0]['correctAnswer'],0)
        self.assertEqual(exam_records.store(eagle.ASSIGNMENTS_DIR).read(after['originalQuizRef'])['questions'][0]['correctAnswer'],1)
        review=self.client.get('/api/lab-exams/'+a['id']+'/review',headers=self.student_headers)
        self.assertEqual(review.status_code,200,review.json);self.assertEqual(review.json['percent'],100)
        self.assertNotIn('correctAnswer',review.text)

    def test_pending_review_remains_released_as_teacher_grades(self):
        q={'id':'q','type':'written','question':'Explain the process.','points':5}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1);self.start(a)
        self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'q','answer':'An explanation'}]})
        self.assertEqual(self.control(a,'release_test').status_code,400)
        self.control(a,'close');released=self.control(a,'release_test')
        self.assertEqual(released.status_code,200,released.json)
        review=self.client.get('/api/lab-exams/'+a['id']+'/review',headers=self.student_headers)
        self.assertEqual(review.status_code,200,review.json);self.assertTrue(review.json['gradingPending'])
        self.assertTrue(review.json['savedResponses'][0]['gradingPending'])
        attempt=lab_exams.current(self.stored(a),self.student_email)
        grade=self.client.post('/api/lab-exams/'+a['id']+'/grade',headers=self.teacher_headers,json={'email':self.student_email,'attemptId':attempt['id'],'questionId':'q','score':5,'revision':attempt.get('gradingRevision',0)})
        self.assertEqual(grade.status_code,200,grade.json)
        updated=self.client.get('/api/lab-exams/'+a['id']+'/review',headers=self.student_headers)
        self.assertEqual(updated.status_code,200,updated.json);self.assertEqual(updated.json['percent'],100);self.assertFalse(updated.json['gradingPending'])
        self.assertNotEqual(review.json['reviewRevision'],updated.json['reviewRevision'])

    def test_active_accommodation_and_question_revision_are_returned_without_resetting_time(self):
        q={'id':'q','type':'multiple_choice','question':'Original','options':['A','B'],'correctAnswer':0,'points':1}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1);self.start(a)
        before=lab_exams.current(self.stored(a),self.student_email)
        classes=eagle._load_classes();classes['classes'][0]['accommodations']={self.student_email:{'examReadAloud':True}};eagle._save_classes(classes)
        changed=copy.deepcopy(self.stored(a)['quiz']);changed['questions'][0]['question']='Corrected wording'
        result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':changed})
        self.assertEqual(result.status_code,200,result.json)
        heartbeat=self.session(a,action='heartbeat')
        self.assertTrue(heartbeat.json['attempt']['readAloud']);self.assertEqual(heartbeat.json['attempt']['contentRevision'],1)
        self.assertEqual(heartbeat.json['attempt']['deadlineAt'],before['deadlineAt'])
        view=self.client.get('/api/lab-reports/'+a['id']+'/report',headers=self.exam_headers)
        self.assertEqual(view.json['quiz']['questions'][0]['question'],'Corrected wording')
        self.assertNotIn('correctAnswer',view.text)
        changed['questions'][0]['options'].append('C')
        denied=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':changed})
        self.assertEqual(denied.status_code,400)

    def test_selected_alternate_is_corrected_and_manual_items_require_new_grading(self):
        q={'id':'q','type':'written','question':'Base task','points':2,'versions':[{'type':'written','question':'Alternate task','points':2}]}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1)
        with patch('secrets.SystemRandom.choice',side_effect=lambda values:values[-1]):self.start(a)
        self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'q','answer':'Saved original answer'}]})
        self.control(a,'close');self.control(a,'release_test')
        old=lab_exams.current(self.stored(a),self.student_email)
        self.client.post('/api/lab-exams/'+a['id']+'/grade',headers=self.teacher_headers,json={'email':self.student_email,'attemptId':old['id'],'questionId':'q','score':2,'revision':old.get('gradingRevision',0)})
        quiz=copy.deepcopy(self.stored(a)['quiz']);quiz['questions'][0]['versions'][0]['question']='Corrected alternate task'
        updated=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':quiz})
        self.assertEqual(updated.status_code,200,updated.json)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(attempt['quiz']['questions'][0]['question'],'Corrected alternate task')
        self.assertTrue(attempt['gradingPending']);self.assertIsNone(attempt['responses'][0]['manualScore'])
        self.assertEqual(attempt['responses'][0]['answer'],'Saved original answer')
        self.assertEqual(exam_records.store(eagle.ASSIGNMENTS_DIR).read(attempt['originalResponsesRef'])[0]['manualScore'],2)

    def test_queued_start_cannot_bypass_fifo_and_does_not_block_health(self):
        a=self.create();self.control(a,'open')
        for body in ([],['join'],'join',1):
            invalid=self.client.post('/api/lab-exams/'+a['id']+'/admission',headers=self.student_headers,json=body)
            self.assertEqual(invalid.status_code,400,invalid.json)
        for client in ({'invalid':'client'},None,[],'short'):
            invalid=self.client.post('/api/lab-exams/'+a['id']+'/session',headers=self.student_headers,json={'action':'start','clientId':client})
            self.assertEqual(invalid.status_code,400,invalid.json)
        joined=self.client.post('/api/lab-exams/'+a['id']+'/admission',headers=self.student_headers,json={'action':'join','clientId':self.tab})
        self.assertTrue(joined.json['ready'])
        token='second-queue-fixture';eagle._student_tokens[token]={'email':self.missing_email,'role':'student'};self.addCleanup(eagle._student_tokens.pop,token,None)
        queued=self.client.post('/api/lab-exams/'+a['id']+'/session',headers={'X-User-Token':token},json={'action':'start','clientId':'b'*32})
        self.assertEqual(queued.status_code,202,queued.json)
        self.assertEqual(lab_exams.record(self.stored(a),self.missing_email),{})
        self.assertEqual(self.client.get('/health').status_code,200)
