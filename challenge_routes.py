"""Authenticated challenge practice; source stays in the submitted request only."""
import threading

from flask import jsonify, request

import challenge_practice as practice


def register(app, eagle):
    in_flight = set()
    gate = threading.Lock()

    def payload():
        value = request.get_json(silent=True) or {}
        if not isinstance(value, dict):
            raise ValueError("Expected a JSON object")
        return value

    def scope(data):
        allowed, error = eagle._effective_challenges_enabled(request, data)
        if not allowed:
            return None, (jsonify(ok=False, error=error), 403)
        user = eagle._require_user(request)
        class_id = str(data.get("classId") or (user or {}).get("class_id") or "").strip()
        if class_id and not user and not eagle._require_admin(request):
            teacher = eagle._require_teacher(request, allow_coteacher=True)
            cls = eagle._find_class_by_id(class_id)
            if not teacher or not cls or not (str(cls.get("teacher_email", "")).lower() == str(teacher.get("email", "")).lower()
                                             or eagle._is_coteacher(teacher.get("email"), cls)):
                return None, (jsonify(ok=False, error="Challenge class not found"), 403)
        return class_id, None

    def own_results(user):
        if not user:
            return {}
        return eagle._load_challenge_scores().get("students", {}).get(user["email"].lower(), {}).get("challenges", {})

    def catalog():
        try:
            _, error = scope(request.args)
            if error:
                return error
            with eagle._lb_lock:
                previous = own_results(eagle._require_user(request))
                rows = [practice.public_challenge(row, previous.get(practice.challenge_id(row))) for row in eagle._read_challenges()]
            return jsonify(ok=True, challenges=rows, levels=practice.level_rules(), medalBonuses=practice.MEDAL_BONUSES)
        except (OSError, ValueError):
            return jsonify(ok=False, error="Challenge progress is temporarily unavailable. Please retry."), 503

    def random_challenge():
        try:
            data = payload()
            _, error = scope(data)
            if error:
                return error
            target = data.get("difficulty", 1)
            if type(target) is not int or target not in practice.LEVEL_NAMES:
                return jsonify(ok=False, error="Choose a difficulty from 1 to 5"), 400
            rows = [row for row in eagle._read_challenges() if row["difficulty"] == target]
            if not rows:
                return jsonify(ok=False, error="No challenges available at this difficulty"), 404
            row = eagle.random.choice(rows)
            with eagle._lb_lock:
                previous = own_results(eagle._require_user(request)).get(practice.challenge_id(row))
            return jsonify(ok=True, **practice.public_challenge(row, previous))
        except (OSError, ValueError):
            return jsonify(ok=False, error="Challenges are temporarily unavailable. Please retry."), 503

    def leaderboard():
        class_id, error = scope(request.args)
        if error:
            return error
        try:
            with eagle._lb_lock:
                rows = eagle._build_challenge_leaderboard(class_id)
            return jsonify(ok=True, leaderboard=rows, top=rows, medalBonuses=practice.MEDAL_BONUSES)
        except (OSError, ValueError):
            return jsonify(ok=False, error="Leaderboard temporarily unavailable. Please retry."), 503

    def submit():
        user = eagle._require_user(request)
        if not user:
            return jsonify(ok=False, error="Student login required"), 401
        try:
            data = payload()
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        class_id, error = scope(data)
        if error:
            return error
        allowed, reason = eagle._effective_ai_enabled(request, data)
        if not allowed:
            return jsonify(ok=False, error=reason), 403
        challenge_id = data.get("challengeId")
        if not isinstance(challenge_id, str):
            return jsonify(ok=False, error="Challenge ID required"), 400
        row = eagle._find_challenge_by_id(challenge_id)
        if not row:
            return jsonify(ok=False, error="Challenge not found"), 404
        code = data.get("code")
        file_name = data.get("fileName")
        if not isinstance(code, str) or not isinstance(file_name, str) or not file_name.lower().endswith(".py") or data.get("language", "python") != "python":
            return jsonify(ok=False, error="Submit the Python (.py) file currently open in the editor"), 400
        if len(code) > practice.MAX_CODE_CHARS:
            return jsonify(ok=False, error=f"Keep the challenge solution under {practice.MAX_CODE_CHARS:,} characters; nothing was truncated."), 413
        expected = data.get("expectedRevision", 0)
        if type(expected) is not int or expected < 0:
            return jsonify(ok=False, error="Invalid progress revision"), 400
        email = user["email"].lower()
        with gate:
            if email in in_flight or len(in_flight) >= 128:
                return jsonify(ok=False, error="A challenge submission is already being graded. Please wait."), 429
            in_flight.add(email)
        try:
            with eagle._lb_lock:
                old = practice.project_result(own_results(user).get(challenge_id))
            revision = old["revision"] if old else 0
            if expected != revision or (old and data.get("retry") is not True):
                return jsonify(ok=False, error="This challenge already has a score. Choose Try again to replace it.", previous=old), 409
            executable, rejection = practice.inspect_source(code)
            if rejection:
                grade = practice.zero_grade(rejection)
            else:
                cfg = eagle._load_config()
                result = eagle.call_ollama_generate(cfg.get("ai_ollama_url", ""), cfg.get("ai_model", "gemma3:4b"),
                    practice.grading_prompt(row, code), timeout=eagle._configured_ai_timeout(cfg), feature="grading",
                    request_kind="challenge-grading", thinking=False, use_cache=False, num_predict=1200,
                    response_schema=practice.response_schema(row), temperature=0, num_ctx=16384,
                    max_input_tokens=14000, max_request_bytes=128000)
                if not result.get("ok"):
                    return jsonify(ok=False, error=result.get("error", "Grading unavailable. Your previous score is unchanged.")), int(result.get("status") or 502)
                try:
                    grade = practice.parse_grade(result.get("text", ""), row, code, executable)
                except ValueError as exc:
                    return jsonify(ok=False, error=str(exc)), 422
            # Reauthorize after waiting, before publishing any result. Never hold a
            # store lock across an AI call, and reject another tab's newer score.
            fresh_user = eagle._require_user(request)
            _, error = scope(data)
            ai_allowed, reason = eagle._effective_ai_enabled(request, data)
            if not fresh_user or fresh_user["email"].lower() != email or error or not ai_allowed:
                return jsonify(ok=False, error="Challenge access changed during grading. No score was saved."), 403
            if eagle._find_challenge_by_id(challenge_id) != row:
                return jsonify(ok=False, error="This challenge changed during grading. Reload it and try again."), 409
            with eagle._lb_lock:
                tracker = eagle._load_challenge_scores()
                student = tracker.setdefault("students", {}).setdefault(email, {"challenges": {}})
                challenges = student.setdefault("challenges", {})
                current = practice.project_result(challenges.get(challenge_id))
                if (current["revision"] if current else 0) != expected:
                    return jsonify(ok=False, error="A newer score was saved. Reload your challenge.", previous=current), 409
                student["name"] = fresh_user.get("name") or "Student"
                saved = {**grade, "challengeId": challenge_id, "difficulty": row["difficulty"],
                         "points": row["difficulty"] * 10, "submittedAt": eagle._current_timestamp(), "revision": expected + 1}
                challenges[challenge_id] = saved
                eagle._save_challenge_scores(tracker)
                rows = eagle._build_challenge_leaderboard(class_id)
            return jsonify(ok=True, **practice.project_result(saved), previous=old, leaderboard=rows)
        except (OSError, ValueError):
            return jsonify(ok=False, error="Progress could not be saved. Please reload and retry."), 503
        finally:
            with gate:
                in_flight.discard(email)

    app.add_url_rule("/api/challenge/catalog", "challenge_catalog", catalog)
    app.add_url_rule("/api/challenge/random", "challenge_random", random_challenge, methods=["POST"])
    app.add_url_rule("/api/challenge/leaderboard", "challenge_leaderboard", leaderboard)
    # Legacy score requests must use the same authoritative grade-and-save flow.
    app.add_url_rule("/api/challenge/score", "challenge_score", submit, methods=["POST"])
    app.add_url_rule("/api/challenge/submit", "challenge_submit", submit, methods=["POST"])
