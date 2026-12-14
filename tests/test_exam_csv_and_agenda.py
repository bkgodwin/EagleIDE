import csv
import io
import json
import unittest
from unittest.mock import patch
import exam_csv
import agenda_catalog
import lab_exams
import test_exam_builder as fixtures

eagle=fixtures.eagle

class ImportAndAgendaTests(unittest.TestCase):
    setUp=fixtures.ExamBuilderTests.setUp
    tearDown=fixtures.ExamBuilderTests.tearDown
    create=fixtures.ExamBuilderTests.create
    start=fixtures.ExamBuilderTests.start
    stored=fixtures.ExamBuilderTests.stored
    control=fixtures.ExamBuilderTests.control
    session=fixtures.ExamBuilderTests.session
    teacher_headers=fixtures.ExamBuilderTests.teacher_headers
    student_headers=fixtures.ExamBuilderTests.student_headers

    def upload(self,source,headers=None,class_id=None):
        return self.client.post('/api/exams/questions/import-csv',headers=headers or self.teacher_headers,json={'classId':class_id or self.class_one,'csv':source})

    def test_template_roundtrip_all_types_bom_and_no_writes(self):
        response=self.client.get('/api/exams/questions/template.csv',headers=self.teacher_headers)
        self.assertEqual(response.status_code,200);self.assertIn('attachment',response.headers['Content-Disposition'])
        before=list(eagle.ASSIGNMENTS_DIR.glob('*.json'))
        result=self.upload(response.data.decode('utf8'))
        self.assertEqual(result.status_code,200,result.json)
        questions=result.json['questions'];self.assertEqual(len(questions),7)
        self.assertEqual(questions[0]['correctAnswer'],1);self.assertEqual(questions[1]['correctAnswers'],[0,2])
        self.assertEqual(questions[3]['solutionExplanation'],'print(2)')
        self.assertEqual(before,list(eagle.ASSIGNMENTS_DIR.glob('*.json')))
        self.assertEqual(self.client.get('/api/exams/questions/template.csv',headers=self.student_headers).status_code,403)
        self.assertEqual(self.upload(exam_csv.template(),self.student_headers).status_code,403)
        self.assertEqual(self.upload(exam_csv.template(),class_id='missing').status_code,403)

    def test_atomic_errors_limits_unicode_multiline_and_invalid_headers(self):
        for source in ['type,type,question\nwritten,written,hello', 'question,typo\nhello,written', 'type,question,points\nwritten,Hello,nope', 'type,question\nunknown,Hello', 'type,question\n', 'type,question\nwritten,"unterminated']:
            with self.subTest(source=source):self.assertEqual(self.upload(source).status_code,400)
        out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=exam_csv.COLUMNS);writer.writeheader();writer.writerow({'type':'written','question':'Explain café,\non two lines','solution':'Équivalent','points':3})
        valid=self.upload(out.getvalue());self.assertEqual(valid.status_code,200,valid.json);self.assertIn('\n',valid.json['questions'][0]['question'])
        self.assertEqual(self.upload('type,question\n'+'written,Hello\n'*201).status_code,400)
        self.assertEqual(self.upload('x'*(exam_csv.MAX_BYTES+1)).status_code,400)

    def test_agenda_warm_reads_skip_parse_migration_and_keep_fresh_private_scores(self):
        a=self.create();self.start(a)
        # The agenda must not perform submission-file migrations, even cold.
        with patch.object(eagle,'_migrate_assignment_submission_files',side_effect=AssertionError('migration')):
            first=agenda_catalog.assignments(eagle,self.class_one)
        selected=next(v for v in first if v['id']==a['id'])
        self.assertEqual(lab_exams.student_summary(selected,self.student_email)['status'],'active')
        self.assertNotIn('Private key',json.dumps(first));self.assertNotIn('Private question',json.dumps(first))
        with patch('agenda_catalog.json.loads',side_effect=AssertionError('warm reparse')):
            second=agenda_catalog.assignments(eagle,self.class_one)
        selected['name']='mutated';self.assertNotEqual(next(v for v in second if v['id']==a['id'])['name'],'mutated')
        assignment=self.stored(a);assignment['name']='Fresh metadata';self.assertTrue(eagle._save_assignment(assignment))
        refreshed=agenda_catalog.assignments(eagle,self.class_one);self.assertEqual(next(v for v in refreshed if v['id']==a['id'])['name'],'Fresh metadata')
        self.assertEqual(agenda_catalog.assignments(eagle,'unrelated'),[])
        (eagle.ASSIGNMENTS_DIR/'broken.json').write_text('broken')
        self.assertTrue(agenda_catalog.assignments(eagle,self.class_one))
        eagle._get_assignment_path(a['id']).unlink()
        self.assertFalse(any(v['id']==a['id'] for v in agenda_catalog.assignments(eagle,self.class_one)))

    def test_agenda_projection_matches_actual_policies_and_is_bounded(self):
        a=self.create();self.start(a);self.control(a,'close')
        original=self.stored(a);projected=next(v for v in agenda_catalog.assignments(eagle,self.class_one) if v['id']==a['id'])
        self.assertEqual(lab_exams.student_summary(original,self.student_email),lab_exams.student_summary(projected,self.student_email))
        with patch.object(agenda_catalog,'MAX_ENTRIES',1):
            self.create(name='Second exam');agenda_catalog.assignments(eagle,self.class_one)
            self.assertLessEqual(len(agenda_catalog._entries),1)

    def test_other_classes_do_not_evict_the_current_class_projection(self):
        a=self.create()
        for i in range(12):
            (eagle.ASSIGNMENTS_DIR/(f'{i+100:032x}'+'.json')).write_text(json.dumps({'id':f'{i+100:032x}','name':'Unrelated','targetClassId':'other','submissions':[{'code':'private source'}]}))
        with patch.object(agenda_catalog,'MAX_ENTRIES',2):
            first=agenda_catalog.assignments(eagle,self.class_one)
            with patch('agenda_catalog.json.loads',side_effect=AssertionError('warm other-class parse')):
                self.assertEqual(agenda_catalog.assignments(eagle,self.class_one),first)

    def test_reference_code_and_shell_metadata_roundtrip_and_validate(self):
        def source(row):
            out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=exam_csv.COLUMNS);writer.writeheader();writer.writerow(row);return out.getvalue()
        row={'type':'multiple_choice','question':'What prints?','points':1,'option_a':'1','option_b':'2','correct_answers':'B','code_snippet':'const n = 2;\nconsole.log(n);','language':'javascript','shell_enabled':'true'}
        imported=self.upload(source(row));self.assertEqual(imported.status_code,200,imported.json)
        q=imported.json['questions'][0];self.assertEqual(q['codeSnippet'],row['code_snippet']);self.assertEqual(q['codeLanguage'],'javascript');self.assertTrue(q['shellEnabled'])
        saved=self.create(quiz={'questions':[q]},examQuestionCount=1);self.assertEqual(self.stored(saved)['quiz']['questions'][0]['codeSnippet'],row['code_snippet'])
        for kind in ('written','fill_blank'):
            value={**row,'type':kind,'accepted_answers':'two'};self.assertEqual(self.upload(source(value)).status_code,200)
        for changes in ({'shell_enabled':'maybe'},{'code_snippet':''},{'language':'sql'},{'code_snippet':'x'*20001},{'type':'coding_response'}):
            bad=self.upload(source({**row,**changes}));self.assertEqual(bad.status_code,400,bad.json)
        legacy=self.upload('type,question,option_a,option_b,correct_answers\nmultiple_choice,Pick one,One,Two,A')
        self.assertEqual(legacy.status_code,200,legacy.json);self.assertNotIn('codeSnippet',legacy.json['questions'][0])

    def test_csv_prompt_is_teacher_only_and_uses_the_actual_template_header(self):
        response=self.client.get('/api/exams/questions/csv-prompt',headers=self.teacher_headers)
        self.assertEqual(response.status_code,200,response.json)
        prompt=response.json['prompt'];self.assertIn(','.join(exam_csv.COLUMNS),prompt)
        for text in ['code_snippet','shell_enabled','starter_code','options_json','UTF-8','double quote','200 items','preview']:
            self.assertIn(text,prompt)
        self.assertEqual(self.client.get('/api/exams/questions/csv-prompt',headers=self.student_headers).status_code,403)
        self.assertEqual(self.client.get('/api/exams/questions/csv-prompt').status_code,403)
