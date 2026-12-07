/* Conductor gutters and entry lanes; manual bends remain authoritative. */
(function (root) {
  'use strict';
  function route(doc, w, api) {
    const type = api.type(doc, w);
    if (w.bends.length || !['conductor', 'romex'].includes(type)) return null;
    const ends = [w.from, w.to].map((e) => {
      const n = doc.nodes.find((n) => n.id === e.node),
        p = n && api.ports(n).find((p) => p.id === e.port),
        host = n?.parent ? doc.nodes.find((v) => v.id === n.parent) : n;
      return { n, p, host, point: api.point(doc, e) };
    });
    if (ends.some((e) => !e.p || !e.host)) return null;
    const lane =
      Math.max(
        0,
        doc.wires.findIndex((v) => v.id === w.id)
      ) % 4;
    const clean = (ps) => ps.filter((p, i) => !i || p.x !== ps[i - 1].x || p.y !== ps[i - 1].y);
    if (type === 'romex') {
      const portals = ends.map((e) => ({
        x: e.host.x + (e.p.side === 'left' ? -24 : api.catalog()[e.host.kind].w + 24),
        y: e.point.y
      }));
      return clean([ends[0].point, ...api.external(portals[0], portals[1], new Set()), ends[1].point]);
    }
    function side(e) {
      return e.p.side || (e.point.x < e.host.x + api.catalog()[e.host.kind].w / 2 ? 'left' : 'right');
    }
    function local(e) {
      return { x: e.point.x - e.host.x, y: e.point.y - e.host.y };
    }
    const world = (host, ps) => ps.map((p) => ({ x: p.x + host.x, y: p.y + host.y }));
    function panel(a, b) {
      const host = a.host,
        aa = local(a),
        bb = local(b),
        sa = side(a),
        sb = side(b),
        bay = (e) => !!e.p.breakoutOf,
        bar = (e) => e.n === host && /^[NG]\d+$/.test(e.p.id),
        outer = (s) => (s === 'left' ? 132 - lane * 3 : 488 + lane * 3),
        inner = (s) => (s === 'left' ? 180 + lane * 3 : 440 - lane * 3);
      if (sa === sb) {
        if ((bay(a) && bar(b)) || (bar(a) && bay(b)) || (bay(a) && bay(b))) {
          const x = outer(sa);
          return world(host, [aa, { x, y: aa.y }, { x, y: bb.y }, bb]);
        }
        if (!bay(a) && !bay(b)) {
          const x = inner(sa);
          return world(host, [aa, { x, y: aa.y }, { x, y: bb.y }, bb]);
        }
        const channel = (bay(a) ? aa.y : bb.y) < 420 ? 190 - lane * 4 : 668 + lane * 4;
        const x1 = bay(a) ? outer(sa) : inner(sa),
          x2 = bay(b) ? outer(sb) : inner(sb);
        return world(host, [
          aa,
          { x: x1, y: aa.y },
          { x: x1, y: channel },
          { x: x2, y: channel },
          { x: x2, y: bb.y },
          bb
        ]);
      }
      const y = (aa.y + bb.y) / 2 < 420 ? 190 - lane * 4 : 668 + lane * 4,
        x1 = bay(a) ? outer(sa) : inner(sa),
        x2 = bay(b) ? outer(sb) : inner(sb);
      return world(host, [aa, { x: x1, y: aa.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: bb.y }, bb]);
    }
    function ordinary(a, b) {
      const host = a.host,
        spec = api.catalog()[host.kind],
        box = spec.bodyBox;
      if (!box) return [a.point, b.point];
      const aa = local(a),
        bb = local(b),
        sa = side(a),
        sb = side(b),
        gutter = (s) => (s === 'left' ? box.l - 4 - lane * 2 : box.r + 4 + lane * 2);
      if (sa === sb && !['up', 'down'].includes(a.p.direction) && !['up', 'down'].includes(b.p.direction)) {
        const x = gutter(sa);
        return world(host, [aa, { x, y: aa.y }, { x, y: bb.y }, bb]);
      }
      const y = (aa.y + bb.y) / 2 < (box.t + box.b) / 2 ? box.t - 14 - lane * 3 : box.b + 16 + lane * 3;
      const fromVertical = ['up', 'down'].includes(a.p.direction) && !a.p.breakoutOf,
        toVertical = ['up', 'down'].includes(b.p.direction) && !b.p.breakoutOf;
      const x1 = fromVertical ? aa.x : gutter(sa),
        x2 = toVertical ? bb.x : gutter(sb);
      return world(host, [aa, { x: x1, y: aa.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: bb.y }, bb]);
    }
    if (ends[0].host === ends[1].host)
      return clean(ends[0].host.kind === 'us_panel' ? panel(...ends) : ordinary(...ends));
    function escape(e) {
      const h = e.host,
        s = api.catalog()[h.kind],
        a = local(e),
        left = side(e) === 'left';
      if (h.kind === 'us_panel') {
        const inner = e.n !== h || e.p.id.startsWith('BUS'),
          x = inner ? (left ? 180 + lane * 3 : 440 - lane * 3) : left ? 132 - lane * 3 : 488 + lane * 3,
          y = a.y < 420 ? 190 - lane * 4 : 718 + lane * 4;
        return world(h, [a, { x, y: a.y }, { x, y }, { x: left ? -24 : s.w + 24, y }]);
      }
      const box = s.bodyBox || { l: 0, r: s.w, b: s.h },
        x = left ? box.l - 4 - lane * 2 : box.r + 4 + lane * 2,
        y = s.h - 12 + lane * 3;
      return world(h, [a, { x, y: a.y }, { x, y }, { x: left ? -24 : s.w + 24, y }]);
    }
    const a = escape(ends[0]),
      b = escape(ends[1]),
      aa = a.at(-1),
      bb = b.at(-1),
      middle = api.external(aa, bb, new Set(ends.map((e) => e.host.id)));
    return clean([...a, ...middle, ...b.reverse()]);
  }
  root.LabDiagramElectricalRouting = { route };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramElectricalRouting;
})(typeof window === 'object' ? window : globalThis);
