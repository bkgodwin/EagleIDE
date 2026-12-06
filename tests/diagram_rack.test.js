const test = require('node:test'),
  assert = require('node:assert/strict');
const M = require('../static/js/diagram-model.js'),
  catalog = require('../static/diagram-catalog.json');
M.setCatalog(catalog);

test('19-inch geometry uses 1.75-inch U pitch, EIA hole centers and chassis clearance', () => {
  const g = M.rackGeometry(),
    width = catalog.switch.w;
  assert.ok(Math.abs(width / g.unit - 19 / 1.75) < 0.002);
  assert.ok(Math.abs(((width - 2 * catalog.rack.holeOffset) / width) * 19 - 18.312) < 0.002);
  assert.deepEqual(catalog.rack.holeRows, [4.89, 17.13, 29.37]);
  for (const spec of Object.values(catalog).filter((s) => s.rackSize)) {
    assert.equal(spec.w, width);
    assert.ok(Math.abs(spec.rackSize * g.unit - spec.h - 0.62) < 0.001);
    for (const p of spec.ports)
      assert.ok(p.x >= 16 && p.x <= width - 16 && p.y >= 4 && p.y <= spec.h - 4, `${spec.label}: ${p.id}`);
  }
  const rack = M.make('rack', 100, 100),
    gear = M.make('switch'),
    d = M.empty();
  rack.rackUnits = 42;
  d.nodes.push(rack, gear);
  const first = M.rackPosition(rack, 1, 1),
    last = M.rackPosition(rack, 42, 1);
  M.move(d, gear, first.x, first.y);
  assert.equal(gear.slot, 'U1');
  M.move(d, gear, last.x, last.y);
  assert.equal(gear.slot, 'U42');
  const svg = M.svg(M.normalize(d));
  assert.equal((svg.match(/data-rack-unit=/g) || []).length, 42);
  const holes = [...svg.matchAll(/data-rack-hole="" data-hole-x="([\d.]+)" data-hole-y="([\d.]+)"/g)].map(
    (m) => ({ x: Number(m[1]), y: Number(m[2]) })
  );
  const fasteners = [
    ...svg.matchAll(/data-equipment-fastener="" data-hole-x="([\d.]+)" data-hole-y="([\d.]+)"/g)
  ].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  for (const p of fasteners)
    assert.ok(
      holes.some(
        (h) =>
          Math.abs(h.x - (gear.x - rack.x + p.x)) < 0.001 && Math.abs(h.y - (gear.y - rack.y + p.y)) < 0.001
      )
    );
});

test('switch banks hold eight jacks and patch apertures are individual evenly spaced keystones', () => {
  for (const kind of ['switch', 'core_switch']) {
    const n = M.make(kind),
      d = { version: 1, nodes: [n], wires: [] },
      count = kind === 'switch' ? 3 : 6;
    const svg = M.svg(d);
    assert.equal((svg.match(/data-port-count="8"/g) || []).length, count);
    assert.equal(M.ports(n).filter((p) => p.media === 'fiber').length, 4);
    for (let bank = 0; bank < count; bank++) {
      const ps = M.ports(n)
        .filter((p) => p.id.startsWith('ETH'))
        .slice(bank * 8, bank * 8 + 8);
      assert.equal(new Set(ps.map((p) => p.x)).size, 4);
      assert.equal(new Set(ps.map((p) => p.y)).size, 2);
    }
  }
  const n = M.make('patch_panel'),
    ps = M.ports(n).filter((p) => p.face === 'front');
  assert.equal(ps.length, 24);
  assert.ok(ps[0].x < 30 && ps.at(-1).x > 340);
  for (let i = 2; i < 24; i++) assert.ok(Math.abs(ps[i].x - ps[i - 1].x - (ps[1].x - ps[0].x)) < 0.02);
  const svg = M.svg({ version: 1, nodes: [n], wires: [] });
  assert.equal((svg.match(/data-rack-jack="rj45"/g) || []).length, 24);
  assert.doesNotMatch(svg, /data-port-bank/);
});

test('all rack gear uses one chassis family, keeps rear power and server redundant PSU bays', () => {
  for (const [kind, spec] of Object.entries(catalog).filter(([, s]) => s.rackSize)) {
    const n = M.make(kind),
      d = { version: 1, nodes: [n], wires: [] };
    assert.match(M.svg(d), /data-rack-family="eagle"/);
    for (const p of M.ports(n).filter((p) => p.media === 'power')) assert.equal(p.face, 'rear');
    n.view = 'rear';
    assert.match(M.svg(d), new RegExp('data-rack-face="' + kind + '-rear"'));
    if (kind === 'server') assert.equal((M.svg(d).match(/data-redundant-psu=/g) || []).length, 2);
  }
});
