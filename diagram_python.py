"""Bounded Python-block graph data and syntax checks. This module never runs code."""
import ast
import re


def clean_program(raw):
    if not isinstance(raw, dict) or not isinstance(raw.get('values'), dict) or len(raw['values']) > 96:
        raise ValueError('Invalid Python block fields')
    values = {}
    for key, value in raw['values'].items():
        if (not isinstance(key, str) or not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9_]{0,39}', key)
                or not isinstance(value, str) or len(value) > 2048
                or any(ord(c) < 32 and c not in '\n\t' for c in value)):
            raise ValueError('Invalid Python parameter')
        values[key] = value
    args, order = raw.get('argCount'), raw.get('order')
    if type(args) is not int or not 0 <= args <= 16 or type(order) is not int or not 0 <= order <= 100000:
        raise ValueError('Invalid Python argument count or order')
    result = dict(values=values, argCount=args, order=order)
    if 'details' in raw:
        if type(raw['details']) is not bool:
            raise ValueError('Invalid Python options')
        result['details'] = raw['details']
    if 'source' in raw:
        if not isinstance(raw['source'], str) or len(raw['source']) > 16000 or '\0' in raw['source']:
            raise ValueError('Python blocks support up to 16000 source characters')
        result['source'] = raw['source']
    if raw.get('parent'):
        if not isinstance(raw['parent'], str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', raw['parent']):
            raise ValueError('Invalid Python parent')
        if not isinstance(raw.get('slot'), str) or not re.fullmatch(r'[a-zA-Z][a-zA-Z0-9_]{0,39}', raw['slot']):
            raise ValueError('Invalid Python block slot')
        result.update(parent=raw['parent'], slot=raw['slot'])
    elif raw.get('slot'):
        raise ValueError('A Python slot requires a parent')
    return result


def validate_graph(nodes, catalog):
    by_id = {node['id']: node for node in nodes}
    occupied = set()
    for node in nodes:
        program = node.get('program')
        if not program or not program.get('parent'):
            continue
        parent = by_id.get(program['parent'])
        if not parent or not parent.get('program') or parent is node:
            raise ValueError('Invalid Python block parent')
        spec = catalog[parent['kind']].get('code', {})
        slot = program['slot']
        if slot == 'body':
            if not spec.get('body'):
                raise ValueError('That block cannot contain statements')
        else:
            forbidden = {'name','target','variable','attribute','module','names','text','returns','decorators','source','header'}
            fields = {f['key'] for f in spec.get('fields', []) if f['key'] not in forbidden and not f.get('options')}
            fields |= {prefix + str(i) for i in range(parent['program']['argCount']) for prefix in (('default','type') if spec.get('op') == 'def' else ('arg',))}
            if slot not in fields or not catalog[node['kind']].get('code', {}).get('expression'):
                raise ValueError('Choose an expression parameter')
            key = (parent['id'], slot)
            if key in occupied:
                raise ValueError('A parameter accepts one expression block')
            occupied.add(key)
        current, seen = node, set()
        while current.get('program', {}).get('parent'):
            if current['id'] in seen or len(seen) >= 24:
                raise ValueError('Python blocks cannot be cyclic or more than 24 levels deep')
            seen.add(current['id'])
            current = by_id.get(current['program']['parent'])
            if not current:
                raise ValueError('Missing Python block parent')


def check_source(source):
    if not isinstance(source, str) or len(source) > 64000 or '\0' in source:
        raise ValueError('Keep the Python program under 64000 characters')
    try:
        tree = ast.parse(source, filename='diagram.py', mode='exec')
        if sum(1 for _ in ast.walk(tree)) > 12000:
            raise ValueError('This program is too complex to preview')
        compile(tree, 'diagram.py', 'exec', dont_inherit=True)
        return {'valid': True}
    except SyntaxError as error:
        return {'valid': False, 'message': error.msg, 'line': error.lineno or 1, 'column': error.offset or 1}
    except (RecursionError, MemoryError):
        return {'valid': False, 'message': 'This expression is too deeply nested', 'line': 1, 'column': 1}
