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
  const one = M.rackPosition(rack, 1, 1),
    two = M.rackPosition(rack, 1, 2),
    three = M.rackPosition(rack, 3, 2);
  M.move(d, a, one.x, one.y);
  assert.equal(a.slot, 'U1');
  assert.equal(a.y, one.y);
  assert.throws(() => M.move(d, b, two.x, two.y), /occupied/);
  M.move(d, b, three.x, three.y);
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
  M.move(d, gpu, 120, 419);
  assert.equal(gpu.slot, 'pcie');
  const other = M.make('cpu');
  d.nodes.push(other);
  assert.throws(() => M.move(d, other, 295, 235), /occupied/);
  M.move(d, board, 200, 200);
  assert.equal(cpu.x, 388);
  assert.equal(ram.x, 554);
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
test('arrow and connector ends follow nonzero tangents in every direction, including repeated bend points', () => {
  for (const [end, angle] of [
    [{ x: 100, y: 200 }, 90],
    [{ x: 100, y: 0 }, -90],
    [{ x: 200, y: 100 }, 0],
    [{ x: 0, y: 100 }, 180]
  ]) {
    const d = M.empty(),
      w = M.connect(d, { x: 100, y: 100 }, end, { start: 'rj45', end: 'arrow' });
    w.bends = [{ x: 100, y: 100 }, end, end];
    assert.equal(M.wireAngles(M.route(d, w)).end, angle);
    const svg = M.svg(d);
    assert.match(
      svg,
      new RegExp(`data-ending="arrow" transform="translate\\(${end.x} ${end.y}\\) rotate\\(${angle}\\)`)
    );
    assert.doesNotMatch(svg, /NaN|Infinity/);
  }
  const d = M.empty(),
    a = M.make('process', 100, 100),
    b = M.make('process', 100, 400);
  d.nodes.push(a, b);
  const w = M.connect(d, { node: a.id, port: 'out' }, { node: b.id, port: 'in' });
  assert.equal(M.wireAngles(M.route(d, w)).end, 90);
  assert.equal(M.wireAngles(M.route(d, w)).start, -90);
});
test('all symbol presets render safely; material templates have no execution pins and Blueprint defaults are editable', () => {
  for (const kind of Object.keys(M.catalog())) {
    const d = M.empty(),
      n = M.make(kind, 300, 200);
    d.nodes.push(n);
    assert.doesNotThrow(() => M.svg(d), kind);
    assert.equal(M.normalize(d).nodes[0].kind, kind);
    if (kind.startsWith('ue_land_') || kind === 'ue_multiply')
      assert.ok(M.ports(n).every((p) => p.type !== 'exec'));
  }
  const n = M.make('ue_move');
  assert.deepEqual(n.inputs, ['Execute', 'Target', 'World Direction', 'Scale Value', 'Force']);
  assert.equal(M.ports(n).find((p) => p.id === 'out0').x, 320);
  n.inputs.push('<img src=x>');
  assert.match(M.svg({ version: 1, nodes: [n], wires: [] }), /&lt;img src=x&gt;/);
});
test('Legacy Python stacks and loop bodies snap and move together while a child can be pulled away', () => {
  const d = M.empty(),
    loop = M.make('loop', 100, 100),
    body = M.make('py_input', 500, 500),
    next = M.make('py_return', 700, 700);
  d.nodes.push(loop, body, next);
  d.nodes.forEach((n) => delete n.program);
  M.move(d, body, 126, 150);
  assert.deepEqual([body.x, body.y], [124, 148]);
  M.move(d, next, 103, 100 + M.size(loop).h + 3);
  const before = { x: body.x, y: body.y, nextY: next.y };
  M.move(d, loop, 400, 400);
  assert.deepEqual([body.x, body.y, next.y], [before.x + 300, before.y + 300, before.nextY + 300]);
  M.move(d, body, 1000, 1000);
  M.move(d, loop, 500, 500);
  assert.deepEqual([body.x, body.y], [1000, 1000]);
  M.move(d, loop, M.coordinateLimit, M.coordinateLimit);
  assert.ok(d.nodes.every((n) => n.x <= M.coordinateLimit && n.y <= M.coordinateLimit));
  assert.doesNotThrow(() => M.svg(d));
});
test('the editor grid follows arbitrary viewports while exports are transparent and cropped to content', () => {
  const d = M.empty();
  d.nodes.push(M.make('cpu', 2500, 2000));
  const b = M.bounds(d);
  assert.ok(b.x > 2400 && b.w < 250 && b.h < 250);
  assert.match(
    M.svg(d, { grid: true, viewBox: '-30000 -20000 12000 8000' }),
    /data-diagram-grid x="-30000" y="-20000" width="12000" height="8000"/
  );
  assert.doesNotMatch(M.svg(d), /diagram-grid|<image|<script/);
  const exportSVG = M.svg(d);
  assert.match(exportSVG, new RegExp(`viewBox="${b.x} ${b.y} ${b.w} ${b.h}"`));
});
test('interactive viewports omit offscreen artwork without losing export content or connector variants', () => {
  const d = M.empty(),
    a = M.make('cpu', 100, 100),
    b = M.make('cpu', 5000, 3000);
  d.nodes.push(a, b);
  const cropped = M.svg(d, { interactive: true, viewBox: '0 0 500 500' });
  assert.match(cropped, new RegExp(a.id));
  assert.doesNotMatch(cropped, new RegExp(b.id));
  assert.match(M.svg(d), new RegExp(b.id));
  for (const end of ['rj45', 'fiber', 'usb', 'sata', 'power', 'atx', 'fan', 'hdmi']) {
    d.wires = [];
    M.connect(d, { x: 400, y: 500 }, { x: 800, y: 800 }, { start: end, end });
    assert.match(M.svg(d), new RegExp(`data-ending="${end}"`));
  }
});
test('each rendered diagram owns its paint servers, including identical hidden report and print copies', () => {
  const d = M.empty();
  d.nodes.push(M.make('rack'));
  const a = M.svg(d),
    b = M.svg(d),
    paint = (s) => [...s.matchAll(/<linearGradient id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(paint(a).length > 0);
  assert.ok(paint(a).every((id) => !paint(b).includes(id)));
  for (const svg of [a, b]) for (const id of paint(svg)) assert.ok(svg.includes(`url(#${id})`));
});
test('rack faces keep power on the back, preserve wires and seat compact plugs in connected jacks', () => {
  for (const [kind, c] of Object.entries(M.catalog())) {
    if (!c.rackSize) continue;
    const n = M.make(kind),
      d = { version: 1, nodes: [n], wires: [] };
    assert.equal(n.view, 'front');
    const front = M.svg(d);
    for (const p of M.ports(n).filter((p) => p.media === 'power'))
      assert.ok(!front.includes(`data-port="${p.id}"`), kind);
    if (kind === 'server') assert.doesNotMatch(front, /data-port=/);
    n.view = 'rear';
    const back = M.svg(d);
    for (const p of M.ports(n).filter((p) => p.media === 'power'))
      assert.ok(back.includes(`data-port="${p.id}"`), kind);
  }
  const a = M.make('server'),
    b = M.make('pdu', 600, 100),
    d = { version: 1, nodes: [a, b], wires: [] };
  assert.ok(M.ports(a).some((p) => p.id === 'POWER2'));
  M.connect(d, { node: a.id, port: 'POWER' }, { node: b.id, port: 'POWER1' });
  M.connect(d, { node: a.id, port: 'POWER2' }, { node: b.id, port: 'POWER2' });
  assert.equal(a.view, 'rear');
  assert.equal(b.view, 'rear');
  assert.equal(M.visibleWires(d).length, 2);
  assert.match(M.svg(d), /data-seated-plug="power"/);
  a.view = 'front';
  assert.equal(M.visibleWires(d).length, 0);
  assert.equal(d.wires.length, 2);
  a.view = 'rear';
  assert.equal(M.visibleWires(d).length, 2);
  d.wires[0].label = 'Primary power';
  d.wires[0].fontSize = 32;
  d.wires[0].labelRotation = -30;
  d.wires[0].labelOffsetX = 80;
  assert.match(M.svg(d), /rotate\(-30 /);
  assert.match(M.svg(d), /font-size="32"/);
  d.wires[0].fontSize = 97;
  assert.throws(() => M.normalize(d), /wire label/);
});
test('fences stay behind content and moved, resized, rotated labels keep their export bounds', () => {
  const d = M.empty(),
    text = M.make('text', 400, 300),
    f = M.make('fence', 200, 100),
    router = M.make('network_router', 450, 200);
  text.label = 'Related systems';
  text.fontSize = 64;
  text.labelRotation = 90;
  text.labelOffsetX = 140;
  f.fenceWidth = 900;
  f.fenceHeight = 700;
  d.nodes.push(text, router, f);
  const svg = M.svg(d),
    bounds = M.bounds(d);
  assert.ok(svg.indexOf(`data-node="${f.id}"`) < svg.indexOf(`data-node="${text.id}"`));
  assert.match(svg, /rotate\(90 /);
  assert.ok(bounds.h > 700);
  assert.equal(M.normalize(d).nodes[0].fontSize, 64);
  text.labelRotation = 181;
  assert.throws(() => M.normalize(d), /rotation/);
});

test('PSU panel has exactly two rows of twelve ATX contacts and a seated matching plug', () => {
  const psu = M.make('psu', 700, 100),
    board = M.make('motherboard', 100, 100);
  const d = { version: 1, nodes: [psu, board], wires: [] };
  const socket = M.svg(d).split('data-port="ATX24"')[1].split('data-port="CPU8"')[0];
  assert.equal((socket.match(/data-contact="/g) || []).length, 24);
  for (const row of [0, 1]) {
    assert.equal((socket.match(new RegExp(`data-contact-row="${row}"`, 'g')) || []).length, 12);
    for (let col = 0; col < 12; col++)
      assert.match(socket, new RegExp(`data-contact-row="${row}" data-contact-column="${col}"`));
  }
  M.connect(d, { node: psu.id, port: 'ATX24' }, { node: board.id, port: 'ATX24' });
  assert.equal((M.svg(d).match(/data-seated-plug="atx24"/g) || []).length, 2);
  const route = M.route(d, d.wires[0]);
  assert.ok(route[1].y > route[0].y, 'PSU cable leaves below the plug');
  assert.ok(route.at(-2).x > route.at(-1).x, 'motherboard plug approaches from the right');
  assert.ok(route[2].y >= route[1].y, 'route cannot double back through the PSU plug');
  assert.match(
    M.roundedPath([
      { x: 0, y: 0 },
      { x: 0, y: 40 },
      { x: 100, y: 40 }
    ]),
    /Q0 40/
  );
  assert.doesNotMatch(
    M.roundedPath([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 40 }
    ]),
    /NaN/
  );
});

test('automatic physical cable routes keep both port orientations even when sockets face away', () => {
  const original = M.catalog();
  const directions = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  try {
    for (const [a, da] of Object.entries(directions))
      for (const [b, db] of Object.entries(directions)) {
        M.setCatalog({
          ...original,
          socket: {
            label: 'Socket',
            group: 'Test',
            w: 40,
            h: 40,
            ports: [{ id: 'p', x: 20, y: 20, media: 'power', direction: a }]
          },
          socket2: {
            label: 'Socket',
            group: 'Test',
            w: 40,
            h: 40,
            ports: [{ id: 'p', x: 20, y: 20, media: 'power', direction: b }]
          }
        });
        for (const [x, y] of [
          [100, 100],
          [100, 500],
          [500, 100],
          [500, 500]
        ]) {
          const one = M.make('socket', 300, 300),
            two = M.make('socket2', x, y),
            d = { version: 1, nodes: [one, two], wires: [] };
          const w = M.connect(d, { node: one.id, port: 'p' }, { node: two.id, port: 'p' }),
            ps = M.route(d, w);
          assert.ok((ps[1].x - ps[0].x) * da[0] + (ps[1].y - ps[0].y) * da[1] > 0, `${a} -> ${b}`);
          assert.ok(
            (ps.at(-2).x - ps.at(-1).x) * db[0] + (ps.at(-2).y - ps.at(-1).y) * db[1] > 0,
            `${a} -> ${b}`
          );
        }
      }
  } finally {
    M.setCatalog(original);
  }
});
