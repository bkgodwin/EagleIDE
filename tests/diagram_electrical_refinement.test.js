const test = require('node:test'),
  assert = require('node:assert/strict'),
  M = require('../static/js/diagram-model.js'),
  E = require('../static/js/diagram-electrical.js');
const catalog = require('../static/diagram-catalog.json');
M.setCatalog(catalog);
const ep = (n, p) => ({ node: n.id, port: p }),
  wire = (d, a, p, b, q) => M.connect(d, ep(a, p), ep(b, q));
function threeWay(crossed = false, reversed = false) {
  const d = M.empty(),
    p = M.make('us_panel', 0, 0),
    breaker = M.make('us_breaker1'),
    a = M.make('us_three_way', 800, 0),
    b = M.make('us_three_way', 1240, 0),
    lamp = M.make('us_light', 1240, 420);
  d.nodes.push(p, breaker, a, b, lamp);
  Object.assign(breaker, M.electrical.mount(breaker, p, 1));
  wire(d, p, 'NM1', a, 'NM1');
  if (reversed) wire(d, b, 'NM1', a, 'NM2');
  else wire(d, a, 'NM2', b, 'NM1');
  wire(d, b, 'NM2', lamp, 'NM1');
  for (const [x, s, y, t] of [
    [p, 'NM1_BK', breaker, 'LOAD1'],
    [p, 'NM1_WH', p, 'N1'],
    [p, 'NM1_G', p, 'G1'],
    [a, 'NM1_BK', a, 'COM'],
    [a, 'NM2_BK', a, 'T1'],
    [a, 'NM2_RD', a, 'T2'],
    [b, 'NM1_BK', b, crossed ? 'T2' : 'T1'],
    [b, 'NM1_RD', b, crossed ? 'T1' : 'T2'],
    [b, 'NM2_BK', b, 'COM'],
    [lamp, 'NM1_BK', lamp, 'H'],
    [lamp, 'NM1_WH', lamp, 'N'],
    [lamp, 'NM1_G', lamp, 'G']
  ])
    wire(d, x, s, y, t);
  for (const n of [a, b])
    for (const lead of ['NM1', 'NM2']) {
      wire(d, n, lead + '_WH', n, 'N');
      wire(d, n, lead + '_G', n, 'G');
    }
  return { d, p, breaker, a, b, lamp };
}
test('complete NM three-way circuits work in all positions, with crossed travelers and reversed cable drawing direction', () => {
  for (const crossed of [false, true])
    for (const reversed of [false, true]) {
      let { d, a, b, lamp, breaker } = threeWay(crossed, reversed);
      for (const [x, y] of [
        ['on', 'on'],
        ['off', 'on'],
        ['off', 'off'],
        ['on', 'off'],
        ['on', 'on']
      ]) {
        d.nodes.find((n) => n.id === a.id).switchState = x;
        d.nodes.find((n) => n.id === b.id).switchState = y;
        d = M.normalize(d);
        assert.equal(M.electrical.solve(d).status.get(lamp.id).powered, (x === y) !== crossed);
        assert.equal(d.nodes.find((n) => n.id === breaker.id).switchState, 'on');
      }
      for (let i = 0; i < 12; i++) {
        const before = M.electrical.solve(d).status.get(lamp.id).powered;
        M.electrical.toggle(d, i % 2 ? a.id : b.id);
        assert.equal(M.electrical.solve(d).status.get(lamp.id).powered, !before);
      }
    }
});
test('neutral and ground terminals branch without relaxing hot, traveler or AC socket occupancy', () => {
  const { d, a, b, lamp } = threeWay();
  assert.equal(d.wires.filter((w) => w.to.node === a.id && w.to.port === 'N').length, 2);
  const another = M.make('us_light', 1700, 0);
  d.nodes.push(another);
  wire(d, a, 'N', another, 'N');
  wire(d, a, 'G', another, 'G');
  assert.doesNotThrow(() => M.normalize(d));
  assert.throws(() => wire(d, a, 'COM', another, 'H'), /already has/);
  assert.equal(M.electrical.canBranch(M.ports(a).find((p) => p.id === 'N')), true);
});
test('breakout rows are distinct and panel routes avoid the center bus and adjacent breaker faces', () => {
  const { d, p } = threeWay();
  for (const n of d.nodes) {
    const groups = M.ports(n)
      .filter((p) => p.media === 'romex')
      .map((e) => M.ports(n).filter((p) => p.breakoutOf === e.id));
    for (const ps of groups) for (let i = 1; i < ps.length; i++) assert.ok(ps[i].y - ps[i - 1].y >= 22);
  }
  for (const w of d.wires.filter(
    (w) =>
      M.electrical.cable(d, w) === 'conductor' &&
      [w.from, w.to].every((e) => {
        const n = d.nodes.find((n) => n.id === e.node);
        return n.id === p.id || n.parent === p.id;
      })
  )) {
    const points = M.route(d, w);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      assert.ok(a.x === b.x || a.y === b.y);
      const cross =
        a.x === b.x
          ? a.x > 298 && a.x < 322 && Math.max(a.y, b.y) > 250 && Math.min(a.y, b.y) < 520
          : a.y > 250 && a.y < 520 && Math.max(a.x, b.x) > 298 && Math.min(a.x, b.x) < 322;
      assert.equal(cross, false, 'conductor must use a gutter, not the center spine');
    }
  }
  const svg = M.svg(d);
  assert.doesNotMatch(
    svg,
    /data-bundle=/,
    'individual electrical leads must not be replaced by cable-count overlays'
  );
  assert.match(svg, /Neutral · WH/);
  assert.match(svg, /data-printed-label/);
});
test('manual wire bends snap to the 20-unit grid and deleting a bend preserves the wire and its endpoints', () => {
  const d = M.empty(),
    w = M.connect(d, { x: 3, y: 7 }, { x: 403, y: 207 });
  M.wireTools.insertBend(d, w, { x: 153, y: 111 });
  assert.ok(w.bends.every((p) => p.x % 20 === 0 && p.y % 20 === 0));
  const old = [{ ...w.from }, { ...w.to }],
    count = w.bends.length;
  M.wireTools.removeBend(w, 0);
  assert.equal(w.bends.length, count - 1);
  assert.deepEqual([w.from, w.to], old);
  assert.equal(d.wires.length, 1);
  assert.throws(() => M.wireTools.removeBend(w, 99), /existing bend/);
  assert.deepEqual(M.wireTools.snapPoint({ x: -31, y: 51 }), { x: -40, y: 60 });
});
test('NM jackets leave the enclosure and route around its outside instead of crossing the panel front', () => {
  const { d, p } = threeWay();
  const w = d.wires.find((w) => M.electrical.cable(d, w) === 'romex' && w.from.node === p.id),
    points = M.route(d, w);
  for (let i = 2; i < points.length - 1; i++) {
    const a = points[i - 1],
      b = points[i];
    assert.ok(a.x === b.x || a.y === b.y);
    const cross =
      a.x === b.x
        ? a.x > p.x && a.x < p.x + 620 && Math.max(a.y, b.y) > p.y && Math.min(a.y, b.y) < p.y + 760
        : a.y > p.y && a.y < p.y + 760 && Math.max(a.x, b.x) > p.x && Math.min(a.x, b.x) < p.x + 620;
    assert.equal(cross, false, 'only the entry stub may cross the panel edge');
  }
});
