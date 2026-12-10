"""Known class statistics, anonymous exports, CSV safety and portrait PDF structure."""
import copy
import csv
import io
import math
import re
import unittest

import lab_exam_reports as reports


def fixture(scores=(0,25,50,75,100)):
    assignment={'name':'Unit exam','quiz':{'totalPoints':100}}
    students=[{'email':f'learner-{i}@example.test','name':f'Learner {i}','enrolled':True,'attempts':[{'id':f'attempt-{i}','status':'submitted','score':score,'gradingPending':False,'totalPoints':100,'durationSeconds':60+i,'elapsedSeconds':90+i,'events':[]}]} for i,score in enumerate(scores)]
    return assignment,students


class ExamReportTests(unittest.TestCase):
    def test_population_statistics_histogram_and_best_completed_attempt_cohort(self):
        assignment,students=fixture()
        students[0]['attempts'].append({**students[0]['attempts'][0],'id':'retake','score':-1,'gradingPending':True})
        data=reports.build(assignment,students,'Period 1')
        stats=data['statistics']
        self.assertEqual(stats['count'],5);self.assertEqual(stats['mean'],50);self.assertEqual(stats['median'],50)
        self.assertAlmostEqual(stats['stddev'],math.sqrt(1250))
        self.assertEqual(sum(data['bins']),5);self.assertEqual(len(data['rows']),6)
        self.assertTrue(data['rows'][0]['inCohort']);self.assertFalse(data['rows'][1]['inCohort'])
        self.assertLessEqual(max(p[1] for p in data['curve']),5)

    def test_empty_single_identical_tiny_spread_and_previous_members(self):
        for values in [(),(70,),(70,70),(70,70+1e-12)]:
            assignment,students=fixture(values);data=reports.build(assignment,students)
            self.assertEqual(data['statistics']['count'],len(values))
            self.assertTrue(all(math.isfinite(v) for p in data['curve'] for v in p))
            if len(set(values))<2:self.assertEqual(data['curve'],[])
        assignment,students=fixture((70,90));students[1]['enrolled']=False
        data=reports.build(assignment,students)
        self.assertEqual(data['statistics']['mean'],70);self.assertEqual(len(data['rows']),2)

    def test_anonymous_order_is_stable_and_csv_does_not_contain_names_or_emails(self):
        assignment,students=fixture()
        data=reports.build(assignment,students,seed='a'*32)
        self.assertEqual(data,reports.build(assignment,students,seed='a'*32)|{'generatedAt':data['generatedAt']})
        text=reports.csv_bytes(data).decode('utf-8-sig')
        self.assertNotIn('Learner',text);self.assertNotIn('@example.test',text)
        self.assertIn('Student 01',text)

    def test_csv_quotes_fields_and_defuses_spreadsheet_formulas(self):
        assignment,students=fixture((85,));students[0]['name']='=2+2, "name"'
        text=reports.csv_bytes(reports.build(assignment,students)).decode('utf-8-sig')
        rows=list(csv.reader(io.StringIO(text)))
        self.assertEqual(rows[1][2],"'=2+2, \"name\"")
        self.assertEqual(rows[1][rows[0].index('Percent')],'85.0')
        self.assertIn('Population SD',rows[0])

    def test_pdf_is_portrait_with_register_and_embedded_fonts(self):
        data=reports.build(*fixture(),'Period 1')
        pdf=reports.pdf_bytes(data)
        self.assertTrue(pdf.startswith(b'%PDF-'))
        self.assertRegex(pdf,rb'/MediaBox\s*\[\s*0\s+0\s+612\s+792\s*\]')
        self.assertIn(b'/FontFile2',pdf)
        self.assertGreater(len(re.findall(rb'/Type\s*/Page\b',pdf)),1)

    def test_filtered_group_and_explicit_attempts_control_statistics_and_exports(self):
        assignment,students=fixture((20,60))
        original=students[0]['attempts'][0]
        students[0]['attempts'].append({**original,'id':'retake','score':100})
        data=reports.build(assignment,students)
        self.assertEqual(data['statistics']['mean'],80)
        self.assertEqual(len(reports.export_rows(data)),2)
        data=reports.build(assignment,students,options={'attemptSelection':{students[0]['email']:original['id']}})
        self.assertEqual(data['statistics']['mean'],40)
        self.assertEqual(reports.export_rows(data)[0]['score'],20)
        data=reports.build(assignment,students,options={'studentEmails':[students[0]['email']],'includeHistory':True})
        self.assertEqual(data['statistics']['count'],1)
        self.assertEqual(data['statistics']['mean'],100)
        self.assertEqual(len(reports.export_rows(data)),2)
        self.assertNotIn(students[1]['email'],reports.csv_bytes(data).decode('utf-8-sig'))
        students[0]['attempts'].append({**original,'id':'ongoing','status':'active','score':None})
        self.assertEqual(reports.build(assignment,students,options={'status':'submitted'})['statistics']['mean'],60)
        self.assertEqual(reports.build(assignment,students,options={'status':'active'})['statistics']['mean'],100)
        data=reports.build(assignment,students,options={'status':'active','attemptSelection':{students[0]['email']:'ongoing'}})
        self.assertEqual(data['statistics']['count'],0)
        self.assertIsNone(data['statistics']['mean'])
        data=reports.build(assignment,students,options={'studentEmails':[]})
        self.assertEqual(data['rows'],[])

    def test_anonymous_aliases_stay_consistent_after_filtering(self):
        assignment,students=fixture()
        full=reports.build(assignment,students,seed='a'*32)
        filtered=reports.build(assignment,students,seed='a'*32,options={'studentEmails':[students[2]['email']]})
        self.assertEqual(filtered['rows'][0]['name'],next(r['name'] for r in full['rows'] if r['attemptId']=='attempt-2'))

if __name__=='__main__':
    unittest.main()
