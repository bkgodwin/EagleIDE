const test = require('node:test'),
  assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js'),
  C = require('../static/js/diagram-cables.js'),
  R = require('../static/js/diagram-routing.js');
M.setCatalog(require('../static/diagram-catalog.json'));
function dense() {
  const d = M.empty(),
    rack = M.make('rack', 100, 100),
    panel = M.make('patch_panel'),
    sw = M.make('switch');
  rack.rackUnits = 10;
  Object.assign(panel, { parent: rack.id, slot: 'U9' });
  Object.assign(sw, { parent: rack.id, slot: 'U8' });
  d.nodes.push(rack, panel, sw);
  for (let i = 1; i <= 24; i++)
    M.connect(d, { node: panel.id, port: 'ETH' + i }, { node: sw.id, port: 'ETH' + i });
  return M.normalize(d);
}
test('automatic rack identities use all solids then all distinct color pairs before cycling', () => {
  assert.equal(C.cycleLength, 34);
  const keys = new Set();
  for (let i = 0; i < C.cycleLength; i++) {
    const s = C.automatic(i);
    keys.add(s.pattern + ':' + [s.color, s.color2].sort().join(':'));
    if (i < 6) {
      assert.equal(s.pattern, 'solid');
      assert.ok(!['#ffffff', '#000000'].includes(s.color));
    } else {
      assert.equal(s.pattern, 'striped');
      assert.notEqual(s.color, s.color2);
    }
  }
  assert.equal(keys.size, 34);
  assert.deepEqual(C.automatic(34), C.automatic(0));
  assert.ok([...keys].some((k) => k.includes('#000000:#ffffff')));
  const d = dense();
  assert.equal(d.wires.filter((w) => w.pattern === 'solid').length, 6);
  assert.equal(d.wires.filter((w) => w.pattern === 'striped').length, 18);
});
test('24 patch leads occupy compact strands without a bundle background or dropped members', () => {
  let d = dense();
  d.nodes[2].slot = 'U5';
  d = M.normalize(d);
  const routes = new Map(d.wires.map((w) => [w.id, M.route(d, w)])),
    layout = R.bundleLayout(d.wires, routes);
  assert.equal(layout.routes.size, 24);
  assert.ok(layout.groups.length);
  assert.ok(layout.groups.every((g) => g.width <= 12));
  for (const w of d.wires) {
    const route = layout.routes.get(w.id);
    assert.deepEqual(route[0], M.point(d, w.from));
    assert.deepEqual(route.at(-1), M.point(d, w.to));
    assert.ok(route.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  }
  const svg = M.svg(d, { wireView: 'detailed' });
  assert.doesNotMatch(svg, /data-bundle-jacket/);
  assert.equal((svg.match(/data-bundle-lane=/g) || []).length, 24);
  assert.equal((svg.match(/data-cable-border=/g) || []).length, 24);
  assert.equal((svg.match(/data-cable-secondary=/g) || []).length, 18);
  assert.equal((svg.match(/data-link-light="on"/g) || []).length, 24);
  assert.match(M.svg(d, { interactive: true, selectedWire: d.wires[12].id }), /data-wire-highlight/);
});
test('two-color strokes retain dash styles, transparent exports and unique bounded masks', () => {
  const d = M.empty();
  for (const dash of ['solid', 'dashed', 'dotted'])
    M.connect(
      d,
      { x: 10, y: 10 + d.wires.length * 40 },
      { x: 300, y: 10 + d.wires.length * 40 },
      { color: '#ffffff', color2: '#000000', pattern: 'striped', width: 0.5, dash }
    );
  const first = M.svg(d),
    second = M.svg(d);
  assert.equal((first.match(/data-cable-secondary=/g) || []).length, 3);
  const ids = (s) => [...s.matchAll(/<mask id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids(first).length, 2);
  assert.ok(ids(first).every((id) => !ids(second).includes(id)));
  assert.doesNotMatch(first, /data-diagram-grid/);
  for (const [key, value] of [
    ['pattern', 'html'],
    ['color2', 'url(x)'],
    ['width', 0.1]
  ]) {
    const bad = M.clone(d);
    bad.wires[0][key] = value;
    assert.throws(() => M.normalize(bad));
  }
});
test('patch labels are shared by numbered front/rear ports and user text is escaped on server plates', () => {
  const d = dense(),
    panel = d.nodes[1];
  panel.portLabels = { 1: 'Office A', 24: '<Lab>' };
  assert.match(M.ports(panel).find((p) => p.id === 'REAR1').label, /Office A/);
  assert.match(M.svg(d), /Office A/);
  panel.view = 'rear';
  assert.match(M.svg(d), /&lt;Lab&gt;/);
  const server = M.make('server');
  server.label = '<script>Lab server</script>';
  d.nodes.push(server);
  assert.match(M.svg(d), /data-server-name/);
  assert.doesNotMatch(M.svg(d), /<script>/);
  for (const value of [[], { 25: 'Bad' }, { 1: 'x'.repeat(33) }, { 1: 'two\nlines' }]) {
    panel.portLabels = value;
    assert.throws(() => M.normalize(d), /patch panel/);
  }
});

test('fragmented shared routes retain source paths without unbounded SVG expansion', () => {
  const wires = Array.from({ length: 200 }, (_, i) => ({ id: 'w' + i, width: 1 }));
  const routes = new Map(
    wires.map((w, i) => [w.id, Array.from({ length: 34 }, (_, j) => ({ x: i * 17 + j * 5, y: 0 }))])
  );
  const result = R.bundleLayout(wires, routes);
  assert.equal(result.groups.length, 0);
  assert.equal(result.routes, routes);
  assert.equal(result.widths.size, 0);
});
