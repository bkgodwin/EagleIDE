"""Strict data validation for the browser's bounded classroom electrical model."""
import re


def breaker(node):
    return node['kind'] in ('us_breaker1', 'us_breaker2')


def can_branch(port):
    return port['media'] == 'electrical' and port.get('multi') is True


def ports(node, values, width):
    if breaker(node) and node.get('parent') and int(node.get('slot', 'B0')[1:] or 0) % 2:
        return [dict(p, x=width-p['x'], direction={'left': 'right', 'right': 'left'}.get(p.get('direction'), p.get('direction'))) for p in values]
    return values


def clean_node(node, source, number):
    switched = node['kind'] in ('us_switch', 'us_three_way', 'us_panel') or breaker(node)
    if switched or 'switchState' in source:
        value = source.get('switchState', 'on')
        allowed = ('on', 'off', 'tripped') if breaker(node) or node['kind'] == 'us_panel' else ('on', 'off')
        if not switched or not isinstance(value, str) or value not in allowed:
            raise ValueError('Invalid electrical switch state')
        node['switchState'] = value
    if breaker(node) or 'amps' in source:
        value = source.get('amps', 30 if node['kind'] == 'us_breaker2' else 20)
        if not breaker(node) or type(value) is not int or value not in (15, 20, 30, 40, 50, 60):
            raise ValueError('Choose a supported breaker rating')
        node['amps'] = value
    if node['kind'] == 'us_light' or 'watts' in source:
        if node['kind'] != 'us_light':
            raise ValueError('Only lamps have a power rating')
        node['watts'] = number(source.get('watts', 60), 1, 2400)


def mount(node, panel, catalog):
    if not re.fullmatch(r'B([1-9]|1[0-2])', node['slot']):
        raise ValueError('Invalid breaker position')
    position = int(node['slot'][1:])
    row, side = divmod(position - 1, 2)
    poles = catalog[node['kind']]['poles']
    if row + poles > 6:
        raise ValueError('A two-pole breaker needs two adjacent rows')
    geometry = catalog['us_panel']
    node['x'], node['y'] = panel['x'] + geometry['breakerX'] + side * geometry['breakerColumn'], panel['y'] + geometry['breakerY'] + row * geometry['breakerPitch']
    return [(panel['id'], f'B{position + i * 2}') for i in range(poles)]


def clean_wire(wire, source, nodes, catalog):
    ends = []
    for ep in (wire['from'], wire['to']):
        n = nodes.get(ep.get('node'))
        p = next((p for p in catalog[n['kind']]['ports'] if p['id'] == ep['port']), None) if n else None
        ends.append((n, p))
    for media in ('electrical', 'romex'):
        if any(p and p['media'] == media for _, p in ends) and not all(p and p['media'] == media for _, p in ends):
            raise ValueError('NM entries and electrical terminals require matching endpoint media')
    if any(n and n.get('parent') and p and p.get('mountedHidden') for n, p in ends):
        raise ValueError('Mounted breakers use bus power, not manual line connections')
    nm = any(p and p['media'] == 'romex' for _, p in ends)
    ac = any(p and p['media'] == 'power' and (p.get('ac') or catalog[n['kind']].get('rackSize')) for n, p in ends)
    if nm or 'conductors' in source:
        default = 3 if all(n and n['kind'] == 'us_three_way' for n, _ in ends) or any(n and n['kind'] == 'us_240' for n, _ in ends) else 2
        value = source.get('conductors', default)
        if not nm or type(value) is not int or value not in (2, 3):
            raise ValueError('NM cables use two or three insulated conductors plus ground')
        wire['conductors'] = value
    if nm or ac:
        wire.update(color='#dfbc6e' if nm else '#15191f', width=6 if nm else max(4, wire['width']),
                    pattern='solid', dash='solid', autoColor=False, start='none', end='none')


def validate_breakouts(document, catalog):
    nodes = {n['id']: n for n in document['nodes']}
    entries = {}
    for w in document['wires']:
        if 'conductors' in w:
            for e in (w['from'], w['to']):
                entries[(e['node'], e['port'])] = w['conductors']
    for w in document['wires']:
        for e in (w['from'], w['to']):
            n = nodes.get(e.get('node'))
            if not n or not n['kind'].startswith('us_'):
                continue
            p = next(p for p in catalog[n['kind']]['ports'] if p['id'] == e['port'])
            if p.get('breakoutOf'):
                count = entries.get((n['id'], p['breakoutOf']))
                if not count or p.get('conductor') == 'red' and count != 3:
                    raise ValueError('Connect the NM jacket before using its exposed conductors')
