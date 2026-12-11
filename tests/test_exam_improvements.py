"""Linked authoring, optional solutions, code options and reversible class curves."""
import json
import csv
import io
import unittest
from unittest.mock import patch

import exam_curves
import lab_exams
import test_exam_system as fixtures

eagle=fixtures.eagle


class ExamImprovementsTests(unittest.TestCase):
    Base=fixtures.ExamSystemTests
    setUp=Base.setUp
    tearDown=Base.tearDown
    create=Base.create
    teacher_headers=Base.teacher_headers
    student_headers=Base.student_headers
    control=Base.control
    session=Base.session
    start=Base.start
    stored=Base.stored
    post=Base.post
    get=Base.get
    complete=Base.complete
    written=Base.written
    grade_data=Base.grade_data
    def test_ai_without_solution_uses_reference_code_rubric_and_own_knowledge(self):
        q={'id':'essay','type':'coding_response','question':'Print the sum.','codeLanguage':'python','starterCode':'a = 2\nb = 3', 'points':4}
        a=self.create(quiz={'questions':[q]},examQuestionCount=1)
        at,_=self.complete(a,[{'questionId':'essay','answer':'print(2 + 3)'}])
        def generate(*args,**kwargs):
            self.assertIn('independently determine the correct answer',args[2])
            context=json.loads(args[2].split('\n',1)[1])[0]
            self.assertEqual(context['solution'],'')
            self.assertEqual(context['starterCode'],q['starterCode'])
            return {'ok':True,'text':'{"scores":[{"questionId":"essay","score":4}]}'}
        with patch.object(eagle,'_load_config',return_value={'ai_explainer_enabled':True}),patch.object(eagle,'call_ollama_generate',side_effect=generate):
            result=self.post(a,'ai-grade',self.grade_data(at))
        self.assertEqual(result.status_code,200,result.json)
        summary=self.get(a,'teacher?summary=1').json['students'][0]['attempts'][-1]
        self.assertTrue(summary['fullyScored'])

    def test_multiline_code_options_survive_save_shuffle_submit_and_released_review(self):
        snippets=['```python\nfor n in range(3):\n    print(n)\n```','```javascript\nfor (let n=0; n<3; n++) {\n  console.log(n);\n}\n```']
        a=self.create(quiz={'questions':[{'id':'choice','type':'multiple_choice','question':'Choose Python.','options':snippets,'correctAnswer':0,'points':2}]},examQuestionCount=1)
        self.start(a);at=lab_exams.current(self.stored(a),self.student_email)
        displayed=lab_exams.projected_quiz(at)['questions'][0]
        self.assertCountEqual(displayed['options'],snippets)
        answer=displayed['options'].index(snippets[0])
        result=self.client.post('/api/quiz/submit',headers=self.exam_headers,json={'assignmentId':a['id'],'quizResponses':[{'questionId':'choice','answer':answer}]})
        self.assertEqual(result.status_code,200,result.json)
        self.assertTrue(self.get(a,'teacher?summary=1').json['students'][0]['attempts'][-1]['fullyScored'])
        self.control(a,'close')
        self.control(a,'release_test',includeSolutions=True)
        review=self.get(a,'review',self.student_headers).json
        self.assertCountEqual(review['quiz']['questions'][0]['options'],snippets)
        self.assertEqual(review['score'],100)

    def test_curve_preview_apply_replace_remove_and_exports_keep_original_scores(self):
        a=self.written();at,_=self.complete(a)
        self.post(a,'grade',self.grade_data(at,score=1))
        payload={'revision':0,'curve':{'strategy':'additive','amount':20},'preview':True}
        preview=self.post(a,'curve',payload)
        self.assertEqual(preview.status_code,200,preview.json)
        self.assertEqual(preview.json['impact']['afterMean'],45)
        self.assertEqual(lab_exams.student_summary(self.stored(a),self.student_email)['recordedScore'],25)
        self.assertEqual(self.post(a,'curve',{**payload,'preview':False}).status_code,200)
        current=self.stored(a);saved=lab_exams.current(current,self.student_email)
        self.assertEqual(saved['score'],1)
        self.assertEqual(saved['responses'][0]['pointsEarned'],1)
        self.assertEqual(lab_exams.student_summary(current,self.student_email)['recordedScore'],45)
        analytics=self.post(a,'analytics',{}).json['analytics']
        self.assertEqual(analytics['statistics']['mean'],45)
        self.assertEqual(analytics['cohort'][0]['rawPercent'],25)
        exported=self.post(a,'export.csv',{})
        self.assertEqual(exported.status_code,200)
        rows=list(csv.DictReader(io.StringIO(exported.data.decode('utf-8-sig'))))
        graded=next(r for r in rows if r['Email']==self.student_email)
        self.assertEqual(float(graded['Percent']),45)
        self.assertEqual(float(graded['Raw percent']),25)
        self.assertIn('+20.00',graded['Score curve'])
        self.assertEqual(self.post(a,'curve',{**payload,'preview':False}).status_code,409)
        self.assertEqual(self.post(a,'curve',{'revision':1,'curve':{'strategy':'square_root'},'preview':False}).status_code,200)
        self.assertEqual(lab_exams.student_summary(self.stored(a),self.student_email)['recordedScore'],50)
        self.assertEqual(self.post(a,'curve',{'revision':2,'curve':{'strategy':'none'},'preview':False}).status_code,200)
        self.assertEqual(lab_exams.student_summary(self.stored(a),self.student_email)['recordedScore'],25)
        self.assertEqual(self.get(a,'curve',self.student_headers).status_code,403)
        for curve in ({'strategy':'bogus'},{'strategy':'additive','amount':True},{'strategy':'target_mean','target':101}):
            self.assertEqual(self.post(a,'curve',{'revision':3,'curve':curve,'preview':False}).status_code,400)


