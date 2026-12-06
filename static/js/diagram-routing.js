/* Physical rack side rails, obstacle-aware orthogonal paths and cable bundles. */
(function (root) {
  'use strict';
  const clean = (ps) => ps.filter((p, i) => !i || p.x !== ps[i - 1].x || p.y !== ps[i - 1].y);
  function route(doc, w, api, fallback) {
    if (w.bends.length) return fallback;
    const ends = [w.from, w.to].map((e) => {
      const n = doc.nodes.find((n) => n.id === e.node),
        p = api.point(doc, e);
      const rack = n?.parent && doc.nodes.find((r) => r.id === n.parent && r.kind === 'rack');
      if (!rack || !api.catalog()[n.kind].rackSize) return { n, p };
      const port = api.ports(n).find((p) => p.id === e.port),
        right = port.media === 'power' || p.x > rack.x + api.size(rack).w * 0.68;
      const x = rack.x + (right ? api.size(rack).w + 18 : -18),
        y = n.y + api.size(n).h + 7;
      return { n, p, rack, rail: { x, y }, lead: [p, { x: p.x, y }, { x, y }] };
    });
    const [a, b] = ends;
    if (a.rack && b.rack && a.rack.id === b.rack.id) {
      const power = [w.from, w.to].some(
        (e) =>
          api.ports(doc.nodes.find((n) => n.id === e.node)).find((p) => p.id === e.port)?.media === 'power'
      );
      const right = power || a.p.x + b.p.x > 2 * a.rack.x + api.size(a.rack).w;
      const x = a.rack.x + (right ? api.size(a.rack).w + 18 : -18);
      for (const end of ends) {
        end.rail.x = x;
        end.lead[2].x = x;
      }
    }
    if (a.rack || b.rack) {
      const aa = a.rail || a.p,
        bb = b.rail || b.p;
      let middle;
      if (a.rack && b.rack && a.rack.id === b.rack.id && aa.x === bb.x) middle = [aa, bb];
      else if (a.rack && b.rack) {
        const y = Math.max(a.rack.y + api.size(a.rack).h, b.rack.y + api.size(b.rack).h) + 28;
        middle = [aa, { x: aa.x, y }, { x: bb.x, y }, bb];
      } else middle = [aa, { x: aa.x, y: bb.y }, bb];
      return clean([...(a.lead || [a.p]), ...middle, ...(b.lead ? [...b.lead].reverse() : [b.p])]);
    }
    // Try nearby corridors and the outside of all intervening symbols.
    const first = fallback[0],
      last = fallback.at(-1),
      aa = fallback[1] || first,
      bb = fallback.at(-2) || last;
    const excluded = new Set([a.n?.id, b.n?.id, a.n?.parent, b.n?.parent]);
    const boxes = doc.nodes
      .filter((n) => !excluded.has(n.id) && !n.parent && n.kind !== 'fence' && n.kind !== 'text')
      .map((n) => {
        const s = api.size(n);
        return { l: n.x - 10, t: n.y - 10, r: n.x + s.w + 10, b: n.y + s.h + 10 };
      });
    const crosses = (p, q, r) =>
      p.x === q.x
        ? p.x > r.l && p.x < r.r && Math.max(p.y, q.y) > r.t && Math.min(p.y, q.y) < r.b
        : p.y === q.y && p.y > r.t && p.y < r.b && Math.max(p.x, q.x) > r.l && Math.min(p.x, q.x) < r.r;
    const score = (ps) =>
      ps
        .slice(1)
        .reduce(
          (sum, p, i) =>
            sum +
            Math.abs(p.x - ps[i].x) +
            Math.abs(p.y - ps[i].y) +
            boxes.filter((r) => crosses(ps[i], p, r)).length * 100000,
          0
        );
    let best = fallback,
      cost = score(best);
    if (cost < 100000) return best;
    const relevant = boxes
      .filter(
        (r) =>
          r.r >= Math.min(aa.x, bb.x) - 50 &&
          r.l <= Math.max(aa.x, bb.x) + 50 &&
          r.b >= Math.min(aa.y, bb.y) - 50 &&
          r.t <= Math.max(aa.y, bb.y) + 50
      )
      .slice(0, 24);
    const xs = new Set(relevant.flatMap((r) => [r.l - 6, r.r + 6])),
      ys = new Set(relevant.flatMap((r) => [r.t - 6, r.b + 6]));
    const candidates = [...xs]
      .map((x) => [first, aa, { x, y: aa.y }, { x, y: bb.y }, bb, last])
      .concat([...ys].map((y) => [first, aa, { x: aa.x, y }, { x: bb.x, y }, bb, last]));
    const away = (p, q, r) => {
      const dx = q.x - p.x,
        dy = q.y - p.y,
        ex = r.x - q.x,
        ey = r.y - q.y;
      return dx * ex + dy * ey < 0 && Math.abs(dx * ey - dy * ex) < 0.01;
    };
    for (let ps of candidates) {
      ps = clean(ps);
      if (ps.length > 2 && (away(ps[0], ps[1], ps[2]) || away(ps.at(-1), ps.at(-2), ps.at(-3)))) continue;
      const c = score(ps);
      if (c < cost) {
        cost = c;
        best = ps;
      }
    }
    return best;
  }
  // Same sweep-line principle as WifiCablingModel: split partial collinear overlaps.
  function bundles(wires, routes) {
    const lines = new Map();
    for (const wire of wires) {
      const ps = routes.get(wire.id) || [];
      for (let i = 1; i < ps.length; i++) {
        let a = ps[i - 1],
          b = ps[i];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 0.01) continue;
        if (a.x > b.x || (a.x === b.x && a.y > b.y)) [a, b] = [b, a];
        const angle = Math.atan2(b.y - a.y, b.x - a.x),
          ux = Math.cos(angle),
          uy = Math.sin(angle);
        const key = Math.round(angle * 1e8) + ':' + Math.round((-uy * a.x + ux * a.y) * 10000);
        if (!lines.has(key)) lines.set(key, new Map());
        const events = lines.get(key);
        for (const [p, delta] of [
          [a, 1],
          [b, -1]
        ]) {
          const order = Math.round((p.x * ux + p.y * uy) * 10000);
          if (!events.has(order)) events.set(order, { point: p, changes: [] });
          events.get(order).changes.push([wire.id, delta]);
        }
      }
    }
    const segments = [];
    for (const events of lines.values()) {
      const active = new Map();
      let previous;
      for (const [, entry] of [...events].sort((a, b) => a[0] - b[0])) {
        if (previous && active.size > 1)
          segments.push({ a: previous, b: entry.point, ids: [...active.keys()].sort() });
        for (const [id, delta] of entry.changes) {
          const count = (active.get(id) || 0) + delta;
          if (count) active.set(id, count);
          else active.delete(id);
        }
        previous = entry.point;
      }
    }
    return segments;
  }
  root.LabDiagramRouting = { route, bundles };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramRouting;
})(typeof window === 'object' ? window : globalThis);
