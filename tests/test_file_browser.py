"""Student workspace operations, including first-use and stale-path regressions."""
import builtins
import getpass
import io
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

with patch.object(builtins, "input", return_value="admin@eagleide.local"), patch.object(getpass, "getpass", return_value="password"):
    import app as eagle


class FileBrowserTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.patch = patch.object(eagle, "USER_FILES_DIR", self.root / "files")
        self.patch.start()
        self.addCleanup(self.patch.stop)
        users_patch = patch.object(eagle, "USERS_FILE", self.root / "users.json")
        users_patch.start()
        self.addCleanup(users_patch.stop)
        eagle._save_users({"users": [{"email": email, "role": "student", "enabled": True, "class_ids": ["files-class"]}
                                     for email in ("files@school.test", "other@school.test")]})
        self.token = "file-browser-test-student"
        self.other = "file-browser-test-other"
        for token, email in [(self.token, "files@school.test"), (self.other, "other@school.test")]:
            eagle._student_tokens[token] = {"email": email, "role": "student", "class_ids": ["files-class"], "class_id": "files-class"}
            self.addCleanup(eagle._student_tokens.pop, token, None)
        class_patch = patch.object(eagle, "CLASSES_FILE", self.root / "workspace-classes.json")
        class_patch.start(); self.addCleanup(class_patch.stop)
        eagle._save_classes({"classes": [{"id": "files-class", "name": "Workspace fixture", "teacher_email": "teacher@example.test", "students": [], "settings": {}}]})
        self.headers = {"X-User-Token": self.token}
        self.client = eagle.app.test_client()
        self.workspace = eagle._get_user_dir("files@school.test")
        with eagle._workspace_tree_cache_lock:
            eagle._workspace_tree_cache.clear()
        self.addCleanup(self._clear_workspace_cache)

    @staticmethod
    def _clear_workspace_cache():
        with eagle._workspace_tree_cache_lock:
            eagle._workspace_tree_cache.clear()

    def post(self, route, data, **kwargs):
        return self.client.post("/api/files/" + route, json=data, headers=self.headers, **kwargs)

    def delete(self, path):
        return self.client.delete("/api/files/delete", json={"path": path}, headers=self.headers)

    def list_files(self):
        response = self.client.get("/api/files/list", headers=self.headers)
        self.assertEqual(response.status_code, 200)
        return response.get_json()["files"]

    def test_new_student_can_create_folder_and_nested_file(self):
        self.assertEqual(self.post("create", {"name": "Week One", "type": "folder"}).status_code, 200)
        created = self.post("create", {"name": "main.py", "parent": "Week One"})
        self.assertEqual(created.status_code, 200)
        self.assertEqual(created.get_json()["path"], "Week One/main.py")
        self.assertTrue((self.workspace / "Week One/main.py").is_file())
        written = self.post("write", {"path": "Week One/main.py", "content": "print('hello')", "require_existing": True})
        self.assertEqual(written.status_code, 200)
        read = self.client.get("/api/files/read?path=Week%20One/main.py", headers=self.headers)
        self.assertEqual(read.get_json()["content"], "print('hello')")
        other = self.client.get("/api/files/read?path=Week%20One/main.py", headers={"X-User-Token": self.other})
        self.assertEqual(other.status_code, 404)

    def test_workspace_tree_cache_is_invalidated_by_mutations(self):
        self.list_files()
        self.assertIsNotNone(eagle._get_cached_workspace_tree(self.workspace))

        created = self.post("create", {"name": "cached.py"})
        self.assertEqual(created.status_code, 200)
        self.assertIsNone(eagle._get_cached_workspace_tree(self.workspace))
        self.assertIn("cached.py", {item["path"] for item in self.list_files()})

        written = self.post("write", {"path": "cached.py", "content": "print('fresh')"})
        self.assertEqual(written.status_code, 200)
        self.assertIsNone(eagle._get_cached_workspace_tree(self.workspace))
        refreshed = {item["path"]: item for item in self.list_files()}
        self.assertEqual(refreshed["cached.py"]["size"], len("print('fresh')"))

        deleted = self.delete("cached.py")
        self.assertEqual(deleted.status_code, 200)
        self.assertIsNone(eagle._get_cached_workspace_tree(self.workspace))
        self.assertNotIn("cached.py", {item["path"] for item in self.list_files()})

    def test_existing_workspaces_get_markdown_example_once(self):
        examples = self.workspace / "Examples"
        examples.mkdir(parents=True)
        (examples / "notes.txt").write_text("my notes", encoding="utf-8")
        path = "Examples/markdown.md"
        self.list_files()
        read = self.client.get("/api/files/read", headers=self.headers, query_string={"path":path})
        self.assertIn("```python", read.json["content"])
        self.assertEqual((examples / "notes.txt").read_text(encoding="utf-8"), "my notes")
        self.assertEqual(self.delete(path).status_code, 200)
        self.list_files()
        self.assertFalse((examples / "markdown.md").exists())

    def test_duplicate_create_returns_conflict_without_overwriting(self):
        self.post("create", {"name": "main.py"})
        (self.workspace / "main.py").write_text("keep me", encoding="utf-8")
        self.assertEqual(self.post("create", {"name": "main.py"}).status_code, 409)
        self.assertEqual((self.workspace / "main.py").read_text(), "keep me")

    def test_editor_duplicate_preserves_the_buffer_and_paste_ranges_without_overwriting(self):
        self.post("create", {"name": "lesson", "type": "folder"})
        self.post("create", {"name": "main.py", "parent": "lesson"})
        src = "lesson/main.py"
        self.post("write", {"path": src, "content": "saved"})
        self.post("create", {"name": "main-copy.py", "parent": "lesson"})
        self.post("write", {"path": "lesson/main-copy.py", "content": "keep me"})
        payload = {"src": src, "content": "# 🌟 unsaved", "pasteRanges": [[2, 4]]}

        def duplicate(_):
            with eagle.app.test_client() as client:
                response = client.post("/api/files/duplicate", json=payload, headers=self.headers)
                self.assertEqual(response.status_code, 200)
                return response.json["new_path"]

        with ThreadPoolExecutor(max_workers=4) as pool:
            paths = list(pool.map(duplicate, range(4)))
        self.assertEqual(set(paths), {f"lesson/main-copy-{number}.py" for number in range(2, 6)})
        for path in paths:
            read = self.client.get("/api/files/read", query_string={"path": path}, headers=self.headers).json
            self.assertEqual(read["content"], payload["content"])
            self.assertEqual(read["pasteRanges"], payload["pasteRanges"])
        self.assertEqual((self.workspace / src).read_text(), "saved")
        self.assertEqual((self.workspace / "lesson/main-copy.py").read_text(), "keep me")
        legacy = self.post("duplicate", {"src": src})
        self.assertEqual(legacy.json["new_path"], "lesson/main1.py")

    def test_editor_duplicate_checks_source_access_and_limits(self):
        self.post("create", {"name": "main.py"})
        payload = {"src": "main.py", "content": "unsaved"}
        self.assertEqual(self.post("duplicate", {**payload, "pasteRanges": [[0, 50]]}).status_code, 400)
        with patch.object(eagle, "MAX_EDITOR_FILE_BYTES", 2):
            self.assertEqual(self.post("duplicate", payload).status_code, 413)
        with patch.object(eagle, "MAX_FILES_PER_FOLDER", 1):
            self.assertEqual(self.post("duplicate", payload).status_code, 400)
        other = self.client.post("/api/files/duplicate", json=payload, headers={"X-User-Token": self.other})
        self.assertEqual(other.status_code, 404)
        self.assertFalse((self.workspace / "main-copy.py").exists())
        with patch.object(eagle.file_provenance, "write", side_effect=OSError("unavailable")):
            self.assertEqual(self.post("duplicate", payload).status_code, 500)
        self.assertFalse((self.workspace / "main-copy.py").exists())
        self.assertEqual(self.post("duplicate", payload).json["new_path"], "main-copy.py")

    def test_concurrent_creation_reports_exactly_one_success(self):
        def create(_):
            with eagle.app.test_client() as client:
                response = client.post("/api/files/create", json={"name": "same.py"}, headers=self.headers)
                return response.status_code, response.get_json()
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(create, range(12)))
        statuses = [status for status, _ in results]
        self.assertEqual(statuses.count(200), 1, results)
        self.assertEqual(statuses.count(409), 11, results)

    def test_invalid_names_missing_parents_and_payloads_are_client_errors(self):
        for name in ["../bad.py", "a/b.py", "a\\b.py", ".", "..", ".eagleide", "bad\0.py", "bad.", 42]:
            with self.subTest(name=name):
                self.assertEqual(self.post("create", {"name": name}).status_code, 400)
        self.assertEqual(self.post("create", {"name": "file.py", "parent": "missing"}).status_code, 404)
        for route in ["create", "rename", "move", "duplicate", "write", "restore"]:
            self.assertEqual(self.post(route, ["not-an-object"]).status_code, 400)
        self.assertEqual(self.post("write", {"path": 7, "content": "test"}).status_code, 400)

    def test_root_metadata_and_outside_paths_cannot_be_mutated(self):
        self.post("create", {"name": "keep.py"})
        for target in [".", "..", "../outside.py", ".eagleide", "nested/../.eagleide/file.py"]:
            deleted = self.client.delete("/api/files/delete", json={"path": target}, headers=self.headers)
            self.assertIn(deleted.status_code, [400, 404])
            self.assertIn(self.post("duplicate", {"src": target}).status_code, [400, 404])
        self.assertTrue((self.workspace / "keep.py").exists())
        self.assertEqual(self.post("write", {"path": ".eagleide/secret.py", "content": "test"}).status_code, 400)

    def test_rename_move_and_delete_preserve_content_and_paths(self):
        self.post("create", {"name": "dest", "type": "folder"})
        self.post("create", {"name": "main.py"})
        self.post("write", {"path": "main.py", "content": "saved"})
        self.assertEqual(self.post("rename", {"old_path": "main.py", "new_name": "hidden.exe"}).status_code, 400)
        renamed = self.post("rename", {"old_path": "main.py", "new_name": "renamed.py"})
        self.assertEqual(renamed.get_json()["new_path"], "renamed.py")
        moved = self.post("move", {"src": "renamed.py", "dest": "dest"})
        self.assertEqual(moved.get_json()["new_path"], "dest/renamed.py")
        self.assertEqual((self.workspace / "dest/renamed.py").read_text(), "saved")
        deleted = self.delete("dest")
        self.assertEqual(deleted.status_code, 200)
        self.assertTrue(deleted.get_json()["trashed"])
        stale = self.post("write", {"path": "dest/renamed.py", "content": "old", "require_existing": True})
        self.assertEqual(stale.status_code, 404)
        self.assertFalse((self.workspace / "dest").exists())
        self.assertTrue((self.workspace / deleted.get_json()["trash_path"] / "renamed.py").exists())

    def test_trash_is_created_and_items_can_be_restored_or_deleted_forever(self):
        tree = self.list_files()
        self.assertEqual(tree[0]["path"], "Trash")
        self.assertEqual(tree[0]["system"], "trash")

        self.post("create", {"name": "lesson.py"})
        self.post("write", {"path": "lesson.py", "content": "print('saved')"})
        deleted = self.delete("lesson.py")
        payload = deleted.get_json()
        self.assertTrue(payload["trashed"])
        self.assertEqual(payload["trash_path"], "Trash/lesson.py")
        self.assertFalse((self.workspace / "lesson.py").exists())
        self.assertTrue((self.workspace / "Trash/lesson.py").exists())

        trash_item = self.list_files()[0]["children"][0]
        self.assertTrue(trash_item["in_trash"])
        self.assertTrue(trash_item["restorable"])
        self.assertEqual(trash_item["original_path"], "lesson.py")
        self.assertEqual(trash_item["expires_at"], 0)  # Cleanup starts disabled.

        restored = self.post("restore", {"path": payload["trash_path"]})
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.get_json()["new_path"], "lesson.py")
        self.assertEqual((self.workspace / "lesson.py").read_text(encoding="utf-8"), "print('saved')")

        trashed_again = self.delete("lesson.py").get_json()["trash_path"]
        permanent = self.delete(trashed_again)
        self.assertEqual(permanent.status_code, 200)
        self.assertTrue(permanent.get_json()["permanent"])
        self.assertFalse((self.workspace / trashed_again).exists())

    def test_trash_name_collisions_and_restore_conflicts_are_safe(self):
        self.post("create", {"name": "same.py"})
        first = self.delete("same.py").get_json()["trash_path"]
        self.post("create", {"name": "same.py"})
        second = self.delete("same.py").get_json()["trash_path"]
        self.assertNotEqual(first, second)

        restored = self.post("restore", {"path": first})
        self.assertEqual(restored.status_code, 200)
        conflict = self.post("restore", {"path": second})
        self.assertEqual(conflict.status_code, 409)
        self.assertTrue((self.workspace / second).exists())

    def test_trash_protections_and_no_implicit_expiration(self):
        self.list_files()
        self.assertEqual(self.delete("Trash").status_code, 400)
        self.assertEqual(self.post("create", {"name": "blocked.py", "parent": "Trash"}).status_code, 400)
        self.assertEqual(self.post("move", {"src": "Examples", "dest": "Trash"}).status_code, 400)
        self.assertEqual(self.post("duplicate", {"src": "Trash"}).status_code, 400)
        self.assertEqual(self.post("write", {"path": "Trash/blocked.py", "content": "no"}).status_code, 400)

        self.post("create", {"name": "old.py"})
        deleted = self.delete("old.py").get_json()
        eagle._purge_expired_trash(self.workspace, now=deleted["expires_at"] + 1)
        self.assertTrue((self.workspace / deleted["trash_path"]).exists())
        self.assertEqual(self.post("restore", {"path": deleted["trash_path"]}).status_code, 200)

    def test_startup_file_limit_cleanup_is_recoverable(self):
        self.workspace.mkdir(parents=True, exist_ok=True)
        (self.workspace / "old.py").write_text("old", encoding="utf-8")
        (self.workspace / "new.py").write_text("new", encoding="utf-8")
        os.utime(self.workspace / "old.py", (1, 1))
        os.utime(self.workspace / "new.py", (2, 2))
        with patch.object(eagle, "MAX_FILES_PER_FOLDER", 1), patch.object(eagle, "MAX_FILES_PER_ACCOUNT", 10):
            self.assertEqual(eagle._enforce_file_limits(self.workspace), 1)
        self.assertFalse((self.workspace / "old.py").exists())
        self.assertTrue((self.workspace / "Trash/old.py").exists())
        restored = self.post("restore", {"path": "Trash/old.py"})
        self.assertEqual(restored.status_code, 200)
        self.assertTrue((self.workspace / "old.py").exists())

    def test_upload_normalizes_windows_filename_and_rejects_folder_collision(self):
        self.post("create", {"name": "folder.py", "type": "folder"})
        uploaded = self.client.post("/api/files/upload", headers=self.headers,
            data={"file": (io.BytesIO(b"print('hello')"), "C:\\fakepath\\upload.py")})
        self.assertEqual(uploaded.status_code, 200, uploaded.get_data(as_text=True))
        self.assertTrue((self.workspace / "upload.py").is_file())
        collapsed = self.client.post("/api/files/upload", headers=self.headers,
            data={"file": (io.BytesIO(b"print('second')"), "C:fakepathsecond.py")})
        self.assertEqual(collapsed.status_code, 200, collapsed.get_data(as_text=True))
        self.assertTrue((self.workspace / "second.py").is_file())
        collision = self.client.post("/api/files/upload", headers=self.headers,
            data={"file": (io.BytesIO(b"test"), "folder.py")})
        self.assertEqual(collision.status_code, 409)

    def test_anonymous_users_cannot_mutate_workspaces(self):
        response = self.client.post("/api/files/create", json={"name": "main.py"})
        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
