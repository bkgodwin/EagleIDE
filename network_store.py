"""Validated persistence for Infra Sim projects and class access."""

from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import threading
import time
import uuid
from contextlib import ExitStack
from pathlib import Path

import wifi_starter_labs as starter
from wifi_cabling import CABLING_LIMITS, validate_cabling
from wifi_site_structure import validate_structure
from wifi_site_design import DESIGN_LIMITS, validate_design
from wifi_site_network import NETWORK_LIMITS, validate_network, validate_radios


SCHEMA_VERSION = 2
WIFI_SCHEMA_VERSION = 13
MAX_WIFI_SITE_BYTES = 2_000_000
WIFI_COORDINATE_LIMIT = 100_000_000_000  # Keep rounding within the browser's safe integer range.
WIFI_LIMITS = {**CABLING_LIMITS, **DESIGN_LIMITS, **NETWORK_LIMITS, "walls": 1200, "access_points": 128, "labels": 320, "openings": 500, "saved": 40,
               "coordinate": WIFI_COORDINATE_LIMIT, "project_bytes": MAX_WIFI_SITE_BYTES}
WIFI_MATERIALS = {"drywall", "concrete", "reinforced_concrete", "metal", "glass", "wood", "brick"}
_ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")


class NetworkDataError(ValueError):
    pass


class WifiRevisionError(NetworkDataError):
    pass


class WifiStorageError(RuntimeError):
    pass


class WifiAccessError(PermissionError):
    pass


