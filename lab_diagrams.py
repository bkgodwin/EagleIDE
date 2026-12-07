"""Bounded, data-only diagrams and private revision-checked personal documents."""
from __future__ import annotations

import copy
import hashlib
import json
import math
import os
import re
import threading
import time
import uuid
from pathlib import Path

from flask import jsonify, request
from diagram_python import clean_program, validate_graph, check_source
from diagram_python_import import parse_program
import diagram_electrical

CATALOG = json.loads((Path(__file__).parent / 'static' / 'diagram-catalog.json').read_text(encoding='utf-8'))
MAX_BYTES = 192_000
MAX_NODES, MAX_WIRES = 150, 240
COORD_LIMIT = 1_000_000
ENDS = {'none', 'dot', 'arrow', 'square', 'rj45', 'fiber', 'usb', 'sata', 'power', 'atx', 'fan', 'hdmi'}


def empty():
    return {'version': 1, 'nodes': [], 'wires': []}


def identifier(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', value):
        raise ValueError('Invalid diagram element identifier')
    return value


def number(value, low, high):
    if type(value) not in (int, float) or not low <= value <= high or not math.isfinite(value):
        raise ValueError('Diagram coordinates or sizes are outside their limits')
    return round(value, 2)


def text(value, limit=200):
    if not isinstance(value, str) or len(value) > limit or any(ord(c) < 32 and c not in '\n\t' for c in value):
        raise ValueError('Diagram labels are too long or invalid')
    return value


def color(value):
    if not isinstance(value, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', value):
        raise ValueError('Choose a six-digit diagram color')
    return value.lower()


def ports(node):
    kind = CATALOG[node['kind']]
    if CATALOG[node['kind']].get('shape') == 'blueprint':
        return [{'id': side + str(i), 'x': 0 if side == 'in' else kind['w'], 'y': 55 + i * 26,
                 'label': label, 'media': 'signal'}
                for side, key in [('in', 'inputs'), ('out', 'outputs')] for i, label in enumerate(node[key])]
    return diagram_electrical.ports(node, kind['ports'], kind['w'])


def size(node):
    spec = CATALOG[node['kind']]
    if node['kind'] == 'fence':
        return node.get('fenceWidth', 480), node.get('fenceHeight', 320)
    if node['kind'] == 'rack':
        return spec['w'], round(node['rackUnits'] * spec['unitHeight'] + spec['frameExtra'], 2)
    if CATALOG[node['kind']].get('shape') == 'blueprint':
        return spec['w'], max(100, 65 + max(len(node['inputs']), len(node['outputs'])) * 26)
    return spec['w'], spec['h']


def validate(raw):
    if not isinstance(raw, dict) or raw.get('version') != 1 or type(raw.get('version')) is not int:
        raise ValueError('Unsupported diagram version')
    nodes, wires = raw.get('nodes'), raw.get('wires')
    if not isinstance(nodes, list) or not isinstance(wires, list) or len(nodes) > MAX_NODES or len(wires) > MAX_WIRES:
        raise ValueError('A diagram supports at most 150 elements and 240 wires')
    result = empty()
    if 'pythonDraft' in raw:
        result['pythonDraft'] = text(raw['pythonDraft'], 64000)
    by_id = {}
    for source in nodes:
        if not isinstance(source, dict) or not isinstance(source.get('kind'), str) or source['kind'] not in CATALOG:
            raise ValueError('Unsupported diagram symbol')
        node = {'id': identifier(source.get('id')), 'kind': source['kind'],
                'x': number(source.get('x'), -COORD_LIMIT, COORD_LIMIT), 'y': number(source.get('y'), -COORD_LIMIT, COORD_LIMIT),
                'label': text(source.get('label', ''), 500), 'color': color(source.get('color', '#2563eb')),
                'textColor': color(source.get('textColor', '#edf4fb' if CATALOG[source['kind']].get('shape') in ('blueprint', 'program') or source['kind'] in ('rack', 'firewall', 'network_server') else '#15334a')),
                'fontSize': number(source.get('fontSize', 16), 10, 96)}
        if node['kind'] == 'rack' or CATALOG[node['kind']].get('rackSize'):
            node['view'] = source.get('view', 'rear' if node['kind'] in ('server', 'ups', 'pdu') else 'front')
            if node['view'] not in ('front', 'rear'):
                raise ValueError('Choose the equipment front or back view')
        if 'portLabels' in source:
            labels = source['portLabels']
            if node['kind'] != 'patch_panel' or not isinstance(labels, dict) or len(labels) > 24:
                raise ValueError('Invalid patch panel labels')
            node['portLabels'] = {}
            for key, value in labels.items():
                if not isinstance(key, str) or not re.fullmatch(r'([1-9]|1[0-9]|2[0-4])', key):
                    raise ValueError('Invalid patch panel port')
                value = text(value, 32)
                if any(ord(c) < 32 for c in value):
                    raise ValueError('Port labels must be a single line')
                node['portLabels'][key] = value
        if node['kind'] == 'fence':
            node['fenceWidth'] = number(source.get('fenceWidth', 480), 120, 3000)
            node['fenceHeight'] = number(source.get('fenceHeight', 320), 80, 2000)
        for key, limit in [('labelOffsetX', 2000), ('labelOffsetY', 2000), ('labelRotation', 180)]:
            if key in source:
                node[key] = number(source[key], -limit, limit)
        if node['kind'] == 'server' and node['label'] in ('PowerEdge-style server (2U)', 'Rack server', 'Rack server (2U)'):
            node['label'] = 'Server'
        if 'program' in source:
            if CATALOG[node['kind']].get('shape') != 'program':
                raise ValueError('Only Python blocks can contain program data')
            node['program'] = clean_program(source['program'])
        if node['id'] in by_id:
            raise ValueError('Duplicate diagram element')
        if node['kind'] == 'rack':
            units = source.get('rackUnits', 16)
            if type(units) is not int or not 1 <= units <= 60:
                raise ValueError('Choose a rack height from 1 to 60 U')
            node['rackUnits'] = units
            for key in ('rackTop', 'rackBottom'):
                if key in source:
                    if type(source[key]) is not bool:
                        raise ValueError('Rack supports must be on or off')
                    node[key] = source[key]
        if CATALOG[node['kind']].get('shape') == 'blueprint':
            for key in ('inputs', 'outputs'):
                values = source.get(key, CATALOG[node['kind']].get(key, ['Execute'] if key == 'inputs' else ['Then']))
                if not isinstance(values, list) or len(values) > 16:
                    raise ValueError('Blueprints support up to 16 inputs and outputs per side')
                node[key] = [text(v, 60) for v in values]
        if source.get('parent'):
            node['parent'] = identifier(source['parent'])
            node['slot'] = text(source.get('slot', ''), 30)
        diagram_electrical.clean_node(node, source, number)
        by_id[node['id']] = node
        result['nodes'].append(node)
    validate_graph(result['nodes'], CATALOG)
    occupied = set()
    for node in result['nodes']:
        if 'parent' not in node:
            continue
        parent = by_id.get(node['parent'])
        if not parent or parent.get('parent') or parent is node:
            raise ValueError('Invalid diagram mounting parent')
        if parent['kind'] == 'rack' and CATALOG[node['kind']].get('rackSize'):
            if not re.fullmatch(r'U\d{1,2}', node['slot']):
                raise ValueError('Invalid rack unit')
            u, height = int(node['slot'][1:]), CATALOG[node['kind']]['rackSize']
            if not 1 <= u <= parent['rackUnits'] + 1 - height:
                raise ValueError('Equipment does not fit in this rack')
            slots = [(parent['id'], f'U{i}') for i in range(u, u + height)]
            node['x'], node['y'] = parent['x'] + CATALOG['rack']['mountX'], round(parent['y'] + CATALOG['rack']['mountY'] + (parent['rackUnits'] + 1 - u - height) * CATALOG['rack']['unitHeight'], 2)
        elif parent['kind'] == 'us_panel' and diagram_electrical.breaker(node):
            slots = diagram_electrical.mount(node, parent, CATALOG)
        elif parent['kind'] == 'motherboard':
            mount = next((m for m in CATALOG['motherboard']['mounts'] if m['id'] == node['slot'] and m['kind'] == node['kind']), None)
            if not mount:
                raise ValueError('This component does not fit that motherboard socket')
            slots = [(parent['id'], node['slot'])]
            node['x'], node['y'] = parent['x'] + mount['x'], parent['y'] + mount['y']
        else:
            raise ValueError('Unsupported equipment mounting')
        if any(slot in occupied for slot in slots):
            raise ValueError('The rack unit or motherboard socket is already occupied')
        occupied.update(slots)
    if any(abs(node[axis]) > COORD_LIMIT for node in result['nodes'] for axis in ('x', 'y')):
        raise ValueError('Mounted equipment exceeds the drawing area')
    seen, used = set(), set()
    def endpoint(source):
        if not isinstance(source, dict):
            raise ValueError('Invalid wire endpoint')
        if 'node' not in source:
            return {'x': number(source.get('x'), -COORD_LIMIT, COORD_LIMIT), 'y': number(source.get('y'), -COORD_LIMIT, COORD_LIMIT)}
        node = by_id.get(identifier(source['node']))
        port = next((p for p in ports(node) if p['id'] == source.get('port')), None) if node else None
        if not port:
            raise ValueError('Wire endpoints must use an existing connector')
        # Physical connectors take one cable; abstract flow pins permit branches.
        key = (node['id'], port['id'])
        if port['media'] != 'signal' and not diagram_electrical.can_branch(port) and key in used:
            raise ValueError('That physical connector already has a cable')
        used.add(key)
        return {'node': node['id'], 'port': port['id']}
    for source in wires:
        if not isinstance(source, dict):
            raise ValueError('Invalid diagram wire')
        wid = identifier(source.get('id'))
        if wid in seen or wid in by_id:
            raise ValueError('Duplicate diagram wire')
        seen.add(wid)
        bends = source.get('bends', [])
        if not isinstance(bends, list) or len(bends) > 32:
            raise ValueError('A wire supports up to 32 bends')
        dash = source.get('dash', 'solid')
        start, end = source.get('start', 'none'), source.get('end', 'arrow')
        if dash not in ('solid', 'dashed', 'dotted') or not isinstance(start, str) or not isinstance(end, str) or start not in ENDS or end not in ENDS:
            raise ValueError('Invalid wire style')
        wire = {'id': wid, 'from': endpoint(source.get('from')), 'to': endpoint(source.get('to')),
                'bends': [{'x': number(p.get('x'), -COORD_LIMIT, COORD_LIMIT), 'y': number(p.get('y'), -COORD_LIMIT, COORD_LIMIT)} for p in bends if isinstance(p, dict)],
                'color': color(source.get('color', '#2563eb')), 'width': number(source.get('width', 2), .5, 8),
                'dash': dash, 'start': start, 'end': end, 'label': text(source.get('label', ''), 200)}
        if 'pattern' in source:
            if source['pattern'] not in ('solid', 'striped'):
                raise ValueError('Invalid cable pattern')
            wire['pattern'] = source['pattern']
        if 'color2' in source:
            wire['color2'] = color(source['color2'])
        if 'autoColor' in source:
            if type(source['autoColor']) is not bool:
                raise ValueError('Invalid cable color mode')
            wire['autoColor'] = source['autoColor']
        if len(wire['bends']) != len(bends) or wire['from'] == wire['to']:
            raise ValueError('Invalid wire route')
        if wire['width'] not in (.5, .75, 1, 1.5, 2, 3, 4, 5, 6, 7, 8):
            raise ValueError('Choose a supported line weight from 0.5 to 8')
        for key, low, high in [
            ('fontSize', 10, 96), ('labelOffsetX', -2000, 2000),
            ('labelOffsetY', -2000, 2000), ('labelRotation', -180, 180)
        ]:
            if key in source:
                wire[key] = number(source[key], low, high)
        diagram_electrical.clean_wire(wire, source, by_id, CATALOG)
        result['wires'].append(wire)
    diagram_electrical.validate_breakouts(result, CATALOG)
    if len(json.dumps(result, ensure_ascii=False).encode('utf-8')) > MAX_BYTES:
        raise ValueError('Diagram exceeds the 192 KB limit')
    return result


class DiagramStore:
    def __init__(self, root):
        self.root, self.lock = Path(root).resolve(), threading.RLock()

    def folder(self, account):
        return self.root / hashlib.sha256(account.strip().lower().encode()).hexdigest()

    def path(self, account, identity):
        if not re.fullmatch(r'[a-f0-9]{32}', str(identity)):
            raise ValueError('Invalid saved diagram identifier')
        return self.folder(account) / (identity + '.json')

    def get(self, account, identity):
        with self.lock:
            path = self.path(account, identity)
            if not path.exists():
                raise FileNotFoundError('Saved diagram not found')
            try:
                if path.stat().st_size > MAX_BYTES + 2000:
                    raise ValueError('Oversized stored document')
                row = json.loads(path.read_text(encoding='utf-8'))
                if not isinstance(row, dict) or row.get('id') != identity or type(row.get('revision')) is not int or row['revision'] < 1 or type(row.get('updatedAt')) is not int:
                    raise ValueError('Invalid stored document')
                return dict(id=identity, name=text(row.get('name'), 100), document=validate(row.get('document')),
                            revision=row['revision'], updatedAt=row['updatedAt'])
            except (ValueError, UnicodeError) as exc:
                raise OSError('Saved diagram storage is unavailable') from exc

    def listing(self, account):
        with self.lock:
            files = list(self.folder(account).glob('*.json'))[:40]
            rows = [self.get(account, p.stem) for p in files]
            return sorted([{k: row[k] for k in ('id', 'name', 'revision', 'updatedAt')} for row in rows], key=lambda r: r['updatedAt'], reverse=True)

    def save(self, account, identity, name, document, revision):
        document, name = validate(document), text(name, 100).strip()
        if not name or type(revision) is not int or revision < 0:
            raise ValueError('A name and current diagram revision are required')
        with self.lock:
            path = self.path(account, identity)
            current = self.get(account, identity) if path.exists() else None
            if revision != (current['revision'] if current else 0):
                error = ValueError('Diagram changed in another session. Your local work is retained; download it before reopening.')
                error.current = current
                raise error
            if not current and len(list(path.parent.glob('*.json'))) >= 40:
                raise ValueError('Your account can save up to 40 diagrams')
            row = dict(id=identity, name=name, document=document, revision=revision + 1, updatedAt=int(time.time()))
            path.parent.mkdir(parents=True, exist_ok=True)
            os.chmod(path.parent, 0o700)
            temporary = path.with_suffix('.' + uuid.uuid4().hex + '.tmp')
            try:
                temporary.write_text(json.dumps(row, ensure_ascii=False), encoding='utf-8')
                os.chmod(temporary, 0o600)
                temporary.replace(path)
            finally:
                temporary.unlink(missing_ok=True)
            return row

    def delete_account(self, account):
        with self.lock:
            folder = self.folder(account)
            for path in folder.glob('*'):
                if re.fullmatch(r'[a-f0-9]{32}(?:\.json|\.[a-f0-9]{32}\.tmp)', path.name):
                    path.unlink()
            if folder.exists():
                folder.rmdir()


def register(app, eagle, root):
    store = DiagramStore(root)
    python_slots = threading.BoundedSemaphore(2)
    python_rates, python_lock = {}, threading.Lock()
    def actor():
        if getattr(eagle, '_require_admin', lambda req: False)(request):
            return '__admin__'
        teacher = eagle._require_teacher(request)
        manager = getattr(eagle, '_require_wiki_manager', lambda req: None)(request)
        user = teacher or manager or eagle._require_user(request)
        if user and not teacher and not manager and getattr(eagle, '_guest_workspace', lambda value: False)(user):
            return None
        return user['email'].strip().lower() if user else None

    def preview_identity():
        return actor() or 'guest:' + (request.remote_addr or '')

    @app.after_request
    def private(response):
        if request.path.startswith('/api/lab-diagrams'):
            response.headers['Cache-Control'] = 'private, no-store'
        return response

    @app.post('/api/lab-diagrams/python/check')
    @app.post('/api/lab-diagrams/python/parse')
    def python_check():
        account = preview_identity()
        if request.content_length and request.content_length > 272000:
            return jsonify(ok=False, error='Python preview is too large'), 413
        with python_lock:
            now = time.monotonic()
            recent = [v for v in python_rates.get(account, []) if v > now - 10]
            if len(recent) >= 30:
                return jsonify(ok=False, error='Pause briefly before checking more code'), 429
            if len(python_rates) >= 256 and account not in python_rates:
                python_rates.pop(next(iter(python_rates)))
            python_rates[account] = recent + [now]
        if not python_slots.acquire(blocking=False):
            return jsonify(ok=False, error='Python checking is busy. Try again shortly.'), 429
        try:
            body = request.stream.read(272001)
            if len(body) > 272000:
                return jsonify(ok=False, error='Python preview is too large'), 413
            data = json.loads(body)
            source = data.get('source') if isinstance(data, dict) else None
            result = parse_program(source, CATALOG) if request.path.endswith('/parse') else check_source(source)
            if preview_identity() != account:
                return jsonify(ok=False, error='Your account session changed'), 401
            return jsonify(ok=True, data=result)
        except ValueError as exc:
            return jsonify(ok=False, error=str(exc)), 400
        except (RecursionError, MemoryError):
            return jsonify(ok=False, error='This program is too deeply nested'), 400
        finally:
            python_slots.release()

    @app.route('/api/lab-diagrams', methods=['GET', 'POST'])
    @app.route('/api/lab-diagrams/<identity>', methods=['GET', 'PUT', 'DELETE'])
    def documents(identity=None):
        account = actor()
        if not account:
            return jsonify(ok=False, error='Student or teacher login required'), 401
        try:
            if request.method == 'GET':
                return jsonify(ok=True, data=store.get(account, identity) if identity else store.listing(account))
            if request.content_length and request.content_length > 240_000:
                return jsonify(ok=False, error='Diagram request is too large'), 413
            data = request.get_json(silent=True)
            if not isinstance(data, dict):
                raise ValueError('A diagram document and revision are required')
            if request.method == 'DELETE':
                with store.lock:
                    if actor() != account:
                        return jsonify(ok=False, error='Your account session changed'), 401
                    current = store.get(account, identity)
                    if type(data.get('revision')) is not int or current['revision'] != data['revision']:
                        return jsonify(ok=False, error='Diagram changed; refresh the menu before deleting'), 409
                    store.path(account, identity).unlink()
                return jsonify(ok=True)
            with store.lock:
                if actor() != account:
                    return jsonify(ok=False, error='Your account session changed'), 401
                if request.method == 'PUT':
                    store.get(account, identity)  # A stale tab cannot recreate a deleted document.
                saved = store.save(account, identity or uuid.uuid4().hex, data.get('name', ''), data.get('document'), data.get('revision'))
            return jsonify(ok=True, data=saved)
        except FileNotFoundError:
            return jsonify(ok=False, error='Saved diagram not found'), 404
        except ValueError as exc:
            current = getattr(exc, 'current', None)
            return jsonify(ok=False, error=str(exc), data=current), 409 if hasattr(exc, 'current') else 400
        except (OSError, json.JSONDecodeError):
            return jsonify(ok=False, error='Diagram storage is temporarily unavailable'), 503

    app.extensions['lab_diagrams'] = store
    return store
