const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js');
const R = require('../static/js/diagram-routing.js');
M.setCatalog(require('../static/diagram-catalog.json'));

test('patch panel has 24 numbered keystones and physically mirrored rear IDC terminals', () => {
  const n = M.make('patch_panel');
  const ps = M.ports(n);
  for (let i = 1; i <= 24; i++) {
    const front = ps.find((p) => p.id === 'ETH' + i);
    const rear = ps.find((p) => p.id === 'REAR' + i);
    assert.equal(front.x + rear.x, M.size(n).w);
    assert.equal(front.face, 'front');
    assert.equal(rear.face, 'rear');
  }
  const front = M.svg({ version: 1, nodes: [n], wires: [] });
  assert.match(front, /KEYSTONE PATCH PANEL/);
  assert.doesNotMatch(front, /IDC TERMINATIONS/);
  n.view = 'rear';
  const back = M.svg({ version: 1, nodes: [n], wires: [] });
  assert.match(back, /IDC TERMINATIONS/);
  assert.doesNotMatch(back, /data-port="ETH1"/);
  assert.match(back, /data-port="REAR24"/);
});

test('removing either rack brace opens the backplate and retains every U guide', () => {
  for (const [top, bottom] of [
    [true, true],
    [false, true],
    [true, false],
    [false, false]
  ]) {
    const n = M.make('rack');
    n.rackUnits = 12;
    n.rackTop = top;
    n.rackBottom = bottom;
    const svg = M.svg({ version: 1, nodes: [n], wires: [] });
    assert.equal(svg.includes('data-rack-backplate'), top && bottom);
    assert.equal(svg.includes('data-rack-support="top"'), top);
    assert.equal(svg.includes('data-rack-support="bottom"'), bottom);
    assert.equal((svg.match(/>12<\/text>/g) || []).length, 1);
    assert.equal((svg.match(/data-rack-unit=/g) || []).length, 12); // horizontal U guide, including open racks
  }
});

test('rack cables alternate colors; explicit and legacy colors survive normalization and bundles', () => {
  const d = M.empty(),
    a = M.make('switch', 100, 100),
    b = M.make('patch_panel', 100, 340);
  d.nodes.push(a, b);
  for (let i = 1; i <= 4; i++) M.connect(d, { node: a.id, port: 'ETH' + i }, { node: b.id, port: 'ETH' + i });
  assert.equal(new Set(d.wires.map((w) => w.color)).size, 4);
  assert.ok(d.wires.every((w) => w.autoColor));
  const custom = M.connect(
    d,
    { node: a.id, port: 'ETH5' },
    { node: b.id, port: 'ETH5' },
    { color: '#ff6633' }
  );
  assert.equal(custom.color, '#ff6633');
  assert.equal(custom.autoColor, undefined);
  custom.autoColor = false;
  assert.equal(M.normalize(d).wires.at(-1).color, '#ff6633');
  d.wires[0].autoColor = 'yes';
  assert.throws(() => M.normalize(d), /color mode/);
  delete d.wires[0].autoColor;
  d.wires.forEach((w) => {
    w.bends = [
      { x: 50, y: 180 },
      { x: 50, y: 300 }
    ];
  });
  const svg = M.svg(d);
  assert.ok((svg.match(/data-bundle-lane=/g) || []).length >= 5);
  const widths = [...svg.matchAll(/data-bundle-width="([\d.]+)"/g)].map((m) =>
    Number(m[1])
  );
  assert.ok(widths.length && widths.every((w) => w <= 12));
  assert.doesNotMatch(svg,/data-bundle-jacket/);
  assert.match(svg, /stroke="#ff6633"/);
});

test('nearby port selection resolves the closest visible connector rather than overlapping hit circles', () => {
  const n = M.make('switch', 100, 100),
    d = { version: 1, nodes: [n], wires: [] };
  const p = M.ports(n).find((p) => p.id === 'ETH1');
  assert.equal(M.hitPort(d, { x: n.x + p.x + 1, y: n.y + p.y + 1 }, 24).port, 'ETH1');
  assert.equal(M.hitPort(d, { x: n.x + p.x + 1, y: n.y + p.y + 13 }, 24).port, 'ETH2');
  const server = M.make('server', n.x, n.y);
  d.nodes.push(server);
  assert.equal(M.hitPort(d, { x: n.x + p.x, y: n.y + p.y }, 100, server.id), undefined);
  n.view = 'rear';
  assert.equal(M.hitPort(d, { x: n.x + p.x, y: n.y + p.y }, 12), undefined);
  const svg = M.svg(d, { interactive: true, unitsPerPixel: 2 });
  assert.match(svg, /data-port-hit=""[^>]*r="44"/);
});

test('segment dragging projects onto its perpendicular, preserves endpoints and handles diagonals', () => {
  const ps = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 300, y: 100 }
  ];
  assert.deepEqual(R.moveSegment(ps, 1, 40, 77), [
    { x: 140, y: 0 },
    { x: 140, y: 100 }
  ]);
  assert.deepEqual(R.moveSegment(ps, 0, 80, 30), [
    { x: 18, y: 0 },
    { x: 18, y: 30 },
    { x: 100, y: 30 },
    { x: 100, y: 100 }
  ]);
  const d = M.empty(),
    w = M.connect(d, { x: 0, y: 0 }, { x: 300, y: 0 });
  M.wireTools.moveSegment(d, w, 0, 99, 40);
  assert.deepEqual(w.from, { x: 0, y: 0 });
  assert.deepEqual(w.to, { x: 300, y: 0 });
  assert.deepEqual(w.bends, [
    { x: 18, y: 0 },
    { x: 18, y: 40 },
    { x: 282, y: 40 },
    { x: 282, y: 0 }
  ]);
  const bends = R.moveSegment(
    [
      { x: 0, y: 0 },
      { x: 100, y: 100 }
    ],
    0,
    20,
    -20
  );
  assert.ok(bends.some((p) => p.x > p.y));
  assert.throws(() => R.moveSegment(ps, 1, 2000000, 0), /drawing area/);
});

test('adding a bend projects onto the clicked segment and enforces the existing bend quota', () => {
  const ps = [
    { x: 10, y: 20 },
    { x: 300, y: 20 }
  ];
  assert.deepEqual(R.insertBend(ps, { x: 180, y: 23 }), [{ x: 180, y: 20 }]);
  const full = Array.from({ length: 34 }, (_, i) => ({ x: i * 20, y: 0 }));
  assert.throws(() => R.insertBend(full, { x: 11, y: 0 }), /32 bends/);
  const d = M.empty(),
    w = M.connect(d, ps[0], ps[1]);
  const svg = M.svg(d, { interactive: true, selectedWire: w.id });
  assert.match(svg, /data-wire-segment="0"/);
  assert.match(svg, /data-wire-end-hit=""[^>]*r="26"/);
});

test('program containers use a subtle tint and expose plain filled parameters for reading mode', () => {
  const d = M.empty(),
    n = M.make('py_if', 100, 100);
  n.program.values.condition = 'ready';
  d.nodes.push(n);
  const svg = M.svg(d);
  assert.match(svg, /data-program-interior=""/);
  assert.match(svg, /data-program-value=""/);
  assert.match(svg, />ready<\/text>/);
  assert.doesNotMatch(svg, /fill="#ffffff"/); // white is used only by text halos
  assert.match(svg, /<rect x="0" y="12" width="5"/);
});