class LinkedExamsTests(unittest.TestCase):
    from test_exam_builder import ExamBuilderTests as Base
    setUp=Base.setUp
    tearDown=Base.tearDown
    teacher_headers=Base.teacher_headers
    student_headers=Base.student_headers
    class_exam_data=Base.class_exam_data

    def post(self,data):
        return self.client.post('/api/exams/save',headers=self.teacher_headers,json=data)

    def view(self,identity):
        result=self.client.get('/api/exams/'+identity+'/authoring',headers=self.teacher_headers)
        self.assertEqual(result.status_code,200,result.json)
        return result.json['assignment']

    def test_reopen_either_class_keeps_membership_and_updates_both_with_revision_guards(self):
        initial=self.post(self.class_exam_data());self.assertEqual(initial.status_code,200,initial.json)
        a,b=initial.json['assignments'];view=self.view(b['id'])
        self.assertCountEqual(view['classIds'],[self.class_one,self.class_two])
        payload=self.class_exam_data(assignmentId=b['id'],expectedRevision=view['examRevision'],linkedRevisions=view['linkedRevisions'],name='Shared edit',examDate='2026-12-12')
        saved=self.post(payload);self.assertEqual(saved.status_code,200,saved.json)
        self.assertEqual(saved.json['assignments'],initial.json['assignments'])
        for member in [a,b]:
            current=self.view(member['id']);self.assertEqual(current['name'],'Shared edit');self.assertEqual(current['examDate'],'2026-12-12')
            self.assertCountEqual(current['classIds'],[self.class_one,self.class_two])
        self.assertEqual(self.post(payload).status_code,409)

    def test_sibling_conflict_prevents_all_writes(self):
        a,b=self.post(self.class_exam_data()).json['assignments'];view=self.view(a['id'])
        result=self.client.post('/api/assignments/update',headers=self.teacher_headers,json={'assignmentId':b['id'],'name':'Changed elsewhere'})
        self.assertEqual(result.status_code,200,result.json)
        result=self.post(self.class_exam_data(assignmentId=a['id'],expectedRevision=view['examRevision'],linkedRevisions=view['linkedRevisions'],name='Stale draft'))
        self.assertEqual(result.status_code,409,result.json)
        self.assertEqual(self.view(a['id'])['name'],'Shared date exam')
        self.assertEqual(self.view(b['id'])['name'],'Changed elsewhere')


class CurveMathTests(unittest.TestCase):
    def test_strategies_use_raw_final_grades_and_fixed_parameters(self):
        a={'examStudents':{'a':{'attempts':[{'status':'submitted','score':25,'totalPoints':100,'gradingPending':False}]},'b':{'attempts':[{'status':'submitted','score':75,'totalPoints':100,'gradingPending':False}]}}}
        for config,expected in [({'strategy':'scale_highest'},100/75),({'strategy':'target_mean','target':70},20)]:
            curve,impact=exam_curves.prepare(config,a,['a','b'])
            self.assertAlmostEqual(curve.get('factor',curve.get('shift')),expected)
            self.assertEqual(impact['count'],2)
        self.assertEqual(exam_curves.apply_percent(95,{'examCurve':{'strategy':'additive','shift':10}}),100)
        self.assertEqual(exam_curves.apply_percent(1,{'examCurve':{'strategy':'additive','shift':-5}}),0)
        self.assertEqual(exam_curves.apply_percent(64,{'examCurve':{'strategy':'square_root'}}),80)
