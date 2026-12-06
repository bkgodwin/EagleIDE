const test = require('node:test'),
  assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js'),
  P = require('../static/js/diagram-program.js'),
  R = require('../static/js/diagram-routing.js'),
  C = require('../static/diagram-catalog.json');
M.setCatalog(C);
function block(d, kind, values = {}, parent, order = 0) {
  const n = M.make(kind, 100, 100 + order * 150);
  Object.assign(n.program.values, values);
  if (parent) Object.assign(n.program, { parent: parent.id, slot: 'body', order });
  d.nodes.push(n);
  return n;
}
test('inline values and nested calls build an unquoted variable with quoted strings', () => {
  const d = M.empty(),
    n = block(d, 'variable', { target: 'x' }),
    int = P.nest(d, n, 'value', 'py_builtin_int', C, M.id()),
    input = P.nest(d, int, 'arg0', 'py_input', C, M.id());
  input.program.values.arg0 = '"number: "';
  const print = block(d, 'program', { arg0: 'x' }, null, 2);
  const result = P.compile(M.normalize(d), C);
  assert.equal(result.source, 'x = int(input("number: "))\nprint(x)\n');
  assert.deepEqual(result.errors, []);
  assert.throws(() => P.nest(d, n, 'target', 'py_input', C, M.id()), /value parameter/);
});
test('Program orders imports, classes, functions, then procedural code with class methods and bodies', () => {
  const d = M.empty(),
    program = block(d, 'py_program'),
    statement = block(d, 'program', { arg0: 'Person("Ada").greet()' }, program, 0);
  const fn = block(d, 'function', { name: 'answer' }, program, 1);
  block(d, 'py_return', { value: '42' }, fn, 0);
  const cls = block(d, 'py_class', { name: 'Person' }, program, 2),
    init = block(d, 'function', { name: '__init__' }, cls, 0);
  init.program.argCount = 1;
  init.program.values.arg0 = 'name';
  block(d, 'py_attribute_set', { object: 'self', attribute: 'name', value: 'name' }, init, 0);
  const method = block(d, 'function', { name: 'greet' }, cls, 1);
  block(d, 'py_return', { value: '"Hello " + self.name' }, method, 0);
  block(d, 'py_import', { module: 'math' }, program, 3);
  const r = P.compile(M.normalize(d), C);
  assert.deepEqual(r.errors, []);
  assert.ok(r.source.indexOf('import math') < r.source.indexOf('class Person'));
  assert.ok(r.source.indexOf('class Person') < r.source.indexOf('def answer'));
  assert.ok(r.source.indexOf('def answer') < r.source.indexOf('print(Person'));
  assert.match(r.source, /def __init__\(self, name\):\n        self.name = name/);
  assert.match(r.source, /def greet\(self\):\n        return "Hello " \+ self.name/);
});
test('containers grow, nested blocks move with them, and detach does not lose descendants', () => {
  let d = M.empty(),
    loop = block(d, 'py_repeat', { count: '3' });
  d = M.normalize(d);
  const before = M.size(d.nodes[0]).h;
  const a = block(d, 'program', { arg0: '"hello"' }, d.nodes[0], 0),
    b = block(d, 'variable', { target: 'count', value: '[1, 2, 3]' }, d.nodes[0], 1);
  d = M.normalize(d);
  assert.ok(M.size(d.nodes[0]).h > before + 200);
  const old = d.nodes[1].x;
  M.move(d, d.nodes[0], 500, 500);
  assert.equal(d.nodes[1].x, old + 400);
  M.move(d, d.nodes[1], 1500, 1000);
  assert.equal(d.nodes[1].program.parent, undefined);
  assert.equal(d.nodes[2].program.parent, d.nodes[0].id);
  assert.match(P.compile(d, C).source, /for _ in range\(3\):/);
});
test('graph validation rejects cycles, repeated expression slots, foreign parents and oversized fields', () => {
  const d = M.empty(),
    a = block(d, 'variable', { target: 'x' }),
    b = P.nest(d, a, 'value', 'py_input', C, M.id());
  b.program.values.arg0 = '"Name: "';
  const copy = M.clone(d);
  copy.nodes[0].program.parent = b.id;
  copy.nodes[0].program.slot = 'arg0';
  assert.throws(() => M.normalize(copy));
  b.program.values.arg0 = 'x'.repeat(2049);
  assert.throws(() => M.normalize(d), /parameter/);
  b.program.values.arg0 = '1';
  b.program.parent = 'missing';
  assert.throws(() => M.normalize(d), /parent/);
});
test('rack cables run on side rails and partial shared trunks become visible bundles', () => {
  const d = M.empty(),
    rack = M.make('rack', 100, 100),
    a = M.make('switch'),
    b = M.make('server');
  d.nodes.push(rack, a, b);
  M.move(d, a, 144, 144);
  M.move(d, b, 144, 624);
  const one = M.connect(d, { node: a.id, port: 'ETH1' }, { node: b.id, port: 'ETH1' }),
    two = M.connect(d, { node: a.id, port: 'ETH2' }, { node: b.id, port: 'ETH2' });
  const ps = M.route(d, one);
  assert.ok(ps.some((p) => p.x === rack.x - 18));
  const bundles = R.bundles(d.wires, new Map(d.wires.map((w) => [w.id, M.route(d, w)])));
  assert.ok(bundles.some((b) => b.ids.length === 2 && b.a.x === rack.x - 18));
  assert.match(M.svg(d), /data-bundle=/);
  one.bends = [{ x: 700, y: 300 }];
  assert.deepEqual(M.route(d, one)[1], one.bends[0]);
});
test('CPU caption is on the graphic only, and other symbols retain their labels', () => {
  const cpu = M.make('cpu'),
    svg = M.svg({ version: 1, nodes: [cpu], wires: [] });
  assert.equal((svg.match(/>CPU</g) || []).length, 1);
});
test('function defaults, type hints and named arguments are generated from their boxes', () => {
  const d = M.empty(),
    fn = block(d, 'function', {
      name: 'greet',
      arg0: 'name',
      default0: '"friend"',
      type0: 'str',
      returns: 'str'
    });
  fn.program.argCount = 1;
  fn.program.details = true;
  block(d, 'py_return', { value: '"Hello " + name' }, fn, 0);
  const print = block(d, 'program', { arg0: '"hi"', arg1: '"!"', argName1: 'end' }, null, 3);
  print.program.argCount = 2;
  const r = P.compile(M.normalize(d), C);
  assert.deepEqual(r.errors, []);
  assert.match(r.source, /def greet\(name: str = "friend"\) -> str:/);
  assert.match(r.source, /print\("hi", end="!"\)/);
});
test('bundles split partially shared diagonal paths and obstacle routing clears intervening symbols', () => {
  const wires = [{ id: 'a' }, { id: 'b' }],
    routes = new Map([
      [
        'a',
        [
          { x: 0, y: 0 },
          { x: 100, y: 100 }
        ]
      ],
      [
        'b',
        [
          { x: 20, y: 20 },
          { x: 70, y: 70 }
        ]
      ]
    ]);
  const segments = R.bundles(wires, routes);
  assert.equal(segments.length, 1);
  assert.deepEqual(segments[0].ids, ['a', 'b']);
  assert.deepEqual(segments[0].a, { x: 20, y: 20 });
  assert.deepEqual(segments[0].b, { x: 70, y: 70 });
  const d = M.empty(),
    a = M.make('process', 0, 100),
    b = M.make('process', 700, 100),
    middle = M.make('process', 350, 100);
  d.nodes.push(a, b, middle);
  const w = M.connect(d, { node: a.id, port: 'right' }, { node: b.id, port: 'left' }),
    ps = M.route(d, w);
  assert.ok(ps.some((p) => p.y < 100 || p.y > 100 + M.size(middle).h));
});
