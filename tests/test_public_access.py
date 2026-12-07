"""Published-only classroom browsing and nonpersistent guest execution."""
import json
import time
import unittest

import test_lesson_plan_resources as agendas
import test_execution_limits as runners


class PublicAgendaAccessTests(unittest.TestCase):
    def setUp(self):
        self.fixture = agendas.AgendaResourcesTests()
        self.fixture.setUp()
        self.addCleanup(self.fixture.tearDown)
        self.eagle, self.client = agendas.eagle, self.fixture.client

    def test_public_directory_has_no_account_or_roster_fields(self):
        result = self.client.get('/api/lesson-plans/catalog')
        self.assertEqual(result.status_code, 200)
        for teacher in result.json['teachers']:
            self.assertEqual(set(teacher), {'id', 'name', 'classes'})
            for classroom in teacher['classes']:
                self.assertEqual(set(classroom), {'id', 'name'})
        self.assertNotIn('@', json.dumps(result.json))

    def test_published_snapshot_opens_without_copying_and_private_notes_stay_private(self):
        fixture = self.fixture
        _, asset = fixture.attachment()
        response = self.client.put(fixture.endpoint, headers=fixture.teacher_headers,
            json={'expected_version': 0, 'days': {'monday': {'attachment_ids': [asset['id']]}},
                  'notes_markdown': 'PRIVATE NOTES', 'notes_public': False})
        self.assertEqual(response.status_code, 200)
        base = f'/api/lesson-plans/classes/{fixture.class_one}'
        result = self.client.get(base)
        self.assertEqual(result.status_code, 200)
        self.assertNotIn('PRIVATE NOTES', result.text)
        self.assertNotIn('updated_by', result.text)
        source = self.client.get(f'{base}/{fixture.week}/files/{asset["id"]}')
        self.assertEqual(source.status_code, 200)
        self.assertEqual(source.json['source'].replace('\r\n','\n'), 'print("original")\n')
        self.assertTrue(source.cache_control.no_store)
        self.assertEqual(self.client.get(f'{base}/{fixture.week}/files/{"a" * 32}').status_code, 404)
        fixture.publish({}, version=1)
        self.assertEqual(self.client.get(f'{base}/{fixture.week}/files/{asset["id"]}').status_code, 404)

    def test_classless_account_cannot_read_or_mutate_a_workspace(self):
        fixture, eagle = self.fixture, self.eagle
        users = eagle._load_users()
        for user in users['users']:
            if user['email'] == fixture.student_email:
                eagle._set_user_classes(user, [])
        eagle._save_users(users)
        for method, path, payload in [('get', 'list', None), ('post', 'create', {'name': 'no.py'}),
                                     ('post', 'write', {'path': 'no.py', 'content': 'secret'})]:
            result = getattr(self.client, method)('/api/files/' + path, headers=fixture.student_headers, json=payload)
            self.assertEqual(result.status_code, 403)
        self.assertEqual(self.client.post('/api/lab-diagrams', headers=fixture.student_headers,
            json={'name': 'no', 'document': {'version': 1, 'nodes': [], 'wires': []}, 'revision': 0}).status_code, 401)
        access = self.client.get('/api/eagle-lab/access', headers=fixture.student_headers).json['data']
        self.assertTrue(access['guest_workspace'])
        self.assertTrue(access['infra_available'])
        self.assertFalse(access['server_available'])


class GuestRunnerAccessTests(unittest.TestCase):
    def setUp(self):
        self.fixture = runners.ExecutionLimitTestCase()
        self.fixture.setUp()
        self.addCleanup(self.fixture.tearDown)

    def test_guest_imports_files_and_runtime_internals_fail_closed(self):
        fixture = self.fixture
        for source, expected in [('import math', 'Imports are unavailable'),
                                 ('exec("import math")', 'Imports are unavailable'),
                                 ('__import__("math")', 'Imports are unavailable'),
                                 ('open("guest.txt", "w")', 'File operations are unavailable'),
                                 ('print(open.__globals__)', 'Runtime internals are unavailable')]:
            with self.subTest(source=source):
                runners.eagle._run_start_history.clear()
                client = fixture._socket()
                client.emit('run_code', fixture._payload(source, token=''))
                output = fixture._output(fixture._collect_until_finished(client))
                self.assertIn(expected, output)

    def test_guest_input_and_basic_classes_work_without_workspace_io(self):
        fixture = self.fixture
        client = fixture._socket()
        client.emit('run_code', fixture._payload('class Box:\n def __init__(self, value):\n  self.value=value\nname=input("Name: ")\nprint(Box(name).value)', token=''))
        events, sent = [], False
        deadline = time.time() + 5
        while time.time() < deadline:
            events.extend(client.get_received())
            if not sent and runners.eagle.INPUT_TOKEN in fixture._output(events):
                client.emit('send_input', {'data': 'Visitor', 'user_token': ''})
                sent = True
            if any(item['name'] == 'finished' for item in events):
                break
            time.sleep(.01)
        self.assertTrue(sent)
        self.assertIn('Visitor', fixture._output(events))
        self.assertNotIn('ImportError', fixture._output(events))