def validate_wifi_site(raw, *, existing=None):
    """Normalize a single-floor plan in meters, including legacy bounded plans."""
    version = raw.get("schema_version") if isinstance(raw, dict) else None
    if type(version) is not int or not 1 <= version <= WIFI_SCHEMA_VERSION:
        raise NetworkDataError("Unsupported Wi-Fi site format")

    def number(value, minimum, maximum, field, *, precision=4):
        if type(value) not in (int, float) or not minimum <= value <= maximum:
            raise NetworkDataError(f"Invalid {field}")
        return round(value, precision)

    def label(value, limit, fallback=""):
        if not isinstance(value, str) or len(value) > limit:
            raise NetworkDataError(f"Text must be {limit} characters or fewer")
        try:
            value.encode("utf-8")
        except UnicodeEncodeError as exc:
            raise NetworkDataError("Text must contain valid Unicode characters") from exc
        return " ".join(value.split()) or fallback

    minimum = -WIFI_COORDINATE_LIMIT
    width = height = WIFI_COORDINATE_LIMIT
    if version == 1:
        minimum = 0
        width = number(raw.get("width"), 8, 120, "site width")
        height = number(raw.get("height"), 8, 120, "site height")
    units, band = raw.get("units"), raw.get("band")
    if units not in ("ft", "m") or band not in ("2.4", "5"):
        raise NetworkDataError("Invalid display units or Wi-Fi band")

    def point(value):
        if not isinstance(value, dict):
            raise NetworkDataError("Expected a point on the floor plan")
        return {"x": number(value.get("x"), minimum, width, "x coordinate"),
                "y": number(value.get("y"), minimum, height, "y coordinate")}

    floor_locked = raw.get("floor_locked", False)
    if type(floor_locked) is not bool:
        raise NetworkDataError("Invalid floor plan lock")
    plan = {"schema_version": WIFI_SCHEMA_VERSION, "title": label(raw.get("title"), 120, "Untitled Wi-Fi Site"),
            "units": units, "band": band, "floor_locked": floor_locked}
    if raw.get("scenario_id") is not None:
        if not isinstance(raw["scenario_id"], str):
            raise NetworkDataError("Invalid scenario identifier")
        plan["scenario_id"] = _safe_id(raw["scenario_id"])
    seen = set()
    walls = {}
    for kind in ("walls", "access_points", "labels"):
        items = raw.get(kind)
        if not isinstance(items, list) or len(items) > WIFI_LIMITS[kind]:
            raise NetworkDataError(f"A site supports up to {WIFI_LIMITS[kind]} {kind.replace('_', ' ')}")
        plan[kind] = []
        for item in items:
            if not isinstance(item, dict) or not isinstance(item.get("id"), str):
                raise NetworkDataError("Invalid floor plan object")
            item_id = _safe_id(item.get("id"))
            if item_id in seen:
                raise NetworkDataError("Floor plan object IDs must be unique")
            seen.add(item_id)
            if kind == "walls":
                material = item.get("material")
                if not isinstance(material, str) or material not in WIFI_MATERIALS:
                    raise NetworkDataError("Unknown wall material")
                a, b = point(item.get("a")), point(item.get("b"))
                if (a["x"] - b["x"]) ** 2 + (a["y"] - b["y"]) ** 2 < 0.0499 ** 2:
                    raise NetworkDataError("Wall segments must be at least 5 centimeters long")
                clean = {"a": a, "b": b, "material": material}
                walls[item_id] = clean
            elif kind == "access_points":
                mount = item.get("mount")
                if mount not in ("wall", "ceiling"):
                    raise NetworkDataError("Unknown access point mount")
                clean = {**point(item), "mount": mount, "name": label(item.get("name"), 60),
                         "angle": number(item.get("angle"), 0, 360, "access point direction") % 360,
                         "power_db": number(item.get("power_db", 0), -12, 6, "transmit power adjustment")}
                try:
                    clean["radios"] = validate_radios(item.get("radios"), len(plan[kind]))
                except ValueError as exc:
                    raise NetworkDataError(str(exc)) from exc
                if "wall_id" in item or "t" in item:
                    wall_id = item.get("wall_id")
                    wall = walls.get(wall_id) if isinstance(wall_id, str) else None
                    if mount != "wall" or wall is None:
                        raise NetworkDataError("Wall-mounted access points require a wall")
                    t = number(item.get("t"), 0, 1, "wall position", precision=10)
                    clean.update(wall_id=wall_id, t=t)
                    for axis in ("x", "y"):
                        clean[axis] = round(wall["a"][axis] + (wall["b"][axis] - wall["a"][axis]) * t, 4)
            else:
                clean = {**point(item), "text": label(item.get("text"), 160, "New note")}
            plan[kind].append({"id": item_id, **clean})
    try:
        plan.update(validate_design(raw, seen=seen, number=number, point=point, safe_id=_safe_id))
        plan.update(validate_structure(raw, plan, limits=WIFI_LIMITS, seen=seen, number=number,
                                       point=point, safe_id=_safe_id))
        plan.update(validate_cabling(raw, plan, number=number, label=label, point=point, safe_id=_safe_id, seen=seen,
                                     legacy=version < 12, existing=existing))
        plan.update(validate_network(raw, plan, label=label, safe_id=_safe_id))
    except ValueError as exc:
        raise NetworkDataError(str(exc)) from exc
    return plan


def _safe_id(value, fallback=None):
    value = str(value or "").strip()
    if _ID_RE.fullmatch(value):
        return value
    if fallback is not None:
        return fallback
    raise NetworkDataError("Invalid identifier")


