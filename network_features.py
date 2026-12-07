"""Flask routes for the optional EagleIDE network simulator.

This module has no dependency on IDE runners, sockets, or wiki persistence.  The
host application supplies only its existing authentication/class callbacks.
"""

from __future__ import annotations

import copy
import io

from flask import jsonify, request, send_file
from werkzeug.exceptions import RequestEntityTooLarge

from network_store import (MAX_WIFI_SITE_BYTES, WIFI_LIMITS, WIFI_SCHEMA_VERSION, validate_wifi_site, NetworkDataError, NetworkStore, WifiAccessError,
                           WifiRevisionError, WifiStorageError)
import wifi_starter_labs as starter
from wifi_cabling import CABLING_CATALOG
from wifi_scenarios import SCENARIOS, scenario_briefing, scenario_summary
from wifi_site_pdf import MAX_EXPORT_BYTES, render_plan_pdf
from wifi_site_network import SERVER_SERVICES
from wifi_lab_features import register as register_guided_labs


def register(
    app,
    *,
    base_dir,
    require_admin,
    require_teacher,
    require_user,
    find_user,
    get_user_class_ids,
    find_class,
    config_provider,
    require_wiki_manager=lambda req: None,
    get_teacher_classes=lambda email: [],
):
    store = NetworkStore(base_dir)

    def actor():
        if require_admin(request):
            return {"role": "admin", "email": "__admin__", "record": None}
        manager = require_wiki_manager(request)
        if manager:
            return {"role": "wiki_manager", "email": manager["email"], "record": manager}
        teacher = require_teacher(request)
        if teacher:
            return {"role": "teacher", "email": str(teacher.get("email") or "").strip().lower(), "record": teacher}
        user = require_user(request)
        if user:
            fresh = find_user(str(user.get("email") or "")) or user
            return {"role": "student", "email": str(fresh.get("email") or "").strip().lower(), "record": fresh}
        return {"role": "guest", "email": "", "record": None}

    def global_modes():
        config = config_provider() or {}
        legacy = bool(config.get("network_sim_enabled", False))
        explicit = {mode: config.get(f"{mode}_sim_enabled") for mode in ("infra",)}
        return {mode: value if type(value) is bool else legacy for mode, value in explicit.items()}

    def json_object():
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else None

    def current_classes(current):
        return [str(key) for key in get_user_class_ids(current.get("record")) if find_class(str(key))] if current["role"] == "student" else []

    def guest_workspace(current):
        return current["role"] == "guest" or (current["role"] == "student" and not current_classes(current))

    def allowed_modes(current):
        # Public learning tools are independent of assessed classroom lab grants.
        return {"infra": True}

    def may_open(current, mode=None):
        return True

    def may_open_labs(current, mode=None):
        if current["role"] == "admin":
            return True
        if guest_workspace(current) or not global_modes()["infra"]:
            return False
        return current["role"] != "student" or store.student_modes(current_classes(current))["infra"]

    def recheck_wifi_access(original, scenario_id=None):
        current = actor()
        return (current["role"] == original["role"] and current["email"] == original["email"] and not guest_workspace(current) and may_open(current, "infra")
                and (scenario_id is None or scenario_id in available_scenarios(current)))

    def access_denied(current):
        message = "Infra Sim is disabled for your class" if current["role"] == "student" and any(global_modes().values()) else "Infra Sim is disabled"
        return jsonify(ok=False, error=message, enabled=False), 403

    @app.get("/api/network/access")
    def network_access():
        current = actor()
        if not may_open(current):
            response, status = access_denied(current)
            response.status_code = status
        else:
            response = jsonify(ok=True, data={"role": current["role"]})
        response.cache_control.private = True
        response.cache_control.no_store = True
        return response

    def available_scenarios(current):
        return SCENARIOS

    def teacher_class(class_id):
        teacher = require_teacher(request)
        if not teacher:
            return None, (jsonify(ok=False, error="Teacher token required"), 401)
        classroom = find_class(str(class_id))
        if not classroom:
            return None, (jsonify(ok=False, error="Class not found"), 404)
        email = str(teacher.get("email") or "").strip().lower()
        if str(classroom.get("teacher_email") or "").strip().lower() != email:
            return None, (jsonify(ok=False, error="You do not own this class"), 403)
        return (teacher, classroom), None


    guided_labs = register_guided_labs(app, store, actor=actor, may_open=may_open_labs, teacher_class=teacher_class,
                                        get_user_class_ids=get_user_class_ids, find_class=find_class)

    @app.get("/api/network/bootstrap")
    def network_bootstrap():
        current = actor()
        modes = allowed_modes(current)
        if not any(modes.values()):
            return access_denied(current)
        class_ids = current_classes(current)
        selected = str(request.args.get("class_id") or "").strip()
        if selected and current["role"] == "student" and selected not in class_ids:
            return jsonify(ok=False, error="Class not found"), 404
        if selected and current["role"] == "teacher":
            _, failure = teacher_class(selected)
            if failure:
                return failure
        if not selected and class_ids:
            selected = class_ids[0]
        if selected and current["role"] == "student":
            class_ids = [selected]
        can_save = not guest_workspace(current)
        saved_sites, wifi_storage_available = [], True
        starter_progress = None
        if can_save:
            try:
                saved_sites = store.list_wifi_sites(current["email"])
            except WifiStorageError:
                wifi_storage_available = False
            try:
                starter_progress = store.wifi_starter_progress(current["email"])
            except WifiStorageError:
                pass
        assigned_infra_labs, lab_classes, labs_available = [], [], True
        if current["role"] in ("teacher", "admin") and modes["infra"]:
            owned = []
            if current["role"] == "teacher":
                owned = [classroom for classroom in get_teacher_classes(current["email"])
                         if str(classroom.get("teacher_email", "")).strip().lower() == current["email"]]
            teacher_labs = guided_labs.teacher_catalog(owned)
            assigned_infra_labs, lab_classes = teacher_labs["labs"], teacher_labs["classes"]
        if current["role"] == "student" and can_save and may_open_labs(current):
            try:
                assigned_infra_labs = guided_labs.student_catalog(current["email"], [
                    {**(find_class(key) or {}), "id": key} for key in class_ids if find_class(key)
                ])
            except WifiStorageError:
                labs_available = False
        allowed_scenarios = available_scenarios(current) if modes["infra"] else ()
        response = jsonify(
            ok=True,
            data={
                "enabled": True,
                "class_id": selected,
                "guest_workspace": guest_workspace(current),
                "labs_enabled": may_open_labs(current) and (current["role"] != "student" or not selected or store.class_access(selected, "infra")),
                "modes": modes,
                "admin_preview": current["role"] == "admin" and not all(global_modes().values()),
                "role": current["role"],
                "can_save": can_save,
                "saved_sites": saved_sites,
                "starter_labs": starter.catalog() if modes["infra"] else [],
                "starter_progress": starter_progress,
                "infra_labs": assigned_infra_labs,
                "infra_lab_classes": lab_classes,
                "infra_labs_available": labs_available,
                "wifi_storage_available": wifi_storage_available,
                "scenarios": [scenario_summary(item) for scenario_id, item in SCENARIOS.items()
                              if scenario_id in allowed_scenarios],
                "wifi_limits": WIFI_LIMITS if modes["infra"] else None,
                "wifi_cabling": {**CABLING_CATALOG, "server_services": SERVER_SERVICES} if modes["infra"] else None,

            },
        )
        response.cache_control.private = True
        response.cache_control.no_store = True
        return response


    def wifi_account():
        current = actor()
        if guest_workspace(current):
            return None, (jsonify(ok=False, error="Sign in to save or open Wi-Fi sites"), 401)
        if not may_open(current, "infra"):
            return None, (jsonify(ok=False, error="Infra Sim is disabled"), 403)
        return current, None

    @app.post("/api/network/wifi-starter/check")
    def wifi_guest_starter_check():
        current = actor()
        if not guest_workspace(current):
            return access_denied(current)
        request.max_content_length = MAX_WIFI_SITE_BYTES
        try:
            payload = json_object()
            if not payload:
                raise NetworkDataError("A Starter Labs plan is required")
            site = validate_wifi_site(payload.get("site"), existing={})
            progress = starter.guest_grade(site, payload.get("progress"), payload.get("evidence", []))
        except RequestEntityTooLarge:
            return jsonify(ok=False, error="Starter Labs request is too large"), 413
        except (ValueError, RecursionError):
            return jsonify(ok=False, error="The Starter Labs plan or progress is invalid"), 400
        response = jsonify(ok=True, data={"progress": progress})
        response.cache_control.no_store = True
        return response

    @app.route("/api/network/wifi-starter", methods=["POST", "PUT"])
    def wifi_starter():
        current = actor()
        if guest_workspace(current) and request.method == "POST":
            if not may_open(current, "infra"):
                return access_denied(current)
            site = validate_wifi_site(starter.blank_site(WIFI_SCHEMA_VERSION))
            return jsonify(ok=True, data={"site": site, "lessons": starter.LESSONS,
                                         "progress": {**starter.initial_progress(), "can_restart": True}, "guest": True})
        current, error = wifi_account()
        if error:
            return error
        authorized = lambda: recheck_wifi_access(current)
        try:
            if request.method == "POST":
                if request.is_json:
                    request.max_content_length = 4096
                    payload = json_object()
                    if not payload or "reset" not in payload:
                        raise NetworkDataError("Choose a Starter Labs reset action")
                    site = store.reset_wifi_starter(current["email"], payload.get("reset"), payload.get("revision"),
                                                   payload.get("lesson"), authorized=authorized)
                else:
                    site = store.start_wifi_starter(current["email"], authorized=authorized)
                data = dict(site={key: value for key, value in site.items() if not key.startswith("starter_")},
                            lessons=starter.LESSONS, progress=starter.summary(site, refresh=True))
            else:
                request.max_content_length = MAX_WIFI_SITE_BYTES
                payload = json_object()
                if payload is None:
                    raise NetworkDataError("A JSON object is required")
                site = store.save_wifi_starter(current["email"], payload.get("site"), payload.get("revision"),
                                              payload.get("evidence", []), authorized=authorized)
                data = dict(revision=site["revision"], progress=starter.summary(site))
        except RequestEntityTooLarge:
            return jsonify(ok=False, error="Starter Labs request is too large"), 413
        except RecursionError:
            return jsonify(ok=False, error="Starter Labs data is nested too deeply"), 400
        except WifiRevisionError as exc:
            return jsonify(ok=False, error=str(exc)), 409
        except WifiAccessError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except WifiStorageError as exc:
            return jsonify(ok=False, error=str(exc)), 503
        except OSError:
            return jsonify(ok=False, error="Starter Labs could not be saved. Try again."), 503
        except NetworkDataError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        response = jsonify(ok=True, data=data)
        response.cache_control.private = True
        response.cache_control.no_store = True
        return response

    @app.get("/api/network/wifi-sites")
    def wifi_sites_list():
        current, error = wifi_account()
        if error:
            return error
        try:
            return jsonify(ok=True, data=store.list_wifi_sites(current["email"]))
        except WifiStorageError:
            return jsonify(ok=False, error="Saved sites are unavailable. Try again later."), 503

    @app.post("/api/network/wifi-project/validate")
    def wifi_project_validate():
        current = actor()
        if not may_open(current, "infra"):
            return access_denied(current)
        request.max_content_length = MAX_WIFI_SITE_BYTES
        try:
            payload = json_object()
            if not payload or payload.get("format") != "eagleide-infra-project":
                raise NetworkDataError("Choose an EagleIDE Infra Sim project file")
            project = store.open_wifi_project(current["email"], payload.get("project"))
            return jsonify(ok=True, data=project)
        except RequestEntityTooLarge:
            return jsonify(ok=False, error="Project files must be 2 MB or smaller"), 413
        except RecursionError:
            return jsonify(ok=False, error="Project data is nested too deeply"), 400
        except WifiStorageError:
            return jsonify(ok=False, error="Saved sites are unavailable. Try again later."), 503
        except NetworkDataError as exc:
            return jsonify(ok=False, error=str(exc)), 400

    @app.route("/api/network/wifi-scenarios/<scenario_id>", methods=["GET", "POST"])
    def network_wifi_scenario(scenario_id):
        current = actor()
        if not may_open(current, "infra") or scenario_id not in available_scenarios(current):
            return jsonify(ok=False, error="This scenario is not available"), 404
        scenario = SCENARIOS[scenario_id]
        if request.method == "POST" and not guest_workspace(current):
            try:
                site = store.start_wifi_scenario(
                    current["email"], scenario, authorized=lambda: recheck_wifi_access(current, scenario_id))
            except WifiAccessError as exc:
                return jsonify(ok=False, error=str(exc)), 403
            except (WifiStorageError, OSError):
                return jsonify(ok=False, error="Saved sites are unavailable. Try again later."), 503
            except NetworkDataError as exc:
                return jsonify(ok=False, error=str(exc)), 400
            return jsonify(ok=True, data={"site": site, "briefing": scenario_briefing(scenario)}), 201
        return jsonify(ok=True, data={"site": {**scenario["site"], "scenario_id": scenario_id},
                                     "briefing": scenario_briefing(scenario)})

    @app.post("/api/network/wifi-export.pdf")
    def network_wifi_export():
        current = actor()
        if not may_open(current, "infra"):
            return jsonify(ok=False, error="Infra Sim is disabled"), 403
        request.max_content_length = MAX_EXPORT_BYTES
        try:
            data = json_object()
            if data is None:
                raise ValueError("A floor plan is required")
            author = (current["record"] or {}).get("name") or ("Administrator" if current["role"] == "admin" else "Guest")
            pdf, filename = render_plan_pdf(data, author)
        except RequestEntityTooLarge:
            return jsonify(ok=False, error="The floor plan is too large to export"), 413
        except RecursionError:
            return jsonify(ok=False, error="Floor plan annotations are nested too deeply"), 400
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        response = send_file(io.BytesIO(pdf), mimetype="application/pdf", as_attachment=True, download_name=filename, max_age=0)
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.route("/api/network/wifi-sites/<site_id>", methods=["GET", "PUT", "DELETE"])
    def wifi_site(site_id):
        current, error = wifi_account()
        if error:
            return error
        email = current["email"]
        try:
            if request.method == "PUT":
                request.max_content_length = MAX_WIFI_SITE_BYTES
                payload = json_object()
                if payload is None:
                    raise NetworkDataError("A JSON object is required")
                site = store.save_wifi_site(email, site_id, payload.get("site"), payload.get("revision"),
                                            available_scenarios=available_scenarios(current),
                                            authorized=lambda: recheck_wifi_access(current))
                data = {key: site[key] for key in ("id", "revision", "updated_at")} if request.args.get("summary") == "1" else site
                return jsonify(ok=True, data=data)
            if request.method == "DELETE":
                if store.delete_wifi_site(email, site_id, authorized=lambda: recheck_wifi_access(current)):
                    return jsonify(ok=True)
            else:
                site = store.get_wifi_site(email, site_id)
                if site:
                    scenario = SCENARIOS.get(site.get("scenario_id"))
                    if scenario:
                        site = {**site, "scenario_briefing": scenario_briefing(scenario)}
                    return jsonify(ok=True, data=site)
        except RequestEntityTooLarge:
            return jsonify(ok=False, error="Wi-Fi site requests must be 2 MB or smaller"), 413
        except RecursionError:
            return jsonify(ok=False, error="Wi-Fi site data is nested too deeply"), 400
        except WifiRevisionError as exc:
            return jsonify(ok=False, error=str(exc)), 409
        except WifiAccessError as exc:
            return jsonify(ok=False, error=str(exc)), 403
        except (WifiStorageError, OSError):
            return jsonify(ok=False, error="Saved sites are unavailable. Try again later."), 503
        except NetworkDataError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        return jsonify(ok=False, error="Saved Wi-Fi site not found"), 404


    @app.get("/api/network/teacher/classes/<class_id>")
    def network_teacher_class_get(class_id):
        owned, error = teacher_class(class_id)
        if error:
            return error
        teacher, classroom = owned
        include_progress = request.args.get("include_progress", "1") != "0"
        roster = []
        if include_progress:
            for raw_email in classroom.get("students", []):
                email = str(raw_email or "").strip().lower()
                if email:
                    user = find_user(email) or {}
                    roster.append({"email": email, "name": user.get("name") or email})
            roster.sort(key=lambda item: (str(item["name"]).lower(), item["email"]))
        starter_roster = []
        for student in roster:
            try:
                progress = store.wifi_starter_progress(student["email"])
            except WifiStorageError:
                progress = None
            starter_roster.append({**student, "progress": progress})
        try:
            infra_labs = guided_labs.class_report(class_id, roster)
        except WifiStorageError:
            infra_labs = None
        access, visibility = store.class_settings(class_id, SCENARIOS, modes=True)
        scenarios = [{**scenario_summary(item), "visible": visibility[scenario_id]} for scenario_id, item in SCENARIOS.items()]
        response = jsonify(ok=True, data={"class_id": class_id, "class_name": classroom.get("name"),
                                          "enabled": any(access.values()), "access": access, "global_access": global_modes(),
                                          "globally_enabled": any(global_modes().values()), "progress_loaded": include_progress, "scenarios": scenarios,
                                          "starter_labs": starter.catalog(), "starter_roster": starter_roster, "infra_labs": infra_labs})
        response.cache_control.private = True
        response.cache_control.no_store = True
        return response

    @app.put("/api/network/teacher/classes/<class_id>/settings")
    def network_teacher_class_settings_put(class_id):
        _, error = teacher_class(class_id)
        if error:
            return error
        data = json_object()
        if data is None:
            return jsonify(ok=False, error="A JSON object is required"), 400
        enabled = data.get("enabled")
        visibility = data.get("scenario_visibility", {})
        access = data.get("access", {})
        if (("enabled" in data and type(enabled) is not bool)
                or not isinstance(access, dict)
                or any(key != "infra" or type(value) is not bool for key, value in access.items())
                or not isinstance(visibility, dict)
                or any(key not in SCENARIOS or type(value) is not bool for key, value in visibility.items())
                or (enabled is None and not visibility and not access)):
            return jsonify(ok=False, error="Invalid class access or scenario settings"), 400
        access, visibility = store.update_class_settings(class_id, SCENARIOS, enabled, visibility, access=access)
        return jsonify(ok=True, data={"enabled": any(access.values()), "access": access, "global_access": global_modes(),
                                     "globally_enabled": any(global_modes().values()), "scenario_visibility": visibility})

    @app.put("/api/network/teacher/classes/<class_id>/scenarios/<scenario_id>")
    def network_teacher_scenario_visibility(class_id, scenario_id):
        owned, error = teacher_class(class_id)
        if error:
            return error
        if scenario_id not in SCENARIOS:
            return jsonify(ok=False, error="Scenario not found"), 404
        data = json_object()
        if data is None or type(data.get("visible")) is not bool:
            return jsonify(ok=False, error="Choose whether to show this scenario"), 400
        store.set_scenario_visibility(class_id, scenario_id, data["visible"])
        return jsonify(ok=True, data={"id": scenario_id, "visible": data["visible"]})

    @app.put("/api/network/teacher/classes/<class_id>/access")
    def network_teacher_class_access_put(class_id):
        owned, error = teacher_class(class_id)
        if error:
            return error
        data = json_object()
        if data is None or type(data.get("enabled")) is not bool:
            return jsonify(ok=False, error="Choose whether to enable Infra Sim"), 400
        enabled = store.set_class_access(class_id, data["enabled"])
        return jsonify(ok=True, data={"class_id": class_id, "enabled": enabled})


    def lab_access():
        current = actor()
        return {"available": True, "role": current["role"], "class_ids": current_classes(current),
                "guest_workspace": guest_workspace(current)}

    app.extensions["infra_lab_access"] = lab_access
    # Exposed for focused tests and operational diagnostics; not used by app.py.
    app.extensions["network_store"] = store
