const test = require('node:test'),
  assert = require('node:assert/strict'),
  M = require('../static/js/diagram-model.js'),
  E = require('../static/js/diagram-electrical.js');
const catalog = require('../static/diagram-catalog.json');
M.setCatalog(catalog);
const ep = (n, p) => ({ node: n.id, port: p });
function connect(d, a, p, b, q, style) {
  return M.connect(d, ep(a, p), ep(b, q), style);
}
function mount(d,n,slot){const p=d.nodes.find(n=>n.kind==='us_panel'),pos=M.electrical.mount(n,p,slot);M.move(d,n,pos.x,pos.y);}
function circuit() {
  const d = M.empty(),
    panel = M.make('us_panel', 0, 0),
    b = M.make('us_breaker1'),
    lamp = M.make('us_light', 550, 80);
  d.nodes.push(panel, b, lamp);
  mount(d,b,1);
  connect(d, panel, 'NM1', lamp, 'NM1');
  connect(d, panel, 'NM1_BK', b, 'LOAD1');
  connect(d, panel, 'NM1_WH', panel, 'N1');
  connect(d, panel, 'NM1_G', panel, 'G1');
  connect(d, lamp, 'NM1_BK', lamp, 'H');
  connect(d, lamp, 'NM1_WH', lamp, 'N');
  connect(d, lamp, 'NM1_G', lamp, 'G');
  return { d, panel, b, lamp };
}
test('NM jacket exposes loose conductors; continuity needs the individual screw connections', () => {
  const { d, panel, b, lamp } = circuit();
  let s = E.settle(d, catalog);
  assert.equal(s.status.get(lamp.id).powered, true);
  const before = JSON.stringify(d),
    svg = M.svg(d);
  assert.equal(JSON.stringify(d), before);
  assert.match(svg, /data-nm-tail="black"/);
  assert.match(svg, /data-powered="true"/);
  M.remove(d, d.wires.find((w) => w.to.node === lamp.id && w.to.port === 'N').id);
  assert.equal(E.settle(d, catalog).status.get(lamp.id).powered, false);
  assert.equal(E.settle(d, catalog).status.get(lamp.id).live, true);
  assert.equal(b.switchState, 'on');
  const jacket = d.wires.find((w) => w.from.port === 'NM1');
  M.remove(d, jacket.id);
  assert.equal(d.wires.length, 0);
  assert.doesNotThrow(() => M.normalize(d));
});
test('three-way switches select common/travelers; either switch reverses the light', () => {
  const { d, panel, b, lamp } = circuit();
  M.remove(d, d.wires[0].id);
  const a = M.make('us_three_way', 450, 50),
    z = M.make('us_three_way', 700, 50);
  d.nodes.push(a, z);
  const jacket = connect(d, a, 'NM1', z, 'NM1');
  assert.equal(jacket.conductors, 3);
  connect(d, b, 'LOAD1', a, 'COM');
  connect(d, z, 'COM', lamp, 'H');
  connect(d, panel, 'N1', lamp, 'N');
  for (const n of [a, z]) {
    connect(d, n, 'NM1_BK', n, 'T1');
    connect(d, n, 'NM1_RD', n, 'T2');
  }
  for (const [x, y, on] of [
    ['on', 'on', true],
    ['off', 'on', false],
    ['off', 'off', true],
    ['on', 'off', false]
  ]) {
    a.switchState = x;
    z.switchState = y;
    assert.equal(E.settle(d, catalog).status.get(lamp.id).powered, on);
  }
  assert.equal(
    E.visible(
      d,
      a,
      catalog.us_three_way.ports.find((p) => p.id === 'NM1_RD'),
      catalog
    ),
    true
  );
});
test('hot-neutral and hot-ground shorts trip the branch and require OFF then ON reset', () => {
  for (const terminal of ['N2', 'G2']) {
    const { d, panel, b } = circuit();
    M.remove(d, d.wires[0].id);
    const sw = M.make('us_switch');
    d.nodes.push(sw);
    connect(d, b, 'LOAD1', sw, 'COM');
    const fault = connect(d, sw, 'OUT', panel, terminal);
    E.settle(d, catalog);
    assert.equal(b.switchState, 'tripped');
    assert.equal(panel.switchState, 'on');
    E.toggle(d, b.id, catalog);
    assert.equal(b.switchState, 'off');
    E.toggle(d, b.id, catalog);
    assert.equal(b.switchState, 'tripped');
    M.remove(d, fault.id);
    E.toggle(d, b.id, catalog);
    assert.equal(b.switchState, 'off');
    E.toggle(d, b.id, catalog);
    assert.equal(b.switchState, 'on');
  }
});
test('two-pole breakers occupy adjacent rows and supply opposite 120 V legs', () => {
  const d = M.empty(),
    p = M.make('us_panel', 0, 0),
    b = M.make('us_breaker2'),
    r = M.make('us_240', 500, 0);
  d.nodes.push(p, b, r);
  mount(d,b,1);
  connect(d, b, 'LOAD1', r, 'X');
  connect(d, b, 'LOAD2', r, 'Y');
  connect(d, p, 'N1', r, 'N');
  connect(d, p, 'G1', r, 'G');
  assert.equal(E.settle(d, catalog).status.get(r.id).volts, 240);
  assert.equal(E.settle(d, catalog).status.get(r.id).powered, true);
  const overlap = M.make('us_breaker1');
  d.nodes.push(overlap);
  assert.throws(() => mount(d,overlap,3), /occupied/);
  d.nodes.pop();
  b.slot = 'B11';
  assert.throws(() => M.normalize(d), /adjacent/);
});
test('faults isolate the affected branch, preserving another branch on the same service leg', () => {
  const d = M.empty(),
    p = M.make('us_panel', 0, 0),
    a = M.make('us_breaker1'),
    b = M.make('us_breaker1'),
    s = M.make('us_switch'),
    l = M.make('us_light');
  d.nodes.push(p, a, b, s, l);
  mount(d,a,1);
  mount(d,b,5);
  connect(d, a, 'LOAD1', s, 'COM');
  connect(d, s, 'OUT', p, 'G1');
  connect(d, b, 'LOAD1', l, 'H');
  connect(d, p, 'N1', l, 'N');
  const state = E.settle(d, catalog);
  assert.equal(a.switchState, 'tripped');
  assert.equal(b.switchState, 'on');
  assert.equal(p.switchState, 'on');
  assert.equal(state.status.get(l.id).powered, true);
  const f = connect(d, p, 'BUS2', p, 'N2');
  E.settle(d, catalog);
  assert.equal(p.switchState, 'tripped');
  M.remove(d, f.id);
  E.toggle(d, p.id, catalog);
  assert.equal(p.switchState, 'off');
  E.toggle(d, p.id, catalog);
  assert.equal(p.switchState, 'on');
});
test('single-pole switches, main breaker and overloads interrupt power', () => {
  const { d, panel, b, lamp } = circuit();
  lamp.watts = 2400;
  b.amps = 15;
  E.settle(d, catalog);
  assert.equal(b.switchState, 'tripped');
  lamp.watts = 60;
  E.toggle(d, b.id, catalog);
  assert.equal(b.switchState, 'off');
  E.toggle(d, b.id, catalog);
  assert.equal(b.switchState, 'on');
  assert.equal(E.solve(d, catalog).status.get(lamp.id).powered, true);
  M.remove(d, d.wires[0].id);
  const sw = M.make('us_switch');
  d.nodes.push(sw);
  connect(d, b, 'LOAD1', sw, 'COM');
  connect(d, sw, 'OUT', lamp, 'H');
  connect(d, panel, 'N1', lamp, 'N');
  assert.equal(E.solve(d, catalog).status.get(lamp.id).powered, true);
  E.toggle(d, sw.id, catalog);
  assert.equal(E.solve(d, catalog).status.get(lamp.id).powered, false);
  E.toggle(d, sw.id, catalog);
  E.toggle(d, panel.id, catalog);
  assert.equal(E.solve(d, catalog).status.get(lamp.id).powered, false);
});
test('AC cords are black, thick, retain rail routes and label each end with the other device', () => {
  const d = M.empty(),
    s = M.make('server', 150, 100),
    p = M.make('pdu', 150, 300);
  s.label = 'Server <A>';
  p.label = 'PDU classroom';
  d.nodes.push(s, p);
  const w = connect(d, s, 'POWER', p, 'POWER1', { color: '#ff0000', pattern: 'striped', width: 0.5 });
  assert.equal(w.color, '#15191f');
  assert.equal(w.width, 4);
  assert.equal(w.pattern, 'solid');
  const route = M.route(d, w);
  const svg = M.svg(d);
  assert.equal((svg.match(/data-ac-label=/g) || []).length, 2);
  assert.match(svg, /Server &lt;A&gt;/);
  assert.match(svg, /PDU classroom/);
  w.color = '#123456';
  w.pattern = 'striped';
  const cleaned = M.normalize(d);
  assert.equal(cleaned.wires[0].color, '#15191f');
  assert.deepEqual(M.route(cleaned, cleaned.wires[0]), route);
});
test('duplex live indication requires hot potential and AC supply propagates through PDU/UPS ports', () => {
  const { d, panel, b } = circuit();
  M.remove(d, d.wires[0].id);
  const r = M.make('us_duplex'),
    pdu = M.make('pdu'),
    server = M.make('server');
  d.nodes.push(r, pdu, server);
  connect(d, b, 'LOAD1', r, 'H1');
  connect(d, panel, 'N1', r, 'N1');
  connect(d, panel, 'G1', r, 'G');
  connect(d, r, 'AC1', pdu, 'INPUT');
  connect(d, pdu, 'POWER1', server, 'POWER');
  const state = E.settle(d, catalog);
  assert.equal(state.status.get(r.id).live, true);
  assert.equal(state.status.get(server.id).powered, true);
  assert.match(M.svg(d), /data-electrical-live=/);
  assert.match(M.svg(d), /data-seated-plug="nema5"/);
  const neutral = d.wires.find((w) => w.to.node === r.id && w.to.port === 'N1');
  M.remove(d, neutral.id);
  const open = E.solve(d, catalog);
  assert.equal(open.status.get(r.id).fault, 'Open neutral');
  assert.equal(open.status.get(server.id)?.powered, undefined);
});
test('the 100 A main trips on combined same-leg lamp load when branches are within their ratings', () => {
  const d = M.empty(),
    p = M.make('us_panel', 0, 0);
  d.nodes.push(p);
  for (const [i, slot] of [1, 2, 5, 6, 9, 10].entries()) {
    const b = M.make('us_breaker1'),
      l = M.make('us_light', 500, i * 230);
    l.watts = 2400;
    d.nodes.push(b, l);
    Object.assign(b, E.mount(b, p, slot, catalog));
    connect(d, b, 'LOAD1', l, 'H');
    connect(d, p, 'N' + (i + 1), l, 'N');
  }
  E.settle(d, catalog);
  assert.equal(p.switchState, 'tripped');
  assert.ok(d.nodes.filter(E.breaker).every((n) => n.switchState === 'on'));
});
test('invalid electrical data and mismatched media fail without executing any source', () => {
  const { d, panel, lamp } = circuit();
  const bad = M.clone(d);
  bad.nodes[0].switchState = 'javascript:alert(1)';
  assert.throws(() => M.normalize(bad), /state/);
  assert.throws(() => connect(d, panel, 'NM2', lamp, 'NM2_BK'), /NM|conductors/);
  assert.throws(() => connect(d, panel, 'BUS1', d.nodes[1], 'LINE1'), /bus/);
  const free = M.make('us_switch');
  d.nodes.push(free);
  assert.throws(() => connect(d, free, 'NM1_BK', free, 'COM'), /jacket first/);
  const w = d.wires[0];
  w.conductors = 4;
  assert.throws(() => M.normalize(d), /conductors/);
});
