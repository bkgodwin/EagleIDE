"""Public, published classroom agendas; never a workspace or roster endpoint."""
from __future__ import annotations

import copy
import hashlib
import threading
import time

from flask import jsonify, request, send_file
from lesson_plan_store import normalize_week_start
from lesson_plan_resources import MAX_ASSET_BYTES, referenced_assets


def register(app, *, store, assets, response_payload, find_class, find_user,
             list_classes, plan_source_class, wiki_store):
    cache, lock = {}, threading.Lock()

    def public_class(identity):
        classroom = find_class(identity)
        teacher = find_user((classroom or {}).get('teacher_email', '')) if classroom else None
        if not teacher or teacher.get('role') != 'teacher' or teacher.get('enabled', True) is False:
            return None
        return classroom

    def visible_plan(classroom, week):
        if week > normalize_week_start():
            return None
        source = plan_source_class(classroom)
        plan = copy.deepcopy(store.get_plan(source['id'], week))
        if not plan or not plan.get('published_at'):
            return None
        if not plan.get('notes_public'):
            plan['notes_markdown'] = ''
        return source, plan

    @app.get('/api/lesson-plans/catalog')
    def directory():
        with lock:
            if time.monotonic() >= cache.get('until', 0):
                teachers, records = {}, {}
                for classroom in list_classes()[:2000]:
                    email = str(classroom.get('teacher_email') or '').strip().lower()
                    if email not in records:
                        records[email] = find_user(email)
                    teacher = records[email]
                    if not teacher or teacher.get('role') != 'teacher' or teacher.get('enabled', True) is False:
                        continue
                    identity = hashlib.sha256(email.encode()).hexdigest()[:24]
                    entry = teachers.setdefault(identity, {'id': identity, 'name': teacher.get('name') or 'Teacher', 'classes': []})
                    entry['classes'].append({'id': str(classroom['id']), 'name': str(classroom.get('name') or 'Class')})
                for entry in teachers.values():
                    entry['classes'].sort(key=lambda item: (item['name'].casefold(), item['id']))
                cache.update(until=time.monotonic()+5, teachers=sorted(teachers.values(), key=lambda item: (item['name'].casefold(), item['id'])))
            return jsonify(ok=True, teachers=cache['teachers'])

    @app.get('/api/lesson-plans/classes/<class_id>')
    def published_agenda(class_id):
        classroom = public_class(class_id)
        if not classroom:
            return jsonify(ok=False, error='Class not found'), 404
        try:
            current = normalize_week_start()
            week = normalize_week_start(request.args.get('week'))
            if week > current:
                return jsonify(ok=False, error='Future lesson plans are not available'), 404
            result = response_payload(classroom, week, include_empty=True, through=current, public=True)
            result['public_view'] = True
            result['featured'] = [{key: item.get(key) for key in ('node_id', 'title', 'slug', 'kind', 'tool_type', 'description')}
                                  for item in wiki_store.list_class_features(class_id)]
            for day in (result.get('plan') or {}).get('days', {}).values():
                for image in day.get('images', []):
                    image['url'] = f'/api/lesson-plans/classes/{class_id}/{week}/assets/{image["id"]}'
            return jsonify(**result)
        except ValueError:
            return jsonify(ok=False, error='Invalid lesson week'), 400

    def resource(class_id, week, asset_id, kind):
        classroom = public_class(class_id)
        if not classroom:
            return None
        published = visible_plan(classroom, week)
        if not published:
            return None
        source, plan = published
        if asset_id not in referenced_assets(plan):
            return None
        entry = assets.get(source['id'], week, asset_id)
        if not entry or entry['kind'] != kind:
            return None
        return entry, assets.directory(source['id'], week) / f'{asset_id}.bin'

    @app.get('/api/lesson-plans/classes/<class_id>/<week>/assets/<asset_id>')
    def image(class_id, week, asset_id):
        try:
            found = resource(class_id, normalize_week_start(week), asset_id, 'image')
            if found:
                entry, path = found
                response = send_file(path, mimetype=entry['media_type'])
                response.headers['X-Content-Type-Options'] = 'nosniff'
                return response
        except (ValueError, OSError):
            pass
        return jsonify(ok=False, error='Agenda image not found'), 404

    @app.get('/api/lesson-plans/classes/<class_id>/<week>/files/<asset_id>')
    def source(class_id, week, asset_id):
        try:
            found = resource(class_id, normalize_week_start(week), asset_id, 'file')
            if found:
                entry, path = found
                with path.open('rb') as handle:
                    payload = handle.read(MAX_ASSET_BYTES+1)
                if len(payload) > MAX_ASSET_BYTES:
                    return jsonify(ok=False, error='Agenda example is too large'), 413
                return jsonify(ok=True, name=entry['name'], source=payload.decode('utf-8', errors='replace'))
        except (ValueError, OSError):
            pass
        return jsonify(ok=False, error='Agenda example not found'), 404

    @app.after_request
    def public_cache(response):
        if request.path.startswith(('/api/lesson-plans/classes/', '/api/lesson-plans/catalog')):
            response.headers['Cache-Control'] = 'private, no-store'
            response.headers['X-Content-Type-Options'] = 'nosniff'
        return response
