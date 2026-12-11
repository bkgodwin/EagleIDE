"""Synthetic exam lifecycle, failure, privacy and class-load regressions."""
import copy
import hashlib
import json
import sqlite3
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import exam_builder
import exam_records
import exam_system
import lab_exams
import test_exam_workflows as fixtures

eagle = fixtures.eagle


class ExamSystemTests(unittest.TestCase):
    setUp = fixtures.ExamWorkflowTests.setUp
    tearDown = fixtures.ExamWorkflowTests.tearDown
    create = fixtures.ExamWorkflowTests.create
    teacher_headers = fixtures.ExamWorkflowTests.teacher_headers
    student_headers = fixtures.ExamWorkflowTests.student_headers
    control = fixtures.ExamWorkflowTests.control
    session = fixtures.ExamWorkflowTests.session
    start = fixtures.ExamWorkflowTests.start
    stored = fixtures.ExamWorkflowTests.stored

    def post(self, a, suffix, data, headers=None):
        return self.client.post(f'/api/lab-exams/{a["id"]}/{suffix}', headers=headers or self.teacher_headers, json=data)

    def get(self, a, suffix, headers=None):
        return self.client.get(f'/api/lab-exams/{a["id"]}/{suffix}', headers=headers or self.teacher_headers)

    def written(self, **kwargs):
        return self.create(quiz={'questions':[{'id':'essay','type':'written','question':'Explain addition.','solutionExplanation':'Add the values.','points':4,'gradingRubric':[{'label':'Method','points':2},{'label':'Result','points':2}]}]},examQuestionCount=1,**kwargs)

    def complete(self, a, answers=None):
        self.start(a)
        at=lab_exams.current(self.stored(a),self.student_email)
        answers=answers if answers is not None else [{'questionId':q['id'],'answer':'A student response'} for q in at['quiz']['questions'] if q['type'] not in lab_exams.DISPLAY_TYPES]
        result=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':answers,'submissionId':'d'*32})
        self.assertEqual(result.status_code,200,result.json)
        return lab_exams.current(self.stored(a),self.student_email),result.json

    def grade_data(self, at, **kwargs):
        return {'email':self.student_email,'attemptId':at['id'],'questionId':'essay','revision':at['gradingRevision'],**kwargs}

    def test_author_revision_rejects_second_tab_and_keeps_current_version(self):
        a=self.written()
        payload={'assignmentId':a['id'],'expectedRevision':a.get('examRevision',0),'name':'Saved version'}
        first=self.client.post('/api/assignments/update',headers=self.teacher_headers,json=payload)
        self.assertEqual(first.status_code,200,first.json)
        second=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={**payload,'name':'Stale overwrite'})
        self.assertEqual(second.status_code,409,second.json)
        self.assertEqual(self.stored(a)['name'],'Saved version')

    def test_archive_failure_cannot_veto_admission_pause_and_author_save(self):
        a=self.written()
        with patch.object(exam_builder,'archive',side_effect=OSError('disk full')):
            self.start(a)
            self.assertEqual(self.session(a,'pause',reason='hidden').status_code,200)
            result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'name':'Kept despite archive outage'})
            self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.stored(a)['name'],'Kept despite archive outage')

    def test_individual_lock_survives_class_close_and_reopen(self):
        a=self.written()
        self.control(a,'lock',email=self.student_email)
        self.control(a,'close');self.control(a,'open')
        self.assertEqual(lab_exams.record(self.stored(a),self.student_email)['access'],'locked')
        self.assertEqual(self.session(a).status_code,403)
        self.control(a,'unlock',email=self.student_email)
        self.assertEqual(self.session(a).status_code,200)

    def test_snapshot_and_receipt_remain_fixed_after_author_changes_and_replay(self):
        a=self.written(task='Original instructions')
        at,result=self.complete(a)
        receipt=result['receipt']
        self.assertEqual(receipt['attemptId'],at['id'])
        self.assertEqual(receipt['answeredCount'],1)
        updated=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':a['id'],'task':'Changed instructions','name':'Changed title'})
        self.assertEqual(updated.status_code,200,updated.json)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['task'],'Original instructions')
        replay=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[],'submissionId':'d'*32})
        self.assertEqual(replay.status_code,200,replay.json)
        self.assertEqual(replay.json['receipt'],receipt)
        self.assertEqual(len(lab_exams.record(self.stored(a),self.student_email)['attempts']),1)
        self.assertEqual(self.get(a,'receipt',self.student_headers).json['receipt'],receipt)

    def test_manual_visibility_applies_to_summary_review_and_attempt_selector(self):
        a=self.written(examSettings={'scorePolicy':'manual'})
        at,_=self.complete(a)
        grade=self.post(a,'grade',self.grade_data(at,score=4,comment='Good method',rubricScores=[2,2]))
        self.assertEqual(grade.status_code,200,grade.json)
        summary=lab_exams.student_summary(self.stored(a),self.student_email)
        for key in ['bestScore','recordedScore','latestScore','percent']:self.assertIsNone(summary[key],key)
        self.control(a,'close')
        self.control(a,'release_test',includeSolutions=False)
        review=self.get(a,'review',self.student_headers)
        self.assertFalse(review.json['scoreVisible'])
        self.assertIsNone(review.json['attempts'][0]['score'])
        self.assertNotIn('pointsEarned',review.text)
        self.assertNotIn('solutionExplanation',review.text)
        self.control(a,'release_scores')
        self.assertEqual(lab_exams.student_summary(self.stored(a),self.student_email)['recordedScore'],100)

    def test_rubric_feedback_score_conflicts_and_audit(self):
        a=self.written();at,_=self.complete(a)
        data=self.grade_data(at,score=3,comment='Check the final value',rubricScores=[2,1])
        bad=self.post(a,'grade',{**data,'score':4})
        self.assertEqual(bad.status_code,400,bad.json)
        result=self.post(a,'grade',data);self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.post(a,'grade',data).status_code,409)
        current=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(current['responses'][0]['rubricScores'],[2,1])
        comment=self.post(a,'grade-feedback',self.grade_data(current,comment='Updated comment'))
        self.assertEqual(comment.status_code,200,comment.json)
        current=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(current['score'],3)
        self.assertEqual(current['responses'][0]['teacherComment'],'Updated comment')
        events=self.get(a,'audit').json['events']
        self.assertIn('manual_grade',[e['action'] for e in events]);self.assertIn('feedback',[e['action'] for e in events])
        self.assertEqual(self.get(a,'audit',self.student_headers).status_code,403)

    def test_ai_is_explicit_bounded_and_manual_override_still_works(self):
        a=self.written();at,_=self.complete(a)
        def generate(*args,**kwargs):
            self.assertIn('Explain addition.',args[2]);self.assertIn('Add the values.',args[2]);self.assertIn('A student response',args[2])
            self.assertEqual(kwargs['request_kind'],'exam-grade')
            return {'ok':True,'text':'{"scores":[{"questionId":"essay","score":2.5}]}'}
        with patch.object(eagle,'_load_config',return_value={'ai_explainer_enabled':True}),patch.object(eagle,'call_ollama_generate',side_effect=generate) as model:
            self.get(a,'teacher?summary=1');self.assertEqual(model.call_count,0)
            response=self.post(a,'ai-grade',self.grade_data(at));self.assertEqual(response.status_code,200,response.json)
        current=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(current['score'],2.5);self.assertEqual(current['responses'][0]['gradingSource'],'ai')
        self.assertEqual(self.post(a,'grade',self.grade_data(current,score=4)).status_code,200)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],4)

    def test_ai_invalid_outputs_do_not_change_any_scores(self):
        a=self.written();at,_=self.complete(a)
        for raw in ['{}','{"scores":[]}','{"scores":[{"questionId":"essay","score":99}]}','{"scores":[{"questionId":"essay","score":true}]}','{"scores":[{"questionId":"other","score":1}]}']:
            with self.subTest(raw=raw),patch.object(eagle,'_load_config',return_value={'ai_explainer_enabled':True}),patch.object(eagle,'call_ollama_generate',return_value={'ok':True,'text':raw}):
                self.assertEqual(self.post(a,'ai-grade',self.grade_data(at)).status_code,400)
                self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['gradingRevision'],at['gradingRevision'])

    def test_ai_cannot_overwrite_newer_manual_grade(self):
        a=self.written();at,_=self.complete(a)
        def generate(*args,**kwargs):
            with eagle.app.test_client() as other:
                result=other.post(f'/api/lab-exams/{a["id"]}/grade',headers=self.teacher_headers,json=self.grade_data(at,score=4))
                self.assertEqual(result.status_code,200,result.json)
            return {'ok':True,'text':'{"scores":[{"questionId":"essay","score":1}]}'}
        with patch.object(eagle,'_load_config',return_value={'ai_explainer_enabled':True}),patch.object(eagle,'call_ollama_generate',side_effect=generate):
            self.assertEqual(self.post(a,'ai-grade',self.grade_data(at)).status_code,409)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],4)

    def test_grading_grants_require_staff_and_are_revocable(self):
        a=self.written();at,_=self.complete(a)
        settings=self.get(a,'settings').json
        rejected=self.post(a,'settings',{'revision':settings['revision'],'settings':{},'graders':[self.student_email]})
        self.assertEqual(rejected.status_code,400,rejected.json)
        users=eagle._load_users();staff=copy.deepcopy(next(u for u in users['users'] if u['email']==self.student_email));staff.update(email='grader@example.test',role='teacher',enabled=True);users['users'].append(staff);eagle._save_users(users)
        token='synthetic-staff-grader';eagle._teacher_tokens[token]={'email':staff['email'],'role':'teacher'};self.addCleanup(lambda:eagle._teacher_tokens.pop(token,None));headers={'X-Teacher-Token':token}
        allowed=self.post(a,'settings',{'revision':settings['revision'],'settings':{},'graders':[staff['email']]})
        self.assertEqual(allowed.status_code,200,allowed.json)
        self.assertEqual(self.get(a,'teacher?summary=1',headers).status_code,200)
        self.assertEqual(self.post(a,'grade',self.grade_data(at,score=2),headers).status_code,200)
        self.assertEqual(self.post(a,'teacher',{'action':'open'},headers).status_code,403)
        result=self.post(a,'settings',{'revision':allowed.json['revision'],'settings':{},'graders':[]})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.get(a,'teacher?summary=1',headers).status_code,403)

    def test_teacher_approved_recovery_retains_completed_original(self):
        a=self.written();at,_=self.complete(a)
        proposed=[{'questionId':'essay','answer':'Recovered original device work'}]
        result=self.post(a,'recovery',{'attemptId':at['id'],'responses':proposed},self.student_headers)
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['responses'][0]['answer'],'A student response')
        decision=self.post(a,'operations',{'action':'recovery_approve','emails':[self.student_email],'requestId':result.json['requestId']})
        self.assertEqual(decision.status_code,200,decision.json)
        resumed=self.session(a);self.assertEqual(resumed.status_code,200,resumed.json)
        self.assertIn('Recovered original device work',resumed.text)
        history=lab_exams.record(self.stored(a),self.student_email)['attempts']
        self.assertEqual(len(history),2);self.assertEqual(history[0]['responses'][0]['answer'],'A student response')

    def test_incident_pause_freezes_deadline_and_extra_time_is_audited(self):
        a=self.written();self.start(a)
        before=lab_exams.current(self.stored(a),self.student_email)['deadlineAt']
        self.assertEqual(self.post(a,'operations',{'action':'add_time','minutes':10}).status_code,200)
        self.assertAlmostEqual(lab_exams.current(self.stored(a),self.student_email)['deadlineAt'],before+600,delta=.1)
        self.assertEqual(self.post(a,'operations',{'action':'incident_pause'}).status_code,200)
        assignment=self.stored(a);at=lab_exams.current(assignment,self.student_email);at['incidentSince']-=60;at['deadlineAt']=time.time()-1;eagle._save_assignment(assignment)
        self.assertFalse(lab_exams.expire(self.stored(a),eagle))
        self.assertEqual(self.post(a,'operations',{'action':'incident_resume'}).status_code,200)
        self.assertGreater(lab_exams.current(self.stored(a),self.student_email)['deadlineAt'],time.time()+58)

    def test_availability_guards_new_starts_without_ending_admitted_attempts(self):
        from datetime import datetime,timezone
        future=datetime.fromtimestamp(time.time()+3600,timezone.utc).isoformat()
        a=self.written(examSettings={'opensAt':future});self.control(a,'open')
        self.assertEqual(self.session(a).status_code,403)
        self.assertNotIn('Explain addition',self.get(a,'preflight',self.student_headers).text)
        settings=self.get(a,'settings').json
        self.post(a,'settings',{'revision':settings['revision'],'settings':{},'graders':[]})
        self.assertEqual(self.session(a).status_code,200)
        settings=self.get(a,'settings').json
        past=datetime.fromtimestamp(time.time()-10,timezone.utc).isoformat()
        self.post(a,'settings',{'revision':settings['revision'],'settings':{'closesAt':past},'graders':[]})
        self.assertEqual(self.session(a,'heartbeat').json['attempt']['status'],'active')

    def test_maintenance_expires_without_browser_and_skips_unchanged_history(self):
        a=self.written();self.start(a)
        assignment=self.stored(a);at=lab_exams.current(assignment,self.student_email);at['deadlineAt']=time.time()-1;eagle._save_assignment(assignment)
        exam_system.maintenance(eagle)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['status'],'closed')
        with patch.object(eagle,'_load_assignment',wraps=eagle._load_assignment) as reads:
            exam_system.maintenance(eagle);exam_system.maintenance(eagle)
            self.assertEqual(reads.call_count,0)

    def test_correction_preview_preserves_evidence_and_later_completions(self):
        a=self.create(quiz={'questions':[{'id':'fill','type':'fill_blank','question':'Name the value','acceptedAnswers':['two'],'points':2}]},examQuestionCount=1)
        at,_=self.complete(a,[{'questionId':'fill','answer':'2'}])
        data={'questionId':'fill','variant':exam_system.variant(at['quiz']['questions'][0]),'acceptedAnswers':['2'],'reason':'Equivalent numeric answer','revision':0}
        preview=self.post(a,'corrections',data);self.assertEqual(preview.status_code,200,preview.json)
        self.assertEqual(preview.json['changes'][0]['after']['score'],2)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],0)
        applied=self.post(a,'corrections',{**data,'preview':False});self.assertEqual(applied.status_code,200,applied.json)
        current=lab_exams.current(self.stored(a),self.student_email)
        self.assertEqual(current['score'],2);self.assertEqual(current['quiz']['questions'][0]['acceptedAnswers'],['two'])
        self.control(a,'retest',email=self.student_email);self.session(a)
        result=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'fill','answer':'2'}]})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],2)
        newer=lab_exams.current(self.stored(a),self.student_email)
        void=self.post(a,'corrections',{'questionId':'fill','void':True,'reason':'Ambiguous question','revision':1,'preview':False})
        self.assertEqual(void.status_code,200,void.json)
        self.assertTrue(lab_exams.current(self.stored(a),self.student_email)['gradingExcluded'])

    def test_balanced_sections_and_mandatory_draws_do_not_overfill(self):
        questions=[{'id':str(i),'type':'written','question':str(i),'points':1,'sectionId':'a' if i<4 else 'b' if i<8 else ''} for i in range(10)]
        questions[0]['required']=True
        assignment={'quiz':{'questions':questions},'examQuestionCount':4,'examSections':[{'id':'a','title':'Passage A','draw':2},{'id':'b','title':'Passage B','draw':2}]}
        for _ in range(20):
            quiz=exam_builder.select_quiz(assignment);responses=[q for q in quiz['questions'] if q['type']=='written']
            self.assertEqual(len(responses),4);self.assertIn('0',[q['id'] for q in responses]);self.assertEqual(sum(q.get('sectionId')=='a' for q in responses),2)

    def test_attempt_policy_highest_latest_average_and_manual_release(self):
        a=self.written();assignment=self.stored(a)
        attempts=[{'id':str(i),'status':'submitted','score':score,'totalPoints':4,'gradingPending':False,'quiz':assignment['quiz']} for i,score in enumerate([4,2])]
        assignment['examStudents']={self.student_email:{'attempts':attempts}}
        for policy,expected in [('highest',100),('latest',50),('average',75)]:
            assignment['examSettings']={'attemptPolicy':policy}
            summary=lab_exams.student_summary(assignment,self.student_email)
            self.assertEqual(summary['recordedScore'],expected);self.assertEqual(summary['percent'],expected)

    def test_evidence_deduplicates_lazy_history_and_parallel_writes(self):
        a=self.written();at,_=self.complete(a)
        assignment=self.stored(a);state=lab_exams.record(assignment,self.student_email)
        state['attempts']=[copy.deepcopy(at) for _ in range(100)]
        for i,item in enumerate(state['attempts']):item['id']=f'load-{i}'
        eagle._save_assignment(assignment)
        raw=json.loads((eagle.ASSIGNMENTS_DIR/(a['id']+'.json')).read_text())
        refs=[v['_examRefs']['quiz'] for v in raw['examStudents'][self.student_email]['attempts']]
        self.assertEqual(len(set(refs)),1)
        store=exam_records.store(eagle.ASSIGNMENTS_DIR);before=store.read_count
        response=self.get(a,'teacher?summary=1');self.assertEqual(response.status_code,200,response.json)
        self.assertEqual(store.read_count,before,'Completed summary must not load old questions or responses')
        with ThreadPoolExecutor(max_workers=6) as pool:results=list(pool.map(store.write,[{'responses':'same retained evidence'}]*30))
        self.assertEqual(len(set(results)),1)
        self.assertLess((eagle.ASSIGNMENTS_DIR/(a['id']+'.json')).stat().st_size,250000)

    def test_package_roundtrip_and_tamper_rejection_without_student_data(self):
        a=self.written(task='Portable instructions')
        exported=self.client.get(f'/api/exams/{a["id"]}/package',headers=self.teacher_headers)
        self.assertEqual(exported.status_code,200,exported.json)
        package=exported.json['package'];self.assertNotIn('examStudents',str(package));self.assertNotIn('submissions',str(package))
        imported=self.client.post('/api/exams/import',headers=self.teacher_headers,json={'classId':self.class_one,'package':package})
        self.assertEqual(imported.status_code,200,imported.json)
        self.assertEqual(imported.json['draft']['task'],'Portable instructions')
        self.assertEqual(imported.json['draft']['quiz']['questions'][0]['solutionExplanation'],'Add the values.')
        package['media']=[{'id':'a'*32,'kind':'image','sha256':'0'*64,'data':'invalid'}]
        self.assertEqual(self.client.post('/api/exams/import',headers=self.teacher_headers,json={'classId':self.class_one,'package':package}).status_code,400)

    def test_question_bank_search_pagination_tags_and_deletion_keep_exam_copy(self):
        a=self.written();result=self.client.get('/api/exams/questions?limit=1&q=addition',headers=self.teacher_headers)
        self.assertEqual(result.status_code,200,result.json);self.assertEqual(len(result.json['questions']),1)
        q=result.json['questions'][0];qid=q['archiveId']
        tagged=self.client.patch('/api/exams/questions',headers=self.teacher_headers,json={'archiveId':qid,'tags':['arithmetic']})
        self.assertEqual(tagged.status_code,200,tagged.json)
        found=self.client.get('/api/exams/questions?q=arithmetic',headers=self.teacher_headers)
        self.assertGreater(found.json['total'],0)
        deleted=self.client.delete('/api/exams/questions',headers=self.teacher_headers,json={'archiveId':qid})
        self.assertEqual(deleted.status_code,200,deleted.json)
        self.assertEqual(self.stored(a)['quiz']['questions'][0]['question'],'Explain addition.')

    def test_audit_outbox_retries_once_and_large_details_stay_lazy(self):
        a=self.written();store=exam_records.store(eagle.ASSIGNMENTS_DIR)
        with patch.object(store,'audit',side_effect=OSError('audit outage')):
            self.assertEqual(self.control(a,'open').status_code,200)
        saved=self.stored(a);self.assertTrue(saved.get('_examAuditPending'))
        self.assertTrue(eagle._save_assignment(saved))
        self.assertFalse(self.stored(a).get('_examAuditPending'))
        self.assertEqual(sum(e['action']=='open' for e in self.get(a,'audit').json['events']),1)
        detail={'changes':[{'attemptId':str(i),'before':0,'after':1} for i in range(1000)]}
        store.audit(a['id'],'synthetic','large_test',detail)
        event=self.get(a,'audit').json['events'][0];self.assertIn('evidenceRef',event['detail'])
        expanded=self.get(a,'audit/'+str(event['id']));self.assertEqual(expanded.json['detail'],detail)
        other=self.written(name="Other exam");self.assertEqual(self.get(other,'audit/'+str(event['id'])).status_code,400)
        self.assertEqual(self.get(a,'audit/'+str(event['id']),self.student_headers).status_code,403)

    def test_concurrent_class_grade_requests_and_failed_publication_keep_evidence(self):
        a=self.written();at,_=self.complete(a)
        data=self.grade_data(at,score=2)
        def grade(_):
            with eagle.app.test_client() as client:return client.post(f'/api/lab-exams/{a["id"]}/grade',headers=self.teacher_headers,json=data).status_code
        with ThreadPoolExecutor(max_workers=8) as pool:codes=list(pool.map(grade,range(16)))
        self.assertEqual(codes.count(200),1);self.assertEqual(codes.count(409),15)
        before=(eagle.ASSIGNMENTS_DIR/(a['id']+'.json')).read_bytes()
        assignment=self.stored(a);assignment['name']='Unpublished'
        with patch.object(eagle,'_write_json_file_atomic',side_effect=OSError('full disk')):self.assertFalse(eagle._save_assignment(assignment))
        self.assertEqual((eagle.ASSIGNMENTS_DIR/(a['id']+'.json')).read_bytes(),before)
        self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['responses'][0]['answer'],'A student response')

    def test_large_class_summary_and_coherent_backup_restore(self):
        import shutil
        from contextlib import closing
        from pathlib import Path
        a=self.written();at,_=self.complete(a);assignment=self.stored(a)
        for student in range(80):
            attempts=[copy.deepcopy(at) for _ in range(20)]
            for number,item in enumerate(attempts):item['id']=f'{student}-{number}'
            assignment['examStudents'][f'load-{student}@example.test']={'attempts':attempts}
        self.assertTrue(eagle._save_assignment(assignment))
        store=exam_records.store(eagle.ASSIGNMENTS_DIR);before=store.read_count;started=time.perf_counter()
        for _ in range(3):self.assertEqual(self.get(a,'teacher?summary=1').status_code,200)
        self.assertEqual(store.read_count,before)
        self.assertLess(time.perf_counter()-started,15,'Three 1,601-attempt summaries must stay bounded')
        destination=self.root/'restore';destination.mkdir()
        with eagle._assignment_lock,store.connect() as source,closing(sqlite3.connect(destination/'.exam-records.sqlite3')) as target:
            source.backup(target)
            shutil.copyfile(eagle.ASSIGNMENTS_DIR/(a['id']+'.json'),destination/(a['id']+'.json'))
        with patch.object(eagle,'ASSIGNMENTS_DIR',destination):
            restored=self.stored(a);self.assertEqual(len(restored['examStudents']),81)
            self.assertEqual(lab_exams.current(restored,self.student_email)['responses'][0]['answer'],'A student response')

    def test_portable_image_roundtrip_checks_bytes_and_access(self):
        import io
        from PIL import Image
        import exam_packages
        directories={'image':self.root/'media','video':self.root/'videos'};directories['image'].mkdir()
        content=io.BytesIO();Image.new('RGB',(8,8),'white').save(content,format='JPEG');payload=content.getvalue();identity='b'*32
        (directories['image']/(identity+'.jpg')).write_bytes(payload)
        (directories['image']/(identity+'.json')).write_text(json.dumps({'class_id':self.class_one}))
        a=self.written(task='Illustration ![example](lab-image:'+identity+')')
        with patch.object(exam_packages,'roots',return_value=directories):
            exported=self.client.get(f'/api/exams/{a["id"]}/package',headers=self.teacher_headers)
            self.assertEqual(exported.status_code,200,exported.json)
            package=exported.json['package'];self.assertEqual(len(package['media']),1)
            imported=self.client.post('/api/exams/import',headers=self.teacher_headers,json={'classId':self.class_one,'package':package})
            self.assertEqual(imported.status_code,200,imported.json)
            self.assertNotIn(identity,imported.json['draft']['task'])
            package['media'][0]['sha256']='0'*64
            self.assertEqual(self.client.post('/api/exams/import',headers=self.teacher_headers,json={'classId':self.class_one,'package':package}).status_code,400)

    def test_combined_utf8_capacity_failure_keeps_saved_draft(self):
        questions=[{'id':f'w{i}','type':'written','question':f'Explain {i}','points':1} for i in range(20)]
        a=self.create(quiz={'questions':questions},examQuestionCount=0);self.start(a)
        path=f'/api/lab-reports/{a["id"]}/draft'
        small=self.client.put(path,headers=self.exam_headers,json={'revision':0,'responses':[{'questionId':'w0','answer':'Keep this answer'}]})
        self.assertEqual(small.status_code,200,small.json)
        large=[{'questionId':q['id'],'answer':'é'*20000} for q in questions]
        rejected=self.client.put(path,headers=self.exam_headers,json={'revision':1,'responses':large})
        self.assertEqual(rejected.status_code,400,rejected.json);self.assertIn('too large',rejected.json['error'])
        current=self.drafts.get(a['id'],self.student_email)
        self.assertEqual(current['revision'],1);self.assertEqual(current['responses'][0]['answer'],'Keep this answer')

    def test_additional_corrections_keep_previously_accepted_answers(self):
        a=self.create(quiz={'questions':[{'id':'fill','type':'fill_blank','question':'Two','points':1,'acceptedAnswers':['two']}]},examQuestionCount=1)
        at,_=self.complete(a,[{'questionId':'fill','answer':'2'}])
        for revision,answer in enumerate(['2','II']):
            result=self.post(a,'corrections',{'questionId':'fill','reason':'Equivalent representation','acceptedAnswers':[answer],'revision':revision,'preview':False})
            self.assertEqual(result.status_code,200,result.json)
            self.assertEqual(lab_exams.current(self.stored(a),self.student_email)['score'],1)
        event=next(e for e in self.get(a,'audit').json['events'] if e['action']=='correction')
        self.assertIn('before',event['detail']['changes'][0]);self.assertIn('after',event['detail']['changes'][0])


if __name__=='__main__':unittest.main()
