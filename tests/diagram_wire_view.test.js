const test = require('node:test'),
  assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js'),
  V = require('../static/js/diagram-wire-view.js');
M.setCatalog(require('../static/diagram-catalog.json'));
function rackDoc(adjacent = true) {
  const d = M.empty(),
    r = M.make('rack', 100, 100),
    p = M.make('patch_panel'),
    s = M.make('switch');
  r.rackUnits = 10;
  p.parent = r.id;
  p.slot = 'U9';
  s.parent = r.id;
  s.slot = adjacent ? 'U8' : 'U5';
  d.nodes.push(r, p, s);
  for (let i = 1; i <= 24; i++)
    M.connect(d, { node: p.id, port: 'ETH' + i }, { node: s.id, port: 'ETH' + i });
  return M.normalize(d);
}
const length = (ps) => ps.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - ps[i].x, p.y - ps[i].y), 0);
test('adjacent patch leads take short curved routes with unchanged source and correctly seated endpoints', () => {
  const d = rackDoc(),
    before = JSON.stringify(d);
  let saved = 0,
    display = 0;
  for (const w of d.wires) {
    const ps = M.displayRoute(d, w);
    assert.deepEqual(ps[0], M.point(d, w.from));
    assert.deepEqual(ps.at(-1), M.point(d, w.to));
    assert.equal(ps.length, 13);
    display += length(ps);
    saved += length(M.route(d, w));
  }
  assert.ok(display < saved * 0.5);
  const svg = M.svg(d);
  assert.equal((svg.match(/data-patch-cord=/g) || []).length, 24);
  assert.doesNotMatch(svg, /data-cable-trunk/);
  assert.equal(JSON.stringify(d), before);
});
test('only automatic front-facing neighboring networking gear uses direct patch leads', () => {
  const d = rackDoc(false),
    w = d.wires[0];
  assert.deepEqual(M.displayRoute(d, w), M.route(d, w));
  w.bends = [
    { x: 20, y: 50 },
    { x: 30, y: 50 }
  ];
  assert.deepEqual(M.displayRoute(d, w), M.route(d, w));
  d.nodes[2].slot = 'U8';
  let n = M.normalize(d);
  n.wires[0].bends = [];
  n.nodes[1].view = 'rear';
  assert.deepEqual(M.displayRoute(n, n.wires[0]), M.route(n, n.wires[0]));
});
test('Clean view combines long shared runs; Detailed view restores every strand without mutating diagrams', () => {
  const d = rackDoc(false),
    before = JSON.stringify(d),
    clean = M.svg(d),
    detail = M.svg(d, { wireView: 'detailed' });
  assert.match(clean, /data-cable-trunk=/);
  assert.match(clean, /12 cables/);
  assert.doesNotMatch(detail, /data-cable-trunk/);
  assert.equal((detail.match(/data-bundle-lane=/g) || []).length, 24);
  assert.equal(JSON.stringify(d), before);
  assert.ok(clean.length < detail.length);
  const trace = M.traceSVG(d, d.wires[11].id);
  assert.match(trace, /data-connection-trace=/);
  assert.equal((trace.match(/data-trace-end=/g) || []).length, 2);
  assert.match(M.connectionLabel(d, d.wires[11]), /Port 12.*ETH12/);
});
test('crossing gaps are transparent, bounded and scoped to each SVG render', () => {
  const d = rackDoc();
  d.wires = d.wires.slice(0, 2);
  d.wires[0].to.port = 'ETH24';
  d.wires[1].to.port = 'ETH1';
  const first = M.svg(d),
    second = M.svg(d);
  assert.match(first, /data-wire-crossing=/);
  const ids = (s) => [...s.matchAll(/<mask id="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ids(first).every((id) => !ids(second).includes(id)));
  assert.ok((first.match(/data-wire-crossing=/g) || []).length <= 512);
  assert.doesNotMatch(first, /fill="#b4cfe2"/);
});
