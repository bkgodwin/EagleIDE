"""Class-wide protected pauses and reversible exam-only removal."""
import unittest
from unittest.mock import patch
import lab_exams
import test_exam_system as fixtures

eagle=fixtures.eagle


class DashboardControlTests(unittest.TestCase):
    Base=fixtures.ExamSystemTests
    setUp=Base.setUp
    tearDown=Base.tearDown
    teacher_headers=Base.teacher_headers
    student_headers=Base.student_headers
    create=Base.create
    written=Base.written
    start=Base.start
    session=Base.session
    control=Base.control
    stored=Base.stored
    complete=Base.complete

    def test_pause_all_protects_time_blocks_starts_and_resume_keeps_explicit_locks(self):
        exam=self.written();self.start(exam)
        original=lab_exams.current(self.stored(exam),self.student_email)
        now=original['startedAt']+2
        with patch('lab_exams.time.time',return_value=now):
            result=self.control(exam,'pause_all')
        self.assertEqual(result.status_code,200,result.json)
        self.assertTrue(result.json['paused'])
        paused=lab_exams.current(self.stored(exam),self.student_email)
        self.assertEqual(paused['status'],'paused')
        self.assertEqual(paused['incidentSince'],now)
        self.assertEqual(self.session(exam).status_code,403)
        self.assertEqual(self.control(exam,'open').status_code,400)
        # A class pause must cover a student who has not started, even if unlocked.
        eagle._student_tokens['second-paused']={**eagle._student_tokens[self.student_token],'email':self.missing_email}
        self.addCleanup(eagle._student_tokens.pop,'second-paused',None)
        self.assertEqual(self.control(exam,'unlock',email=self.missing_email).status_code,200)
        result=self.client.post('/api/lab-exams/'+exam['id']+'/session',headers={'X-User-Token':'second-paused'},json={'action':'start','clientId':'b'*32})
        self.assertEqual(result.status_code,403)
        self.control(exam,'lock',email=self.missing_email)
        with patch('lab_exams.time.time',return_value=now+60):
            result=self.control(exam,'resume_all')
        self.assertEqual(result.status_code,200,result.json)
        current=self.stored(exam);resumed=lab_exams.current(current,self.student_email)
        self.assertFalse(result.json['paused'])
        self.assertTrue(resumed['resumeAllowed'])
        self.assertEqual(resumed['deadlineAt'],original['deadlineAt']+60)
        self.assertEqual(lab_exams.record(current,self.missing_email)['access'],'locked')
        self.assertEqual(self.session(exam).json['attempt']['status'],'active')
        self.assertEqual(self.control(exam,'pause_all').status_code,200)
        self.assertEqual(self.client.post('/api/lab-exams/'+exam['id']+'/teacher',headers=self.student_headers,json={'action':'resume_all'}).status_code,403)

    def test_remove_preserves_attempt_class_membership_and_restores_without_new_attempt(self):
        exam=self.written();attempt,_=self.complete(exam)
        result=self.control(exam,'remove_student',email=self.student_email)
        self.assertEqual(result.status_code,200,result.json)
        removed=next(s for s in result.json['students'] if s['email']==self.student_email)
        self.assertTrue(removed['removed']);self.assertFalse(removed['enrolled'])
        current=self.stored(exam)
        self.assertEqual(lab_exams.current(current,self.student_email)['responses'][0]['answer'],attempt['responses'][0]['answer'])
        self.assertIn(self.student_email,eagle._find_class_by_id(self.class_one)['students'])
        listing=self.client.get('/api/assignments',headers=self.student_headers)
        self.assertNotIn(exam['id'],[a['id'] for a in listing.json['assignments']])
        for path in ('availability','review','student-report','preflight'):
            self.assertEqual(self.client.get('/api/lab-exams/'+exam['id']+'/'+path,headers=self.student_headers).status_code,403,path)
        self.assertEqual(self.control(exam,'unlock',email=self.student_email).status_code,400)
        restored=self.control(exam,'restore_student',email=self.student_email)
        self.assertEqual(restored.status_code,200,restored.json)
        state=lab_exams.record(self.stored(exam),self.student_email)
        self.assertNotIn('removedAt',state)
        self.assertEqual(len(state['attempts']),1)
        self.assertEqual(state['attempts'][0]['id'],attempt['id'])

    def test_remove_active_student_ends_attempt_and_does_not_reopen_with_class(self):
        exam=self.written();self.start(exam)
        self.assertEqual(self.control(exam,'remove_student',email=self.student_email).status_code,200)
        state=lab_exams.record(self.stored(exam),self.student_email)
        self.assertEqual(state['attempts'][-1]['status'],'closed')
        self.control(exam,'close');self.control(exam,'open')
        self.assertEqual(self.session(exam).status_code,403)
        self.assertTrue(lab_exams.record(self.stored(exam),self.student_email)['removedAt'])

    def test_removed_grade_is_excluded_from_statistics_and_automatic_curve_until_restored(self):
        exam=self.written();attempt,_=self.complete(exam)
        base='/api/lab-exams/'+exam['id']
        result=self.client.post(base+'/grade',headers=self.teacher_headers,json={'email':self.student_email,'attemptId':attempt['id'],'questionId':'essay','score':4,'revision':attempt['gradingRevision']})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.client.post(base+'/curve',headers=self.teacher_headers,json={'revision':0,'curve':{'strategy':'target_mean','target':80},'preview':False}).status_code,200)
        self.control(exam,'remove_student',email=self.student_email)
        result=self.client.post(base+'/analytics',headers=self.teacher_headers,json={}).json['analytics']
        self.assertEqual(result['statistics']['count'],0)
        self.assertEqual(self.stored(exam)['examCurve']['shift'],0)
        self.control(exam,'restore_student',email=self.student_email)
        result=self.client.post(base+'/analytics',headers=self.teacher_headers,json={}).json['analytics']
        self.assertEqual(result['statistics']['mean'],80)
        self.assertEqual(lab_exams.current(self.stored(exam),self.student_email)['score'],4)

    def test_restore_keeps_individual_lock_but_does_not_restore_an_expired_class_close_lock(self):
        exam=self.written();self.start(exam)
        self.control(exam,'lock',email=self.missing_email)
        self.control(exam,'close')
        for email in (self.student_email,self.missing_email):self.control(exam,'remove_student',email=email)
        self.control(exam,'open')
        for email in (self.student_email,self.missing_email):self.control(exam,'restore_student',email=email)
        current=self.stored(exam)
        self.assertEqual(lab_exams.record(current,self.student_email)['access'],'inherit')
        self.assertEqual(lab_exams.record(current,self.missing_email)['access'],'locked')


if __name__=='__main__':unittest.main()
