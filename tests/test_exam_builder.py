"""Standalone exam pools, private variants, clocks and normalized grades."""
import copy
import time
import unittest
from unittest.mock import patch

import test_lab_exams as fixtures
eagle = fixtures.eagle
import exam_builder
import lab_exams


class ExamBuilderTests(unittest.TestCase):
    setUp = fixtures.LabExamTests.setUp
    tearDown = fixtures.LabExamTests.tearDown
    teacher_headers = fixtures.LabExamTests.teacher_headers
    student_headers = fixtures.LabExamTests.student_headers
    control = fixtures.LabExamTests.control
    session = fixtures.LabExamTests.session
    start = fixtures.LabExamTests.start
    stored = fixtures.LabExamTests.stored

    def create(self, **options):
        questions = [{'id': f'q{i}', 'type': 'multiple_choice', 'question': f'Private question {i}',
                      'options': ['Private key', 'Distractor'], 'correctAnswer': 0, 'points': i+1} for i in range(6)]
        questions[0]['required'] = True
        questions[0]['versions'] = [{'type': 'multiple_choice', 'question': 'Alternative private question',
                                     'options': ['No', 'Yes'], 'correctAnswer': 1, 'points': 7}]
        data = {'name': 'Standalone exam', 'examTopics': 'Foundations', 'classId': self.class_one, 'assignmentType': 'exam',
                'examDate': '2026-12-08', 'examQuestionCount': 3, 'examTimeLimitMinutes': 10,
                'quiz': {'questions': questions}, **options}
        response = self.client.post('/api/assignments/create', headers=self.teacher_headers, json=data)
        self.assertEqual(response.status_code, 200, response.json)
        return response.json['assignment']

    def test_exam_is_distinct_and_scheduled_without_exposing_question_pool(self):
        a = self.create()
        self.assertEqual(a['assignmentType'], 'exam')
        self.assertTrue(a['active'])
        self.assertFalse(a['examOpen'])
        view = self.client.get('/api/assignments', headers=self.student_headers)
        self.assertNotIn('Private question', view.text)
        self.assertNotIn('Private key', view.text)
        self.assertNotIn('versions', view.text)
        self.assertEqual(self.session(a).status_code, 403)
        self.assertEqual(self.client.get(f'/api/lab-reports/{a["id"]}/report', headers=self.student_headers).status_code, 403)
        self.assertEqual(self.client.get('/api/exams/questions', headers=self.student_headers).status_code, 403)

    def test_selected_pool_contains_stars_and_one_version_with_private_keys(self):
        a = self.create(); self.start(a)
        attempt = lab_exams.current(self.stored(a), self.student_email)
        self.assertEqual(len(attempt['quiz']['questions']), 3)
        self.assertIn('q0', [q['id'] for q in attempt['quiz']['questions']])
        self.assertEqual(attempt['quiz']['totalPoints'], sum(q['points'] for q in attempt['quiz']['questions']))
        projected = self.client.get(f'/api/lab-reports/{a["id"]}/report', headers=self.exam_headers)
        self.assertEqual(projected.status_code, 200, projected.json)
        self.assertNotIn('correctAnswer', projected.text)
        self.assertNotIn('versions', projected.text)
        self.assertNotIn('choiceOrder', projected.text)
        self.assertEqual(len(projected.json['quiz']['questions']), 3)
        # Unselected identities cannot be injected through draft or submit routes.
        omitted = next('q'+str(i) for i in range(6) if 'q'+str(i) not in {q['id'] for q in attempt['quiz']['questions']})
        result = self.client.put(f'/api/lab-reports/{a["id"]}/draft', headers=self.exam_headers, json={'revision':0,'responses':[{'questionId':omitted,'answer':0}]})
        self.assertEqual(result.status_code, 400)

    def test_selected_variant_with_different_options_saves_and_grades_correctly(self):
        q={'id':'variant','type':'multiple_choice','question':'Base','options':['A','B'],'correctAnswer':0,'points':2,
           'versions':[{'type':'multiple_choice','question':'Version','options':['A','B','C'],'correctAnswer':2,'points':9}]}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1)
        # Choose the alternative deterministically, retaining true option shuffling.
        with patch('exam_builder.secrets.SystemRandom.choice', side_effect=lambda choices: choices[-1]):
            self.start(a)
        attempt=lab_exams.current(self.stored(a), self.student_email)
        answer=attempt['choiceOrder']['variant'].index(2)
        responses=[{'questionId':'variant','answer':answer}]
        draft=self.client.put(f'/api/lab-reports/{a["id"]}/draft',headers=self.exam_headers,json={'revision':0,'responses':responses})
        self.assertEqual(draft.status_code,200,draft.json)
        result=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':responses})
        self.assertEqual(result.status_code,200,result.json)
        summary=lab_exams.student_summary(self.stored(a),self.student_email)
        self.assertEqual(summary['bestScore'],100.0)
        self.assertEqual(summary['letterGrade'],'A')

    def test_accommodations_are_private_and_clock_survives_pause(self):
        settings={'extendedWeekdays':2,'examTimeMultiplier':1.5,'examReadAloud':True}
        updated=self.client.post(f'/api/teacher/classes/{self.class_one}/accommodations',headers=self.teacher_headers,json={'studentEmail':self.student_email,'accommodations':settings})
        self.assertEqual(updated.status_code,200,updated.json)
        a=self.create();attempt=self.start(a)
        self.assertEqual(attempt['timeLimitSeconds'],900)
        self.assertTrue(attempt['readAloud'])
        deadline=attempt['deadlineAt']
        self.session(a,'pause',reason='hidden')
        self.control(a,'resume',email=self.student_email)
        resumed=self.session(a).json['attempt']
        self.assertEqual(resumed['deadlineAt'],deadline)
        self.assertAlmostEqual(deadline-time.time(),900,delta=3)

    def test_expiry_closes_saved_work_server_side_and_rejects_late_answers(self):
        a=self.create();self.start(a)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        q=attempt['quiz']['questions'][0]
        answer=attempt['choiceOrder'][q['id']].index(q['correctAnswer'])
        self.client.put(f'/api/lab-reports/{a["id"]}/draft',headers=self.exam_headers,json={'revision':0,'responses':[{'questionId':q['id'],'answer':answer}]})
        saved=self.stored(a);lab_exams.current(saved,self.student_email)['deadlineAt']=time.time()-1;eagle._save_assignment(saved)
        self.client.get('/api/lab-exams/session',headers=self.student_headers)
        ended=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(ended['status'],'closed');self.assertTrue(ended['timeExpired'])
        self.assertEqual(ended['score'],q['points'])
        self.assertEqual(self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[]}).status_code,403)

    def test_archive_is_searchable_private_deduplicated_and_retained_after_delete(self):
        a=self.create()
        view=self.client.get('/api/exams/questions?q=Alternative',headers=self.teacher_headers)
        self.assertEqual(view.status_code,200);self.assertEqual(view.json['total'],1)
        self.assertIn('no-store',view.headers['Cache-Control'])
        eagle._save_assignment(self.stored(a))
        all_questions=self.client.get('/api/exams/questions',headers=self.teacher_headers)
        self.assertEqual(all_questions.json['total'],6)
        eagle._get_assignment_path(a['id']).unlink()
        self.assertEqual(self.client.get('/api/exams/questions',headers=self.teacher_headers).json['total'],6)

    def class_exam_data(self,**options):
        return {'name':'Shared date exam','examTopics':'Biology','assignmentType':'exam','examDate':'2026-12-09',
                'classIds':[self.class_one,self.class_two],'batchId':'b'*32,
                'quiz':{'questions':[{'id':'q','type':'multiple_choice','question':'Which process makes glucose?','options':['Photosynthesis','Respiration'],'correctAnswer':0,'points':1}]},**options}

    def test_multi_class_exams_have_independent_controls_and_retry_ids(self):
        payload=self.class_exam_data()
        result=self.client.post('/api/exams/save',headers=self.teacher_headers,json=payload)
        self.assertEqual(result.status_code,200,result.json)
        rows=result.json['assignments'];self.assertEqual(len(rows),2)
        self.assertNotEqual(rows[0]['id'],rows[1]['id'])
        a,b=[eagle._load_assignment(row['id']) for row in rows]
        self.assertEqual(a['examDate'],b['examDate'])
        self.assertEqual(a['targetClassId'],self.class_one)
        self.assertEqual(b['targetClassId'],self.class_two)
        self.control(a,'open');self.assertTrue(self.stored(a)['examOpen']);self.assertFalse(self.stored(b)['examOpen'])
        self.assertEqual(self.session(b).status_code,403)
        repeated=self.client.post('/api/exams/save',headers=self.teacher_headers,json=payload)
        self.assertEqual(repeated.status_code,200,repeated.json)
        self.assertEqual(repeated.json['assignments'],rows)
        self.assertEqual(len(list(eagle.ASSIGNMENTS_DIR.glob('*.json'))),2)
        self.assertTrue(self.stored(a)['examOpen'],'A retry does not reset class dashboard controls')

    def test_multi_class_validates_every_target_before_writing_and_rejects_students(self):
        self.assertEqual(self.client.post('/api/exams/save',headers=self.student_headers,json=self.class_exam_data()).status_code,403)
        for options in ({'classIds':[self.class_one,'other-teachers-class']},{'classIds':[]},{'classIds':[self.class_one,self.class_one]},{'batchId':'invalid'},{'name':42},{'task':42}):
            result=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data(**options))
            self.assertIn(result.status_code,(400,403),result.json)
            self.assertEqual(list(eagle.ASSIGNMENTS_DIR.glob('*.json')),[])
        self.create(name='Shared date exam',classId=self.class_two)
        result=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data())
        self.assertEqual(result.status_code,409,result.json)
        self.assertEqual(len(list(eagle.ASSIGNMENTS_DIR.glob('*.json'))),1)

    def test_multi_class_partial_storage_failure_can_retry_without_duplicates(self):
        save=eagle._save_assignment;calls=[]
        def fail_second(assignment):
            calls.append(assignment['id'])
            return save(assignment) if len(calls)==1 else False
        with patch.object(eagle,'_save_assignment',side_effect=fail_second):
            result=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data())
        self.assertEqual(result.status_code,503,result.json)
        self.assertEqual(len(result.json['saved']),1)
        retry=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data())
        self.assertEqual(retry.status_code,200,retry.json)
        self.assertEqual(retry.json['assignments'][0]['id'],result.json['saved'][0]['id'])
        self.assertEqual(len(list(eagle.ASSIGNMENTS_DIR.glob('*.json'))),2)

    def test_deselecting_a_linked_class_retains_its_exam_separately(self):
        result=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data())
        a,b=result.json['assignments']
        view=self.client.get('/api/exams/'+a['id']+'/authoring',headers=self.teacher_headers).json['assignment']
        changed=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data(assignmentId=a['id'],classIds=[self.class_one],batchId='c'*32,examDate='2026-12-10',expectedRevision=view['examRevision'],linkedRevisions=view['linkedRevisions']))
        self.assertEqual(changed.status_code,200,changed.json)
        self.assertEqual(eagle._load_assignment(a['id'])['examDate'],'2026-12-10')
        self.assertEqual(eagle._load_assignment(b['id'])['examDate'],'2026-12-09')
        self.assertNotIn('examBatchId',eagle._load_assignment(b['id']))
        moved=self.client.post('/api/exams/save',headers=self.teacher_headers,json=self.class_exam_data(assignmentId=a['id'],classIds=[self.class_two]))
        self.assertEqual(moved.status_code,409)

    def test_archive_records_and_filters_class_context_without_duplicate_questions(self):
        a=self.create()
        view=self.client.get('/api/exams/questions?classId='+self.class_one,headers=self.teacher_headers)
        self.assertEqual(view.json['total'],6)
        self.assertEqual(view.json['questions'][0]['archiveClasses'],[{'id':self.class_one,'name':'Period One'}])
        self.assertEqual(self.client.get('/api/exams/questions?classId='+self.class_two,headers=self.teacher_headers).json['total'],0)
        self.create(classId=self.class_two)
        view=self.client.get('/api/exams/questions?classId='+self.class_two,headers=self.teacher_headers)
        self.assertEqual(view.json['total'],6)
        self.assertEqual(len(view.json['questions'][0]['archiveClasses']),2)
        self.assertEqual(len(self.client.get('/api/exams/questions',headers=self.teacher_headers).json['questions']),6)
        import json
        path=exam_builder.archive_path(eagle,self.teacher_email)
        entries=json.loads(path.read_text(encoding='utf-8'));entries['legacy']={'type':'written','question':'Legacy question','points':1}
        path.write_text(json.dumps(entries),encoding='utf-8')
        unknown=self.client.get('/api/exams/questions?classId=unclassified',headers=self.teacher_headers)
        self.assertEqual(unknown.json['total'],1)
        post=self.client.post('/api/exams/questions',headers=self.teacher_headers,json={'name':'Draft','examTopics':'Math','classId':self.class_one,'targetClassId':'unowned','quiz':{'questions':[{'id':'new','type':'written','question':'Explain addition.','points':1}]}})
        self.assertEqual(post.status_code,200,post.json)
        row=next(q for q in post.json['questions'] if q['question']=='Explain addition.')
        self.assertEqual(row['archiveClasses'],[{'id':self.class_one,'name':'Period One'}])

    def test_invalid_pools_versions_and_timing_are_rejected(self):
        for data in [{'examDate':'bad'}, {'examQuestionCount':7}, {'examQuestionCount':-1}, {'examTimeLimitMinutes':True}, {'examTimeLimitMinutes':481}]:
            with self.subTest(data=data):
                with self.assertRaises(AssertionError):self.create(**data)
        base={'id':'q','type':'written','question':'Explain','points':2,'versions':[{'type':'multiple_choice','question':'Different type','points':1}]}
        with self.assertRaises(AssertionError):self.create(quiz={'questions':[base]},examQuestionCount=1)

    def test_best_score_compares_percentages_across_different_raw_totals(self):
        a=self.create()
        a['examStudents']={self.student_email:{'attempts':[
            {'id':'one','status':'submitted','score':18,'quiz':{'totalPoints':20}},
            {'id':'two','status':'submitted','score':25,'quiz':{'totalPoints':40}}]}}
        summary=lab_exams.student_summary(a,self.student_email)
        self.assertEqual(summary['bestScore'],90.0);self.assertEqual(summary['letterGrade'],'A')

    def test_agenda_contains_exam_without_questions_or_a_published_plan(self):
        from lesson_plan_store import normalize_week_start
        from datetime import date, timedelta
        store=eagle.app.extensions['eagle_lesson_plan_store']
        week=normalize_week_start()
        future=(date.fromisoformat(week)+timedelta(days=7)).isoformat()
        with patch.object(store,'base_dir',self.root/'plans'),patch.object(store,'catalog_path',self.root/'plans/catalog.json'):
            a=self.create(examDate=future)
            published=self.client.put(f'/api/teacher/classes/{self.class_one}/lesson-plans/{future}',headers=self.teacher_headers,json={'expected_version':0,'days':{'monday':{'markdown':'FUTURE PRIVATE LESSON'}}})
            self.assertEqual(published.status_code,200,published.json)
            view=self.client.get(f'/api/classes/{self.class_one}/lesson-plans?week={future}',headers=self.student_headers)
            self.assertEqual(view.status_code,200,view.json)
            self.assertEqual(view.json['plan']['days']['monday']['exams'][0]['id'],a['id'])
            self.assertNotIn('Private question',view.text);self.assertNotIn('correctAnswer',view.text)
            self.assertNotIn('FUTURE PRIVATE LESSON',view.text)
            self.assertFalse(view.json['plan']['days']['monday']['exams'][0]['exam']['open'])

    def test_student_score_list_uses_percent_before_detailed_release(self):
        a=self.create();self.start(a)
        attempt=lab_exams.current(self.stored(a),self.student_email)
        responses=[{'questionId':q['id'],'answer':attempt['choiceOrder'][q['id']].index(q['correctAnswer'])} for q in attempt['quiz']['questions']]
        self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':responses})
        scores=self.client.post('/api/assignments/student-scores',headers=self.student_headers,json={})
        self.assertEqual(scores.status_code,200,scores.json)
        self.assertEqual(scores.json['scores'][0]['totalScore'],100.0)
        self.assertEqual(scores.json['scores'][0]['maxTotal'],100)

    def test_untimed_attempt_and_pool_edit_before_first_start(self):
        a=self.create(examTimeLimitMinutes=0)
        self.control(a,'unlock',email=self.student_email)
        saved=self.stored(a)
        result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'quiz':saved['quiz'],'examQuestionCount':2})
        self.assertEqual(result.status_code,200,result.json)
        attempt=self.start(a)
        self.assertIsNone(attempt['deadlineAt'])
        result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'examTimeLimitMinutes':5})
        self.assertEqual(result.status_code,409)

    def test_manual_items_stay_in_progress_until_the_selected_attempt_is_graded(self):
        a=self.create(quiz={'questions':[{'id':'written','type':'written','question':'Explain the result.','points':10}]},examQuestionCount=1)
        self.start(a)
        self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'written','answer':'Explanation'}]})
        saved=self.stored(a);summary=lab_exams.student_summary(saved,self.student_email)
        self.assertTrue(summary['gradingPending']);self.assertIsNone(summary['bestScore'])
        attempt=lab_exams.current(saved,self.student_email)
        result=self.client.post(f'/api/lab-exams/{a["id"]}/grade',headers=self.teacher_headers,json={'email':self.student_email,'attemptId':attempt['id'],'questionId':'written','score':8.55,'revision':attempt['gradingRevision']})
        self.assertEqual(result.status_code,200,result.json)
        summary=lab_exams.student_summary(self.stored(a),self.student_email)
        self.assertFalse(summary['gradingPending']);self.assertEqual(summary['bestScore'],85.5);self.assertEqual(summary['letterGrade'],'B')
        report=eagle._build_class_mastery_report_uncached(self.class_one,self.teacher_email)
        self.assertEqual(report['students'][0]['assignmentScores'][a['name']]['percent'],85.5)

    def test_reference_runs_require_exact_authored_source_in_the_selected_attempt(self):
        q={'id':'reference','type':'written','question':'Explain','points':10,'codeSnippet':'print(42)','codeLanguage':'python','shellEnabled':True}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1);self.start(a)
        payload={'user_token':self.student_token,'language':'python','code':'print(42)','labReport':{'assignmentId':a['id'],'questionId':'reference','clientId':self.tab}}
        with eagle.app.test_request_context('/'):
            context,error=eagle._resolve_execution_context(payload,'reference-fixture')
            self.assertIsNone(error);self.assertIsNone(context['allowed_root'])
            context,error=eagle._resolve_execution_context({**payload,'code':'print(43)'},'reference-fixture')
            self.assertIsNone(context);self.assertIn('cannot be changed',error)


if __name__=='__main__':unittest.main()
