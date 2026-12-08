"""Active class preferences are durable, account-bound, and membership checked."""
import unittest
from unittest.mock import patch
import test_assignments as fixtures

eagle=fixtures.eagle

class ActiveClassTests(unittest.TestCase):
    def setUp(self):
        self.fixture=fixtures.AssignmentWorkflowTestCase()
        self.fixture.setUp();self.client=self.fixture.client

    def tearDown(self):
        self.fixture.tearDown()

    def test_teacher_choice_is_saved_and_returned_to_a_fresh_client(self):
        f=self.fixture
        result=self.client.post('/api/auth/active-class',headers=f.teacher_headers,json={'classId':f.class_two})
        self.assertEqual(result.status_code,200,result.json)
        with patch.object(eagle,'_users_cache',None):
            fresh=eagle.app.test_client().get('/api/teacher/classes',headers=f.teacher_headers)
            self.assertEqual(fresh.json['activeClassId'],f.class_two)
        self.assertNotIn('active_class_id',eagle._find_user(f.student_email))

    def test_student_choice_does_not_change_membership_and_removed_choices_are_ignored(self):
        f=self.fixture
        result=self.client.post('/api/auth/active-class',headers=f.student_headers,json={'classId':f.class_one})
        self.assertEqual(result.status_code,200,result.json)
        self.assertEqual(self.client.get('/api/classes/current',headers=f.student_headers).json['activeClassId'],f.class_one)
        self.assertEqual(eagle._find_user(f.student_email)['class_ids'],[f.class_one])
        self.assertEqual(self.client.post('/api/auth/active-class',headers=f.student_headers,json={'classId':f.class_two}).status_code,403)
        with patch.object(eagle,'_student_class_response',return_value={'classData':None,'classList':[]}):
            self.assertIsNone(self.client.get('/api/classes/current',headers=f.student_headers).json['activeClassId'])

    def test_identity_injection_invalid_values_and_unauthenticated_writes_are_rejected(self):
        f=self.fixture
        self.assertEqual(self.client.post('/api/auth/active-class',json={'classId':f.class_one}).status_code,401)
        for data in [None,[],{}, {'classId':True},{'classId':''},{'classId':'x'*121},{'classId':f.class_one,'email':f.teacher_email}]:
            self.assertEqual(self.client.post('/api/auth/active-class',headers=f.student_headers,json=data).status_code,400,data)
        self.assertEqual(self.client.post('/api/auth/active-class',headers=f.teacher_headers,json={'classId':'unknown-class'}).status_code,403)

if __name__=='__main__':
    unittest.main()
