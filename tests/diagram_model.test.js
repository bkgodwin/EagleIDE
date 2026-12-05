const test = require('node:test'),
  assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js');
M.setCatalog(require('../static/diagram-catalog.json'));
test('rack gear snaps to numbered U slots and refuses overlaps while moving wires with a rack', () => {
  const d = M.empty(),
    rack = M.make('rack', 100, 100),
    a = M.make('switch'),
    b = M.make('server');
  d.nodes.push(rack, a, b);
  M.move(d, a, 144, 744);
  assert.equal(a.slot, 'U1');
  assert.equal(a.y, 744);
  assert.throws(() => M.move(d, b, 144, 704), /occupied/);
  M.move(d, b, 144, 624);
  assert.equal(b.slot, 'U3');
  const w = M.connect(d, { node: a.id, port: 'ETH1' }, { node: b.id, port: 'ETH1' });
  const p = M.point(d, w.from);
  M.move(d, rack, 200, 200);
  assert.equal(M.point(d, w.from).x, p.x + 100);
  assert.throws(() => M.connect(d, { node: a.id, port: 'ETH1' }, { node: b.id, port: 'ETH2' }), /already/);
});
test('hardware mounts only in compatible free motherboard sockets and follows the board', () => {
  const d = M.empty(),
    board = M.make('motherboard', 100, 100),
    cpu = M.make('cpu'),
    ram = M.make('ram'),
    gpu = M.make('gpu');
  d.nodes.push(board, cpu, ram, gpu);
  M.move(d, cpu, 295, 235);
  assert.equal(cpu.slot, 'cpu');
  assert.equal(cpu.parent, board.id);
  M.move(d, ram, 450, 200);
  assert.equal(ram.slot, 'ram1');
  M.move(d, gpu, 170, 525);
  assert.equal(gpu.slot, 'pcie');
  const other = M.make('cpu');
  d.nodes.push(other);
  assert.throws(() => M.move(d, other, 295, 235), /occupied/);
  M.move(d, board, 200, 200);
  assert.equal(cpu.x, 395);
  assert.equal(ram.x, 550);
  M.move(d, cpu, 900, 900);
  assert.equal(cpu.parent, undefined);
});
test('blueprint pins and line endpoints retain labels, independent end symbols, and bends in safe SVG', () => {
  const d = M.empty(),
    a = M.make('blueprint', 20, 20),
    b = M.make('process', 400, 40);
  a.inputs = ['Begin', 'Value'];
  a.outputs = ['Then', 'Result'];
  a.label = '<script>alert(1)</script>';
  d.nodes.push(a, b);
  const w = M.connect(
    d,
    { node: a.id, port: 'out1' },
    { node: b.id, port: 'in' },
    { start: 'usb', end: 'arrow', color: '#aa0000', dash: 'dashed', width: 4 }
  );
  w.bends = [
    { x: 320, y: 101 },
    { x: 320, y: 40 }
  ];
  assert.equal(M.route(d, w).length, 4);
  const svg = M.svg(d);
  assert.match(svg, /&lt;script&gt;/);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /USB/);
  assert.match(svg, /stroke-dasharray="10 6"/);
  assert.match(svg, /Result/);
});
test('removing a parent removes its mounted equipment and attached wires without changing unrelated work', () => {
  const d = M.empty(),
    rack = M.make('rack'),
    gear = M.make('server'),
    flow = M.make('process', 900, 100);
  d.nodes.push(rack, gear, flow);
  M.move(d, gear, 144, 144);
  M.connect(d, { node: gear.id, port: 'ETH1' }, { node: flow.id, port: 'in' });
  M.remove(d, rack.id);
  assert.deepEqual(
    d.nodes.map((n) => n.id),
    [flow.id]
  );
  assert.equal(d.wires.length, 0);
});
