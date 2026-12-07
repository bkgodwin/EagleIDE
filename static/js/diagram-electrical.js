/* Bounded, ideal split-phase classroom circuits. No browser execution or timers. */
(function (root) {
  'use strict';
  const kind = (n) => n?.kind?.startsWith('us_'),
    breaker = (n) => /^us_breaker[12]$/.test(n?.kind),
    key = (n, p) => n + ':' + p,
    colors = { black: '#171c23', white: '#ffffff', ground: '#b8753b', red: '#ce303c' };
  const canBranch = (p) => p?.media === 'electrical' && p.multi === true;
  const ports = (n, catalog) =>
    breaker(n) && n.parent && Number(n.slot?.slice(1)) % 2 === 1
      ? catalog[n.kind].ports.map((p) => ({
          ...p,
          x: catalog[n.kind].w - p.x,
          direction: p.direction === 'left' ? 'right' : p.direction === 'right' ? 'left' : p.direction
        }))
      : catalog[n.kind].ports;
  function endpoint(doc, e, catalog) {
    const n = doc.nodes.find((n) => n.id === e.node);
    return { n, p: n && catalog[n.kind].ports.find((p) => p.id === e.port) };
  }
  function cable(doc, w, catalog) {
    const ends = [w.from, w.to].map((e) => endpoint(doc, e, catalog));
    if (ends.some(({ p }) => p?.media === 'romex')) return 'romex';
    if (ends.some(({ p }) => p?.media === 'electrical')) return 'conductor';
    if (ends.some(({ n, p }) => p?.media === 'power' && (p.ac || catalog[n.kind].rackSize))) return 'ac';
    return '';
  }
  function conductors(doc, w, catalog) {
    if (w.conductors) return w.conductors;
    const ns = [w.from, w.to].map((e) => endpoint(doc, e, catalog).n);
    return ns.every((n) => n?.kind === 'us_three_way') || ns.some((n) => n?.kind === 'us_240') ? 3 : 2;
  }
  function sheath(doc, node, port) {
    return doc.wires.find((w) => [w.from, w.to].some((e) => e.node === node && e.port === port));
  }
  function visible(doc, n, p, catalog) {
    if (p.mountedHidden && n.parent) return false;
    if (!p.breakoutOf) return true;
    const w = sheath(doc, n.id, p.breakoutOf);
    return !!w && (p.conductor !== 'red' || conductors(doc, w, catalog) === 3);
  }
  function style(doc, w, catalog) {
    const type = cable(doc, w, catalog);
    if (type === 'ac')
      return {
        color: '#15191f',
        width: Math.max(4, w.width || 1),
        pattern: 'solid',
        dash: 'solid',
        autoColor: false,
        start: 'none',
        end: 'none'
      };
    if (type === 'romex')
      return {
        color: '#dfbc6e',
        width: 6,
        pattern: 'solid',
        dash: 'solid',
        autoColor: false,
        start: 'none',
        end: 'none'
      };
    if (type === 'conductor') {
      const ps = [w.from, w.to].map((e) => endpoint(doc, e, catalog).p),
        p = ps.find((p) => p?.breakoutOf) || ps.find((p) => p?.conductor);
      return {
        color: colors[p?.conductor] || colors.black,
        width: 2,
        pattern: 'solid',
        start: 'none',
        end: 'none',
        autoColor: false
      };
    }
    return null;
  }
  function connection(doc, w, catalog) {
    const ends = [w.from, w.to].map((e) => endpoint(doc, e, catalog));
    for (const media of ['electrical', 'romex'])
      if (ends.some(({ p }) => p?.media === media) && !ends.every(({ p }) => p?.media === media))
        throw Error(
          media === 'romex'
            ? 'Connect NM cable entries to each other. Then wire the exposed conductors to screw terminals.'
            : 'Connect conductors to screw terminals or exposed conductors. Use an NM entry for the sheathed cable.'
        );
    if (w.conductors !== undefined && (cable(doc, w, catalog) !== 'romex' || ![2, 3].includes(w.conductors)))
      throw Error('NM cables use two or three insulated conductors plus ground');
    for (const { n, p } of ends)
      if (p?.breakoutOf && !visible(doc, n, p, catalog))
        throw Error('Connect the NM jacket first; this conductor is not exposed');
    if (ends.some(({ n, p }) => n?.parent && p?.mountedHidden))
      throw Error(
        'Mounted breakers receive line power from the bus. Remove manual line connections before mounting.'
      );
  }
  function mount(n, panel, position, catalog) {
    const poles = catalog[n.kind].poles,
      row = Math.floor((position - 1) / 2),
      side = (position - 1) % 2;
    if (!poles || !Number.isInteger(position) || position < 1 || position > 12 || row + poles > 6)
      throw Error('Choose a free breaker position; a two-pole breaker needs two adjacent rows on one side');
    return {
      x: panel.x + catalog.us_panel.breakerX + side * catalog.us_panel.breakerColumn,
      y: panel.y + catalog.us_panel.breakerY + row * catalog.us_panel.breakerPitch,
      parent: panel.id,
      slot: 'B' + position
    };
  }
  function init(n) {
    if (['us_switch', 'us_three_way', 'us_panel'].includes(n.kind) || breaker(n)) n.switchState ??= 'on';
    if (breaker(n)) n.amps ??= n.kind === 'us_breaker2' ? 30 : 20;
    if (n.kind === 'us_light') n.watts ??= 60;
  }
  function validateNode(n) {
    init(n);
    const switched = ['us_switch', 'us_three_way', 'us_panel'].includes(n.kind) || breaker(n);
    if (
      n.switchState !== undefined &&
      (!switched ||
        !['on', 'off', ...(breaker(n) || n.kind === 'us_panel' ? ['tripped'] : [])].includes(n.switchState))
    )
      throw Error('Invalid electrical switch state');
    if (n.amps !== undefined && (!breaker(n) || ![15, 20, 30, 40, 50, 60].includes(n.amps)))
      throw Error('Choose a supported breaker rating');
    if (
      n.watts !== undefined &&
      (n.kind !== 'us_light' || !Number.isFinite(n.watts) || n.watts < 1 || n.watts > 2400)
    )
      throw Error('Lamp power must be between 1 and 2400 W');
    if (n.watts !== undefined) n.watts = Math.round(n.watts * 100) / 100;
  }
  function solve(doc, catalog) {
    const parent = new Map(),
      edges = new Map(),
      status = new Map(),
      trips = new Set(),
      sources = [],
      panels = doc.nodes.filter((n) => n.kind === 'us_panel');
    function find(k) {
      if (!parent.has(k)) parent.set(k, k);
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r);
      while (parent.get(k) !== k) {
        const next = parent.get(k);
        parent.set(k, r);
        k = next;
      }
      return r;
    }
    function join(a, b, owner = '') {
      parent.set(find(a), find(b));
      for (const [p, q] of [
        [a, b],
        [b, a]
      ]) {
        if (!edges.has(p)) edges.set(p, []);
        edges.get(p).push({ to: q, owner });
      }
    }
    const link = (n, a, b, owner) => join(key(n.id, a), key(n.id, b), owner);
    for (const n of doc.nodes) {
      if (!kind(n)) continue;
      for (const p of catalog[n.kind].ports) if (p.media === 'electrical') find(key(n.id, p.id));
      if (n.kind === 'us_duplex') {
        link(n, 'H1', 'H2');
        link(n, 'N1', 'N2');
      }
      if (n.kind === 'us_switch' && n.switchState !== 'off') link(n, 'COM', 'OUT');
      if (n.kind === 'us_three_way') link(n, 'COM', n.switchState === 'off' ? 'T2' : 'T1');
      if (n.kind === 'us_junction')
        for (const prefix of ['B', 'N', 'G']) for (let i = 2; i <= 4; i++) link(n, prefix + '1', prefix + i);
      if (n.kind === 'us_splice') for (let i = 2; i <= 5; i++) link(n, 'P1', 'P' + i);
      if (n.kind === 'us_panel') {
        for (let i = 1; i <= 12; i++) {
          link(n, 'N1', 'N' + i);
          link(n, 'N1', 'G' + i);
        }
        sources.push({ node: n, terminal: key(n.id, 'N1'), volts: 0 });
        if (n.switchState === 'on')
          for (const [p, volts] of [
            ['BUS1', 120],
            ['BUS2', -120]
          ])
            sources.push({ node: n, terminal: key(n.id, p), volts });
      }
      if (breaker(n) && n.switchState === 'on') {
        const panel = doc.nodes.find((p) => p.id === n.parent && p.kind === 'us_panel'),
          row = Math.floor((Number(n.slot?.slice(1)) - 1) / 2);
        for (let i = 1; i <= catalog[n.kind].poles; i++) {
          if (panel) join(key(n.id, 'LINE' + i), key(panel.id, 'BUS' + (((row + i - 1) % 2) + 1)));
          join(key(n.id, 'LINE' + i), key(n.id, 'LOAD' + i), n.id);
        }
      }
    }
    for (const w of doc.wires) {
      const type = cable(doc, w, catalog);
      if (type === 'conductor' && w.from.node && w.to.node)
        join(key(w.from.node, w.from.port), key(w.to.node, w.to.port));
      if (type === 'romex' && w.from.node && w.to.node)
        for (const color of ['BK', 'WH', 'G', ...(conductors(doc, w, catalog) === 3 ? ['RD'] : [])])
          join(key(w.from.node, w.from.port + '_' + color), key(w.to.node, w.to.port + '_' + color));
    }
    const potentials = new Map();
    for (const s of sources) {
      const r = find(s.terminal);
      if (!potentials.has(r)) potentials.set(r, []);
      potentials.get(r).push(s);
    }
    for (const [r, ss] of potentials)
      if (new Set(ss.map((s) => s.volts)).size > 1) {
        const start = ss.find((s) => s.volts),
          destination = ss.find((s) => s.volts !== start.volts),
          affected = pathOwners(start.terminal, (k) => k === destination.terminal);
        if (affected.size) affected.forEach((id) => trips.add(id));
        else ss.filter((s) => s.volts).forEach((s) => trips.add(s.node.id));
      }
    const voltage = (n, p) => {
      const values = potentials.get(find(key(n.id, p))) || [];
      return new Set(values.map((s) => s.volts)).size === 1 ? values[0].volts : null;
    };
    const currents = new Map(),
      serviceCurrents = new Map();
    function pathOwners(terminal, accept) {
      const queue = [terminal],
        visited = new Set(queue),
        previous = new Map();
      let source;
      for (let i = 0; i < queue.length && i < 16000; i++) {
        const k = queue[i];
        if (accept(k)) {
          source = k;
          break;
        }
        for (const e of edges.get(k) || [])
          if (!visited.has(e.to)) {
            visited.add(e.to);
            previous.set(e.to, { from: k, owner: e.owner });
            queue.push(e.to);
          }
      }
      const result = new Set();
      while (source && previous.has(source)) {
        const e = previous.get(source);
        if (e.owner) result.add(e.owner);
        source = e.from;
      }
      return result;
    }
    for (const n of doc.nodes)
      if (kind(n)) {
        let hot = voltage(n, n.kind === 'us_duplex' ? 'H1' : n.kind === 'us_240' ? 'X' : 'H'),
          neutral = voltage(n, n.kind === 'us_duplex' ? 'N1' : 'N');
        const delta = hot === null || neutral === null ? 0 : Math.abs(hot - neutral),
          on = Math.abs(delta - 120) < 1;
        const s = {
          live: hot !== null && hot !== 0,
          powered: on,
          volts: delta,
          state: n.switchState || '',
          fault: '',
          grounded: voltage(n, 'G') === 0
        };
        if (n.kind === 'us_240') {
          const y = voltage(n, 'Y');
          s.volts = hot === null || y === null ? 0 : Math.abs(hot - y);
          s.powered = s.volts === 240;
          s.live ||= y !== null && y !== 0;
        }
        if (n.kind === 'us_light' && on) {
          for (const id of pathOwners(key(n.id, 'H'), (k) =>
            sources.some((s) => s.volts && s.terminal === k)
          ))
            currents.set(id, (currents.get(id) || 0) + (n.watts || 60) / 120);
          const source = (potentials.get(find(key(n.id, 'H'))) || []).find((s) => s.volts === hot);
          if (source) {
            const k = source.node.id + ':' + hot;
            serviceCurrents.set(k, (serviceCurrents.get(k) || 0) + (n.watts || 60) / 120);
          }
        }
        if (n.kind === 'us_light' && delta > 130) s.fault = 'Overvoltage';
        if (n.kind === 'us_duplex' && hot === 0 && neutral !== null && neutral !== 0)
          s.fault = 'Reversed polarity';
        if (['us_duplex', 'us_240'].includes(n.kind) && s.live && neutral === null) s.fault = 'Open neutral';
        status.set(n.id, s);
      }
    for (const n of doc.nodes.filter(breaker)) if ((currents.get(n.id) || 0) > n.amps) trips.add(n.id);
    if (!trips.size)
      for (const n of panels)
        if ([120, -120].some((v) => (serviceCurrents.get(n.id + ':' + v) || 0) > 100)) trips.add(n.id);
    const acLive = new Set();
    for (const n of doc.nodes)
      if (n.kind === 'us_duplex' && status.get(n.id)?.powered && !status.get(n.id).fault)
        for (const p of ['AC1', 'AC2']) acLive.add(key(n.id, p));
    const ac = doc.wires.filter((w) => cable(doc, w, catalog) === 'ac');
    for (let pass = 0; pass <= doc.nodes.length; pass++) {
      const before = acLive.size;
      for (const w of ac)
        if ([w.from, w.to].some((e) => e.node && acLive.has(key(e.node, e.port))))
          for (const e of [w.from, w.to]) if (e.node) acLive.add(key(e.node, e.port));
      for (const n of doc.nodes) {
        const ps = catalog[n.kind].ports.filter(
          (p) => p.media === 'power' && (p.ac || catalog[n.kind].rackSize)
        );
        const supplied = ps.some(
          (p) => acLive.has(key(n.id, p.id)) && (p.id === 'INPUT' || !['pdu', 'ups'].includes(n.kind))
        );
        if (supplied) {
          if (['pdu', 'ups'].includes(n.kind)) for (const p of ps) acLive.add(key(n.id, p.id));
          if (!kind(n)) status.set(n.id, { powered: true, live: true });
        }
      }
      if (acLive.size === before) break;
    }
    return { status, trips, voltage, panels, acLive };
  }
  function settle(doc, catalog) {
    // At most one pass per breaker/main; no oscillation or unbounded iteration.
    for (let i = 0; i <= doc.nodes.length; i++) {
      const s = solve(doc, catalog);
      if (!s.trips.size) return s;
      for (const n of doc.nodes) if (s.trips.has(n.id)) n.switchState = 'tripped';
    }
    return solve(doc, catalog);
  }
  function toggle(doc, identity, catalog) {
    const n = doc.nodes.find((n) => n.id === identity);
    if (!n || n.switchState === undefined) return;
    n.switchState = n.switchState === 'on' ? 'off' : n.switchState === 'tripped' ? 'off' : 'on';
    settle(doc, catalog);
  }
  root.LabDiagramElectrical = {
    kind,
    breaker,
    cable,
    conductors,
    visible,
    style,
    connection,
    mount,
    init,
    validateNode,
    solve,
    settle,
    toggle,
    colors,
    ports,
    canBranch
  };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramElectrical;
})(typeof window === 'object' ? window : globalThis);
