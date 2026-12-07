/* Display-only cable routes, compact overview leads, and crossing gaps. */
(function (root) {
  'use strict';
  const R =
    root.LabDiagramRouting ||
    (typeof module === 'object' && module.exports ? require('./diagram-routing.js') : null);
  const network = new Set(['patch_panel', 'switch', 'core_switch', 'router']);
  function direct(doc, w, api) {
    if (w.bends.length || !w.from.node || !w.to.node) return null;
    const a = doc.nodes.find((n) => n.id === w.from.node),
      b = doc.nodes.find((n) => n.id === w.to.node);
    if (
      !a ||
      !b ||
      a.id === b.id ||
      !a.parent ||
      a.parent !== b.parent ||
      !network.has(a.kind) ||
      !network.has(b.kind) ||
      a.view !== 'front' ||
      b.view !== 'front'
    )
      return null;
    const ap = api.ports(a).find((p) => p.id === w.from.port),
      bp = api.ports(b).find((p) => p.id === w.to.port);
    if (!ap || !bp || ap.media !== bp.media || !['ethernet', 'fiber'].includes(ap.media)) return null;
    const upper = a.y < b.y ? a : b,
      lower = upper === a ? b : a,
      gap = lower.y - upper.y - api.size(upper).h;
    if (gap < -0.01 || gap > api.catalog().rack.unitHeight * 0.15) return null;
    const start = api.point(doc, w.from),
      end = api.point(doc, w.to),
      sign = start.y < end.y ? 1 : -1,
      lead = Math.max(4, Math.min(9, Math.abs(end.y - start.y) * 0.25)),
      p = { x: start.x, y: start.y + sign * lead },
      q = { x: end.x, y: end.y - sign * lead },
      points = [start];
    for (let i = 1; i <= 12; i++) {
      const t = i / 12,
        u = 1 - t;
      points.push({
        x: u * u * u * start.x + 3 * u * u * t * p.x + 3 * u * t * t * q.x + t * t * t * end.x,
        y: u * u * u * start.y + 3 * u * u * t * p.y + 3 * u * t * t * q.y + t * t * t * end.y
      });
    }
    points[points.length - 1] = end;
    return {
      points,
      key: [a.id, b.id].sort().join(':'),
      directions: { from: sign > 0 ? 'down' : 'up', to: sign > 0 ? 'up' : 'down' }
    };
  }
  function intersections(wires, routes, directs) {
    const gaps = new Map(),
      groups = new Map();
    let count = 0;
    for (const w of wires) {
      const d = directs.get(w.id);
      if (!d) continue;
      if (!groups.has(d.key)) groups.set(d.key, []);
      groups.get(d.key).push(w);
    }
    for (const members of groups.values())
      for (let i = 0; i < members.length; i++)
        for (let j = i + 1; j < members.length; j++) {
          const a = routes.get(members[i].id),
            b = routes.get(members[j].id),
            found = gaps.get(members[i].id) || [];
          if (found.length >= 32 || count >= 512) continue;
          for (let k = 1; k < a.length; k++)
            for (let m = 1; m < b.length; m++) {
              const p = a[k - 1],
                q = b[m - 1],
                rx = a[k].x - p.x,
                ry = a[k].y - p.y,
                sx = b[m].x - q.x,
                sy = b[m].y - q.y,
                den = rx * sy - ry * sx;
              if (Math.abs(den) < 0.08 * Math.hypot(rx, ry) * Math.hypot(sx, sy) || Math.abs(den) < 0.0001)
                continue;
              const t = ((q.x - p.x) * sy - (q.y - p.y) * sx) / den,
                u = ((q.x - p.x) * ry - (q.y - p.y) * rx) / den;
              if (t < 0 || t > 1 || u < 0 || u > 1) continue;
              const v = { x: p.x + t * rx, y: p.y + t * ry };
              if (
                [a[0], a.at(-1), b[0], b.at(-1)].some((e) => Math.hypot(e.x - v.x, e.y - v.y) < 7) ||
                found.some((e) => Math.hypot(e.x - v.x, e.y - v.y) < 4)
              )
                continue;
              if (found.length < 32 && count < 512) {
                found.push(v);
                count++;
              }
            }
          if (found.length) gaps.set(members[i].id, found);
        }
    return gaps;
  }
  function leads(points, groups) {
    const parts = [];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        len = Math.hypot(dx, dy);
      if (len < 0.001) continue;
      const ux = dx / len,
        uy = dy / len,
        shared = groups
          .filter(
            (g) =>
              Math.abs((g.a.x - a.x) * uy - (g.a.y - a.y) * ux) < 0.01 &&
              Math.abs((g.b.x - a.x) * uy - (g.b.y - a.y) * ux) < 0.01
          )
          .map((g) => {
            const t = ((g.a.x - a.x) * ux + (g.a.y - a.y) * uy) / len,
              u = ((g.b.x - a.x) * ux + (g.b.y - a.y) * uy) / len;
            return { start: Math.max(0, Math.min(t, u)), end: Math.min(1, Math.max(t, u)) };
          })
          .filter((g) => g.end - g.start > 0.00001),
        cuts = [...new Set([0, 1, ...shared.flatMap((g) => [g.start, g.end])])].sort((a, b) => a - b);
      for (let j = 1; j < cuts.length; j++) {
        const t = cuts[j - 1],
          u = cuts[j],
          mid = (t + u) / 2;
        if (shared.some((g) => mid >= g.start && mid <= g.end)) continue;
        const p = { x: a.x + dx * t, y: a.y + dy * t },
          q = { x: a.x + dx * u, y: a.y + dy * u },
          last = parts.at(-1);
        if (last && Math.hypot(last.at(-1).x - p.x, last.at(-1).y - p.y) < 0.001) last.push(q);
        else parts.push([p, q]);
      }
    }
    return parts;
  }
  function build(doc, wires, api, mode = 'clean') {
    const directs = new Map(),
      routes = new Map();
    for (const w of wires) {
      const d = direct(doc, w, api);
      if (d) directs.set(w.id, d);
      routes.set(w.id, d?.points || api.route(doc, w));
    }
    const gaps = intersections(wires, routes, directs),
      bundleWires = wires.filter((w) => !api.unbundled?.(doc, w)),
      directIds = new Set(directs.keys()),
      eligible = wires.filter(
        (w) =>
          !directIds.has(w.id) &&
          !w.bends.length &&
          [w.from, w.to].some(
            (e) => e.node && api.catalog()[doc.nodes.find((n) => n.id === e.node)?.kind]?.rackSize
          )
      );
    if (mode === 'detailed') {
      const layout = R.bundleLayout(bundleWires, routes);
      return {
        ...layout,
        routes: new Map([...routes, ...layout.routes]),
        mode,
        directs,
        gaps,
        parts: new Map(),
        summary: new Set()
      };
    }
    const ids = new Set(eligible.map((w) => w.id)),
      compact = R.bundleLayout(eligible, routes),
      rest = R.bundleLayout(
        bundleWires.filter((w) => !ids.has(w.id)),
        routes
      ),
      parts = new Map(),
      summary = new Set();
    const byWire = new Map();
    for (const g of compact.groups)
      for (const id of g.ids) {
        if (!byWire.has(id)) byWire.set(id, []);
        byWire.get(id).push(g);
      }
    for (const w of eligible) {
      const groups = byWire.get(w.id);
      if (!groups) continue;
      summary.add(w.id);
      parts.set(w.id, leads(routes.get(w.id), groups));
    }
    return {
      mode,
      routes: new Map([...routes, ...rest.routes]),
      widths: rest.widths,
      groups: [...compact.groups.map((g) => ({ ...g, summary: true })), ...rest.groups],
      parts,
      summary,
      directs,
      gaps
    };
  }
  root.LabDiagramWireView = { direct, build };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramWireView;
})(typeof window === 'object' ? window : globalThis);
