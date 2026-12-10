"""Private report videos and question-bound student image responses."""
from __future__ import annotations

import hashlib
import exam_builder
import io
import json
import os
import re
import threading
import uuid
from functools import wraps
from pathlib import Path

from flask import jsonify, request, send_file
from PIL import Image, ImageOps, UnidentifiedImageError
from werkzeug.exceptions import RequestEntityTooLarge

ID = re.compile(r"[a-f0-9]{32}")
MAX_IMAGE = 5 * 1024 * 1024
MAX_VIDEO = 50 * 1024 * 1024


def clean_response_image(payload):
    if len(payload) > MAX_IMAGE:
        raise ValueError("Choose an image smaller than 5 MB")
    try:
        with Image.open(io.BytesIO(payload)) as source:
            if source.format not in {"JPEG", "PNG", "WEBP", "GIF"} or source.width * source.height > 25_000_000 or getattr(source, "n_frames", 1) != 1:
                raise ValueError()
            source.load()
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((2400, 2400))
            image.info.clear()
            output = io.BytesIO()
            image.save(output, "JPEG", quality=90)
            return output.getvalue()
    except (ValueError, OSError, UnidentifiedImageError, Image.DecompressionBombError) as exc:
        raise ValueError("Choose a valid static JPEG, PNG, WebP or GIF image") from exc


class ResponseImages:
    def __init__(self, base):
        self.base = Path(base).resolve()
        self.lock = threading.RLock()

    def directory(self, assignment, account):
        if not ID.fullmatch(str(assignment.get("id") or "")):
            raise ValueError("Invalid report")
        return self.base / assignment["id"] / hashlib.sha256(account.strip().lower().encode()).hexdigest()

    def path(self, assignment, account, image_id, question_id=None):
        if not ID.fullmatch(str(image_id or "")):
            raise ValueError("Invalid response image")
        path = self.directory(assignment, account) / (image_id + ".jpg")
        try:
            metadata = json.loads(path.with_suffix(".json").read_text(encoding="utf-8"))
            if not path.is_file() or (question_id is not None and metadata.get("question_id") != question_id):
                raise ValueError()
        except (OSError, ValueError) as exc:
            raise ValueError("Response image is unavailable for this question") from exc
        return path

    def validate(self, assignment, account, responses):
        kinds = {q["id"]: q.get("type") for q in (assignment.get("quiz") or {}).get("questions", [])}
        for response in responses:
            if kinds.get(response.get("questionId")) == "image_upload" and response.get("answer"):
                self.path(assignment, account, response["answer"], response["questionId"])

    def save(self, assignment, account, question_id, payload):
        payload = clean_response_image(payload)
        with self.lock:
            directory = self.directory(assignment, account)
            directory.mkdir(parents=True, exist_ok=True)
            files = list(directory.glob("*.jpg"))
            if len(files) >= 200 or sum(p.stat().st_size for p in files) + len(payload) > 100 * 1024 * 1024:
                raise ValueError("Report image storage is full (200 images / 100 MB per report)")
            image_id = uuid.uuid4().hex
            path = directory / (image_id + ".jpg")
            path.write_bytes(payload)
            path.with_suffix(".json").write_text(json.dumps({"question_id": question_id}), encoding="utf-8")
            os.chmod(directory, 0o700)
            os.chmod(path, 0o600)
            os.chmod(path.with_suffix(".json"), 0o600)
            return image_id


