/* Data-only geometry, connector snapping and SVG artwork shared by editor/print. */
(function (root) {
  'use strict';
  let catalog,
    pending,
    renderSerial = 0;
  const empty = () => ({ version: 1, nodes: [], wires: [] });
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const stable = (v) =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, stable(v[k])])
          )
        : v;
  const equal = (a, b) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));
  const id = () =>
    'd' + (root.crypto?.randomUUID?.().replace(/-/g, '') || Math.random().toString(36).slice(2));
  const ready = () =>
    catalog
      ? Promise.resolve(catalog)
      : (pending ||= fetch('/static/diagram-catalog.json?v=20261205-art', {
          signal: AbortSignal.timeout(15000)
        })
          .then((r) => {
            if (!r.ok) throw Error('Diagram symbols could not load');
            return r.json();
          })
          .then((c) => (catalog = c))
          .catch((e) => {
            pending = null;
            throw e;
          }));
  async function prepare(doc) {
    await ready();
    return root.LabDiagramHardware ? root.LabDiagramHardware.prepare(normalize(doc), catalog) : 0;
  }
  const isBlueprint = (n) => catalog[n.kind].shape === 'blueprint';
  const isProgram = (n) => catalog[n.kind].shape === 'program';
  let measureContext;
  const measuredText = new Map();
  root.addEventListener?.('eagle-context-updated', () => measuredText.clear());
  function textWidth(value, font, mono = false) {
    const key = font + '|' + mono + '|' + value;
    if (measuredText.has(key)) return measuredText.get(key);
    if (!measureContext && typeof document === 'object' && document.createElement)
      measureContext = document.createElement('canvas').getContext('2d');
    let width;
    if (measureContext) {
      measureContext.font = `${font}px ${mono ? 'monospace' : 'Arial,sans-serif'}`;
      width = measureContext.measureText(value).width;
    } else
      width =
        Array.from(value).reduce(
          (sum, c) =>
            sum +
            (mono
              ? 0.62
              : /[MW@%]/.test(c)
                ? 1
                : /[il.,'!| ]/.test(c)
                  ? 0.35
                  : c.codePointAt(0) > 255
                    ? 1.1
                    : 0.7),
          0
        ) * font;
    if (measuredText.size >= 1000) measuredText.clear();
    measuredText.set(key, width);
    return width;
  }
  function size(n) {
    const c = catalog[n.kind];
    return {
      w:
        n.kind === 'fence'
          ? n.fenceWidth || 480
          : n.kind === 'text'
            ? Math.max(
                c.w,
                ...n.label
                  .split('\n')
                  .slice(0, 8)
                  .map((l) => textWidth(l, n.fontSize) + 20)
              )
            : c.w,
      h:
        n.kind === 'fence'
          ? n.fenceHeight || 320
          : n.kind === 'text'
            ? Math.max(c.h, n.label.split('\n').slice(0, 8).length * n.fontSize * 1.25 + 20)
            : n.kind === 'rack'
              ? (n.rackUnits || 16) * 40 + 88
              : isBlueprint(n)
                ? Math.max(100, 65 + Math.max(n.inputs.length, n.outputs.length) * 26)
                : c.h
    };
  }
  function ports(n) {
    return isBlueprint(n)
      ? ['in', 'out'].flatMap((side) =>
          (n[side === 'in' ? 'inputs' : 'outputs'] || []).map((label, i) => ({
            id: side + i,
            label,
            x: side === 'in' ? 0 : catalog[n.kind].w,
            y: 55 + i * 26,
            media: 'signal',
            type:
              catalog[n.kind][side === 'in' ? 'inputs' : 'outputs']?.[i] === label
                ? catalog[n.kind][side === 'in' ? 'inputTypes' : 'outputTypes']?.[i]
                : /^(execute|then|true|false|completed)$/i.test(label)
                  ? 'exec'
                  : 'data'
          }))
        )
      : catalog[n.kind].ports;
  }
  function make(kind, x = 100, y = 100) {
    if (!catalog[kind]) throw Error('Unknown symbol');
    const n = {
      id: id(),
      kind,
      x,
      y,
      label: catalog[kind].label,
      color: catalog[kind].accent || '#2563eb',
      fontSize: isBlueprint({ kind }) || isProgram({ kind }) ? 14 : 16
    };
    n.textColor =
      isBlueprint(n) || isProgram(n) || ['rack', 'firewall', 'network_server'].includes(kind)
        ? '#edf4fb'
        : '#15334a';
    if (kind === 'rack') n.rackUnits = 16;
    if (kind === 'rack' || catalog[kind].rackSize) n.view = 'front';
    if (kind === 'fence') {
      n.fenceWidth = 480;
      n.fenceHeight = 320;
      n.label = 'Group';
    }
    if (isBlueprint(n)) {
      n.inputs = clone(catalog[kind].inputs || ['Execute']);
      n.outputs = clone(catalog[kind].outputs || ['Then']);
    }
    return n;
  }
  const point = (doc, e) => {
    if (!e.node) return { x: e.x, y: e.y };
    const n = doc.nodes.find((n) => n.id === e.node),
      p = n && ports(n).find((p) => p.id === e.port);
    if (!p) throw Error('Connector no longer exists');
    return { x: n.x + p.x, y: n.y + p.y };
  };
  const portVisible = (n, p) =>
    !catalog[n.kind].rackSize ||
    (p.face || 'front') === (n.view || (['server', 'ups', 'pdu'].includes(n.kind) ? 'rear' : 'front'));
  const visibleWires = (doc) =>
    doc.wires.filter((w) =>
      [w.from, w.to].every(
        (ep) =>
          !ep.node ||
          portVisible(
            doc.nodes.find((n) => n.id === ep.node),
            ports(doc.nodes.find((n) => n.id === ep.node)).find((p) => p.id === ep.port)
          )
      )
    );
  function bounds(doc) {
    if (!doc.nodes.length && !doc.wires.length) return { x: 0, y: 0, w: 900, h: 600 };
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    const include = (x, y) => {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    };
    for (const n of doc.nodes) {
      const s = size(n);
      include(n.x, n.y);
      include(n.x + s.w, n.y + s.h + (isProgram(n) ? 6 : 0));
      if (catalog[n.kind].rackSize && n.parent) continue;
      if (n.kind === 'fence') include(n.x, n.y - 15);
      const l = labelLayout(n),
        r = ((n.labelRotation || 0) * Math.PI) / 180,
        ox = n.labelOffsetX || 0,
        oy = n.labelOffsetY || 0;
      for (const [x, y] of [
        [l.left, l.top],
        [l.left + l.width, l.top],
        [l.left, l.top + l.height],
        [l.left + l.width, l.top + l.height]
      ]) {
        const dx = x - l.x,
          dy = y - l.y;
        include(
          n.x + ox + l.x + dx * Math.cos(r) - dy * Math.sin(r),
          n.y + oy + l.y + dx * Math.sin(r) + dy * Math.cos(r)
        );
      }
    }
    for (const w of visibleWires(doc)) {
      for (const p of route(doc, w)) include(p.x, p.y);
      if (w.label) {
        const l = wireLabelLayout(doc, w),
          r = ((w.labelRotation || 0) * Math.PI) / 180;
        for (const [dx, dy] of [
          [0, -l.font],
          [l.width, -l.font],
          [0, 5],
          [l.width, 5]
        ])
          include(l.x + dx * Math.cos(r) - dy * Math.sin(r), l.y + dx * Math.sin(r) + dy * Math.cos(r));
      }
    }
    return {
      x: left - 32,
      y: top - 32,
      w: Math.max(180, right - left + 64),
      h: Math.max(120, bottom - top + 64)
    };
  }
  function normalize(value) {
    const doc = clone(value || empty());
    if (
      doc.version !== 1 ||
      !Array.isArray(doc.nodes) ||
      !Array.isArray(doc.wires) ||
      doc.nodes.length > 150 ||
      doc.wires.length > 240
    )
      throw Error('Invalid or oversized diagram');
    if (new TextEncoder().encode(JSON.stringify(doc)).length > 192000) throw Error('Diagram exceeds 192 KB');
    const seen = new Set();
    for (const n of doc.nodes) {
      if (
        !catalog[n.kind] ||
        !/^[\w-]{1,64}$/.test(n.id) ||
        seen.has(n.id) ||
        !Number.isFinite(n.x) ||
        !Number.isFinite(n.y) ||
        n.x < 0 ||
        n.x > 6000 ||
        n.y < 0 ||
        n.y > 4000 ||
        typeof n.label !== 'string' ||
        n.label.length > 500 ||
        !/^#[\da-f]{6}$/i.test(n.color) ||
        !Number.isFinite(n.fontSize) ||
        n.fontSize < 10 ||
        n.fontSize > 96
      )
        throw Error('Invalid diagram element');
      for (const [key, limit] of [
        ['labelOffsetX', 2000],
        ['labelOffsetY', 2000],
        ['labelRotation', 180]
      ])
        if (n[key] !== undefined && (!Number.isFinite(n[key]) || Math.abs(n[key]) > limit))
          throw Error('Invalid label position or rotation');
      if (n.kind === 'rack' || catalog[n.kind].rackSize) {
        n.view ||= ['server', 'ups', 'pdu'].includes(n.kind) ? 'rear' : 'front';
        if (!['front', 'rear'].includes(n.view)) throw Error('Choose the equipment front or back view');
      }
      if (n.kind === 'fence') {
        n.fenceWidth ??= 480;
        n.fenceHeight ??= 320;
        if (
          !Number.isFinite(n.fenceWidth) ||
          !Number.isFinite(n.fenceHeight) ||
          n.fenceWidth < 120 ||
          n.fenceWidth > 3000 ||
          n.fenceHeight < 80 ||
          n.fenceHeight > 2000
        )
          throw Error('Invalid fence size');
      }
      n.x = Math.round(n.x * 100) / 100;
      n.y = Math.round(n.y * 100) / 100;
      for (const key of ['fenceWidth', 'fenceHeight', 'labelOffsetX', 'labelOffsetY', 'labelRotation'])
        if (n[key] !== undefined) n[key] = Math.round(n[key] * 100) / 100;
      seen.add(n.id);
      n.textColor ||=
        isBlueprint(n) || isProgram(n) || ['rack', 'firewall', 'network_server'].includes(n.kind)
          ? '#edf4fb'
          : '#15334a';
      if (!/^#[\da-f]{6}$/i.test(n.textColor)) throw Error('Invalid text color');
      if (
        isBlueprint(n) &&
        ['inputs', 'outputs'].some(
          (k) =>
            !Array.isArray(n[k]) ||
            n[k].length > 16 ||
            n[k].some((p) => typeof p !== 'string' || p.length > 60)
        )
      )
        throw Error('Invalid Blueprint pins');
      if (n.kind === 'rack' && ![12, 16, 24, 42].includes(n.rackUnits)) throw Error('Invalid rack size');
    }
    for (const w of doc.wires) {
      if (
        seen.has(w.id) ||
        !/^[\w-]{1,64}$/.test(w.id) ||
        !Array.isArray(w.bends) ||
        w.bends.length > 32 ||
        ![1, 2, 3, 4, 5, 6, 7, 8].includes(Number(w.width)) ||
        !/^#[\da-f]{6}$/i.test(w.color) ||
        !['solid', 'dashed', 'dotted'].includes(w.dash) ||
        ![w.start, w.end].every((e) =>
          [
            'none',
            'dot',
            'arrow',
            'square',
            'rj45',
            'fiber',
            'usb',
            'sata',
            'power',
            'atx',
            'fan',
            'hdmi'
          ].includes(e)
        ) ||
        typeof w.label !== 'string' ||
        w.label.length > 200
      )
        throw Error('Invalid wire');
      seen.add(w.id);
      for (const [key, low, high] of [
        ['fontSize', 10, 96],
        ['labelOffsetX', -2000, 2000],
        ['labelOffsetY', -2000, 2000],
        ['labelRotation', -180, 180]
      ])
        if (w[key] !== undefined) {
          if (!Number.isFinite(w[key]) || w[key] < low || w[key] > high) throw Error('Invalid wire label');
          w[key] = Math.round(w[key] * 100) / 100;
        }
      for (const p of [...w.bends, ...(w.from.node ? [] : [w.from]), ...(w.to.node ? [] : [w.to])])
        if (p.x > 6000 || p.y > 4000) throw Error('Free line points must stay within the drawing area');
      for (const p of [point(doc, w.from), ...w.bends, point(doc, w.to)])
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.x > 6500 || p.y < 0 || p.y > 6000)
          throw Error('Invalid wire coordinates');
    }
    const occupied = new Set();
    for (const n of doc.nodes) {
      if (!n.parent) continue;
      const parent = doc.nodes.find((p) => p.id === n.parent);
      if (!parent || parent.parent || parent === n) throw Error('Invalid mounting parent');
      let slots;
      if (parent.kind === 'rack' && catalog[n.kind].rackSize && /^U\d{1,2}$/.test(n.slot)) {
        const u = Number(n.slot.slice(1)),
          s = catalog[n.kind].rackSize;
        if (u < 1 || u + s - 1 > parent.rackUnits) throw Error('Equipment exceeds rack bounds');
        n.x = parent.x + 44;
        n.y = parent.y + 44 + (parent.rackUnits + 1 - u - s) * 40;
        slots = Array.from({ length: s }, (_, i) => parent.id + ':U' + (u + i));
      } else if (parent.kind === 'motherboard') {
        const m = catalog.motherboard.mounts.find((m) => m.id === n.slot && m.kind === n.kind);
        if (!m) throw Error('Incompatible motherboard socket');
        n.x = parent.x + m.x;
        n.y = parent.y + m.y;
        slots = [parent.id + ':' + n.slot];
      } else throw Error('Invalid mounting');
      for (const slot of slots) {
        if (occupied.has(slot)) throw Error('Mounting position already occupied');
        occupied.add(slot);
      }
    }
    const used = new Set();
    for (const w of doc.wires) {
      if (JSON.stringify(w.from) === JSON.stringify(w.to)) throw Error('Choose different endpoints');
      for (const e of [w.from, w.to])
        if (e.node) {
          const n = doc.nodes.find((n) => n.id === e.node),
            p = ports(n).find((p) => p.id === e.port),
            key = e.node + ':' + e.port;
          if (p.media !== 'signal' && used.has(key)) throw Error('Physical connector already has a cable');
          if (p.media !== 'signal') used.add(key);
        }
    }
    return doc;
  }
  function snap(doc, n, x, y) {
    const s = size(n),
      occupied = (parent, slot) =>
        doc.nodes.some((v) => v.id !== n.id && v.parent === parent && v.slot === slot);
    for (const parent of doc.nodes) {
      if (parent.id === n.id || parent.parent) continue;
      if (parent.kind === 'rack' && catalog[n.kind].rackSize) {
        const units = parent.rackUnits,
          ru = catalog[n.kind].rackSize;
        if (
          x + s.w / 2 > parent.x &&
          x + s.w / 2 < parent.x + 460 &&
          y + s.h / 2 > parent.y + 24 &&
          y + s.h / 2 < parent.y + size(parent).h - 24
        ) {
          const u = Math.max(
            1,
            Math.min(units + 1 - ru, Math.round(units + 1 - ru - (y - parent.y - 44) / 40))
          );
          const conflict = doc.nodes.some(
            (v) =>
              v.id !== n.id &&
              v.parent === parent.id &&
              v.slot?.startsWith('U') &&
              u < Number(v.slot.slice(1)) + catalog[v.kind].rackSize &&
              u + ru > Number(v.slot.slice(1))
          );
          if (conflict) throw Error('Those rack units are occupied. Choose a free U slot.');
          return {
            x: parent.x + 44,
            y: parent.y + 44 + (units + 1 - u - ru) * 40,
            parent: parent.id,
            slot: 'U' + u
          };
        }
      }
      if (parent.kind === 'motherboard')
        for (const slot of catalog.motherboard.mounts) {
          if (slot.kind !== n.kind) continue;
          const sx = parent.x + slot.x,
            sy = parent.y + slot.y;
          if (Math.hypot(x - sx, y - sy) < 70) {
            if (occupied(parent.id, slot.id)) throw Error('That motherboard socket is occupied.');
            return { x: sx, y: sy, parent: parent.id, slot: slot.id };
          }
        }
    }
    if (isProgram(n)) {
      const following = programFollowers(doc, n);
      const candidates = doc.nodes
        .filter((p) => p.id !== n.id && isProgram(p) && !following.has(p))
        .flatMap((p) => {
          const s = size(p),
            block = catalog[p.kind].block;
          return [{ x: p.x, y: p.y + s.h }, ...(block === 'control' ? [{ x: p.x + 24, y: p.y + 48 }] : [])];
        })
        .sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y));
      if (candidates.length && Math.hypot(x - candidates[0].x, y - candidates[0].y) < 35)
        return candidates[0];
    }
    return {
      x: Math.max(0, Math.min(6000, Math.round(x / 10) * 10)),
      y: Math.max(0, Math.min(4000, Math.round(y / 10) * 10))
    };
  }
  function move(doc, n, x, y) {
    const following = isProgram(n) ? programFollowers(doc, n) : new Set();
    const previousParent = n.parent;
    const children = [...doc.nodes.filter((v) => v.parent === n.id), ...following];
    const group = [n, ...children],
      dest = snap(doc, n, x, y);
    if (dest.parent && (dest.x > 6000 || dest.y > 4000))
      throw Error('Move the rack or motherboard away from the drawing edge first.');
    const dx = Math.max(
      -Math.min(...group.map((v) => v.x)),
      Math.min(6000 - Math.max(...group.map((v) => v.x)), dest.x - n.x)
    );
    const dy = Math.max(
      -Math.min(...group.map((v) => v.y)),
      Math.min(4000 - Math.max(...group.map((v) => v.y)), dest.y - n.y)
    );
    dest.x = n.x + dx;
    dest.y = n.y + dy;
    delete n.parent;
    delete n.slot;
    Object.assign(n, dest);
    if (dest.parent && dest.parent !== previousParent && catalog[n.kind].rackSize) {
      const parent = doc.nodes.find((p) => p.id === dest.parent);
      n.view = parent.view || 'front';
    }
    for (const child of children) {
      child.x += dx;
      child.y += dy;
    }
  }
  function programFollowers(doc, n, seen = new Set()) {
    // A geometric stack survives saves without storing executable code or hidden links.
    const s = size(n),
      spots = [{ x: n.x, y: n.y + s.h }];
    if (catalog[n.kind].block === 'control') spots.push({ x: n.x + 24, y: n.y + 48 });
    for (const child of doc.nodes) {
      if (child === n || seen.has(child) || !isProgram(child)) continue;
      if (spots.some((p) => Math.abs(p.x - child.x) < 0.1 && Math.abs(p.y - child.y) < 0.1)) {
        seen.add(child);
        programFollowers(doc, child, seen);
      }
    }
    return seen;
  }
  function connect(doc, from, to, style = {}) {
    if (doc.wires.length >= 240) throw Error('This diagram already has 240 wires');
    if (JSON.stringify(from) === JSON.stringify(to)) throw Error('Choose a different endpoint');
    for (const e of [from, to])
      if (e.node) {
        const n = doc.nodes.find((n) => n.id === e.node),
          p = n && ports(n).find((p) => p.id === e.port);
        if (!p) throw Error('Choose a connector');
        if (
          p.media !== 'signal' &&
          doc.wires.some((w) => [w.from, w.to].some((v) => v.node === e.node && v.port === e.port))
        )
          throw Error('This physical connector already has a cable');
      }
    const w = {
      id: id(),
      from: clone(from),
      to: clone(to),
      bends: [],
      color: '#2563eb',
      width: 2,
      dash: 'solid',
      start: 'none',
      end: 'arrow',
      label: '',
      ...style
    };
    for (const ep of [from, to])
      if (ep.node) {
        const n = doc.nodes.find((n) => n.id === ep.node),
          p = ports(n).find((p) => p.id === ep.port);
        if (catalog[n.kind].rackSize) n.view = p.face || 'front';
      }
    doc.wires.push(w);
    return w;
  }
  function remove(doc, identity) {
    const doomed = new Set([identity, ...doc.nodes.filter((n) => n.parent === identity).map((n) => n.id)]);
    doc.nodes = doc.nodes.filter((n) => !doomed.has(n.id));
    doc.wires = doc.wires.filter(
      (w) => w.id !== identity && !doomed.has(w.from.node) && !doomed.has(w.to.node)
    );
  }
  function route(doc, w) {
    const a = point(doc, w.from),
      b = point(doc, w.to);
    function direction(e) {
      if (!e.node) return null;
      const n = doc.nodes.find((n) => n.id === e.node),
        p = ports(n).find((p) => p.id === e.port),
        s = size(n);
      const normal = {
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
        up: { x: 0, y: -1 },
        down: { x: 0, y: 1 }
      }[p.direction];
      if (normal) return normal;
      if (catalog[n.kind].rackSize) return { x: 0, y: 1 };
      const sides = [
        { d: p.x, x: -1, y: 0 },
        { d: s.w - p.x, x: 1, y: 0 },
        { d: p.y, x: 0, y: -1 },
        { d: s.h - p.y, x: 0, y: 1 }
      ];
      return sides.sort((a, b) => a.d - b.d)[0];
    }
    let da = direction(w.from),
      db = direction(w.to);
    if (!da && db) da = db.y ? { x: 0, y: a.y <= b.y ? 1 : -1 } : { x: a.x <= b.x ? 1 : -1, y: 0 };
    if (da && !db) db = da.y ? { x: 0, y: b.y <= a.y ? 1 : -1 } : { x: b.x <= a.x ? 1 : -1, y: 0 };
    let auto = [
      { x: (a.x + b.x) / 2, y: a.y },
      { x: (a.x + b.x) / 2, y: b.y }
    ];
    if (da && db) {
      const aa = { x: a.x + da.x * 28, y: a.y + da.y * 28 },
        bb = { x: b.x + db.x * 28, y: b.y + db.y * 28 };
      let middle;
      if (da.y && db.y) {
        const y =
          da.y === db.y ? (da.y > 0 ? Math.max(aa.y, bb.y) : Math.min(aa.y, bb.y)) : (aa.y + bb.y) / 2;
        middle = [
          { x: aa.x, y },
          { x: bb.x, y }
        ];
      } else if (da.x && db.x) {
        const x =
          da.x === db.x ? (da.x > 0 ? Math.max(aa.x, bb.x) : Math.min(aa.x, bb.x)) : (aa.x + bb.x) / 2;
        middle = [
          { x, y: aa.y },
          { x, y: bb.y }
        ];
      } else middle = [da.x ? { x: aa.x, y: bb.y } : { x: bb.x, y: aa.y }];
      // Facing-away sockets need an outside detour, not a route that doubles back
      // along the plug and makes the cable appear to enter its wrong side.
      if (da.x && db.x && da.x !== db.x && (bb.x - aa.x) * da.x < 0) {
        const y = Math.max(aa.y, bb.y) + 40;
        middle = [
          { x: aa.x, y },
          { x: bb.x, y }
        ];
      }
      if (da.y && db.y && da.y !== db.y && (bb.y - aa.y) * da.y < 0) {
        const x = Math.max(aa.x, bb.x) + 40;
        middle = [
          { x, y: aa.y },
          { x, y: bb.y }
        ];
      }
      auto = [aa, ...middle, bb];
    }
    const ps = [a, ...(w.bends.length ? w.bends : auto), b];
    // Duplicate points give atan2(0, 0), making vertical arrowheads point right.
    return ps.filter((p, i) => !i || p.x !== ps[i - 1].x || p.y !== ps[i - 1].y);
  }
  const rect = (x, y, w, h, fill, stroke = '#64748b', rx = 3) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}"/>`;
  const line = (x, y, a, b, stroke, width = 2) =>
    `<path d="M${x} ${y}L${a} ${b}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
  const circle = (x, y, r, fill, stroke = '#64748b') =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}"/>`;
  const label = (x, y, value, fill = '#b9c8d5', fontSize = 8, anchor = 'start') =>
    `<text x="${x}" y="${y}" fill="${fill}" font-family="Arial,sans-serif" font-size="${fontSize}" text-anchor="${anchor}" pointer-events="none">${esc(value)}</text>`;
  const screw = (x, y, r = 3) =>
    circle(x, y, r, '#c3cbd1', '#566471') + line(x - r * 0.6, y, x + r * 0.6, y, '#43505d', 0.8);
  function fan(x, y, r) {
    return (
      circle(x, y, r, '#101822', '#5b6977') +
      circle(x, y, r * 0.88, '#222e3a', '#080f17') +
      Array.from(
        { length: 9 },
        (_, i) =>
          `<path d="M${x} ${y - r * 0.12}C${x + r * 0.75} ${y - r * 0.9} ${x + r * 1.05} ${y - r * 0.15} ${x + r * 0.55} ${y + r * 0.4}Q${x + r * 0.34} ${y + r * 0.13} ${x} ${y + r * 0.12}Z" fill="${i % 2 ? '#43505b' : '#56636d'}" stroke="#111c26" stroke-width=".7" transform="rotate(${i * 40} ${x} ${y})"/>`
      ).join('') +
      circle(x, y, r * 0.25, '#222e3a', '#74818b') +
      circle(x, y, r * 0.12, '#8d9aa4', '#aab4bd')
    );
  }
  function chip(x, y, w, h) {
    return (
      Array.from({ length: 5 }, (_, i) =>
        line(x - 3, y + 3 + (i * (h - 6)) / 4, x + w + 3, y + 3 + (i * (h - 6)) / 4, '#a7a69a', 1.4)
      ).join('') +
      rect(x, y, w, h, '#192429', '#6c7b75', 1) +
      line(x + 3, y + 3, x + w - 3, y + 3, '#455250', 0.7) +
      circle(x + 3, y + 4, 1, '#a7b2a4')
    );
  }
  function heatsink(x, y, w, h) {
    return (
      rect(x, y, w, h, '#53616c', '#9ea9b1', 2) +
      Array.from({ length: Math.floor(w / 5) }, (_, i) =>
        line(x + 3 + i * 5, y + 3, x + 3 + i * 5, y + h - 3, i % 2 ? '#26323b' : '#a4adb4', 2)
      ).join('')
    );
  }
  function finishes(n, scope) {
    return `<defs><linearGradient id="silver-${scope}${n.id}" x2=".25" y2="1"><stop stop-color="#e3e9ec"/><stop offset=".43" stop-color="#8c9ba6"/><stop offset=".5" stop-color="#c4ced5"/><stop offset="1" stop-color="#81929f"/></linearGradient><linearGradient id="dark-${scope}${n.id}" x2=".2" y2="1"><stop stop-color="#556471"/><stop offset=".12" stop-color="#2d3a47"/><stop offset="1" stop-color="#14212b"/></linearGradient></defs>`;
  }
  function hardware(n, scope) {
    const { w, h } = size(n),
      k = n.kind,
      silver = `url(#silver-${scope}${n.id})`,
      dark = `url(#dark-${scope}${n.id})`;
    let out = finishes(n, scope);
    const photograph = root.LabDiagramHardware?.render(n, catalog, scope, size(n));
    if (photograph !== null && photograph !== undefined) return photograph + (k === 'psu' ? psuLabels() : '');
    if (k === 'rack') {
      out += rect(0, 0, w, h, dark, '#738594', 9) + rect(29, 33, 402, h - 66, '#101b28', '#0b1420', 2);
      out += rect(29, 36, 15, h - 72, silver, '#607180', 1) + rect(416, 36, 15, h - 72, silver, '#607180', 1);
      for (let i = 0; i < n.rackUnits; i++) {
        const y = 44 + i * 40;
        out +=
          rect(44, y, 372, 40, i % 2 ? '#1c2b3b' : '#182638', '#2e4053', 0) +
          label(20, y + 24, n.rackUnits - i, '#d3dee7', 10, 'middle');
        for (const dy of [7, 20, 33])
          out +=
            rect(33, y + dy - 2, 7, 4, '#162330', '#566675', 0.4) +
            rect(420, y + dy - 2, 7, 4, '#162330', '#566675', 0.4);
        out += line(44, y, 416, y, '#4b5e70', 0.5);
      }
      out += Array.from({ length: 22 }, (_, i) =>
        rect(57 + i * 16, h - 25, 9, 3, '#101b28', '#101b28', 1)
      ).join('');
      return (
        out +
        [
          [10, 10],
          [450, 10],
          [10, h - 10],
          [450, h - 10]
        ]
          .map(([x, y]) => screw(x, y))
          .join('')
      );
    }
    if (k === 'motherboard') {
      out += `<path d="M6 0H482V420H488V604L482 610H6L0 604V6Z" fill="#245344" stroke="#a9b99b" stroke-width="2"/>`;
      // Buses fan out from the CPU, DIMMs and PCIe area rather than crossing the board as stripes.
      for (let i = 0; i < 20; i++)
        out += `<path d="M${138 + i * 10} 580V${535 - (i % 3) * 9}L${160 + i * 9} ${512 - (i % 3) * 9}V${390 - (i % 5) * 8}L${220 + i * 7} ${360 - (i % 5) * 8}" stroke="${i % 2 ? '#4c7c60' : '#32634d'}" fill="none" stroke-width=".7"/>`;
      for (let i = 0; i < 18; i++)
        out += `<path d="M296 ${147 + i * 4}H${305 + i * 0.45}L${315 + i * 0.4} ${155 + i * 5}H346" fill="none" stroke="#668b62" stroke-width=".55"/>`;
      // Folded metal I/O shield, stacked USB housings, Ethernet magnetics and audio block.
      out += rect(1, 41, 69, 271, silver, '#8d9fa7', 2) + rect(1, 43, 27, 267, '#7d909b', '#d1dadc', 1);
      for (const [y, h] of [
        [45, 45],
        [98, 66],
        [174, 37],
        [218, 28],
        [253, 55]
      ]) {
        out +=
          rect(28, y, 42, h, silver, '#a4b5bd', 1) +
          line(33, y + 3, 66, y + 3, '#eff4f4', 0.8) +
          line(67, y + 4, 67, y + h - 4, '#687f8c', 1);
      }
      out +=
        label(35, 63, 'DP', '#3b5362', 5) +
        label(35, 83, 'HDMI', '#3b5362', 5) +
        label(35, 111, 'USB', '#3b5362', 5) +
        label(35, 133, 'SS USB', '#3b5362', 5) +
        label(35, 156, 'TYPE C', '#3b5362', 5) +
        label(35, 195, 'LAN', '#3b5362', 5) +
        label(35, 235, 'SS USB', '#3b5362', 5) +
        label(35, 283, 'AUDIO', '#3b5362', 5);
      out += heatsink(84, 50, 71, 51) + heatsink(98, 126, 38, 110) + heatsink(130, 267, 110, 45);
      for (let i = 0; i < 6; i++)
        out +=
          rect(157 + i * 22, 73, 16, 20, '#899595', '#3a4c46', 2) +
          label(165 + i * 22, 85, 'R22', '#374943', 4, 'middle');
      for (let i = 0; i < 6; i++)
        out +=
          circle(156, 120 + i * 21, 6, silver, '#637667') +
          line(152, 120 + i * 21, 160, 120 + i * 21, '#75867b', 0.7);
      // LGA retention frame and pin bed line up with the CPU snap position.
      out +=
        rect(183, 124, 124, 124, silver, '#a7b4b7', 3) + rect(193, 134, 104, 104, '#192820', '#b7a778', 1);
      for (let i = 0; i < 16; i++)
        for (let j = 0; j < 16; j++)
          if (i < 5 || i > 10 || j < 5 || j > 10)
            out += circle(198 + i * 6, 140 + j * 6, 0.75, '#b7a370', '#8a805a');
      out += `<path d="M303 130V245Q305 252 316 248V151" fill="none" stroke="#dce4e3" stroke-width="3"/>`;
      out += label(245, 262, 'LGA CPU SOCKET', '#c6d0b9', 7, 'middle');
      for (const m of catalog.motherboard.mounts) {
        if (m.kind === 'ram')
          out +=
            rect(m.x, m.y, 24, 210, '#1b2522', '#b6b59b', 1) +
            rect(m.x + 8, m.y + 9, 8, 192, '#060e0b', '#766d51', 0) +
            rect(m.x - 3, m.y - 3, 30, 10, '#cfccb2', '#777e68', 1) +
            rect(m.x - 3, m.y + 202, 30, 10, '#cfccb2', '#777e68', 1);
        if (m.kind === 'gpu')
          out +=
            rect(m.x + 52, m.y + 70, 146, 14, '#202c29', '#a0a996', 1) +
            rect(m.x + 57, m.y + 75, 132, 4, '#080f0c', '#a89562', 0) +
            rect(m.x + 192, m.y + 69, 12, 17, '#c4c8b9', '#65776a', 1);
        if (m.kind === 'm2')
          out +=
            rect(m.x, m.y + 3, 12, 26, '#343e32', '#b5a068', 1) +
            circle(m.x + 116, m.y + 16, 4, '#abb7a5', '#716f4e') +
            label(m.x + 44, m.y + 22, 'M.2 / NVMe', '#c6d0b9', 7);
      }
      out += heatsink(316, 365, 106, 80) + label(370, 411, 'CHIPSET', '#d5e0da', 9, 'middle');
      out +=
        rect(64, 540, 135, 11, '#2b3b30', '#9eae99', 1) + rect(64, 568, 135, 11, '#2b3b30', '#9eae99', 1);
      out +=
        circle(90, 372, 28, silver, '#65796c') +
        circle(90, 372, 23, '#bac5c3', '#e4e9e5') +
        label(90, 376, 'CR2032', '#53675d', 7, 'middle');
      out += chip(139, 358, 24, 30) + chip(284, 529, 34, 32) + chip(360, 526, 27, 35);
      for (let i = 0; i < 12; i++)
        out += circle(40 + (i % 4) * 22, 455 + Math.floor(i / 4) * 23, 6, silver, '#637667');
      for (let i = 0; i < 18; i++)
        out += rect(165 + (i % 6) * 22, 482 + Math.floor(i / 6) * 12, 7, 4, '#b6ac86', '#365744', 0.5);
      for (const [x, y] of [
        [10, 10],
        [478, 10],
        [10, 600],
        [478, 600],
        [10, 310],
        [478, 310]
      ])
        out += circle(x, y, 5, '#c2c4a6', '#c7ba83') + circle(x, y, 2, '#1b2d25', '#435b43');
      out +=
        label(245, 40, 'EAGLE / FULL ATX', '#cbd6bd', 11, 'middle') +
        label(245, 596, 'PCIe · DDR · SATA · M.2', '#c6d0b9', 8, 'middle');
      return out;
    }
    if (k === 'cpu') {
      out += rect(0, 0, 100, 100, '#234c3d', '#a59665', 2);
      for (let i = 0; i < 13; i++)
        out +=
          rect(4 + i * 7, 1, 3, 3, '#cab974', '#cab974', 0) +
          rect(4 + i * 7, 96, 3, 3, '#cab974', '#cab974', 0);
      out += `<path d="M17 8H83L92 17V35H88V65H92V83L83 92H17L8 83V65H12V35H8V17Z" fill="${silver}" stroke="#ecf0ed"/>`;
      out +=
        label(50, 42, 'EAGLE', '#46555e', 9, 'middle') +
        label(50, 55, 'PROCESSOR', '#53616a', 7, 'middle') +
        label(50, 68, 'LGA · 64 BIT', '#58646b', 5, 'middle') +
        `<path d="M4 88L12 96H4Z" fill="#e3c46c"/>`;
      return `<g transform="scale(${w / 100} ${h / 100})">${out}</g>`;
    }
    if (k === 'ram') {
      out += rect(0, 0, w, h, '#244b39', '#91a27e', 1);
      for (let i = 0; i < 8; i++) out += chip(3, 8 + (i * (h - 18)) / 8, w - 6, (h - 28) / 8 - 4);
      for (let i = 0; i < 32; i++) out += rect(0, 5 + (i * (h - 10)) / 32, 2, 4, '#c8ae65', '#c8ae65', 0);
      return out + rect(5, h * 0.35, w - 9, h * 0.2, '#dce1d8', '#758576', 0.5);
    }
    if (k === 'gpu') {
      out += rect(9, 6, 270, 68, '#294c3d', '#8eaa89', 1) + rect(29, 5, 250, 68, dark, '#8ea0ab', 4);
      // Finned aluminum cooler, copper heat-pipe edges and a sculpted dual-fan shroud.
      for (let i = 0; i < 43; i++)
        out += line(38 + i * 5.4, 8, 38 + i * 5.4, 70, i % 2 ? '#5d6b74' : '#24343f', 1.3);
      out += line(45, 7, 266, 7, '#b89262', 2) + line(45, 71, 266, 71, '#a77f50', 2);
      out += `<path d="M30 7H273L277 13V66L267 72H34L29 64V16Z" fill="#293943" stroke="#81949f"/><path d="M37 9H264L252 20H50ZM42 61H252L268 70H31Z" fill="${silver}" stroke="#96a7af"/>`;
      out +=
        fan(94, 39, 30) +
        fan(207, 39, 30) +
        circle(94, 39, 31, 'none', '#a4b4ba') +
        circle(207, 39, 31, 'none', '#a4b4ba');
      out += label(150, 43, 'GPU', '#91a3ad', 6, 'middle');
      // Full-height vented slot bracket with individually addressable HDMI and DisplayPort sockets.
      out +=
        `<path d="M1 0H23L29 6V76H19V80H7V76H1Z" fill="${silver}" stroke="#879aa6"/>` +
        rect(1, 3, 6, 70, '#869ba6', '#c6d1d6', 1);
      for (let i = 0; i < 11; i++) out += `<path d="M2 ${5 + i * 6}h3v3H2Z" fill="#243c4b"/>`;
      out += screw(23, 6, 2) + screw(23, 75, 2);
      for (let i = 0; i < 26; i++) out += rect(55 + i * 5.3, 74, 3.5, 6, '#d8b85d', '#8c7641', 0);
      out += rect(97, 74, 6, 6, '#dce8eb', '#dce8eb', 0) + rect(235, 0, 20, 5, '#18272d', '#9aa58b', 0.5);
      return out;
    }
    if (k === 'hdd') {
      out += rect(0, 0, w, h, silver, '#526470', 6) + rect(7, 7, w - 14, h - 32, '#c7d0d4', '#f0f3f2', 5);
      out +=
        circle(61, 68, 48, '#7f939f', '#556c78') +
        circle(61, 68, 44, silver, '#eef4f7') +
        circle(61, 68, 31, 'none', '#d7e3e8') +
        circle(61, 68, 12, '#6b818d', '#eff5f6') +
        circle(61, 68, 5, '#233744', '#a0b2bb');
      out +=
        `<path d="M109 124L51 70L62 60L119 111Z" fill="${silver}" stroke="#526b79"/><path d="M108 113L75 76" stroke="#e0e9ed" stroke-width="3"/>` +
        circle(111, 117, 12, '#8f9ea6', '#edf4f5') +
        circle(111, 117, 5, '#415b68', '#c5d0d3');
      out += rect(15, 151, 100, 23, '#28513e', '#658876', 1) + chip(47, 153, 25, 14);
      out += [
        [9, 12],
        [121, 12],
        [9, 139],
        [121, 139]
      ]
        .map(([x, y]) => screw(x, y))
        .join('');
      return out + label(64, 142, '3.5 inch · SATA', '#445f6c', 7, 'middle');
    }
    if (k === 'ssd') {
      out +=
        rect(0, 0, w, h, dark, '#a7b2ba', 5) +
        rect(7, 7, w - 14, h - 14, 'none', '#677883', 3) +
        rect(13, 23, w - 26, 84, '#e5e9e8', '#92a2ab', 2);
      out +=
        label(55, 44, 'EAGLE STORAGE', '#37515d', 7, 'middle') +
        label(55, 71, 'SSD', '#244354', 24, 'middle') +
        label(55, 89, '2.5 inch / SATA', '#65767d', 7, 'middle');
      out += Array.from({ length: 22 }, (_, i) =>
        rect(22 + i * 3, 115, i % 3 ? 1 : 2, 11, '#b5c4cc', '#b5c4cc', 0)
      ).join('');
      return (
        out +
        [
          [6, 7],
          [104, 7],
          [6, 139],
          [104, 139]
        ]
          .map(([x, y]) => screw(x, y, 2))
          .join('')
      );
    }
    if (k === 'm2') {
      out += `<path d="M0 0H120V32H0V21Q10 16 0 11Z" fill="#28543f" stroke="#99ad8e"/>`;
      for (let i = 0; i < 9; i++) out += rect(111, 2 + i * 3.1, 9, 1.8, '#d5b555', '#91783c', 0);
      out +=
        chip(18, 4, 21, 24) +
        chip(45, 4, 27, 24) +
        chip(79, 5, 20, 22) +
        rect(49, 8, 19, 15, '#cad6c7', '#728a75', 1) +
        label(58, 18, 'NVMe', '#365544', 4, 'middle');
      out += circle(4, 16, 5, 'none', '#c4b476');
      return out;
    }
    if (k === 'psu')
      return (
        out +
        rect(0, 0, w, h, dark, '#81949f', 5) +
        [
          [12, 12],
          [w - 12, 12],
          [12, h - 12],
          [w - 12, h - 12]
        ]
          .map(([x, y]) => screw(x, y, 4))
          .join('') +
        psuLabels()
      );
    if (k === 'fan') {
      out +=
        rect(0, 0, w, h, dark, '#8f9da8', 8) + circle(50, 50, 45, '#0d1823', '#738492') + fan(50, 50, 41);
      out +=
        line(76, 83, 96, 91, '#d0a83e', 1.2) +
        line(77, 81, 96, 88, '#af4545', 1.2) +
        line(78, 79, 96, 85, '#152735', 1.2);
      return (
        out +
        [
          [8, 8],
          [92, 8],
          [8, 92],
          [92, 92]
        ]
          .map(([x, y]) => circle(x, y, 5, '#131f2a', '#647887') + screw(x, y, 2))
          .join('')
      );
    }
    if (catalog[k].rackSize) {
      out +=
        rect(0, 0, w, h, k === 'patch_panel' || k === 'pdu' ? dark : silver, '#536c7c', 2) +
        rect(0, 2, 16, h - 4, '#303f4c', '#91a3ad', 1) +
        rect(w - 16, 2, 16, h - 4, '#303f4c', '#91a3ad', 1);
      for (const x of [8, w - 8]) for (const y of [9, h - 9]) out += screw(x, y, 2.5);
      out += line(17, 2, w - 17, 2, '#e5edf0', 0.7) + line(17, h - 2, w - 17, h - 2, '#2b414f', 1);
      if (n.view === 'rear') {
        if (k === 'server') {
          out += rect(19, 5, 334, 69, '#a7b1b7', '#526979', 2);
          for (const [x, width] of [
            [24, 76],
            [108, 108],
            [224, 124]
          ])
            for (let j = 0; j < 3; j++) {
              out += rect(x, 8 + j * 9, width, 7, '#586973', '#d0d6d9', 1);
              for (let i = 0; i < Math.floor(width / 5) - 1; i++)
                out += rect(x + 3 + i * 5, 10 + j * 9, 2, 3, '#24333e', '#24333e', 0.3);
            }
          out +=
            rect(22, 47, 190, 27, '#34444f', '#d1d8dc', 1) +
            label(29, 52, 'iDRAC', '#d4dee4', 3.5, 'middle') +
            label(137, 53, 'LAN 1–4', '#d4dee4', 4, 'middle');
          // Side-by-side redundant hot-swap PSUs, matching the rear chassis layout.
          for (const [i, x] of [220, 288].entries()) {
            out +=
              rect(x, 40, 64, 35, dark, '#d0d8db', 1) +
              rect(x + 3, 42, 26, 31, '#3c4d57', '#8d9b9f', 1) +
              fan(x + 47, 57, 12) +
              `<path d="M${x + 33} 43V70H${x + 37}" fill="none" stroke="#739889" stroke-width="2.5"/>` +
              rect(x + 2, 42, 6, 6, '#76a990', '#2c5c4a', 1) +
              circle(x + 59, 70, 1.5, '#67cba4', '#467b68') +
              label(x + 15, 73, 'PSU ' + (i + 1), '#c5d3da', 3.5, 'middle');
          }
        } else if (k === 'patch_panel') {
          out +=
            rect(23, 7, 325, 26, '#1b2c35', '#8b9a9e', 1) +
            label(24, 37, 'REAR · IDC PUNCH-DOWN TERMINALS', '#d1dbde', 5);
        } else if (k === 'ups') {
          out += rect(25, 9, 268, 78, dark, '#748c98', 2);
          for (let i = 0; i < 30; i++) out += line(32 + i * 8.3, 15, 32 + i * 8.3, 77, '#203a4a', 3);
          out +=
            rect(302, 12, 49, 79, '#374b59', '#738a96', 2) +
            label(328, 24, 'BATTERY', '#b3c9d2', 5, 'middle') +
            label(328, 33, 'CONNECTOR', '#b3c9d2', 4, 'middle') +
            label(29, 105, 'UPS · REAR OUTPUTS', '#304d60', 7);
        } else if (k === 'pdu') out += label(23, 35, 'REAR · IEC OUTLETS', '#c5d4dd', 5);
        else {
          out += rect(24, 6, 315, 27, '#314b5a', '#6d828e', 1);
          for (let i = 0; i < 32; i++) out += line(150 + i * 5.4, 10, 150 + i * 5.4, 29, '#172d3b', 2);
          out +=
            label(91, 32, 'CONSOLE', '#c1d2dc', 4, 'middle') +
            label(350, 10, 'AC', '#304a5d', 4, 'middle') +
            label(26, 37, 'REAR PANEL', '#304a5d', 5);
        }
        return out;
      }
      if (['switch', 'core_switch', 'router', 'patch_panel'].includes(k)) {
        out += rect(73, 3, 268, k === 'core_switch' ? 32 : 19, '#344754', '#536c79', 1);
        const count = catalog[k].ports.filter(
          (p) => p.media === 'ethernet' && (p.face || 'front') === 'front'
        ).length;
        for (let i = 0; i < count; i++)
          out += label(
            80 + (i % 24) * 11,
            22 + Math.floor(i / 24) * 17,
            i + 1,
            k === 'patch_panel' ? '#c6d5df' : '#2b4454',
            4,
            'middle'
          );
        if (k === 'router')
          out += Array.from({ length: 18 }, (_, i) =>
            line(192 + i * 7, 7, 192 + i * 7, 25, '#526978', 2)
          ).join('');
        out += circle(27, 10, 2, '#7dbd8e', '#3f8560') + circle(34, 10, 2, '#f4cd76', '#aa945c');
      }
      if (k === 'server') {
        out += rect(18, 4, 336, 72, '#162630', '#7d939f', 2) + rect(35, 8, 300, 58, '#0d1c27', '#4c626e', 1);
        // PowerEdge-style 2U front: sixteen vertical hot-swap drive carriers and status ears.
        for (let i = 0; i < 16; i++) {
          const x = 38 + i * 18.2;
          out +=
            rect(x, 9, 16.2, 56, '#283a45', '#91a0a6', 1) +
            rect(x + 2, 12, 12.2, 42, '#101f29', '#4e646d', 0.7);
          for (let j = 0; j < 9; j++) out += line(x + 3, 16 + j * 4, x + 13, 14 + j * 4, '#59707a', 0.8);
          out +=
            rect(x + 3, 56, 10, 5, '#6a7f86', '#b9c7ca', 0.7) + circle(x + 11, 12, 1.1, '#6fc6a0', '#3b8266');
        }
        out +=
          circle(25, 15, 4, '#355b6d', '#b1c7d0') +
          circle(25, 15, 1.3, '#8edbc2') +
          circle(25, 47, 3, '#396f9c', '#99b9cf');
        out += label(347, 17, 'i', '#aec6d1', 7, 'middle') + rect(341, 24, 11, 29, '#2b3c48', '#839ba6', 2);
        out +=
          label(42, 73, 'DELL · PowerEdge style', '#bbc9d1', 6) +
          label(320, 73, 'FRONT', '#b4c7d2', 5, 'end');
      }
      if (k === 'ups') {
        out +=
          rect(24, 9, 115, 56, dark, '#617988', 3) +
          rect(35, 17, 92, 30, '#16424b', '#689b9b', 2) +
          label(81, 31, '230 V  |  100%', '#88dcc6', 8, 'middle') +
          label(81, 42, 'ONLINE · BATTERY OK', '#88c6bc', 5, 'middle');
        out += circle(59, 55, 3, '#83b8b3') + circle(82, 55, 3, '#83b8b3') + circle(105, 55, 3, '#83b8b3');
        for (let i = 0; i < 20; i++) out += line(160 + i * 8, 10, 160 + i * 8, 90, '#425b6b', 3);
        out += label(30, 91, 'RACK UPS / BATTERY BACKUP', '#304e61', 8);
      }
      if (k === 'pdu') out += label(25, 14, 'PDU', '#e0c38b', 7) + circle(32, 26, 4, '#a44439', '#df8676');
      out += label(
        24,
        h - 6,
        {
          switch: '24 PORT GIGABIT',
          core_switch: '48 PORT CORE',
          router: 'EDGE ROUTER',
          patch_panel: 'CAT6 PATCH PANEL',
          server: '',
          ups: '3U UPS',
          pdu: 'POWER DISTRIBUTION'
        }[k],
        k === 'patch_panel' || k === 'pdu' ? '#b9cbd8' : '#2c4b5e',
        5.5
      );
      return out;
    }
    return null;
  }
  function artwork(n, scope) {
    const { w, h } = size(n),
      c = n.color,
      k = n.kind;
    let out = hardware(n, scope);
    if (out !== null) return out;
    out = '';
    if (k === 'fence')
      return `<rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="${c}" fill-opacity=".045" stroke="${c}" stroke-width="2" stroke-dasharray="9 6"/>`;
    if (catalog[k].shape === 'network_logic') {
      const icon = catalog[k].icon;
      if (['router', 'l3'].includes(icon)) {
        out = `<ellipse cx="80" cy="64" rx="66" ry="37" fill="#307c9e" stroke="#24647f" stroke-width="2"/><path d="M14 47V65M146 47V65" stroke="#24647f" stroke-width="2"/><ellipse cx="80" cy="47" rx="66" ry="35" fill="#d8f1fa" stroke="${c}" stroke-width="2"/>`;
        for (const r of [0, 90, 180, 270])
          out += `<path d="M72 43H48V36L35 47L48 58V51H72" fill="${c}" transform="rotate(${r} 80 47)"/>`;
        if (icon === 'l3') out += label(80, 103, 'LAYER 3', '#225b77', 9, 'middle');
      } else if (['switch', 'hub', 'bridge'].includes(icon)) {
        out =
          `<path d="M12 24L28 12H146L154 24V82L142 94H12Z" fill="#b8ddeb" stroke="${c}" stroke-width="2"/>` +
          rect(12, 24, 130, 64, '#e8f5fa', c, 4);
        for (let i = 0; i < 6; i++) out += rect(25 + i * 18, 68, 12, 10, '#284f67', '#68a4ba', 1);
        out += `<path d="M30 40H116M106 32L118 40L106 48M44 50H126M55 58L43 50L55 42" stroke="${c}" stroke-width="3" fill="none"/>`;
        if (icon === 'bridge' || icon === 'hub')
          out += label(80, 108, icon.toUpperCase(), '#225b77', 9, 'middle');
      } else if (icon === 'storage' || icon === 'dns') {
        out = rect(27, 5, 106, 96, '#e3f1f7', c, 8);
        for (let i = 0; i < 3; i++)
          out +=
            rect(36, 16 + i * 27, 88, 21, '#345a70', '#83aabd', 3) +
            circle(113, 26 + i * 27, 2, '#72cfab', '#559e87');
        out += label(80, 60, icon === 'dns' ? 'DNS' : 'NAS', '#e4f4fa', 15, 'middle');
      } else if (icon === 'printer')
        out =
          rect(39, 4, 82, 42, '#fff', '#88a5b5', 2) +
          rect(17, 32, 126, 59, '#c2dce8', c, 6) +
          rect(36, 66, 88, 41, '#fff', '#88a5b5', 1) +
          line(48, 80, 112, 80, '#91a9b6') +
          line(48, 91, 112, 91, '#91a9b6') +
          circle(128, 45, 3, '#6ac4a1');
      else if (icon === 'subnet' || icon === 'vlan') {
        out = `<rect x="8" y="8" width="144" height="91" rx="13" fill="#e9f5fa" stroke="${c}" stroke-width="2" stroke-dasharray="6 4"/>`;
        for (const x of [35, 80, 125])
          out += rect(x - 13, 53, 26, 20, '#b6d8e8', c, 3) + line(x, 53, x, 36, c, 1.5);
        out += line(35, 36, 125, 36, c, 1.5) + label(80, 91, icon.toUpperCase(), '#225b77', 10, 'middle');
      } else if (icon === 'vpn')
        out =
          `<path d="M80 5L137 25V63Q130 93 80 108Q30 93 23 63V25Z" fill="#d9eef6" stroke="${c}" stroke-width="2"/>` +
          rect(54, 47, 52, 34, '#4488a6', '#225770', 5) +
          `<path d="M65 47V35a15 15 0 0 1 30 0V47" fill="none" stroke="#4488a6" stroke-width="6"/>` +
          circle(80, 62, 4, '#e9f5fa');
      else
        out =
          rect(17, 15, 126, 79, '#d9eef6', c, 10) +
          `<path d="M30 55H63L95 30H131M63 55L95 80H131M120 22L132 30L120 38M120 72L132 80L120 88" fill="none" stroke="${c}" stroke-width="3"/>`;
      return out;
    }
    if (isBlueprint(n))
      return (
        rect(0, 0, w, h, '#202a36', '#6b849a', 7) +
        rect(0, 0, w, 34, c, c, 6) +
        line(0, 35, w, 35, '#0e1b27', 2) +
        label(w - 11, 23, 'ƒ', '#ffffff', 17, 'end')
      );
    if (isProgram(n)) {
      const b = catalog[k].block;
      const d =
        b === 'control'
          ? `M8 0H25L30 6H50L55 0H${w - 8}Q${w} 0 ${w} 8V40H44L39 46H25V${h - 26}H${w}V${h - 8}Q${w} ${h} ${w - 8} ${h}H55L50 ${h + 6}H30L25 ${h}H8Q0 ${h} 0 ${h - 8}V8Q0 0 8 0Z`
          : b === 'boolean'
            ? `M20 0H${w - 20}L${w} ${h / 2}L${w - 20} ${h}H20L0 ${h / 2}Z`
            : b === 'hat'
              ? `M0 22Q20 -4 60 12H${w - 8}Q${w} 12 ${w} 20V${h - 8}Q${w} ${h} ${w - 8} ${h}H55L50 ${h + 6}H30L25 ${h}H8Q0 ${h} 0 ${h - 8}Z`
              : `M8 0H25L30 6H50L55 0H${w - 8}Q${w} 0 ${w} 8V${h - 8}Q${w} ${h} ${w - 8} ${h}H55L50 ${h + 6}H30L25 ${h}H8Q0 ${h} 0 ${h - 8}V8Q0 0 8 0Z`;
      return b === 'reporter'
        ? rect(0, 0, w, h, c, '#244936', h / 2)
        : `<path d="${d}" fill="${c}" stroke="#314556" stroke-width="1.2"/><path d="M12 10H${w - 12}" stroke="#ffffff" opacity=".25"/>`;
    }
    if (k === 'decision')
      return `<path d="M${w / 2} 0L${w} ${h / 2}L${w / 2} ${h}L0 ${h / 2}Z" fill="#f1f6fb" stroke="${c}" stroke-width="2"/>`;
    if (k === 'data')
      return `<path d="M25 0H${w}L${w - 25} ${h}H0Z" fill="#eff6ff" stroke="${c}" stroke-width="2"/>`;
    if (k === 'cloud')
      return `<path d="M30 90C-15 90 0 35 28 38C25 0 100 -7 111 32C155 10 186 80 140 90Z" fill="#e5f3fb" stroke="${c}" stroke-width="3"/>`;
    if (k === 'firewall') {
      out = rect(0, 0, w, h, '#9c452c', '#54352e');
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 4; j++)
          out += rect(j * 45 - (i % 2) * 22, i * 22, 42, 20, '#bd6650', '#e8a693', 0);
      return out;
    }
    if (k === 'computer')
      return (
        rect(0, 0, 120, 78, '#253547') +
        rect(7, 7, 106, 62, '#9ccfe6') +
        rect(49, 78, 22, 20, '#738596') +
        rect(28, 98, 65, 6, '#526779') +
        rect(130, 8, 28, 98, '#293b4b') +
        circle(144, 83, 3, '#51d8b2')
      );
    if (k === 'network_server')
      return (
        rect(35, 0, 90, h, '#31475c') +
        [12, 38, 64].map((y) => rect(42, y, 76, 20, '#17293b') + circle(109, y + 10, 3, '#54cf9f')).join('')
      );
    if (k === 'access_point')
      return (
        circle(80, 55, 43, '#e5edf4', c) +
        [25, 35, 45]
          .map(
            (r) =>
              `<path d="M${80 - r} 55Q80 ${55 - r} ${80 + r} 55" fill="none" stroke="${c}" stroke-width="3"/>`
          )
          .join('')
      );
    if (k === 'text') return '';
    out = rect(0, 0, w, h, '#eff6ff', c, k === 'terminator' ? 45 : 8);
    if (k === 'subprocess') out += line(15, 0, 15, h, c) + line(w - 15, 0, w - 15, h, c);
    if (['program', 'loop', 'function', 'variable'].includes(k))
      out +=
        rect(0, 0, 12, h, c, c, 4) +
        `<text x="25" y="25" fill="${c}" font-size="14">${esc({ program: 'DO', loop: 'LOOP', function: 'ƒ', variable: 'var' }[k])}</text>`;
    if (k === 'document')
      out += `<path d="M0 ${h - 12}Q${w / 4} ${h - 30} ${w / 2} ${h - 12}T${w} ${h - 12}" fill="none" stroke="${c}"/>`;
    return out;
  }
  function psuLabels() {
    return (
      label(88, 23, '24-PIN ATX MOTHERBOARD', '#d9dfe0', 6.5, 'middle') +
      label(208, 23, 'CPU 4+4', '#d9dfe0', 7, 'middle') +
      label(72, 82, 'PCIe 6+2', '#d9dfe0', 7, 'middle') +
      label(193, 82, 'SATA / PERIPHERAL', '#d9dfe0', 6, 'middle')
    );
  }
  function powerSocket(p, n, scope) {
    const cols = p.columns || 4,
      pitch = 7.2,
      cell = 6.2,
      width = cols * pitch + 8,
      height = 26,
      x = p.x - width / 2,
      y = p.y - height / 2,
      gid = scope + 'socket-' + n.id + '-' + p.id;
    let out = `<defs><linearGradient id="${gid}" x2=".2" y2="1"><stop stop-color="#596066"/><stop offset=".18" stop-color="#24292d"/><stop offset=".65" stop-color="#090d10"/><stop offset="1" stop-color="#444c51"/></linearGradient></defs>`;
    out +=
      rect(x - 1, y - 1, width + 2, height + 2, '#080c0f', '#151b20', 3) +
      rect(x, y, width, height, '#171e23', '#777f83', 2) +
      line(x + 3, y + 2, x + width - 3, y + 2, '#7c8385', 0.7) +
      rect(p.x - 5, y - 4, 10, 4, '#1b242a', '#535e64', 1);
    for (let i = 0; i < cols * 2; i++) {
      const cx = x + 4 + (i % cols) * pitch,
        cy = y + 4 + Math.floor(i / cols) * 10;
      const path =
        i % 3
          ? `M${cx + 1.3} ${cy}H${cx + cell - 1.3}L${cx + cell} ${cy + 1.3}V${cy + cell - 1.3}L${cx + cell - 1.3} ${cy + cell}H${cx + 1.3}L${cx} ${cy + cell - 1.3}V${cy + 1.3}Z`
          : `M${cx} ${cy}h${cell}v${cell}h-${cell}Z`;
      out += `<g data-contact="${i + 1}" data-contact-row="${Math.floor(i / cols)}" data-contact-column="${i % cols}"><path d="${path}" fill="url(#${gid})" stroke="#889092" stroke-width=".45"/><path d="${path}" transform="translate(${cx * 0.18} ${cy * 0.18}) scale(.82)" fill="#03070a"/>${rect(cx + cell * 0.43, cy + cell * 0.38, 0.9, 1.4, '#c5b484', '#86774b', 0.12)}</g>`;
    }
    return out;
  }
  function connector(p, n, scope) {
    const x = p.x,
      y = p.y;
    if (n.kind === 'patch_panel' && p.face === 'rear')
      return (
        rect(x - 4, y - 8, 8, 16, '#aab9ad', '#3c5650', 0.6) +
        Array.from({ length: 8 }, (_, i) =>
          line(
            x - 3,
            y - 6 + i * 1.7,
            x + 3,
            y - 6 + i * 1.7,
            ['#dfe7e4', '#d09b6a', '#dfe7e4', '#72a47b', '#dfe7e4', '#81a5c2', '#dfe7e4', '#b49a7b'][i],
            1
          )
        ).join('')
      );
    if (n.kind === 'motherboard' && p.id.startsWith('IO_')) {
      if (p.media === 'audio') {
        const color = p.id === 'IO_AUDIO1' ? '#71af84' : p.id === 'IO_AUDIO2' ? '#c78d99' : '#78a4c9';
        return (
          circle(x, y, 5.4, '#b3c0c7', '#536c7a') +
          circle(x, y, 4.2, color, '#263d4b') +
          circle(x, y, 2.5, '#14222d', '#6e8290')
        );
      }
      if (p.media === 'ethernet')
        return (
          rect(x - 9, y - 8, 18, 16, '#aab8c0', '#eff2f1', 1) +
          rect(x - 7, y - 6, 14, 12, '#10242e', '#566d7b', 0.8) +
          rect(x - 4, y + 3, 8, 3, '#10202b', '#10202b', 0) +
          Array.from({ length: 8 }, (_, i) =>
            line(x - 5.5 + i * 1.6, y - 4, x - 5.5 + i * 1.6, y, '#d6bf7b', 0.65)
          ).join('') +
          rect(x - 9, y + 6, 4, 2, '#79c28d', '#79c28d', 0.3) +
          rect(x + 5, y + 6, 4, 2, '#d3b86e', '#d3b86e', 0.3)
        );
      if (p.media === 'usb') {
        if (p.id === 'IO_USBC')
          return (
            rect(x - 8, y - 4, 16, 8, '#a7b6be', '#edf2f3', 4) +
            rect(x - 6, y - 2.3, 12, 4.6, '#152b38', '#5b7482', 2) +
            line(x - 4, y, x + 4, y, '#99aab2', 1.5)
          );
        const tongue = p.label.includes('3.0') ? '#4381aa' : '#303c44';
        return (
          rect(x - 9, y - 5, 18, 10, '#acbac3', '#e7eff1', 1) +
          rect(x - 7, y - 3.5, 14, 7, '#14232d', '#536e7b', 0.6) +
          rect(x - 6, y - 1, 12, 3, tongue, tongue, 0.5) +
          Array.from({ length: 4 }, (_, i) => rect(x - 4.5 + i * 3, y, 1, 1, '#cbb877', '#cbb877', 0)).join(
            ''
          )
        );
      }
    }
    if (p.media === 'video') {
      if (p.label.includes('VGA'))
        return (
          `<path d="M${x - 10} ${y - 5}H${x + 10}L${x + 8} ${y + 5}H${x - 8}Z" fill="#3f77a1" stroke="#c2cfd6"/>` +
          Array.from({ length: 15 }, (_, i) =>
            circle(x - 6 + (i % 5) * 3, y - 3 + Math.floor(i / 5) * 3, 0.65, '#172c3d', '#173043')
          ).join('') +
          screw(x - 13, y, 1.7) +
          screw(x + 13, y, 1.7)
        );
      const dp = p.label.includes('DisplayPort');
      const outer = dp
        ? `M${x - 9} ${y - 5}H${x + 9}V${y + 2}L${x + 6} ${y + 5}H${x - 9}Z`
        : `M${x - 9} ${y - 5}H${x + 9}V${y + 1}L${x + 5} ${y + 5}H${x - 5}L${x - 9} ${y + 1}Z`;
      return (
        `<path d="${outer}" fill="#b8c6ce" stroke="#526d7f"/><path d="${outer}" transform="translate(${x * 0.18} ${y * 0.24}) scale(.82 .76)" fill="#172a36" stroke="#79909f" stroke-width=".6"/>` +
        line(x - 6, y, x + 6, y, '#a89860', 1) +
        Array.from({ length: 7 }, (_, i) =>
          line(x - 5.5 + i * 1.8, y - 0.7, x - 5.5 + i * 1.8, y + 0.7, '#d5c28a', 0.5)
        ).join('')
      );
    }
    if (n.kind === 'motherboard' && p.id === 'ATX24')
      return (
        rect(x - 8, y - 37, 16, 74, '#252e32', '#a4b09f', 1) +
        Array.from({ length: 24 }, (_, i) =>
          rect(x - 5.5 + (i % 2) * 6, y - 33 + Math.floor(i / 2) * 5.6, 4, 4, '#121c1f', '#8c9178', 0.5)
        ).join('') +
        rect(x + 7, y - 8, 3, 16, '#a8ae98', '#65725d', 1)
      );
    if (n.kind === 'psu') return powerSocket(p, n, scope);
    if (p.media === 'signal') {
      const color =
        {
          exec: '#f4f6f8',
          bool: '#d66068',
          float: '#87d195',
          int: '#6bd5be',
          vector: '#efd87d',
          object: '#70c2ef',
          string: '#e79acc',
          data: '#a4bdd4'
        }[p.type] || '#8bb9dd';
      return p.type === 'exec'
        ? `<path d="M${x - 4} ${y - 5}H${x + 1}L${x + 6} ${y}L${x + 1} ${y + 5}H${x - 4}Z" fill="#263747" stroke="${color}" stroke-width="1.5"/>`
        : circle(x, y, 4, color, '#24384c');
    }
    if (p.media === 'ethernet')
      return (
        rect(x - 4.5, y - 4, 9, 8, '#172a36', '#a6b5bc', 0.7) +
        rect(x - 2, y + 2, 4, 2, '#0b1620', '#0b1620', 0) +
        Array.from({ length: 4 }, (_, i) =>
          line(x - 3 + i * 2, y - 2, x - 3 + i * 2, y, '#d1b879', 0.7)
        ).join('') +
        rect(x + 2.5, y - 4, 2, 1, '#76d4a3', '#76d4a3', 0)
      );
    if (p.media === 'power') {
      if (catalog[n.kind].rackSize)
        return (
          rect(x - 9, y - 7, 18, 14, '#17232e', '#93a5af', 1) +
          `<path d="M${x - 6} ${y - 4}H${x + 6}V${y + 4}H${x - 6}Z" fill="#263847" stroke="#627887" stroke-width=".7"/>` +
          line(x - 4, y - 2, x - 4, y + 2, '#c0bda9', 1.7) +
          line(x + 4, y - 2, x + 4, y + 2, '#c0bda9', 1.7) +
          line(x, y - 4, x, y - 1, '#c0bda9', 1.7)
        );
      if (p.label === 'SATA' || ['hdd', 'ssd'].includes(n.kind))
        return (
          rect(x - 12, y - 3, 24, 6, '#1f2c35', '#b89b68', 0.6) +
          Array.from({ length: 12 }, (_, i) =>
            line(x - 10 + i * 1.7, y - 1, x - 10 + i * 1.7, y + 2, '#cfac65', 0.7)
          ).join('')
        );
      if (/FAN/.test(p.label))
        return (
          rect(x - 6, y - 3, 12, 6, '#d4d9d1', '#778c88', 0.7) +
          Array.from({ length: 4 }, (_, i) =>
            rect(x - 4.5 + i * 3, y - 1, 1.5, 2.5, '#5a6868', '#6e7d7a', 0)
          ).join('')
        );
      const count = /24/.test(p.label) ? 12 : /8/.test(p.label) ? 4 : 3;
      return (
        rect(x - count * 1.7 - 2, y - 5, count * 3.4 + 4, 10, '#28323b', '#cfb98d', 1) +
        Array.from({ length: count * 2 }, (_, i) =>
          rect(
            x - count * 1.7 + (i % count) * 3.4,
            y - 3 + Math.floor(i / count) * 3.5,
            2.2,
            2.2,
            '#101a23',
            '#8c846e',
            0.2
          )
        ).join('')
      );
    }
    if (p.media === 'sata')
      return (
        rect(x - 8, y - 3, 16, 6, '#19222b', '#d9b187', 0.6) +
        `<path d="M${x - 6} ${y}H${x + 5}V${y + 2}" stroke="#d0b077" stroke-width="1.5" fill="none"/>`
      );
    if (p.media === 'usb')
      return (
        rect(x - 7, y - 3, 14, 6, '#182a36', '#9fc5d1', 0.7) +
        rect(x - 5, y - 1, 10, 2, '#5591b3', '#5591b3', 0)
      );
    if (p.media === 'fiber')
      return (
        rect(x - 5, y - 4, 10, 8, '#10393f', '#62bac4', 1) + rect(x - 3, y - 2, 6, 4, '#0c202a', '#729eaa', 0)
      );
    return rect(x - 7, y - 3, 14, 6, '#172736', '#a6b5c7', 1) + line(x - 4, y, x + 4, y, '#a9a797', 1);
  }
  function labelLayout(n) {
    const s = size(n),
      spec = catalog[n.kind],
      bp = isBlueprint(n),
      program = isProgram(n),
      fence = n.kind === 'fence',
      text = n.kind === 'text';
    const external = spec.group === 'Computer hardware' || spec.shape === 'network_logic' || spec.rackSize;
    const lines = n.label.split('\n').slice(0, bp ? 1 : 8);
    const font =
      bp || program
        ? Math.min(
            n.fontSize,
            ((s.w - 32) * n.fontSize) / Math.max(1, textWidth(lines[0], n.fontSize, program))
          )
        : n.fontSize;
    const x = fence ? 26 : text ? 10 : bp ? 12 : s.w / 2,
      anchor = bp || fence || text ? 'start' : 'middle';
    const y = fence
      ? 8
      : text
        ? font + 10
        : bp || n.kind === 'rack'
          ? 23
          : external
            ? s.h + 20
            : program && spec.block === 'control'
              ? 28
              : s.h / 2 + 5;
    const width = Math.max(0, ...lines.map((l) => textWidth(l, font, program))),
      height = font + (lines.length - 1) * font * 1.25 + 6;
    return {
      x,
      y,
      font,
      lines,
      anchor,
      width,
      height,
      left: anchor === 'start' ? x : x - width / 2,
      top: y - font
    };
  }
  function nodeSVG(n, interactive, scope) {
    const s = size(n),
      spec = catalog[n.kind],
      bp = isBlueprint(n),
      program = isProgram(n),
      rackGear = !!spec.rackSize,
      l = labelLayout(n);
    const transform = `translate(${n.labelOffsetX || 0} ${n.labelOffsetY || 0}) rotate(${n.labelRotation || 0} ${l.x} ${l.y})`;
    const title =
      rackGear && n.parent
        ? ''
        : `<g ${interactive ? 'data-label-owner="' + esc(n.id) + '"' : ''} transform="${transform}">${n.kind === 'fence' ? rect(12, -14, Math.min(s.w - 24, Math.max(80, l.width + 24)), 30, '#f0f7fc', n.color, 6) : ''}${interactive ? rect(l.left - 4, l.top - 3, Math.max(16, l.width + 8), l.height + 6, 'transparent', 'none', 2) : ''}<text x="${l.x}" y="${l.y}" text-anchor="${l.anchor}" fill="${n.textColor}" font-size="${l.font}" font-family="${program ? 'monospace' : 'Arial,sans-serif'}" paint-order="stroke fill" stroke="${bp || program || n.kind === 'rack' ? 'none' : '#f0f7fc'}" stroke-width="2" ${interactive ? '' : 'pointer-events="none"'}>${l.lines.map((line, i) => `<tspan x="${l.x}" dy="${i ? l.font * 1.25 : 0}">${esc(line)}</tspan>`).join('')}</text></g>`;
    return `<g data-node="${esc(n.id)}" transform="translate(${n.x} ${n.y})" ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(n.label || spec.label) + '"' : ''}>${n.kind === 'text' && interactive ? rect(0, 0, s.w, s.h, 'transparent', 'none', 2) : ''}${artwork(n, scope)}${title}${ports(
      n
    )
      .filter((p) => portVisible(n, p))
      .map(
        (p) =>
          `<g data-port="${esc(p.id)}" data-owner="${esc(n.id)}" ${interactive ? 'tabindex="-1" role="button" aria-label="' + esc((n.label || n.kind) + ' · ' + p.label) + '"' : ''}><title>${esc(p.label)} · ${esc(p.media)}${p.face ? ' · ' + p.face : ''}</title>${root.LabDiagramHardware?.get(n, catalog) && n.kind !== 'psu' ? '' : connector(p, n, scope)}${bp ? `<text x="${p.x ? s.w - 12 : 12}" y="${p.y + 4}" text-anchor="${p.x ? 'end' : 'start'}" fill="#dbe5ed" font-size="11" font-family="Arial,sans-serif" pointer-events="none">${esc(p.label)}</text>` : ''}${interactive ? circle(p.x, p.y, p.media === 'ethernet' && rackGear ? 5.3 : 11, 'transparent', 'transparent') : ''}</g>`
      )
      .join('')}</g>`;
  }
  function ending(kind, p, angle, color, width = 2) {
    if (kind === 'none') return '';
    const arrowSize = 9 + width * 1.2;
    const shape =
      kind === 'arrow'
        ? `<path d="M-${arrowSize} -${arrowSize * 0.48}L0 0L-${arrowSize} ${arrowSize * 0.48}L-${arrowSize * 0.72} 0Z" fill="${color}"/>`
        : kind === 'dot'
          ? circle(0, 0, 4 + width * 0.4, color, color)
          : kind === 'square'
            ? rect(-5, -5, 10, 10, color, color, 1)
            : kind === 'atx'
              ? rect(-26, -7, 11, 14, color, color, 2) +
                rect(-16, -13, 16, 26, '#dfd8c5', '#897a5a', 1) +
                Array.from({ length: 24 }, (_, i) =>
                  rect(-7 + (i % 2) * 3, -11 + Math.floor(i / 2) * 1.8, 2, 1.3, '#3d4548', '#a18f68', 0.3)
                ).join('')
              : kind === 'fan'
                ? rect(-21, -4, 10, 8, color, color, 1) +
                  rect(-12, -5, 12, 10, '#dce1d5', '#7e908b', 1) +
                  Array.from({ length: 4 }, (_, i) =>
                    line(-4, -3 + i * 2, -1, -3 + i * 2, '#a58f58', 1)
                  ).join('')
                : kind === 'hdmi'
                  ? rect(-24, -5, 11, 10, color, color, 2) +
                    `<path d="M-14 -6H-3L0 -3V3L-3 6H-14Z" fill="#c3ced6" stroke="#6b7d8e"/><path d="M-4 -3V3" stroke="#424f5c" stroke-width="2"/>`
                  : kind === 'rj45'
                    ? rect(-21, -5, 8, 10, color, color, 2) +
                      rect(-15, -6, 12, 12, '#cfdae0', '#617d8f', 1) +
                      rect(-4, -4, 4, 8, '#e4e9e9', '#617d8f', 0.5) +
                      `<path d="M-15 -6V-9H-7V-6" fill="none" stroke="#a2b6c3" stroke-width="2"/>` +
                      Array.from({ length: 4 }, (_, i) =>
                        line(-3, -3 + i * 2, -0.5, -3 + i * 2, '#b49550', 0.8)
                      ).join('')
                    : kind === 'fiber'
                      ? rect(-22, -4, 9, 8, color, color, 2) +
                        rect(-16, -5, 10, 10, '#4eb7ba', '#246e7f', 1) +
                        rect(-6, -2.5, 6, 5, '#e0e8e7', '#78939d', 0.5) +
                        line(-14, -6, -7, -6, '#a0d6da', 2)
                      : kind === 'usb'
                        ? rect(-24, -5, 11, 10, color, color, 2) +
                          rect(-14, -5, 14, 10, '#d1dae0', '#6f8494', 1) +
                          rect(-4, -3, 3, 6, '#203641', '#6f8494', 0) +
                          rect(-10, -2, 3, 1, '#526d80', '#526d80', 0) +
                          rect(-10, 1, 3, 1, '#526d80', '#526d80', 0)
                        : kind === 'sata'
                          ? rect(-22, -6, 12, 12, color, color, 2) +
                            rect(-10, -5, 10, 10, '#334450', '#b7946b', 0.5) +
                            `<path d="M-6 -3V3H-1" fill="none" stroke="#d8b375" stroke-width="1.8"/>`
                          : rect(-24, -6, 11, 12, color, color, 2) +
                            rect(-14, -8, 14, 16, '#344752', '#97aab5', 2) +
                            rect(-6, -6, 6, 12, '#17242e', '#647b8b', 1) +
                            line(-4, -4, -4, -1, '#cfb674', 1.5) +
                            line(-4, 1, -4, 4, '#cfb674', 1.5) +
                            line(-1, -1, -1, 1, '#cfb674', 1.5);
    return `<g data-ending="${kind}" transform="translate(${p.x} ${p.y}) rotate(${angle})"><title>${esc(kind === 'usb' ? 'USB connector' : kind + ' endpoint')}</title>${shape}</g>`;
  }
  function wireAngles(ps) {
    const a = ps[0],
      b = ps.at(-1),
      next = ps.find((p) => p.x !== a.x || p.y !== a.y) || b,
      previous = [...ps].reverse().find((p) => p.x !== b.x || p.y !== b.y) || a;
    const angle = (p, q) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    return { start: angle(next, a), end: angle(previous, b) };
  }
  function seatedPlug(point, port, node, color, scope) {
    const p = port,
      media = p.media,
      normal =
        { left: { x: -1, y: 0 }, right: { x: 1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } }[
          p.direction
        ] || (catalog[node.kind].rackSize ? { x: 0, y: 1 } : null);
    const s = size(node),
      sides = [
        { d: p.x, x: -1, y: 0 },
        { d: s.w - p.x, x: 1, y: 0 },
        { d: p.y, x: 0, y: -1 },
        { d: s.h - p.y, x: 0, y: 1 }
      ];
    const direction = normal || sides.sort((a, b) => a.d - b.d)[0],
      rotation = (Math.atan2(direction.y, direction.x) * 180) / Math.PI - 90;
    const shade = scope + 'plug-' + node.id + '-' + p.id;
    let body = `<defs><linearGradient id="${shade}" x2=".2" y2="1"><stop stop-color="#596d78"/><stop offset=".35" stop-color="#253943"/><stop offset="1" stop-color="#101f29"/></linearGradient></defs>`;
    if (node.kind === 'motherboard' && p.id === 'ATX24') {
      body +=
        rect(-9, -69, 18, 138, `url(#${shade})`, '#657b86', 2) + rect(8, -10, 4, 20, '#84959b', '#314c59', 1);
      for (let i = 0; i < 12; i++) {
        const y = -61 + i * 11.1;
        body +=
          line(-5, y, 5, y, '#182e3a', 0.7) +
          `<path d="M9 ${y}C22 ${y} 18 0 28 0" fill="none" stroke="${color}" stroke-width=".85"/>`;
      }
      return `<g data-seated-plug="atx24" transform="translate(${point.x} ${point.y})"><title>24-pin ATX plug seated in motherboard socket</title>${body}</g>`;
    }
    if (node.kind === 'psu') {
      const width = (p.columns || 4) * 7.2 + 4;
      body +=
        rect(-width / 2, -10, width, 20, `url(#${shade})`, '#657b86', 2) +
        rect(-5, -13, 10, 4, '#778e99', '#314c59', 0.5);
      const leads = p.contacts === 24 ? 12 : Math.min(p.contacts, 8);
      for (let i = 0; i < leads; i++) {
        const x = -width * 0.42 + (i * width * 0.84) / Math.max(1, leads - 1);
        body +=
          line(x, -6, x, 6, '#182d38', 0.6) +
          `<path d="M${x} 10C${x} 17 0 15 0 22" fill="none" stroke="${color}" stroke-width="${p.contacts === 24 ? 0.9 : 1.3}"/>`;
      }
      return `<g data-seated-plug="${p.id === 'ATX24' ? 'atx24' : 'power'}" transform="translate(${point.x} ${point.y})"><title>Keyed power plug seated in socket</title>${body}</g>`;
    }
    if (node.kind === 'patch_panel' && p.face === 'rear') {
      for (let i = 0; i < 8; i++)
        body += `<path d="M${i % 2 ? 3 : -3} ${-6 + i * 1.6}Q${i % 2 ? 4 : -4} 9 0 11" fill="none" stroke="${['#d4e4e7', '#e5a464', '#d4e4e7', '#6fba83', '#d4e4e7', '#84b4db', '#d4e4e7', '#b69b7d'][i]}" stroke-width=".8"/>`;
      body += rect(-2, 9, 4, 4, color, '#2a4859', 1);
    } else if (media === 'power') {
      body +=
        rect(-7, -5, 14, 10, `url(#${shade})`, '#879aa3', 2) +
        rect(-4, 3, 8, 4, color, '#294956', 1.5) +
        line(-5, -2, 5, -2, '#6b7c85', 0.6) +
        line(-3, 5, 3, 5, '#1d3c4d', 0.6);
    } else if (media === 'ethernet') {
      body +=
        rect(-3.7, -2.8, 7.4, 5.6, '#9eafb4', '#d6e2e3', 0.65) +
        rect(-3, 1.8, 6, 3.8, color, '#244b5d', 1) +
        rect(-1.4, -0.5, 2.8, 3, '#c2cdd0', '#7f929b', 0.4) +
        line(-2.4, 3.5, 2.4, 3.5, '#557a8b', 0.5) +
        line(-3.5, -2.5, 3.5, -2.5, '#344e5c', 0.7);
    } else if (media === 'fiber')
      body +=
        rect(-4, -3, 8, 6, '#66a7ad', '#c2d8d9', 1) +
        rect(-2.8, 2, 5.6, 4, color, '#285361', 1) +
        line(-2, -2, 2, -2, '#a1c6ce', 0.6);
    else if (media === 'video')
      body +=
        `<path d="M-7 -3H7V2L5 4H-5L-7 2Z" fill="url(#${shade})" stroke="#97abb6" stroke-width=".7"/>` +
        rect(-4, 2, 8, 4, color, '#294c61', 1);
    else if (media === 'sata')
      body += rect(-7, -3, 14, 6, `url(#${shade})`, '#8ca3aa', 0.8) + rect(-4, 2, 8, 4, color, '#294c61', 1);
    else if (media === 'audio')
      body += circle(0, 0, 4, '#2b414f', '#a4b5bd') + rect(-2, 2, 4, 5, color, '#294c61', 1);
    else body += rect(-6, -3, 12, 6, `url(#${shade})`, '#a7bbc3', 1) + rect(-4, 2, 8, 4, color, '#294c61', 1);
    return `<g data-seated-plug="${media}" transform="translate(${point.x} ${point.y}) rotate(${rotation})"><title>Plug seated in jack</title>${body}</g>`;
  }
  function roundedPath(points, radius = 12) {
    const ps = points.filter((p, i) => {
      if (!i || i === points.length - 1) return true;
      const a = points[i - 1],
        b = points[i + 1],
        dx = p.x - a.x,
        dy = p.y - a.y,
        ex = b.x - p.x,
        ey = b.y - p.y;
      return Math.abs(dx * ey - dy * ex) > 0.01 || dx * ex + dy * ey < 0;
    });
    let out = `M${ps[0].x} ${ps[0].y}`;
    for (let i = 1; i < ps.length - 1; i++) {
      const a = ps[i - 1],
        p = ps[i],
        b = ps[i + 1],
        d1 = Math.hypot(p.x - a.x, p.y - a.y),
        d2 = Math.hypot(b.x - p.x, b.y - p.y),
        r = Math.min(radius, d1 / 2, d2 / 2);
      if (!d1 || !d2) continue;
      const x = p.x + ((a.x - p.x) * r) / d1,
        y = p.y + ((a.y - p.y) * r) / d1,
        xx = p.x + ((b.x - p.x) * r) / d2,
        yy = p.y + ((b.y - p.y) * r) / d2;
      out += `L${x} ${y}Q${p.x} ${p.y} ${xx} ${yy}`;
    }
    const end = ps.at(-1);
    return out + `L${end.x} ${end.y}`;
  }
  function wireLabelLayout(doc, w) {
    const a = point(doc, w.from),
      b = point(doc, w.to),
      font = w.fontSize || 14;
    return {
      x: (a.x + b.x) / 2 + (w.labelOffsetX || 0),
      y: (a.y + b.y) / 2 - 9 + (w.labelOffsetY || 0),
      font,
      width: textWidth(w.label, font)
    };
  }
  function wireSVG(doc, w, interactive, scope) {
    const ps = route(doc, w),
      a = ps[0],
      b = ps.at(-1),
      angles = wireAngles(ps);
    const endMarkup = (side) => {
      const p = side === 'from' ? a : b,
        e = w[side],
        marker = side === 'from' ? w.start : w.end;
      const n = e.node && doc.nodes.find((n) => n.id === e.node),
        port = n && ports(n).find((p) => p.id === e.port);
      const seated = n && port.media !== 'signal';
      const art = seated
        ? seatedPlug(p, port, n, w.color, scope)
        : ending(marker, p, side === 'from' ? angles.start : angles.end, w.color, w.width);
      return interactive && (!e.node || seated)
        ? `<g data-wire-end="${side}"><title>Tap to reconnect this line end</title>${art}<circle data-wire-end-hit cx="${p.x}" cy="${p.y}" r="${seated && port.media === 'ethernet' ? 5.3 : 10}" fill="transparent" stroke="transparent"/></g>`
        : art;
    };
    const l = wireLabelLayout(doc, w),
      caption = w.label
        ? `<g ${interactive ? 'data-wire-label="' + esc(w.id) + '"' : ''} transform="rotate(${w.labelRotation || 0} ${l.x} ${l.y})">${interactive ? rect(l.x - 4, l.y - l.font - 3, Math.max(16, l.width + 8), l.font + 12, 'transparent', 'none') : ''}<text x="${l.x}" y="${l.y}" fill="${w.color}" font-size="${l.font}" stroke="#fff" stroke-width="2" paint-order="stroke" font-family="Arial,sans-serif">${esc(w.label)}</text></g>`
        : '';
    const physical = [w.from, w.to].some(
        (e) =>
          e.node &&
          ports(doc.nodes.find((n) => n.id === e.node)).find((p) => p.id === e.port).media !== 'signal'
      ),
      jacket = physical
        ? `<path d="${roundedPath(ps)}" fill="none" stroke="#173445" stroke-opacity=".55" stroke-width="${w.width + 1.4}" stroke-linejoin="round" stroke-linecap="round" ${w.dash !== 'solid' ? 'stroke-dasharray="' + (w.dash === 'dotted' ? '2 5' : '10 6') + '"' : ''}/>`
        : '';
    return `<g data-wire="${esc(w.id)}" ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(w.label || 'Wire') + '"' : ''}>${jacket}<path d="${roundedPath(ps)}" fill="none" stroke="${w.color}" stroke-width="${w.width}" stroke-linejoin="round" stroke-linecap="round" ${w.dash !== 'solid' ? 'stroke-dasharray="' + (w.dash === 'dotted' ? '2 5' : '10 6') + '"' : ''}/>${interactive ? `<path d="${roundedPath(ps)}" fill="none" stroke="transparent" stroke-width="18"/>` : ''}${endMarkup('from')}${endMarkup('to')}${caption}</g>`;
  }
  function svg(doc, { interactive = false, viewBox, grid = false } = {}) {
    doc = normalize(doc);
    const b = bounds(doc),
      vb = viewBox || `${b.x} ${b.y} ${b.w} ${b.h}`;
    const [gx, gy, gw, gh] = vb.split(/\s+/).map(Number);
    if (![gx, gy, gw, gh].every(Number.isFinite) || gw <= 0 || gh <= 0)
      throw Error('Invalid diagram viewport');
    const scope = 'diagram-render-' + ++renderSerial + '-';
    const step = 20 * Math.max(1, 2 ** Math.ceil(Math.log2(gw / 1400)));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${b.w}" height="${b.h}" viewBox="${vb}" role="img" aria-label="Diagram" class="lab-diagram-svg">${root.LabDiagramHardware?.defs(doc, catalog, scope, !interactive) || ''}${grid ? `<defs><pattern id="${scope}grid" width="${step}" height="${step}" patternUnits="userSpaceOnUse"><circle cx="${step / 2}" cy="${step / 2}" r="${step / 20}" fill="#88afc9"/></pattern></defs><rect data-diagram-grid x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="url(#${scope}grid)"/>` : ''}${[
      ...doc.nodes
    ]
      .sort(
        (a, b) =>
          Number(b.kind === 'fence') - Number(a.kind === 'fence') ||
          Number(!!a.parent) - Number(!!b.parent) ||
          (a.parent && b.parent
            ? ({ m2: 0, cpu: 1, ram: 1, gpu: 2 }[a.kind] || 0) -
              ({ m2: 0, cpu: 1, ram: 1, gpu: 2 }[b.kind] || 0)
            : 0)
      )
      .filter((n) => {
        if (!interactive || !viewBox) return true;
        const b = bounds({ nodes: [n], wires: [] });
        return b.x + b.w >= gx && b.y + b.h >= gy && b.x <= gx + gw && b.y <= gy + gh;
      })
      .map((n) => nodeSVG(n, interactive, scope))
      .join('')}${visibleWires(doc)
      .map((w) => wireSVG(doc, w, interactive, scope))
      .join('')}</svg>`;
  }
  const api = {
    ready,
    prepare,
    needsArtwork: (doc) => root.LabDiagramHardware?.needs(doc, catalog) || false,
    empty,
    clone,
    equal,
    id,
    esc,
    make,
    size,
    ports,
    point,
    bounds,
    normalize,
    snap,
    move,
    connect,
    remove,
    route,
    wireAngles,
    roundedPath,
    portVisible,
    visibleWires,
    labelLayout,
    isBlueprint,
    isProgram,
    svg,
    catalog: () => catalog,
    setCatalog: (c) => (catalog = c)
  };
  root.LabDiagramModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
