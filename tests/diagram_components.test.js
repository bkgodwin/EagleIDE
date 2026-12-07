const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js');
const catalog = require('../static/diagram-catalog.json');
M.setCatalog(catalog);

test('all computer components use native artwork with actual connector shapes and no image dependency', () => {
  const kinds = Object.keys(catalog).filter((k) => catalog[k].group === 'Computer hardware');
  assert.equal(kinds.length, 9);
  for (const kind of kinds) {
    const d = { version: 1, nodes: [M.make(kind)], wires: [] },
      svg = M.svg(d);
    assert.match(svg, new RegExp(`data-component-art="${kind}"`));
    assert.doesNotMatch(svg, /<image|data:image|blob:|https?:\/\/(?!www.w3.org)/);
    assert.equal(catalog[kind].art, undefined);
  }
  const board = M.make('motherboard'),
    gpu = M.make('gpu');
  const svg = M.svg({ version: 1, nodes: [board, gpu], wires: [] });
  assert.match(svg, /data-connector="atx24"/);
  assert.equal((svg.match(/data-port="DP[123]"/g) || []).length, 3);
  assert.match(svg, /data-port="IO_USBC"/);
  assert.match(svg, /data-connector="sata"/);
});

test('diagram labels use black ink and a white halo while printed equipment markings keep their ink', () => {
  for (const kind of Object.keys(catalog)) {
    const n = M.make(kind);
    n.textColor = '#ff0000';
    const d = { version: 1, nodes: [n], wires: [] };
    M.connect(d, { x: 10, y: 700 }, { x: 400, y: 700 }, { label: 'Cable label', color: '#ff0000' });
    const text = [...M.svg(d).matchAll(/<text\b[^>]*>/g)].map((m) => m[0]);
    assert.ok(text.length, kind);
    for (const tag of text.filter((tag) => !tag.includes('data-printed-label'))) {
      assert.match(tag, /fill="#111111"/, kind);
      assert.match(tag, /stroke="#ffffff"/, kind);
      assert.match(tag, /paint-order="stroke fill"/, kind);
    }
    for (const tag of text.filter((tag) => tag.includes('data-printed-label')))
      assert.doesNotMatch(tag, /stroke="#ffffff"/);
  }
});

test('Server uses the short name and preserves custom saved labels', () => {
  assert.equal(M.make('server').label, 'Server');
  for (const value of ['PowerEdge-style server (2U)', 'Rack server', 'Rack server (2U)']) {
    const n = M.make('server');
    n.label = value;
    assert.equal(M.normalize({ version: 1, nodes: [n], wires: [] }).nodes[0].label, 'Server');
  }
  const n = M.make('server');
  n.label = 'Student server 1';
  assert.equal(M.normalize({ version: 1, nodes: [n], wires: [] }).nodes[0].label, n.label);
});

test('Python built-ins and language constructs start with empty arguments and unfilled variable slots', () => {
  const builtins =
    'abs aiter all anext any ascii bin bool breakpoint bytearray bytes callable chr classmethod compile complex delattr dict dir divmod enumerate eval exec filter float format frozenset getattr globals hasattr hash help hex id input int isinstance issubclass iter len list locals map max memoryview min next object oct open ord pow print property range repr reversed round set setattr slice sorted staticmethod str sum super tuple type vars zip __import__'.split(
      ' '
    );
  const entries = Object.entries(catalog).filter(([, s]) => s.group === 'Programming');
  for (const name of builtins) {
    const match = entries.find(([, s]) => s.builtin === name);
    assert.ok(match, name);
    assert.equal(M.make(match[0]).label, `${name}( )`);
  }
  for (const kind of [
    'variable',
    'py_name',
    'function',
    'py_call',
    'loop',
    'py_if',
    'py_while',
    'py_list',
    'py_dict',
    'py_append'
  ]) {
    assert.match(M.make(kind).label, /____/, kind);
    assert.doesNotMatch(M.make(kind).label, /score|greet|Hello|Name\?|result|items|condition/, kind);
  }
});

test('signed world coordinates support remote placements, mounted groups, bends and cropped exports', () => {
  const d = M.empty(),
    board = M.make('motherboard', -120000, -75000),
    cpu = M.make('cpu');
  d.nodes.push(board, cpu);
  M.move(d, cpu, board.x + 188, board.y + 157);
  assert.equal(cpu.parent, board.id);
  M.move(d, board, -900000, 800000);
  assert.equal(cpu.x, board.x + 188);
  const w = M.connect(d, { x: -900500, y: 800000 }, { x: -900500, y: 800500 });
  w.bends = [{ x: -900700, y: 800250 }];
  assert.doesNotThrow(() => M.normalize(d));
  const b = M.bounds(d);
  assert.ok(b.x < 0 && b.y > 750000 && b.w < 2000);
  M.move(d, board, -M.coordinateLimit, -M.coordinateLimit);
  assert.doesNotThrow(() => M.normalize(d));
  d.nodes[0].x = -M.coordinateLimit - 1;
  assert.throws(() => M.normalize(d), /Invalid diagram element/);
});