def register(app, eagle, base_dir):
    base = Path(base_dir).resolve()
    responses = ResponseImages(base / "responses")
    app.extensions["lab_report_response_images"] = responses
    slots = threading.BoundedSemaphore(2)
    video_lock = threading.Lock()

    def bounded_upload(handler):
        @wraps(handler)
        def wrapped(*args, **kwargs):
            try:
                return handler(*args, **kwargs)
            except RequestEntityTooLarge:
                return jsonify(ok=False, error="The uploaded file is too large"), 413
        return wrapped

    def report_access(assignment_id):
        assignment = eagle._load_assignment(assignment_id)
        if not assignment:
            import exam_preview
            assignment = exam_preview.resolve(eagle, assignment_id)
        if not assignment or assignment.get("assignmentType") not in {"lab_report", "exam"}:
            return None, None, None, (jsonify(ok=False, error="Lab report not found"), 404)
        teacher = eagle._require_teacher(request, allow_coteacher=True)
        staff = bool(eagle._require_admin(request) or (teacher and (eagle._class_dashboard_access(teacher["email"], assignment.get("targetClassId")) or __import__("exam_system").can_grade(eagle, teacher, assignment))))
        student = eagle._require_user(request)
        enrolled = bool(student and eagle._user_in_class(eagle._find_user(student["email"]) or {}, assignment.get("targetClassId")))
        if not staff and not enrolled:
            return None, None, None, (jsonify(ok=False, error="Report access required"), 403)
        if not staff and not (assignment.get("releasedAt") or assignment.get("active")):
            return None, None, None, (jsonify(ok=False, error="Lab report not found"), 404)
        return assignment, student if enrolled else None, teacher if staff else None, None

    @app.post("/api/lab-reports/<assignment_id>/responses/<question_id>/image")
    @bounded_upload
    def upload_response(assignment_id, question_id):
        # The same lock serializes assignment changes, final submission and uploads.
        with eagle._assignment_lock:
            assignment, student, teacher, error = report_access(assignment_id)
            if error:
                return error
            preview = request.args.get("preview") == "1"
            if preview and teacher:
                account = "teacher:" + teacher["email"].strip().lower()
                if '_previewAttempt' in assignment:
                    import exam_preview
                    if exam_preview.check(assignment, request.headers.get('X-Exam-Client', ''))['status'] != 'active':
                        return jsonify(ok=False, error='Resume the preview before uploading'), 403
            elif student and not preview:
                account = student["email"]
                reason = eagle.assignment_workflow.submission_error(eagle, assignment, student)
                limit = eagle.assignment_workflow.attempt_limit(eagle, assignment, account, "quiz")
                sub = next((s for s in assignment.get("submissions", []) if s.get("email", "").lower() == account.lower()), {})
                import lab_exams
                if reason or (not lab_exams.enabled(assignment) and limit > 0 and sub.get("quizSubmissionCount", 0) >= limit):
                    return jsonify(ok=False, error=reason or "Maximum report submissions reached"), 403
            else:
                return jsonify(ok=False, error="Student or teacher practice access required"), 403
            import lab_exams
            quiz = lab_exams.current(assignment, account)['quiz'] if student and not preview and lab_exams.enabled(assignment) else assignment.get('quiz') or {}
            question = next((q for q in quiz.get('questions', []) if q.get('id') == question_id), {})
            if question.get("type") != "image_upload":
                return jsonify(ok=False, error="This question does not accept an image"), 400
            request.max_content_length = MAX_IMAGE + 65536
            if not slots.acquire(blocking=False):
                return jsonify(ok=False, error="Uploads are busy. Try again shortly."), 429
            try:
                upload = request.files.get("image")
                if not upload:
                    return jsonify(ok=False, error="Choose an image file"), 400
                image_id = responses.save(assignment, account, question_id, upload.stream.read(MAX_IMAGE + 1))
                return jsonify(ok=True, data={"id": image_id}), 201
            except ValueError as exc:
                return jsonify(ok=False, error=str(exc)), 400
            finally:
                slots.release()

    @app.get("/api/lab-reports/<assignment_id>/responses/images/<image_id>")
    def read_response(assignment_id, image_id):
        assignment, student, teacher, error = report_access(assignment_id)
        if error:
            return error
        # A student-supplied account selector never expands student authority.
        if teacher and request.args.get("student_email"):
            account = request.args["student_email"].strip().lower()
            submission = next((s for s in assignment.get("submissions", []) if s.get("email", "").lower() == account), {})
            if image_id not in [r.get("answer") for r in submission.get("quizResponses", []) if r.get("questionType") == "image_upload"]:
                return jsonify(ok=False, error="Submitted image not found"), 404
        elif teacher and request.args.get("preview") == "1":
            account = "teacher:" + teacher["email"].strip().lower()
        elif student:
            account = student["email"]
        else:
            return jsonify(ok=False, error="Response image not found"), 404
        try:
            return private_file(responses.path(assignment, account, image_id), "image/jpeg")
        except ValueError:
            return jsonify(ok=False, error="Response image not found"), 404

    @app.post("/api/lab-reports/videos")
    @bounded_upload
    def upload_video():
        teacher = eagle._require_teacher(request, allow_coteacher=True)
        class_id = str(request.args.get("class_id") or "")
        if not teacher or not eagle._class_dashboard_access(teacher["email"], class_id):
            return jsonify(ok=False, error="Class author access required"), 403
        request.max_content_length = MAX_VIDEO + 65536
        if not slots.acquire(blocking=False):
            return jsonify(ok=False, error="Uploads are busy. Try again shortly."), 429
        try:
            upload = request.files.get("video")
            if not upload:
                return jsonify(ok=False, error="Choose an MP4 or WebM video"), 400
            payload = upload.stream.read(MAX_VIDEO + 1)
            if len(payload) > MAX_VIDEO:
                return jsonify(ok=False, error="Choose a video smaller than 50 MB"), 413
            mp4 = len(payload) >= 16 and payload[4:8] == b"ftyp" and payload[8:12] in {b"isom", b"iso2", b"mp41", b"mp42", b"avc1", b"M4V ", b"qt  "}
            webm = payload.startswith(b"\x1a\x45\xdf\xa3") and b"webm" in payload[:4096]
            if not ((mp4 and upload.mimetype == "video/mp4") or (webm and upload.mimetype == "video/webm")):
                return jsonify(ok=False, error="Choose a valid MP4 or WebM video"), 400
            with video_lock:
                directory = base / "videos" / hashlib.sha256(teacher["email"].strip().lower().encode()).hexdigest()
                directory.mkdir(parents=True, exist_ok=True)
                files = list(directory.glob("*.video"))
                if len(files) >= 20 or sum(p.stat().st_size for p in files) + len(payload) > 250 * 1024 * 1024:
                    return jsonify(ok=False, error="Video storage is full (20 videos / 250 MB per author)"), 413
                video_id = uuid.uuid4().hex
                path = directory / (video_id + ".video")
                path.write_bytes(payload)
                path.with_suffix(".json").write_text(json.dumps({"class_id": class_id, "mime": "video/mp4" if mp4 else "video/webm"}), encoding="utf-8")
                os.chmod(directory, 0o700)
                os.chmod(path, 0o600)
                os.chmod(path.with_suffix(".json"), 0o600)
            return jsonify(ok=True, data={"id": video_id}), 201
        finally:
            slots.release()

    @app.get("/api/lab-reports/videos/<video_id>")
    def read_video(video_id):
        if not ID.fullmatch(video_id):
            return jsonify(ok=False, error="Video not found"), 404
        teacher = eagle._require_teacher(request, allow_coteacher=True)
        class_id = str(request.args.get("class_id") or "")
        author = teacher and eagle._class_dashboard_access(teacher["email"], class_id)
        own = base / "videos" / hashlib.sha256(teacher["email"].strip().lower().encode()).hexdigest() / (video_id + ".video") if author else None
        if own and own.is_file():
            path = own
        else:
            assignment, student, teacher, error = report_access(str(request.args.get("assignment_id") or ""))
            if error:
                return error
            import lab_exams
            quiz = lab_exams.readable_quiz(assignment, student['email']) if student and not teacher and lab_exams.enabled(assignment) else assignment.get('quiz') or {}
            if not any(q.get('type') == 'video' and q.get('mediaId') == video_id for q in quiz.get('questions', [])):
                return jsonify(ok=False, error="Video not found"), 404
            matches = list((base / "videos").glob("*/" + video_id + ".video"))
            path = matches[0] if matches else None
            class_id = assignment.get("targetClassId")
        try:
            metadata = json.loads(path.with_suffix(".json").read_text(encoding="utf-8")) if path else {}
            if metadata.get("class_id") != class_id and not (not own and exam_builder.media_access(eagle, assignment, path, metadata.get("class_id"))):
                raise ValueError()
            return private_file(path, metadata["mime"])
        except (OSError, ValueError, KeyError):
            return jsonify(ok=False, error="Video not found"), 404
    return responses


def private_file(path, mime):
    response = send_file(path, mimetype=mime, conditional=True)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response
