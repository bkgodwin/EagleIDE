import builtins
import base64
import getpass
import io
import json
import shutil
import sqlite3
import tempfile
import time
import unittest
from unittest.mock import patch
from pathlib import Path
from unittest import mock


_ORIGINAL_INPUT = builtins.input
_ORIGINAL_GETPASS = getpass.getpass
builtins.input = lambda _prompt="": "admin@eagleide.local"
getpass.getpass = lambda _prompt="": "password"

import app as eagle  # noqa: E402

builtins.input = _ORIGINAL_INPUT
getpass.getpass = _ORIGINAL_GETPASS


class ExecutionLimitTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.user_files_dir = self.root / "user_files"
        self.sandbox_dir = self.root / "sandboxes"
        self.user_files_dir.mkdir()
        self.sandbox_dir.mkdir()

        self.original_user_files_dir = eagle.USER_FILES_DIR
        self.original_sandbox_dir = eagle.SANDBOX_DIR
        self.original_classes_file = eagle.CLASSES_FILE
        self.original_users_file = eagle.USERS_FILE
        self.original_output_bytes = eagle.MAX_OUTPUT_BYTES
        self.original_wall_time = eagle.MAX_WALL_TIME
        self.original_interactive_wall_time = eagle.MAX_INTERACTIVE_WALL_TIME
        self.original_max_concurrent_runs = eagle.MAX_CONCURRENT_RUNS
        self.original_runner_cpu_reserve = eagle.RUNNER_CPU_RESERVE
        self.original_run_write_bytes = eagle.MAX_RUN_WRITE_BYTES
        self.original_editor_bytes = eagle.MAX_EDITOR_FILE_BYTES
        self.original_teacher_stream_bytes = eagle.MAX_TEACHER_STREAM_CODE_BYTES
        eagle.USER_FILES_DIR = self.user_files_dir
        eagle.SANDBOX_DIR = self.sandbox_dir
        eagle.CLASSES_FILE = self.root / "classes.json"
        eagle.USERS_FILE = self.root / "users.json"
        eagle._stop_all_runners()
        eagle._run_start_history.clear()
        eagle._run_history_last_seen.clear()
        eagle._stdin_event_history.clear()

        self.email = "runner.student@example.com"
        self.token = "runner-student-token"
        eagle._student_tokens[self.token] = {
            "email": self.email,
            "name": "Runner Student",
            "role": "student",
            "class_id": "workspace-fixture",
            "class_ids": ["workspace-fixture"],
        }
        class_patch = patch.object(eagle, "CLASSES_FILE", self.root / "workspace-classes.json")
        class_patch.start(); self.addCleanup(class_patch.stop)
        eagle._save_classes({"classes": [{"id": "workspace-fixture", "name": "Workspace fixture", "teacher_email": "teacher@example.test", "students": [], "settings": {}}]})
        self.user_dir = eagle._get_user_dir(self.email)
        self.user_dir.mkdir(parents=True, exist_ok=True)
        self.teacher_token = "runner-teacher-token"
        self.teacher_email = "runner.teacher@example.com"
        eagle._teacher_tokens[self.teacher_token] = {
            "email": self.teacher_email,
            "name": "Runner Teacher",
            "role": "teacher",
        }
        eagle._save_users({"users": [dict(eagle._student_tokens[self.token]), dict(eagle._teacher_tokens[self.teacher_token])]})
        eagle.CLASSES_FILE.write_text(
            json.dumps({
                "classes": [{"id":"workspace-fixture","name":"Runtime class","teacher_email":self.teacher_email,"students":[self.email],"settings":{}}, {
                    "id": "owned-class",
                    "name": "Owned Class",
                    "teacher_email": self.teacher_email,
                    "join_code": "RUN123",
                    "students": [],
                    "settings": {},
                }, {
                    "id": "other-class",
                    "name": "Other Class",
                    "teacher_email": "other.teacher@example.com",
                    "join_code": "OTH123",
                    "students": [],
                    "settings": {},
                }]
            }),
            encoding="utf-8",
        )
        self.http = eagle.app.test_client()
        self.socket_clients = []
        self.admin_token = "runner-admin-token"
        eagle._admin_tokens.add(self.admin_token)

    def tearDown(self):
        for client in self.socket_clients:
            try:
                if client.is_connected():
                    client.disconnect()
            except Exception:
                pass
        eagle._stop_all_runners()
        eagle._student_tokens.pop(self.token, None)
        eagle._teacher_tokens.pop(self.teacher_token, None)
        eagle._admin_tokens.discard(self.admin_token)
        eagle._teacher_code_snapshots.pop("owned-class", None)
        eagle._teacher_code_snapshots.pop("other-class", None)
        eagle._teacher_stream_last_emit.clear()
        eagle._run_start_history.clear()
        eagle._run_history_last_seen.clear()
        eagle._stdin_event_history.clear()
        eagle.MAX_OUTPUT_BYTES = self.original_output_bytes
        eagle.MAX_WALL_TIME = self.original_wall_time
        eagle.MAX_INTERACTIVE_WALL_TIME = self.original_interactive_wall_time
        eagle.MAX_CONCURRENT_RUNS = self.original_max_concurrent_runs
        eagle.RUNNER_CPU_RESERVE = self.original_runner_cpu_reserve
        eagle.MAX_RUN_WRITE_BYTES = self.original_run_write_bytes
        eagle.MAX_EDITOR_FILE_BYTES = self.original_editor_bytes
        eagle.MAX_TEACHER_STREAM_CODE_BYTES = self.original_teacher_stream_bytes
        eagle.USER_FILES_DIR = self.original_user_files_dir
        eagle.SANDBOX_DIR = self.original_sandbox_dir
        eagle.CLASSES_FILE = self.original_classes_file
        eagle.USERS_FILE = self.original_users_file
        self.tmp.cleanup()

    def _socket(self):
        client = eagle.socketio.test_client(eagle.app, flask_test_client=self.http)
        self.assertTrue(client.is_connected())
        client.get_received()
        self.socket_clients.append(client)
        return client

    @staticmethod
    def _collect_until_finished(client, timeout=8.0):
        events = []
        deadline = time.time() + timeout
        while time.time() < deadline:
            events.extend(client.get_received())
            if any(event.get("name") == "finished" for event in events):
                break
            eagle.socketio.sleep(0.02)
        return events

    @staticmethod
    def _output(events):
        return "".join(
            str((event.get("args") or [{}])[0].get("data") or "")
            for event in events
            if event.get("name") == "output"
        )

    def _payload(self, code, token=None):
        return {
            "code": code,
            "language": "python",
            "user_token": self.token if token is None else token,
            "teacher_token": "",
            "admin_token": "",
            "file_path": "",
        }

    def _javascript_payload(self, code):
        payload = self._payload(code)
        payload["language"] = "javascript"
        return payload

    def _add_student_token(self, suffix):
        token = f"runner-student-{suffix}"
        email = f"runner.{suffix}@example.com"
        eagle._student_tokens[token] = {
            "email": email,
            "name": f"Runner {suffix.title()}",
            "role": "student",
            "class_id": "workspace-fixture",
            "class_ids": ["workspace-fixture"],
        }
        users = eagle._load_users(); users["users"].append(dict(eagle._student_tokens[token])); eagle._save_users(users)
        self.addCleanup(eagle._student_tokens.pop, token, None)
        eagle._get_user_dir(email).mkdir(parents=True, exist_ok=True)
        return token

    @staticmethod
    def _trace_payload(events):
        chunks = []
        expected = 0
        for event in events:
            args = (event.get("args") or [{}])[0]
            if event.get("name") == "trace_chunk":
                total = int(args.get("total") or 0)
                if not chunks:
                    chunks = [""] * total
                chunks[int(args.get("index") or 0)] = str(args.get("data") or "")
            elif event.get("name") == "trace_ready":
                expected = int(args.get("chunks") or 0)
        if not expected or expected != len(chunks) or not all(chunks):
            return None
        return json.loads(base64.b64decode("".join(chunks)).decode("utf-8"))

    def test_valid_python_run_finishes_and_releases_capacity(self):
        client = self._socket()
        client.emit("run_code", self._payload("print('safe hello')"))
        events = self._collect_until_finished(client)

        self.assertIn("safe hello", self._output(events))
        self.assertTrue(any(event.get("name") == "run_ack" for event in events))
        names = [event.get("name") for event in events]
        self.assertLess(names.index("run_ack"), names.index("finished"))
        self.assertNotIn(client.eio_sid, eagle._active_runs_by_sid)

        deadline = time.time() + 2
        while time.time() < deadline and list(self.sandbox_dir.glob("pyide_*")):
            time.sleep(0.02)
        self.assertEqual(list(self.sandbox_dir.glob("pyide_*")), [])

    def test_step_mode_records_variables_function_returns_and_teacher_runs(self):
        client = self._socket()
        payload = self._payload(
            "def double(value):\n"
            "    answer = value * 2\n"
            "    return answer\n"
            "number = 6\n"
            "result = double(number)\n"
            "print(result)\n"
        )
        payload["user_token"] = ""
        payload["teacher_token"] = self.teacher_token
        client.emit("trace_code", payload)
        events = self._collect_until_finished(client)
        trace = self._trace_payload(events)

        self.assertIsNotNone(trace)
        self.assertIn("12", trace["output"])
        self.assertTrue(any(step.get("event") == "call" and step.get("function") == "double" for step in trace["steps"]))
        self.assertTrue(any(step.get("event") == "return" and step.get("returnValue") == "12" for step in trace["steps"]))
        visible_values = [row.get("value") for step in trace["steps"] for row in step.get("locals", [])]
        self.assertIn("6", visible_values)
        self.assertNotIn(client.eio_sid, eagle._active_runs_by_sid)

    def test_step_mode_marks_custom_call_boundaries_and_defined_items(self):
        client = self._socket()
        code = (
            "import csv\n"
            "def helper(value):\n"
            "    return value * 2\n"
            "class Box:\n"
            "    def __init__(self, value):\n"
            "        self.value = value\n"
            "    def doubled(self):\n"
            "        return helper(self.value)\n"
            "box = Box(3)\n"
            "answer = box.doubled()\n"
            "print(answer)\n"
        )
        client.emit("trace_code", self._payload(code))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        calls = [step for step in trace["steps"] if step.get("event") == "call"]
        init_call = next(step for step in calls if step.get("qualifiedFunction") == "Box.__init__")
        method_call = next(step for step in calls if step.get("qualifiedFunction") == "Box.doubled")
        helper_call = next(step for step in calls if step.get("qualifiedFunction") == "helper")
        self.assertEqual(init_call["callKind"], "method")
        self.assertTrue(init_call["supportsStepChoice"])
        self.assertTrue(init_call["canStepOver"])
        self.assertGreaterEqual(init_call["stepOverIndex"], init_call["callEndIndex"])
        self.assertIn("running Box's initializer", init_call["narration"])
        self.assertTrue(method_call["canStepOver"])
        self.assertTrue(helper_call["canStepOver"])

        defined = {item["name"]: item["type"] for item in trace["definedItems"]}
        self.assertEqual(defined["csv"], "imported module")
        self.assertEqual(defined["helper"], "function")
        self.assertEqual(defined["Box"], "class")
        self.assertEqual(defined["Box.__init__"], "special method")
        self.assertEqual(defined["Box.doubled"], "method")

        rows = [row for step in trace["steps"] for row in (*step.get("locals", []), *step.get("globals", []))]
        self.assertTrue(any(row["name"] == "csv" and row["type"] == "imported module" for row in rows))
        self.assertTrue(any(row["name"] == "Box" and row["type"] == "class" for row in rows))
        self.assertTrue(any(row["name"] == "helper" and row["type"] == "function" for row in rows))
        box_class = next(row for row in rows if row["name"] == "Box" and row.get("details"))
        self.assertIn("doubled", [item["name"] for item in box_class["details"]["methods"]])
        box_instance = next(row for row in rows if row["name"] == "box" and row.get("details", {}).get("attributes"))
        self.assertEqual(box_instance["details"]["attributes"][0]["name"], "value")
        self.assertEqual(box_instance["details"]["attributes"][0]["value"], "3")

    def test_step_mode_preserves_output_lines_and_describes_dataclasses(self):
        client = self._socket()
        code = (
            "class Student:\n"
            "    def __init__(self, name, score=0):\n"
            "        self.name = name\n"
            "        self.score = score\n"
            "    def passed(self):\n"
            "        return self.score >= 70\n"
            "Student.__dataclass_fields__ = {'name': None, 'score': None}\n"
            "student = Student('Avery', 91)\n"
            "print('first')\n"
            "print('second')\n"
        )
        client.emit("trace_code", self._payload(code))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        self.assertEqual(trace["output"], "first\nsecond\n")
        rows = [row for step in trace["steps"] for row in (*step.get("locals", []), *step.get("globals", []))]
        student = next(row for row in rows if row["name"] == "student" and row.get("details", {}).get("dataclassFields"))
        self.assertEqual(student["details"]["dataclassFields"], ["name", "score"])
        self.assertIn("passed", [item["name"] for item in student["details"]["methods"]])

        from trace_support import SourceNarrator
        narrator = SourceNarrator("@dataclass\nclass Record:\n    name: str\n")
        defined = {item["name"]: item["type"] for item in narrator.defined_items}
        self.assertEqual(defined["Record"], "dataclass")
        self.assertIn("generates common data-object methods", narrator.describe_line(2))

    def test_step_mode_blocks_step_over_when_custom_call_raises(self):
        client = self._socket()
        code = (
            "def fail():\n"
            "    values = [1]\n"
            "    return values[4]\n"
            "fail()\n"
        )
        client.emit("trace_code", self._payload(code))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        call = next(
            step for step in trace["steps"]
            if step.get("event") == "call" and step.get("qualifiedFunction") == "fail"
        )
        self.assertTrue(call["hasException"])
        self.assertFalse(call["canStepOver"])
        self.assertEqual(trace["exception"]["type"], "IndexError")

    def test_step_mode_explains_imported_calls_without_tracing_library_source(self):
        client = self._socket()
        client.emit("trace_code", self._payload("import math\nroot = math.sqrt(81)\nprint(root)"))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        sqrt_line = next(step for step in trace["steps"] if step.get("source") == "root = math.sqrt(81)")
        self.assertIn("math.sqrt from an imported module", sqrt_line["narration"])
        self.assertIn("does not enter imported library code", sqrt_line["narration"])
        self.assertFalse(any(step.get("qualifiedFunction", "").endswith("sqrt") for step in trace["steps"]))

    def test_step_mode_does_not_trace_same_named_file_inside_imported_package(self):
        package = self.user_dir / "lesson_package"
        package.mkdir()
        (package / "__init__.py").write_text("", encoding="utf-8")
        (package / "untitled.py").write_text(
            "def triple(value):\n    hidden_library_line = value * 3\n    return hidden_library_line\n",
            encoding="utf-8",
        )
        client = self._socket()
        code = (
            "from lesson_package import untitled as imported_lesson\n"
            "answer = imported_lesson.triple(4)\n"
            "print(answer)\n"
        )
        client.emit("trace_code", self._payload(code))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        self.assertIn("12", trace["output"])
        call_line = next(step for step in trace["steps"] if step.get("source") == "answer = imported_lesson.triple(4)")
        self.assertIn("lesson_package.untitled.triple from an imported module", call_line["narration"])
        self.assertFalse(any(step.get("source") == "hidden_library_line = value * 3" for step in trace["steps"]))

    def test_step_mode_records_input_once_for_playback(self):
        client = self._socket()
        client.emit("trace_code", self._payload("name = input('Name: ')\nprint('Hello', name)"))
        events = []
        deadline = time.time() + 5
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(events):
            events.extend(client.get_received())
            eagle.socketio.sleep(0.02)
        self.assertIn(eagle.INPUT_TOKEN, self._output(events))

        client.emit("send_input", {"data": "Avery"})
        events.extend(self._collect_until_finished(client))
        trace = self._trace_payload(events)

        self.assertIsNotNone(trace)
        self.assertEqual(trace["inputs"], [{"prompt": "Name: ", "value": "Avery", "line": 1}])
        input_steps = [step for step in trace["steps"] if step.get("event") == "input"]
        self.assertEqual(len(input_steps), 1)
        self.assertEqual(input_steps[0]["input"]["value"], "Avery")
        self.assertIn("Hello Avery", trace["output"])

    def test_step_mode_keeps_detailed_uncaught_exception_trace(self):
        client = self._socket()
        code = "numbers = [10, 20]\nposition = 4\nprint(numbers[position])"
        client.emit("trace_code", self._payload(code))
        events = self._collect_until_finished(client)
        trace = self._trace_payload(events)

        self.assertIsNotNone(trace)
        self.assertEqual(trace["exception"]["type"], "IndexError")
        self.assertEqual(trace["exception"]["line"], 3)
        self.assertIn("print(numbers[position])", trace["exception"]["source"])
        final_step = trace["steps"][-1]
        self.assertEqual(final_step["event"], "exception")
        self.assertIn("print(numbers[position])", final_step["narration"])
        self.assertIn("Review the captured values", final_step["narration"])
        self.assertTrue(final_step["exception"]["troubleshooting"])
        self.assertNotIn(final_step["exception"]["troubleshooting"][0], final_step["narration"])
        self.assertIn("IndexError", trace["output"])
        self.assertNotIn(str(self.sandbox_dir), trace["exception"]["traceback"])

    def test_step_mode_never_calls_student_repr_for_variable_display(self):
        client = self._socket()
        code = (
            "class UnsafeDisplay:\n"
            "    def __repr__(self):\n"
            "        raise RuntimeError('repr must not run')\n"
            "value = UnsafeDisplay()\n"
            "print('trace-safe')\n"
        )
        client.emit("trace_code", self._payload(code))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        self.assertIsNone(trace["exception"])
        self.assertIn("trace-safe", trace["output"])
        displayed = [row.get("value") for step in trace["steps"] for row in step.get("locals", [])]
        self.assertIn("<UnsafeDisplay instance>", displayed)

    def test_step_mode_explains_syntax_errors_before_execution(self):
        client = self._socket()
        client.emit("trace_code", self._payload("if True\n    print('missing colon')"))
        trace = self._trace_payload(self._collect_until_finished(client))

        self.assertIsNotNone(trace)
        self.assertEqual(trace["exception"]["type"], "SyntaxError")
        self.assertEqual(trace["steps"][-1]["event"], "exception")
        self.assertTrue(trace["exception"]["troubleshooting"])

    def test_python_traceback_keeps_lesson_details_without_server_paths(self):
        client = self._socket()
        client.emit(
            "run_code",
            self._payload("def lesson_error():\n    raise ValueError('check your value')\nlesson_error()"),
        )
        output = self._output(self._collect_until_finished(client))

        self.assertIn('File "untitled.py"', output)
        self.assertIn("ValueError: check your value", output)
        self.assertNotIn(str(self.sandbox_dir), output)
        self.assertNotIn(str(Path(eagle.__file__).resolve().parent), output)
        self.assertNotIn("sandbox_worker.py", output)
        self.assertNotIn("runner.py", output)

    @unittest.skipUnless(eagle.NODE_EXECUTABLE != "node" or shutil.which("node"), "Node.js is not installed")
    def test_valid_javascript_run_finishes_and_releases_capacity(self):
        client = self._socket()
        client.emit("run_code", self._javascript_payload("console.log('safe javascript')"))
        events = self._collect_until_finished(client)

        self.assertIn("safe javascript", self._output(events))
        self.assertTrue(any(event.get("name") == "run_ack" for event in events))
        self.assertFalse(eagle._active_runs_by_sid)

    @unittest.skipUnless(eagle.NODE_EXECUTABLE != "node" or shutil.which("node"), "Node.js is not installed")
    def test_infinite_javascript_loop_is_stopped(self):
        eagle.MAX_WALL_TIME = 0.25
        eagle.MAX_INTERACTIVE_WALL_TIME = 1.0
        client = self._socket()
        client.emit("run_code", self._javascript_payload("while (true) {}"))
        events = self._collect_until_finished(client, timeout=4.0)

        self.assertTrue(any(event.get("name") == "finished" for event in events))
        self.assertFalse(eagle._active_runs_by_sid)

    def test_windows_venv_worker_launch_keeps_one_process_limit(self):
        environment = {"SAFE": "value"}
        with mock.patch.object(eagle.os, "name", "nt"), \
                mock.patch.object(eagle.sys, "prefix", "venv"), \
                mock.patch.object(eagle.sys, "base_prefix", "base"), \
                mock.patch.object(eagle.sys, "_base_executable", "base-python.exe"), \
                mock.patch.object(eagle.sysconfig, "get_path", return_value="trusted-site-packages"):
            executable = eagle._python_worker_executable(environment)
        self.assertEqual(executable, "base-python.exe")
        self.assertEqual(environment, {"SAFE": "value", "PYTHONPATH": "trusted-site-packages"})

    def test_full_queue_rejects_with_visible_reason_and_releases_client_state(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        first, queued, rejected = self._socket(), self._socket(), self._socket()
        queued_token = self._add_student_token("full-queue-waiter")
        rejected_token = self._add_student_token("full-queue-rejected")
        first.emit("run_code", self._payload("input('Waiting: ')"))
        deadline = time.time() + 5
        received = []
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(received):
            received.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        self.assertIn(eagle.INPUT_TOKEN, self._output(received))
        with mock.patch.object(eagle, "MAX_QUEUED_RUNS", 1):
            queued.emit("run_code", self._payload("print('queued')", token=queued_token))
            rejected.emit("run_code", self._payload("print('must not execute')", token=rejected_token))
            events = rejected.get_received()
        self.assertIn("Execution queue is full; try again shortly", self._output(events))
        self.assertTrue(any(event["name"] == "finished" for event in events))
        self.assertFalse(any(event["name"] in ("run_ack", "run_queued") for event in events))
        self.assertEqual(len(eagle._execution_queue), 1)
        self.assertFalse(any(entry.get("identity") == f"account:{eagle._student_tokens[rejected_token]['email']}" for entry in eagle._active_runs_by_sid.values()))

    def test_invalid_token_cannot_fall_back_to_guest_execution(self):
        client = self._socket()
        client.emit("run_code", self._payload("print('must not run')", token="invalid-token"))
        events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertIn("invalid or expired student session", output)
        self.assertNotIn("must not run", output)
        self.assertFalse(eagle._active_runs_by_sid)

    def test_admin_can_disable_guest_ide_execution(self):
        client = self._socket()
        payload = self._payload("print('guest must not run')", token="")
        with mock.patch("app._load_config", return_value={"guest_ide_access_enabled": False}):
            client.emit("run_code", payload)
            events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertIn("IDE access is disabled for guests", output)
        self.assertNotIn("guest must not run", output)
        self.assertFalse(eagle._active_runs_by_sid)

    def test_class_setting_blocks_student_execution_and_file_access(self):
        eagle._student_tokens[self.token].update({
            "class_id": "owned-class",
            "class_ids": ["owned-class"],
        })
        eagle._save_users({"users": [dict(eagle._student_tokens[self.token]), dict(eagle._teacher_tokens[self.teacher_token])]})
        classes = json.loads(eagle.CLASSES_FILE.read_text(encoding="utf-8"))
        next(item for item in classes["classes"] if item["id"] == "owned-class")["students"] = [self.email]
        next(item for item in classes["classes"] if item["id"] == "owned-class")["settings"] = {"student_ide_access_enabled": False}
        eagle.CLASSES_FILE.write_text(json.dumps(classes), encoding="utf-8")
        eagle._classes_cache = None

        client = self._socket()
        payload = self._payload("print('student must not run')")
        payload["class_id"] = "owned-class"
        client.emit("run_code", payload)
        events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertIn("IDE access is disabled for this class", output)
        self.assertNotIn("student must not run", output)
        files = self.http.get(
            "/api/files/list",
            headers={"X-User-Token": self.token, "X-Class-ID": "owned-class"},
        )
        self.assertEqual(files.status_code, 403)
        self.assertIn("disabled", files.get_json()["error"].lower())

    def test_alternate_file_api_cannot_read_outside_workspace(self):
        secret = self.root / "outside-secret.txt"
        secret.write_text("OUTSIDE_SECRET_VALUE", encoding="utf-8")
        client = self._socket()
        code = f"from pathlib import Path\nprint(Path({str(secret)!r}).read_text())"
        client.emit("run_code", self._payload(code))
        events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertNotIn("OUTSIDE_SECRET_VALUE", output)
        self.assertIn("PermissionError", output)

    def test_pathlib_still_reads_and_writes_inside_workspace(self):
        client = self._socket()
        code = "from pathlib import Path\np = Path('pathlib-safe.txt')\np.write_text('pathlib safe')\nprint(p.read_text())"
        client.emit("run_code", self._payload(code))
        events = self._collect_until_finished(client)

        self.assertIn("pathlib safe", self._output(events))
        self.assertEqual((self.user_dir / "pathlib-safe.txt").read_text(encoding="utf-8"), "pathlib safe")

    def test_common_imports_os_listing_home_and_tempfiles_still_work(self):
        client = self._socket()
        code = (
            "import csv, json, math, os, random, tempfile\n"
            "from pathlib import Path\n"
            "with tempfile.NamedTemporaryFile(mode='w', delete=False, suffix='.txt') as handle:\n"
            "    handle.write('temporary safe')\n"
            "    temp_name = handle.name\n"
            "print(math.sqrt(9), Path.home() == Path.cwd(), Path(temp_name).read_text(), isinstance(os.listdir('.'), list))\n"
            "Path(temp_name).unlink()\n"
        )
        client.emit("run_code", self._payload(code))
        events = self._collect_until_finished(client)

        self.assertIn("3.0 True temporary safe True", self._output(events))

    def test_pathlib_cannot_bypass_per_run_write_budget(self):
        eagle.MAX_RUN_WRITE_BYTES = 1024
        client = self._socket()
        client.emit(
            "run_code",
            self._payload("from pathlib import Path\nPath('too-large.bin').write_bytes(b'x' * 2048)"),
        )
        events = self._collect_until_finished(client)

        self.assertIn("OSError", self._output(events))
        target = self.user_dir / "too-large.bin"
        self.assertLessEqual(target.stat().st_size if target.exists() else 0, 1024)

    def test_sys_modules_cannot_bypass_process_restrictions(self):
        client = self._socket()
        client.emit("run_code", self._payload("import sys\nsys.modules['os'].system('echo unsafe')"))
        events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertNotIn("\nunsafe\n", output)
        self.assertIn("PermissionError", output)

    def test_hard_link_destination_cannot_escape_workspace(self):
        outside_link = self.root / "outside-hardlink.txt"
        client = self._socket()
        code = (
            "import os\n"
            "with open('link-source.txt', 'w') as handle:\n"
            "    handle.write('safe source')\n"
            f"os.link('link-source.txt', {str(outside_link)!r})\n"
        )
        client.emit("run_code", self._payload(code))
        events = self._collect_until_finished(client)

        self.assertIn("PermissionError", self._output(events))
        self.assertFalse(outside_link.exists())

    def test_same_account_cannot_run_in_two_tabs(self):
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        first_events = []
        deadline = time.time() + 5
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        self.assertIn(eagle.INPUT_TOKEN, self._output(first_events))

        second.emit("run_code", self._payload("print('second tab')"))
        second_events = self._collect_until_finished(second)
        self.assertIn("already has a program running in another tab", self._output(second_events))
        self.assertNotIn("second tab", self._output(second_events))

        first.emit("stop", {})
        self._collect_until_finished(first)

    def test_waiting_for_input_leaves_other_execution_slots_available(self):
        eagle.MAX_CONCURRENT_RUNS = 2
        second_token = self._add_student_token("input-peer")
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        first_events = []
        deadline = time.time() + 5
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        self.assertIn(eagle.INPUT_TOKEN, self._output(first_events))

        second.emit("run_code", self._payload("print('peer ran')", token=second_token))
        second_events = self._collect_until_finished(second)
        self.assertIn("peer ran", self._output(second_events))
        self.assertFalse(any(event.get("name") == "run_queued" for event in second_events))

        first.emit("stop", {})
        self._collect_until_finished(first)

    def test_full_capacity_queues_and_promotes_next_user(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        second_token = self._add_student_token("queued")
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("name = input('Waiting: ')\nprint(name)"))

        first_events = []
        deadline = time.time() + 5
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        self.assertIn(eagle.INPUT_TOKEN, self._output(first_events))

        second.emit("run_code", self._payload("print('promoted')", token=second_token))
        eagle.socketio.sleep(0.05)
        queued_events = second.get_received()
        queued_payloads = [
            (event.get("args") or [{}])[0]
            for event in queued_events
            if event.get("name") == "run_queued"
        ]
        self.assertEqual(queued_payloads[0]["position"], 1)
        self.assertFalse(any(event.get("name") == "run_ack" for event in queued_events))

        first.emit("send_input", {"data": "done"})
        self._collect_until_finished(first)
        second_events = queued_events + self._collect_until_finished(second)
        self.assertIn("promoted", self._output(second_events))
        self.assertTrue(any(event.get("name") == "run_ack" for event in second_events))
        self.assertFalse(eagle._execution_queue)

    def test_queued_stop_cancels_request_and_updates_following_position(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        second_token = self._add_student_token("cancelled-queue")
        third_token = self._add_student_token("following-queue")
        first = self._socket()
        second = self._socket()
        third = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        deadline = time.time() + 5
        first_events = []
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        second.emit("run_code", self._payload("print('cancelled')", token=second_token))
        third.emit("run_code", self._payload("print('third')", token=third_token))
        eagle.socketio.sleep(0.05)
        second.get_received()
        initial_third = third.get_received()
        self.assertTrue(any(
            event.get("name") == "run_queued"
            and (event.get("args") or [{}])[0].get("position") == 2
            for event in initial_third
        ))

        second.emit("stop", {})
        cancelled_events = self._collect_until_finished(second)
        self.assertIn("Queued execution cancelled", self._output(cancelled_events))
        eagle.socketio.sleep(0.05)
        updated_third = third.get_received()
        self.assertTrue(any(
            event.get("name") == "run_queue_update"
            and (event.get("args") or [{}])[0].get("position") == 1
            for event in updated_third
        ))

        first.emit("stop", {})
        self._collect_until_finished(first)
        self._collect_until_finished(third)

    def test_queued_execution_rechecks_authentication_before_launch(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        second_token = self._add_student_token("expired-queue")
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        deadline = time.time() + 5
        first_events = []
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        second.emit("run_code", self._payload("print('must not execute')", token=second_token))
        eagle.socketio.sleep(0.05)
        queued_events = second.get_received()
        self.assertTrue(any(event.get("name") == "run_queued" for event in queued_events))
        eagle._student_tokens.pop(second_token, None)

        first.emit("stop", {})
        self._collect_until_finished(first)
        second_events = queued_events + self._collect_until_finished(second)
        self.assertIn("invalid or expired student session", self._output(second_events))
        self.assertNotIn("must not execute", self._output(second_events))

    def test_step_mode_uses_the_same_execution_queue(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        second_token = self._add_student_token("queued-trace")
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        deadline = time.time() + 5
        first_events = []
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        trace_payload = self._payload("value = 7\nprint(value)", token=second_token)
        second.emit("trace_code", trace_payload)
        eagle.socketio.sleep(0.05)
        queued_events = second.get_received()
        self.assertTrue(any(event.get("name") == "run_queued" for event in queued_events))

        first.emit("stop", {})
        self._collect_until_finished(first)
        trace_events = queued_events + self._collect_until_finished(second)
        trace = self._trace_payload(trace_events)
        self.assertIsNotNone(trace)
        self.assertIn("7", trace["output"])

    def test_admin_can_view_and_halt_active_and_queued_executions(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        second_token = self._add_student_token("admin-queued")
        first = self._socket()
        second = self._socket()
        first.emit("run_code", self._payload("input('Waiting: ')"))

        first_events = []
        deadline = time.time() + 5
        while time.time() < deadline and eagle.INPUT_TOKEN not in self._output(first_events):
            first_events.extend(first.get_received())
            eagle.socketio.sleep(0.02)
        second.emit("run_code", self._payload("print('should not run')", token=second_token))
        eagle.socketio.sleep(0.05)
        second.get_received()

        denied = self.http.get("/api/admin/executions")
        malformed = self.http.post(
            "/api/admin/executions/kill",
            json=["not-an-object"],
            headers={"X-Admin-Token": self.admin_token},
        )
        listing = self.http.get(
            "/api/admin/executions",
            headers={"X-Admin-Token": self.admin_token},
        )
        self.assertEqual(denied.status_code, 401)
        self.assertEqual(malformed.status_code, 400)
        self.assertEqual(listing.status_code, 200)
        data = listing.get_json()["data"]
        self.assertEqual(data["active_count"], 1)
        self.assertEqual(data["queued_count"], 1)
        for execution in data["active"] + data["queued"]:
            self.assertNotIn("code", execution)
            self.assertNotIn("payload", execution)
        self.assertNotIn(second_token, json.dumps(data))
        self.assertNotIn("should not run", json.dumps(data))

        queued_kill = self.http.post(
            "/api/admin/executions/kill",
            json={"execution_id": data["queued"][0]["execution_id"]},
            headers={"X-Admin-Token": self.admin_token},
        )
        self.assertEqual(queued_kill.status_code, 200)
        queued_events = self._collect_until_finished(second)
        self.assertIn("Execution halted by admin", self._output(queued_events))
        self.assertNotIn("should not run", self._output(queued_events))

        active_kill = self.http.post(
            "/api/admin/executions/kill",
            json={"execution_id": data["active"][0]["execution_id"]},
            headers={"X-Admin-Token": self.admin_token},
        )
        self.assertEqual(active_kill.status_code, 200)
        active_events = first_events + self._collect_until_finished(first)
        self.assertIn("Execution halted by admin", self._output(active_events))
        final_data = self.http.get(
            "/api/admin/executions",
            headers={"X-Admin-Token": self.admin_token},
        ).get_json()["data"]
        self.assertEqual(final_data["active_count"], 0)
        self.assertEqual(final_data["queued_count"], 0)

    def test_cancel_during_launch_cannot_leave_an_untracked_runner(self):
        sid = "launch-race-sid"
        context = {
            "identity": "account:launch-race@example.com",
            "rate_identity": "account:launch-race@example.com",
            "role": "student",
            "email": "launch-race@example.com",
            "display_name": "Launch Race",
            "run_dir": self.user_files_dir,
            "allowed_root": self.user_files_dir,
            "guest_ip": "",
        }
        entry = {
            "execution_id": "launch-race-execution",
            "sid": sid,
            "kind": "run",
            "code": "print('must be stopped')",
            "payload": {},
            "context": context,
            "runtime_settings": eagle._normalized_python_runtime_settings(),
            "requested_memory_bytes": 128 * 1024 * 1024,
            "language": "python",
            "is_javascript": False,
            "file_path": "",
            "cancelled": eagle._native_threading.Event(),
            "control_lock": eagle._native_threading.RLock(),
        }
        launch_entered = eagle._native_threading.Event()
        allow_launch_return = eagle._native_threading.Event()
        stopped = eagle._native_threading.Event()

        class BlockingRunner:
            def start(self, *_args, **_kwargs):
                launch_entered.set()
                allow_launch_return.wait(timeout=5)

            def stop(self):
                stopped.set()

        runner = BlockingRunner()

        def register_runner(_sid):
            with eagle._runner_lock:
                eagle._runners[_sid] = runner
            return runner

        with eagle._execution_admission_lock:
            eagle._reserve_execution_slot_locked(sid, context, entry["requested_memory_bytes"], entry)
        with eagle._socket_limit_lock:
            eagle._socket_sid_ips[sid] = "127.0.0.1"
        try:
            with mock.patch.object(eagle, "_resolve_execution_context", return_value=(context, None)), \
                    mock.patch.object(eagle, "_get_runner", side_effect=register_runner):
                launch_thread = eagle._native_threading.Thread(
                    target=eagle._start_execution_request,
                    args=(entry,),
                )
                launch_thread.start()
                self.assertTrue(launch_entered.wait(timeout=2))

                result = []
                stop_thread = eagle._native_threading.Thread(
                    target=lambda: result.append(eagle._stop_active_execution(
                        sid,
                        execution_id=entry["execution_id"],
                    )),
                )
                stop_thread.start()
                time.sleep(0.05)
                self.assertTrue(stop_thread.is_alive())
                allow_launch_return.set()
                launch_thread.join(timeout=2)
                stop_thread.join(timeout=2)

            self.assertEqual(result, [True])
            self.assertTrue(stopped.is_set())
            self.assertNotIn(sid, eagle._runners)
            self.assertNotIn(sid, eagle._active_runs_by_sid)
        finally:
            allow_launch_return.set()
            eagle._stop_active_execution(sid)
            with eagle._socket_limit_lock:
                eagle._socket_sid_ips.pop(sid, None)

    def test_global_execution_capacity_is_bounded(self):
        eagle.MAX_CONCURRENT_RUNS = 1
        first = {"identity": "account:first@example.com", "role": "student", "guest_ip": ""}
        second = {"identity": "account:second@example.com", "role": "student", "guest_ip": ""}

        admitted, _ = eagle._try_acquire_execution_slot("first-sid", first)
        second_admitted, error = eagle._try_acquire_execution_slot("second-sid", second)

        self.assertTrue(admitted)
        self.assertFalse(second_admitted)
        self.assertIn("capacity is busy", error)
        eagle._release_execution_slot("first-sid")

    def test_cpu_aware_capacity_preserves_web_service_headroom(self):
        eagle.MAX_CONCURRENT_RUNS = 25
        eagle.RUNNER_CPU_RESERVE = 2
        with mock.patch.object(eagle.os, "cpu_count", return_value=12):
            self.assertEqual(eagle._effective_execution_hard_capacity(), 10)
        eagle.MAX_CONCURRENT_RUNS = 40
        with mock.patch.object(eagle.os, "cpu_count", return_value=32):
            self.assertEqual(eagle._effective_execution_hard_capacity(), 30)
        with mock.patch.object(eagle.os, "cpu_count", return_value=4):
            self.assertEqual(eagle._effective_execution_hard_capacity(), 40)

    def test_runner_sandbox_cleanup_is_strictly_scoped(self):
        disposable = self.sandbox_dir / "pyide_stale"
        unrelated = self.sandbox_dir / "keep_me"
        outside = self.root / "pyide_outside"
        for directory in (disposable, unrelated, outside):
            directory.mkdir()
            (directory / "data.txt").write_text("keep", encoding="utf-8")

        eagle._delete_runner_sandbox_quietly(disposable)
        eagle._delete_runner_sandbox_quietly(unrelated)
        eagle._delete_runner_sandbox_quietly(outside)

        self.assertFalse(disposable.exists())
        self.assertTrue(unrelated.exists())
        self.assertTrue(outside.exists())

    def test_execution_slot_reserves_requested_memory(self):
        requested = 321 * 1024 * 1024
        context = {"identity": "account:memory@example.com", "role": "student", "guest_ip": ""}

        admitted, error = eagle._try_acquire_execution_slot("memory-sid", context, requested)

        self.assertTrue(admitted, error)
        self.assertEqual(eagle._active_runs_by_sid["memory-sid"]["reserved_bytes"], requested)
        eagle._release_execution_slot("memory-sid")

    def test_admin_python_runtime_status_is_protected_and_bounded(self):
        denied = self.http.get("/api/admin/python-runtime")
        response = self.http.get(
            "/api/admin/python-runtime",
            headers={"X-Admin-Token": self.admin_token},
        )

        self.assertEqual(denied.status_code, 401)
        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        self.assertTrue(payload["ok"])
        self.assertGreaterEqual(payload["settings"]["python_memory_limit_mb"], 128)
        self.assertLessEqual(
            payload["settings"]["python_memory_limit_mb"],
            payload["hard_limits"]["max_memory_mb"],
        )
        self.assertTrue(any(row["name"] == "sqlite3" for row in payload["module_catalog"]))
        self.assertIn("subprocess", payload["security_locked_modules"])

    def test_autocomplete_catalog_lists_only_effectively_available_modules(self):
        with mock.patch.object(eagle, "_load_config", return_value={"python_module_access": {"time": False}}):
            response = self.http.get("/api/autocomplete/catalog")

        self.assertEqual(response.status_code, 200)
        payload = response.get_json()
        modules = {row["name"] for row in payload["modules"]}
        self.assertIn("datetime", modules)
        self.assertIn("json", modules)
        self.assertNotIn("time", modules)
        self.assertNotIn("subprocess", modules)
        self.assertGreater(len(payload["entries"]), 400)

    def test_autocomplete_catalog_revalidates_and_module_policy_changes_invalidate_it(self):
        response = self.http.get('/api/autocomplete/catalog')
        self.assertIn('private', response.headers['Cache-Control'])
        etag = response.headers['ETag']
        unchanged = self.http.get('/api/autocomplete/catalog', headers={'If-None-Match': etag})
        self.assertEqual(unchanged.status_code, 304)
        self.assertEqual(unchanged.data, b'')
        with mock.patch.object(eagle, '_load_config', return_value={'python_module_access': {'time': False}}):
            changed = self.http.get('/api/autocomplete/catalog', headers={'If-None-Match': etag})
        self.assertEqual(changed.status_code, 200)
        self.assertNotEqual(changed.headers['ETag'], etag)
        self.assertNotIn('time', {row['name'] for row in changed.get_json()['modules']})

    def test_admin_disabled_module_is_rejected_by_worker(self):
        client = self._socket()
        settings = {
            "python_memory_limit_mb": 750,
            "python_max_concurrent_runs": 4,
            "python_module_access": {"time": False},
        }
        with mock.patch.object(eagle, "_normalized_python_runtime_settings", return_value=settings):
            client.emit("run_code", self._payload("import time\nprint('module bypassed')"))
            events = self._collect_until_finished(client)

        output = self._output(events)
        self.assertIn("ImportError", output)
        self.assertNotIn("module bypassed", output)

    def test_file_browser_classifies_and_previews_generated_artifacts(self):
        from PIL import Image

        image_path = self.user_dir / "chart.png"
        Image.new("RGB", (24, 12), "#4aa8d8").save(image_path, format="PNG")
        database_path = self.user_dir / "lesson.sqlite3"
        connection = sqlite3.connect(database_path)
        try:
            connection.execute("CREATE TABLE scores (name TEXT, score INTEGER, notes BLOB)")
            connection.executemany(
                "INSERT INTO scores VALUES (?, ?, ?)",
                [
                    ("Ava", 95, b"\x00\x01"),
                    ("Noah", 88, None),
                ],
            )
            connection.commit()
        finally:
            connection.close()

        listing = self.http.get("/api/files/list", headers={"X-User-Token": self.token})
        image_read = self.http.get(
            "/api/files/read?path=chart.png",
            headers={"X-User-Token": self.token},
        )
        database_read = self.http.get(
            "/api/files/read?path=lesson.sqlite3",
            headers={"X-User-Token": self.token},
        )
        preview = self.http.get(
            "/api/files/preview?path=chart.png",
            headers={"X-User-Token": self.token},
        )
        database_preview = self.http.get(
            "/api/files/database-preview?path=lesson.sqlite3",
            headers={"X-User-Token": self.token},
        )

        rows = {row["name"]: row for row in listing.get_json()["files"]}
        self.assertEqual(rows["chart.png"]["kind"], "image")
        self.assertEqual(rows["lesson.sqlite3"]["kind"], "database")
        self.assertEqual(image_read.get_json()["kind"], "image")
        self.assertEqual(database_read.get_json()["kind"], "database")
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(preview.mimetype, "image/png")
        self.assertEqual(preview.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(database_preview.status_code, 200)
        database_payload = database_preview.get_json()
        self.assertEqual(database_payload["selected_table"], "scores")
        self.assertEqual([row["name"] for row in database_payload["columns"]], ["name", "score", "notes"])
        self.assertEqual(database_payload["rows"][0], ["Ava", 95, "<BLOB 2 bytes>"])
        self.assertEqual(database_payload["rows"][1], ["Noah", 88, None])
        preview.close()

    def test_image_preview_requires_auth_and_rejects_non_images(self):
        text_path = self.user_dir / "not-an-image.txt"
        text_path.write_text("plain text", encoding="utf-8")

        denied = self.http.get("/api/files/preview?path=not-an-image.txt")
        wrong_type = self.http.get(
            "/api/files/preview?path=not-an-image.txt",
            headers={"X-User-Token": self.token},
        )
        traversal = self.http.get(
            "/api/files/preview?path=../outside.png",
            headers={"X-User-Token": self.token},
        )

        self.assertEqual(denied.status_code, 401)
        self.assertEqual(wrong_type.status_code, 415)
        self.assertEqual(traversal.status_code, 404)

    def test_database_preview_is_authenticated_read_only_and_table_scoped(self):
        database_path = self.user_dir / "classwork.db"
        connection = sqlite3.connect(database_path)
        try:
            connection.execute('CREATE TABLE "odd table" ("student name" TEXT, score INTEGER)')
            connection.execute('INSERT INTO "odd table" VALUES (?, ?)', ("Ava", 97))
            connection.commit()
        finally:
            connection.close()
        original_signature = (database_path.stat().st_mtime_ns, database_path.stat().st_size)
        text_path = self.user_dir / "notes.txt"
        text_path.write_text("not a database", encoding="utf-8")
        invalid_path = self.user_dir / "invalid.sqlite3"
        invalid_path.write_bytes(b"SQLite format 3\x00")

        denied = self.http.get("/api/files/database-preview?path=classwork.db")
        wrong_type = self.http.get(
            "/api/files/database-preview?path=notes.txt",
            headers={"X-User-Token": self.token},
        )
        invalid = self.http.get(
            "/api/files/database-preview?path=invalid.sqlite3",
            headers={"X-User-Token": self.token},
        )
        missing_table = self.http.get(
            "/api/files/database-preview",
            query_string={"path": "classwork.db", "table": 'odd table" UNION SELECT 1'},
            headers={"X-User-Token": self.token},
        )
        preview = self.http.get(
            "/api/files/database-preview",
            query_string={"path": "classwork.db", "table": "odd table"},
            headers={"X-User-Token": self.token},
        )

        self.assertEqual(denied.status_code, 401)
        self.assertEqual(wrong_type.status_code, 415)
        self.assertEqual(invalid.status_code, 422)
        self.assertEqual(missing_table.status_code, 404)
        self.assertEqual(preview.status_code, 200)
        payload = preview.get_json()
        self.assertEqual(payload["selected_table"], "odd table")
        self.assertEqual(payload["rows"], [["Ava", 97]])
        self.assertEqual((database_path.stat().st_mtime_ns, database_path.stat().st_size), original_signature)

    def test_wiki_examples_are_unique_typed_and_never_replace_open_files(self):
        existing = self.user_dir / "active.py"
        existing.write_text("keep this lesson", encoding="utf-8")
        headers = {"X-User-Token": self.token}

        denied = self.http.post(
            "/api/files/wiki-example",
            json={"code": "console.log('no')", "language": "javascript", "page_title": "Loops"},
        )
        first = self.http.post(
            "/api/files/wiki-example",
            headers=headers,
            json={"code": "console.log('first')", "language": "javascript", "page_title": "Loops"},
        )
        second = self.http.post(
            "/api/files/wiki-example",
            headers=headers,
            json={"code": "console.log('second')", "language": "js", "page_title": "Loops"},
        )
        html = self.http.post(
            "/api/files/wiki-example",
            headers=headers,
            json={"code": "<h1>Example</h1>", "language": "html", "page_title": "Web Basics"},
        )

        self.assertEqual(denied.status_code, 401)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(html.status_code, 200)
        first_data = first.get_json()
        second_data = second.get_json()
        html_data = html.get_json()
        self.assertEqual(first_data["path"], "Wiki Examples/Wiki Example - Loops - 1.js")
        self.assertEqual(second_data["path"], "Wiki Examples/Wiki Example - Loops - 2.js")
        self.assertEqual(html_data["path"], "Wiki Examples/Wiki Example - Web Basics - 1.html")
        self.assertEqual((self.user_dir / first_data["path"]).read_text(encoding="utf-8"), "console.log('first')")
        self.assertEqual((self.user_dir / second_data["path"]).read_text(encoding="utf-8"), "console.log('second')")
        self.assertEqual(existing.read_text(encoding="utf-8"), "keep this lesson")

    def test_newline_free_output_is_bounded(self):
        eagle.MAX_OUTPUT_BYTES = 1024
        client = self._socket()
        client.emit("run_code", self._payload("print('x' * 5000, end='')"))
        events = self._collect_until_finished(client)

        self.assertIn("Output limit exceeded", self._output(events))
        self.assertFalse(eagle._active_runs_by_sid)

    def test_sparse_flushed_output_arrives_before_process_finishes(self):
        client = self._socket()
        client.emit(
            "run_code",
            self._payload("import time\nprint('first chunk', flush=True)\ntime.sleep(0.5)\nprint('second chunk')"),
        )
        early_events = []
        deadline = time.time() + 0.35
        while time.time() < deadline and "first chunk" not in self._output(early_events):
            early_events.extend(client.get_received())
            eagle.socketio.sleep(0.01)

        self.assertIn("first chunk", self._output(early_events))
        self.assertFalse(any(event.get("name") == "finished" for event in early_events))
        remaining = self._collect_until_finished(client)
        self.assertIn("second chunk", self._output(remaining))

    def test_infinite_loop_is_stopped_by_parent_deadline(self):
        eagle.MAX_WALL_TIME = 0.25
        eagle.MAX_INTERACTIVE_WALL_TIME = 1.0
        configured = eagle._normalized_python_runtime_settings()
        configured["python_execution_timeout_seconds"] = 0.25
        limiter = mock.patch.object(eagle, "_normalized_python_runtime_settings", return_value=configured)
        limiter.start()
        self.addCleanup(limiter.stop)
        client = self._socket()
        client.emit("run_code", self._payload("while True:\n    pass"))
        events = self._collect_until_finished(client, timeout=4.0)

        self.assertIn("active wall-time limit", self._output(events))
        self.assertFalse(eagle._active_runs_by_sid)

    def test_file_write_rejects_oversized_editor_content(self):
        eagle.MAX_EDITOR_FILE_BYTES = 32
        response = self.http.post(
            "/api/files/write",
            headers={"X-User-Token": self.token},
            json={"path": "large.py", "content": "x" * 33},
        )

        self.assertEqual(response.status_code, 413)
        self.assertFalse((self.user_dir / "large.py").exists())

    def test_multipart_upload_above_form_memory_threshold_still_streams(self):
        content = b"x" * (3 * 1024 * 1024)
        stream = io.BytesIO(content)
        try:
            response = self.http.post(
                "/api/files/upload",
                headers={"X-User-Token": self.token},
                data={"file": (stream, "streamed.txt"), "parent": ""},
                content_type="multipart/form-data",
            )
        finally:
            stream.close()

        self.assertEqual(response.status_code, 200)
        self.assertEqual((self.user_dir / "streamed.txt").stat().st_size, len(content))
        response.request.close()
        response.request.environ["wsgi.input"].close()
        response.close()

    def test_teacher_stream_requires_class_ownership_and_size_limit(self):
        client = self._socket()
        client.emit("teacher_code_update", {
            "token": self.teacher_token,
            "role": "teacher",
            "class_id": "other-class",
            "code": "print('not owned')",
            "language": "python",
        })
        self.assertNotIn("other-class", eagle._teacher_code_snapshots)

        eagle.MAX_TEACHER_STREAM_CODE_BYTES = 8
        client.emit("teacher_code_update", {
            "token": self.teacher_token,
            "role": "teacher",
            "class_id": "owned-class",
            "code": "print('too large')",
            "language": "python",
        })
        self.assertNotIn("owned-class", eagle._teacher_code_snapshots)

        client.emit("teacher_code_update", {
            "token": self.teacher_token,
            "role": "teacher",
            "class_id": "owned-class",
            "code": "x = 1\ny",
            "language": "python",
            "cursorLine": 1,
        })
        self.assertEqual(eagle._teacher_code_snapshots["owned-class"], {
            "code": "x = 1\ny", "class_id": "owned-class", "language": "python", "cursorLine": 1,
            "cursorCh": None, "selectionAnchor": None,
        })
        eagle._teacher_stream_last_emit.clear()
        client.emit("teacher_code_update", {
            "token": self.teacher_token, "role": "teacher", "class_id": "owned-class",
            "code": "x = 1\ny", "cursorLine": 100,
        })
        self.assertIsNone(eagle._teacher_code_snapshots["owned-class"]["cursorLine"])

    def test_teacher_stream_checks_caret_and_selection_against_the_snapshot(self):
        teacher = self._socket()
        payload = {
            "token": self.teacher_token, "role": "teacher", "class_id": "owned-class",
            "code": "a😀b\nz", "cursorLine": 0, "cursorCh": 3,
            "selectionAnchor": {"line": 1, "ch": 1, "ignored": True},
        }
        teacher.emit("teacher_code_update", payload)
        snapshot = eagle._teacher_code_snapshots["owned-class"]
        self.assertEqual((snapshot["cursorLine"], snapshot["cursorCh"]), (0, 3))
        self.assertEqual(snapshot["selectionAnchor"], {"line": 1, "ch": 1})
        for invalid in ({"cursorCh": 5}, {"cursorLine": True}, {"selectionAnchor": {"line": 1, "ch": 2}},
                        {"selectionAnchor": {"line": 0, "ch": 3}}, {"selectionAnchor": [0, 1]}):
            with self.subTest(invalid=invalid):
                eagle._teacher_stream_last_emit.clear()
                teacher.emit("teacher_code_update", {**payload, **invalid})
                snapshot = eagle._teacher_code_snapshots["owned-class"]
                self.assertIsNone(snapshot["selectionAnchor"])
                self.assertEqual(snapshot["cursorCh"], None if ("cursorCh" in invalid or "cursorLine" in invalid) else 3)

    def test_teacher_stream_accepts_a_caret_update_for_the_current_snapshot(self):
        teacher = self._socket()
        stream = {"token":self.teacher_token, "role":"teacher", "class_id":"owned-class", "snapshotId":1}
        self.assertEqual(teacher.emit("teacher_code_update", {**stream, "code":"a😀b"}, callback=True), {"ok":True})
        eagle._teacher_stream_last_emit.clear()
        self.assertEqual(teacher.emit("teacher_code_update", {
            **stream, "cursorLine":0, "cursorCh":3,
        }, callback=True), {"ok":True})
        snapshot = eagle._teacher_code_snapshots["owned-class"]
        self.assertEqual((snapshot["code"], snapshot["cursorCh"]), ("a😀b", 3))
        self.assertEqual(teacher.emit("teacher_code_update", {**stream, "snapshotId":2}, callback=True), {"ok":False})


if __name__ == "__main__":
    unittest.main()
