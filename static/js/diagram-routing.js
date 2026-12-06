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
      const x = rack.x + (right ? api.size(rack).w + 28 : -28),
        y = port.direction === 'up' ? n.y - 3 : n.y + api.size(n).h + 3;
      return { n, p, rack, rail: { x, y }, lead: [p, { x: p.x, y }, { x, y }] };
    });
    const [a, b] = ends;
    if (a.rack && b.rack && a.rack.id === b.rack.id) {
      const power = [w.from, w.to].some(
        (e) =>
          api.ports(doc.nodes.find((n) => n.id === e.node)).find((p) => p.id === e.port)?.media === 'power'
      );
      const right = power || a.p.x + b.p.x > 2 * a.rack.x + api.size(a.rack).w;
      const x = a.rack.x + (right ? api.size(a.rack).w + 28 : -28);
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
  // Offset every strand rather than painting a wide jacket over overlapping wires.
  function bundleLayout(wires, routes) {
    const order = new Map(wires.map((w, i) => [w.id, i])),
      groups = bundles(wires, routes),
      byWire = new Map(),
      widths = new Map();
    // Highly fragmented hand-drawn paths keep their original geometry instead of expanding the SVG without bound.
    const originalLayout = () => ({ groups: [], routes, widths: new Map() });
    if (groups.length > 1024) return originalLayout();
    let totalPoints = 0;
    for (const group of groups) {
      group.ids.sort((a, b) => order.get(a) - order.get(b));
      group.pitch = Math.min(1.15, 12 / group.ids.length);
      group.width = group.pitch * group.ids.length;
      for (const id of group.ids) {
        if (!byWire.has(id)) byWire.set(id, []);
        byWire.get(id).push(group);
        widths.set(id, Math.min(widths.get(id) || Infinity, Math.max(0.025, group.pitch * 0.72)));
      }
    }
    const display = new Map();
    for (const w of wires) {
      const original = routes.get(w.id),
        relevant = byWire.get(w.id) || [],
        out = [];
      if (!relevant.length) {
        totalPoints += original.length;
        display.set(w.id, original);
        continue;
      }
      if (relevant.length > 128) return originalLayout();
      for (let i = 0; i < original.length - 1; i++) {
        const a = original[i],
          b = original[i + 1],
          dx = b.x - a.x,
          dy = b.y - a.y,
          len = Math.hypot(dx, dy);
        if (len < 0.001) continue;
        const ux = dx / len,
          uy = dy / len,
          shared = relevant
            .filter(
              (g) =>
                Math.abs((g.a.x - a.x) * uy - (g.a.y - a.y) * ux) < 0.01 &&
                Math.abs((g.b.x - a.x) * uy - (g.b.y - a.y) * ux) < 0.01
            )
            .map((g) => {
              const ta = ((g.a.x - a.x) * ux + (g.a.y - a.y) * uy) / len,
                tb = ((g.b.x - a.x) * ux + (g.b.y - a.y) * uy) / len;
              return { g, start: Math.max(0, Math.min(ta, tb)), end: Math.min(1, Math.max(ta, tb)) };
            })
            .filter((g) => g.end - g.start > 0.00001),
          cuts = [...new Set([0, 1, ...shared.flatMap((g) => [g.start, g.end])])].sort((a, b) => a - b);
        for (let j = 0; j < cuts.length - 1; j++) {
          let start = cuts[j],
            end = cuts[j + 1];
          const group = shared.find((v) => (start + end) / 2 >= v.start && (start + end) / 2 <= v.end)?.g;
          // Group normals have a canonical orientation; reversed wires use the same physical lane.
          const length = group && Math.hypot(group.b.x - group.a.x, group.b.y - group.a.y),
            offset = group ? (group.ids.indexOf(w.id) - (group.ids.length - 1) / 2) * group.pitch : 0,
            ox = group ? (-(group.b.y - group.a.y) / length) * offset : 0,
            oy = group ? ((group.b.x - group.a.x) / length) * offset : 0;
          if (i === 0 && j === 0) {
            out.push(a);
            if (group) start = Math.min(end / 3, 4 / len);
          }
          const final = i === original.length - 2 && j === cuts.length - 2;
          if (final && group) end = Math.max(start, (len - 4) / len);
          out.push(
            { x: a.x + dx * start + ox, y: a.y + dy * start + oy },
            { x: a.x + dx * end + ox, y: a.y + dy * end + oy }
          );
          if (final) out.push(b);
          if (out.length > 128) return originalLayout();
        }
      }
      totalPoints += out.length;
      if (totalPoints > 16000) return originalLayout();
      display.set(w.id, clean(out));
    }
    return { groups, routes: display, widths };
  }
  function editingPoints(points) {
    const out = [];
    for (const p of clean(points)) {
      while (out.length > 1) {
        const a = out.at(-2),
          b = out.at(-1),
          dx = b.x - a.x,
          dy = b.y - a.y,
          ex = p.x - b.x,
          ey = p.y - b.y;
        if (Math.abs(dx * ey - dy * ex) > 0.001 || dx * ex + dy * ey < 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out;
  }
  function closestSegment(points, point) {
    let best;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i],
        b = points[i + 1],
        dx = b.x - a.x,
        dy = b.y - a.y,
        length = dx * dx + dy * dy;
      if (length < 0.01) continue;
      const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)),
        p = { x: a.x + dx * t, y: a.y + dy * t },
        distance = Math.hypot(point.x - p.x, point.y - p.y);
      if (!best || distance < best.distance) best = { index: i, point: p, distance };
    }
    return best;
  }
  function checkedBends(points) {
    const bends = clean(points)
      .slice(1, -1)
      .map((p) => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }));
    if (bends.length > 32) throw Error('Use at most 32 bends per wire');
    if (
      bends.some(
        (p) =>
          !Number.isFinite(p.x) || !Number.isFinite(p.y) || Math.abs(p.x) > 1000000 || Math.abs(p.y) > 1000000
      )
    )
      throw Error('Keep bends within the drawing area');
    return bends;
  }
  function moveSegment(points, index, dx, dy) {
    const a = points[index],
      b = points[index + 1];
    if (!a || !b) throw Error('Choose a wire segment');
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) throw Error('Choose a longer wire segment');
    const ux = (b.x - a.x) / length,
      uy = (b.y - a.y) / length,
      nx = -uy,
      ny = ux,
      distance = dx * nx + dy * ny,
      offset = (p) => ({ x: p.x + nx * distance, y: p.y + ny * distance }),
      lead = Math.min(18, length / 3);
    let replacement = [offset(a), offset(b)];
    if (index === 0) {
      const p = { x: a.x + ux * lead, y: a.y + uy * lead };
      replacement = [a, p, offset(p), offset(b)];
    }
    if (index === points.length - 2) {
      const p = { x: b.x - ux * lead, y: b.y - uy * lead };
      replacement.splice(-1, 1, offset(p), p, b);
    }
    return checkedBends([...points.slice(0, index), ...replacement, ...points.slice(index + 2)]);
  }
  function insertBend(points, point) {
    const segment = closestSegment(points, point);
    if (!segment) throw Error('Choose a wire segment');
    const next = points.map((p) => ({ ...p }));
    next.splice(segment.index + 1, 0, segment.point);
    return checkedBends(next);
  }
  root.LabDiagramRouting = {
    route,
    bundles,
    bundleLayout,
    editingPoints,
    closestSegment,
    moveSegment,
    insertBend
  };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramRouting;
})(typeof window === 'object' ? window : globalThis);