class NetworkStore:
    def __init__(self, base_dir):
        self.base_dir = Path(base_dir).expanduser().resolve()
        # Retention cleanup still owns historical account files; no retired API reads them.
        self.users_dir = self.base_dir / "users"
        self.progress_dir = self.base_dir / "progress"
        self.users_dir.mkdir(parents=True, exist_ok=True)
        self.wifi_dir = self.base_dir / "wifi"
        self.catalog_path = self.base_dir / "catalog.json"
        self._lock = threading.RLock()
        self._wifi_locks = tuple(threading.Lock() for _ in range(32))
        if not self.catalog_path.exists():
            self._write_json(self.catalog_path, {"schema_version": SCHEMA_VERSION, "class_access": {}, "scenario_visibility": {}})

    @staticmethod
    def _write_json(path, data, *, compact=False):
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
        try:
            with temporary.open("w", encoding="utf-8", newline="\n") as handle:
                json.dump(data, handle, indent=None if compact else 2, ensure_ascii=False)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, path)
        finally:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass

    @staticmethod
    def _read_json(path, fallback):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            return data if isinstance(data, dict) else copy.deepcopy(fallback)
        except (OSError, ValueError):
            return copy.deepcopy(fallback)

    @staticmethod
    def _user_key(email):
        return hashlib.sha256(str(email or "").strip().lower().encode("utf-8")).hexdigest()


    def _user_path(self, email):
        """Historical account path for authorized retention cleanup only."""
        return self.users_dir / f"{self._user_key(email)}.json"

    def _wifi_path(self, email):
        return self.wifi_dir / f"{self._user_key(email)}.json"

    def _wifi_lock(self, path):
        return self._wifi_locks[int(path.stem[:2], 16) % len(self._wifi_locks)]

    def _read_wifi_sites(self, path):
        # A failed read must never be treated as permission to replace saved work.
        try:
            if path.is_symlink() or self.wifi_dir.is_symlink():
                raise WifiStorageError("Saved sites are unavailable")
            data = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}
        except (OSError, ValueError, RecursionError) as exc:
            raise WifiStorageError("Saved sites are unavailable") from exc
        sites = data.get("sites") if isinstance(data, dict) else None
        if not isinstance(sites, dict) or any(
            not isinstance(site, dict) or site.get("id") != key or not isinstance(site.get("title"), str)
            or type(site.get("revision")) is not int or type(site.get("updated_at")) not in (int, float)
            or not 0 <= site["updated_at"] < 1e12
            for key, site in sites.items()
        ):
            raise WifiStorageError("Saved sites are unavailable")
        return sites

    @staticmethod
    def _require_wifi_write(authorized):
        if authorized is not None and not authorized():
            raise WifiAccessError("Your access to this project changed. Sign in or export a project file to keep your edits.")

    def _wifi_starter_path(self, email):
        return self.wifi_dir / f"{self._user_key('starter-labs:' + str(email).strip().lower())}.json"

    def _wifi_account_paths(self, email):
        labs = self.wifi_dir / f"{self._user_key('guided-labs:' + str(email).strip().lower())}.json"
        return self._wifi_path(email), self._wifi_starter_path(email), labs

    @staticmethod
    def _new_wifi_starter(attempt=1, best=0):
        site = validate_wifi_site(starter.blank_site(WIFI_SCHEMA_VERSION))
        return {**site, "starter_checkpoint": site,
                "starter_progress": starter.initial_progress(),
                "starter_attempt": attempt, "starter_best": best,
                "starter_archive_id": f"site-{uuid.uuid4().hex}"}

    def start_wifi_starter(self, email, *, authorized=None):
        path = self._wifi_starter_path(email)
        with self._wifi_lock(path):
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            if starter.SITE_ID in sites:
                return sites[starter.SITE_ID]
            return self._write_wifi_site(path, sites, self._new_wifi_starter(), starter.SITE_ID, 1)

    def wifi_starter_progress(self, email):
        path = self._wifi_starter_path(email)
        with self._wifi_lock(path):
            site = self._read_wifi_sites(path).get(starter.SITE_ID)
        return starter.summary(site)

    def reset_wifi_starter(self, email, scope, revision, lesson, *, authorized=None):
        if scope not in ("course", "lesson") or type(revision) is not int or revision < 1:
            raise NetworkDataError("Choose a Starter Labs attempt to restart")
        if scope == "lesson" and (type(lesson) is not int or not 0 <= lesson < len(starter.LESSONS)):
            raise NetworkDataError("Choose the current Starter Lab to restart")
        path = self._wifi_starter_path(email)
        archive_path = self._wifi_path(email)
        locks = {self._wifi_lock(path)}
        if scope == "course":
            locks.add(self._wifi_lock(archive_path))
        with ExitStack() as stack:
            for lock in sorted(locks, key=id):
                stack.enter_context(lock)
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            previous = sites.get(starter.SITE_ID)
            marker = {"scope": scope, "revision": revision, "lesson": lesson}
            if previous and previous.get("starter_reset") == marker:
                return previous
            if not previous or previous["revision"] != revision:
                raise WifiRevisionError("Starter Labs changed in another tab. Reopen it to continue.")
            progress = previous["starter_progress"]
            if scope == "lesson":
                checkpoint = previous.get("starter_checkpoint")
                if checkpoint is None or progress["completed"] != lesson:
                    raise WifiRevisionError("The current lesson changed. Continue from the saved checkpoint.")
                site = {**checkpoint, **{k: v for k, v in previous.items() if k.startswith("starter_")}}
                site["starter_progress"] = starter.checkpoint_progress(checkpoint, lesson)
                site["starter_evidence"] = []
            else:
                attempts = self._read_wifi_sites(archive_path)
                legacy_key = self._user_key(f"{email}:{previous['updated_at']}")
                archive_id = previous.get("starter_archive_id", f"site-{legacy_key[:32]}")
                if archive_id not in attempts:
                    if len(attempts) >= WIFI_LIMITS["saved"]:
                        raise NetworkDataError("Saved Sites is full. Free a slot to keep this attempt and start a new one.")
                    archive = {key: value for key, value in previous.items() if not key.startswith("starter_")}
                    attempt = previous.get("starter_attempt", 1)
                    archive["title"] = f"{previous['title'][:82]} — Starter Labs attempt {attempt}"
                    self._write_wifi_site(archive_path, attempts, archive, archive_id, 1)
                site = self._new_wifi_starter(previous.get("starter_attempt", 1) + 1,
                                              max(previous.get("starter_best", 0), progress["completed"]))
            site["starter_reset"] = marker
            return self._write_wifi_site(path, sites, site, starter.SITE_ID, revision + 1)

    def save_wifi_starter(self, email, raw, revision, evidence, *, authorized=None):
        if type(revision) is not int or revision < 1:
            raise NetworkDataError("A valid Starter Labs revision is required")
        valid_events = {item["event"] for lesson in starter.LESSONS for item in lesson["tasks"] if item["event"]}
        if not isinstance(evidence, list) or len(evidence) > len(valid_events) or any(
            not isinstance(event, str) or event not in valid_events for event in evidence
        ):
            raise NetworkDataError("Invalid Starter Labs activity")
        evidence = sorted(set(evidence))
        path = self._wifi_starter_path(email)
        with self._wifi_lock(path):
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            previous = sites.get(starter.SITE_ID)
            if not previous:
                raise WifiRevisionError("Open Starter Labs before saving")
            site = validate_wifi_site(raw, existing=previous)
            site.pop("scenario_id", None)
            if revision != previous["revision"]:
                same = all(previous.get(key) == value for key, value in site.items())
                if (revision + 1 == previous["revision"] and same and not previous.get("starter_reset")
                        and previous.get("starter_evidence", []) == evidence):
                    return previous
                raise WifiRevisionError("Starter Labs changed in another tab. Reopen it to continue.")
            progress = starter.grade(site, previous["starter_progress"], evidence)
            checkpoint = previous.get("starter_checkpoint")
            if progress["completed"] != previous["starter_progress"]["completed"]:
                checkpoint = site.copy() if progress["completed"] < len(starter.LESSONS) else None
            site.update(starter_progress=progress, starter_evidence=evidence,
                        starter_checkpoint=checkpoint, starter_attempt=previous.get("starter_attempt", 1),
                        starter_best=max(previous.get("starter_best", 0), progress["completed"]))
            if previous.get("starter_archive_id"):
                site["starter_archive_id"] = previous["starter_archive_id"]
            return self._write_wifi_site(path, sites, site, starter.SITE_ID, revision + 1)

    def list_wifi_sites(self, email):
        path = self._wifi_path(email)
        with self._wifi_lock(path):
            sites = self._read_wifi_sites(path)
        return [{key: site[key] for key in ("id", "title", "updated_at")}
                for site in sorted(sites.values(), key=lambda site: site["updated_at"], reverse=True)]

    def get_wifi_site(self, email, site_id):
        path = self._wifi_path(email)
        with self._wifi_lock(path):
            site = self._read_wifi_sites(path).get(_safe_id(site_id))
        if site and site.get("schema_version") != WIFI_SCHEMA_VERSION:
            return {**validate_wifi_site(site), **{key: site[key] for key in ("id", "revision", "updated_at")}}
        return site

    def _write_wifi_site(self, path, sites, site, site_id, revision):
        if site_id not in sites and len(sites) >= WIFI_LIMITS["saved"]:
            raise NetworkDataError(f"You may save at most {WIFI_LIMITS['saved']} Wi-Fi sites")
        site.update(id=site_id, revision=revision, updated_at=time.time())
        sites[site_id] = site
        self._write_json(path, {"sites": sites}, compact=True)
        return site

    def start_wifi_scenario(self, email, scenario, *, authorized=None):
        """Create a private attempt from the already validated built-in plan."""
        path = self._wifi_path(email)
        with self._wifi_lock(path):
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            titles = {site["title"] for site in sites.values()}
            name = scenario["title"][:100]
            attempt = next(i for i in range(1, WIFI_LIMITS["saved"] + 2)
                           if f"{name} — Attempt {i}" not in titles)
            starter = {**scenario["site"], "scenario_id": scenario["id"], "title": f"{name} — Attempt {attempt}"}
            return self._write_wifi_site(path, sites, starter, f"site-{uuid.uuid4().hex}", 1)

    @staticmethod
    def _needs_wifi_compatibility(raw):
        if not isinstance(raw, dict):
            return False
        return any(
            isinstance(item, dict) and (item.get("legacy_length") or
                (item.get("kind") in ("router", "core_switch", "distribution_switch") and not item.get("rack_id")))
            for group in ("equipment", "cables")
            for item in (raw.get(group) if isinstance(raw.get(group), list) else [])
        )

    @staticmethod
    def _wifi_compatibility(sites):
        compatibility = {"equipment": [], "cables": []}
        for saved in sites.values():
            saved = validate_wifi_site(saved) if saved.get("schema_version", 1) < 12 else saved
            for group in compatibility:
                compatibility[group].extend(saved.get(group, []))
        return compatibility

    def open_wifi_project(self, email, raw):
        compatibility = {}
        if email and self._needs_wifi_compatibility(raw):
            path = self._wifi_path(email)
            with self._wifi_lock(path):
                compatibility = self._wifi_compatibility(self._read_wifi_sites(path))
        site = validate_wifi_site(raw, existing=compatibility)
        site.pop("scenario_id", None)
        return site

    def save_wifi_site(self, email, site_id, raw, revision, *, available_scenarios=(), authorized=None):
        site_id = _safe_id(site_id)
        if type(revision) is not int or revision < 0:
            raise NetworkDataError("A valid project revision is required")
        path = self._wifi_path(email)
        with self._wifi_lock(path):
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            existing = sites.get(site_id)
            compatibility = existing
            if existing and existing.get("schema_version", 1) < 12:
                compatibility = validate_wifi_site(existing)
            elif existing is None and self._needs_wifi_compatibility(raw):
                # Save a Copy can carry forward equipment from older projects owned by this account.
                compatibility = self._wifi_compatibility(sites)
            site = validate_wifi_site(raw, existing=compatibility or {})
            scenario_id = site.pop("scenario_id", None)
            if existing:
                scenario_id = existing.get("scenario_id")
            elif scenario_id and scenario_id not in available_scenarios and not any(
                saved.get("scenario_id") == scenario_id for saved in sites.values()
            ):
                scenario_id = None
            if scenario_id:
                site["scenario_id"] = scenario_id
            current_revision = existing["revision"] if existing else 0
            if existing and raw["schema_version"] < 3 and any(existing.get(kind) for kind in ("equipment", "pass_throughs", "cables")):
                raise WifiRevisionError("This project now has cabling. Reload the editor before editing it.")
            if existing and raw["schema_version"] < 4 and (existing.get("openings") or existing.get("background")):
                raise WifiRevisionError("This project has a background or openings. Reload the editor before editing it.")
            if existing and raw["schema_version"] < 5 and (any(existing.get(kind) for kind in ("decor", "surfaces", "background_color"))
                    or any(wall["material"] == "reinforced_concrete" for wall in existing["walls"])):
                raise WifiRevisionError("This project has new design layers. Reload the editor before editing it.")
            same_save = existing and all(existing.get(key) == value for key, value in site.items())
            if existing and raw["schema_version"] < existing.get("schema_version", 1) and not same_save:
                raise WifiRevisionError("This project uses the updated Infra Sim editor. Reload before editing it.")
            if revision != current_revision:
                # A retry after a lost response may safely acknowledge the same save.
                if current_revision == revision + 1 and same_save:
                    return existing
                raise WifiRevisionError("This project changed in another tab or was deleted. Save a copy to keep your edits.")
            return self._write_wifi_site(path, sites, site, site_id, revision + 1)

    def delete_wifi_site(self, email, site_id, *, authorized=None):
        path = self._wifi_path(email)
        with self._wifi_lock(path):
            self._require_wifi_write(authorized)
            sites = self._read_wifi_sites(path)
            if sites.pop(_safe_id(site_id), None) is None:
                return False
            self._write_json(path, {"sites": sites}, compact=True)
            return True

    def delete_account_wifi(self, email):
        for path in self._wifi_account_paths(email):
            with self._wifi_lock(path):
                if self.wifi_dir.is_symlink() or path.is_symlink() or path.resolve().parent != self.wifi_dir:
                    raise OSError("Infra Sim project storage failed containment")
                path.unlink(missing_ok=True)

    def _catalog(self):
        return self._read_json(self.catalog_path, {"schema_version": SCHEMA_VERSION, "class_access": {}, "scenario_visibility": {}})


    @staticmethod
    def _class_modes(data, class_id):
        key = str(class_id)
        fallback = bool(data.get("class_access", {}).get(key, False))
        override = data.get("class_modes", {}).get(key, {})
        return {mode: override.get(mode, fallback) for mode in ("infra",)}

    def class_access(self, class_id, mode=None):
        with self._lock:
            modes = self._class_modes(self._catalog(), class_id)
            return modes[mode] if mode else any(modes.values())

    def student_modes(self, class_ids):
        with self._lock:
            data = self._catalog()
            modes = [self._class_modes(data, class_id) for class_id in class_ids]
            return {key: any(item[key] for item in modes) for key in ("infra",)}

    def set_class_access(self, class_id, enabled):
        with self._lock:
            data = self._catalog()
            key = str(class_id)
            data.setdefault("class_access", {})[key] = bool(enabled)
            data.get("class_modes", {}).pop(key, None)
            self._write_json(self.catalog_path, data)
            return bool(enabled)

    def class_settings(self, class_id, scenario_ids, *, modes=False):
        with self._lock:
            return self._class_settings(self._catalog(), str(class_id), scenario_ids, modes)

    def _class_settings(self, data, class_id, scenario_ids, modes=False):
        access = self._class_modes(data, class_id)
        overrides = data.get("scenario_visibility", {}).get(class_id, {})
        return (access if modes else any(access.values())), {key: overrides.get(key, True) for key in scenario_ids}

    def update_class_settings(self, class_id, scenario_ids, enabled, visibility, *, access=None):
        class_id = str(class_id)
        with self._lock:
            data = self._catalog()
            if enabled is not None:
                data.setdefault("class_access", {})[class_id] = enabled
                data.get("class_modes", {}).pop(class_id, None)
            if access:
                data.setdefault("class_modes", {}).setdefault(class_id, {}).update(access)
            if visibility:
                data.setdefault("scenario_visibility", {}).setdefault(class_id, {}).update(visibility)
            self._write_json(self.catalog_path, data)
            return self._class_settings(data, class_id, scenario_ids, access is not None)

    def student_scenarios(self, class_ids, scenario_ids):
        with self._lock:
            data = self._catalog()
            overrides = data.get("scenario_visibility", {})
            policies = [overrides.get(str(class_id), {}) for class_id in class_ids if self._class_modes(data, class_id)["infra"]]
            return {scenario_id for scenario_id in scenario_ids if any(policy.get(scenario_id, True) for policy in policies)}

    def set_scenario_visibility(self, class_id, scenario_id, visible):
        with self._lock:
            data = self._catalog()
            data.setdefault("scenario_visibility", {}).setdefault(str(class_id), {})[scenario_id] = visible
            self._write_json(self.catalog_path, data)
