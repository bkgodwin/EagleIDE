/* Data-only geometry, connector snapping and SVG artwork shared by editor/print. */
(function (root) {
  'use strict';
  const COORD_LIMIT = 1000000;
  const components =
    root.LabDiagramComponents ||
    (typeof module === 'object' && module.exports ? require('./diagram-components.js') : null);
  const P =
    root.LabDiagramProgram ||
    (typeof module === 'object' && module.exports ? require('./diagram-program.js') : null);
  const Routing =
    root.LabDiagramRouting ||
    (typeof module === 'object' && module.exports ? require('./diagram-routing.js') : null);
  const Cables =
    root.LabDiagramCables ||
    (typeof module === 'object' && module.exports ? require('./diagram-cables.js') : null);
  const WireView =
    root.LabDiagramWireView ||
    (typeof module === 'object' && module.exports ? require('./diagram-wire-view.js') : null);
  const Electrical =
    root.LabDiagramElectrical ||
    (typeof module === 'object' && module.exports ? require('./diagram-electrical.js') : null);
  const ElectricalArt =
    root.LabDiagramElectricalArt ||
    (typeof module === 'object' && module.exports ? require('./diagram-electrical-art.js') : null);
  const ElectricalRouting =
    root.LabDiagramElectricalRouting ||
    (typeof module === 'object' && module.exports ? require('./diagram-electrical-routing.js') : null);
  const Rack =
    root.LabDiagramRack ||
    (typeof module === 'object' && module.exports ? require('./diagram-rack.js') : null);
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
      : (pending ||= fetch('/static/diagram-catalog.json?v=20261206-electrical-refinement', {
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
    normalize(doc);
    return 0;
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
  const rackGeometry = () => ({
    unit: catalog.rack.unitHeight,
    x: catalog.rack.mountX,
    y: catalog.rack.mountY,
    extra: catalog.rack.frameExtra,
    width: catalog.rack.w
  });
  function rackPosition(parent, u, height) {
    const g = rackGeometry();
    return {
      x: parent.x + g.x,
      y: Math.round((parent.y + g.y + (parent.rackUnits + 1 - u - height) * g.unit) * 100) / 100
    };
  }
  function size(n) {
    if (P.size(n)) return P.size(n);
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
              ? (n.rackUnits || 16) * rackGeometry().unit + rackGeometry().extra
              : isBlueprint(n)
                ? Math.max(100, 65 + Math.max(n.inputs.length, n.outputs.length) * 26)
                : c.h
    };
  }
  function ports(n) {
    if (Electrical.breaker(n)) return Electrical.ports(n, catalog);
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
      : n.kind === 'patch_panel'
        ? catalog[n.kind].ports.map((p) => {
            const value = n.portLabels?.[p.id.replace(/\D/g, '')];
            return value ? { ...p, label: p.label + ' / ' + value } : p;
          })
        : catalog[n.kind].ports;
  }
  function make(kind, x = 100, y = 100) {
    if (!catalog[kind]) throw Error('Unknown symbol');
    const n = {
      id: id(),
      kind,
      x,
      y,
      label: catalog[kind].template ?? catalog[kind].label,
      color: catalog[kind].accent || '#2563eb',
      fontSize: isBlueprint({ kind }) || isProgram({ kind }) ? 14 : 16
    };
    n.textColor = '#111111';
    Electrical.init(n);
    if (isProgram(n)) P.init(n, catalog);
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
  const portVisible = (n, p, doc) =>
    (!doc || Electrical.visible(doc, n, p, catalog)) &&
    (!catalog[n.kind].rackSize ||
      (p.face || 'front') === (n.view || (['server', 'ups', 'pdu'].includes(n.kind) ? 'rear' : 'front')));
  const visibleWires = (doc) =>
    doc.wires.filter((w) =>
      [w.from, w.to].every(
        (ep) =>
          !ep.node ||
          portVisible(
            doc.nodes.find((n) => n.id === ep.node),
            ports(doc.nodes.find((n) => n.id === ep.node)).find((p) => p.id === ep.port),
            doc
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
      if ((catalog[n.kind].rackSize && n.parent) || Electrical.breaker(n)) continue;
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
      const points = displayRoute(doc, w);
      for (const p of points) include(p.x, p.y);
      for (const tag of powerTags(doc, w, points)) {
        include(tag.x - tag.width / 2 - 4, tag.y - 10);
        include(tag.x + tag.width / 2 + 4, tag.y + 5);
      }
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
    if (
      doc.pythonDraft !== undefined &&
      (typeof doc.pythonDraft !== 'string' ||
        doc.pythonDraft.length > 64000 ||
        /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(doc.pythonDraft))
    )
      throw Error('Invalid Python draft');
    const seen = new Set();
    for (const n of doc.nodes) {
      if (
        !catalog[n.kind] ||
        !/^[\w-]{1,64}$/.test(n.id) ||
        seen.has(n.id) ||
        !Number.isFinite(n.x) ||
        !Number.isFinite(n.y) ||
        Math.abs(n.x) > COORD_LIMIT ||
        Math.abs(n.y) > COORD_LIMIT ||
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
      if (
        n.kind === 'server' &&
        ['PowerEdge-style server (2U)', 'Rack server', 'Rack server (2U)'].includes(n.label)
      )
        n.label = 'Server';
      seen.add(n.id);
      Electrical.validateNode(n);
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
      if (n.portLabels !== undefined) {
        if (
          n.kind !== 'patch_panel' ||
          !n.portLabels ||
          typeof n.portLabels !== 'object' ||
          Array.isArray(n.portLabels) ||
          Object.keys(n.portLabels).length > 24 ||
          Object.entries(n.portLabels).some(
            ([k, v]) =>
              !/^([1-9]|1[0-9]|2[0-4])$/.test(k) ||
              typeof v !== 'string' ||
              v.length > 32 ||
              /[\x00-\x1f]/.test(v)
          )
        )
          throw Error('Invalid patch panel labels');
      }
      if (n.kind === 'rack') {
        if (!Number.isInteger(n.rackUnits) || n.rackUnits < 1 || n.rackUnits > 60)
          throw Error('Choose a rack height from 1 to 60 U');
        for (const key of ['rackTop', 'rackBottom'])
          if (n[key] !== undefined && typeof n[key] !== 'boolean') throw Error('Invalid rack support');
      }
    }
    for (const n of doc.nodes) if (isProgram(n)) P.migrate(n, catalog);
    P.validate(doc, catalog);
    P.layout(doc, catalog);
    for (const w of doc.wires) {
      if (
        seen.has(w.id) ||
        !/^[\w-]{1,64}$/.test(w.id) ||
        !Array.isArray(w.bends) ||
        w.bends.length > 32 ||
        ![0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 7, 8].includes(Number(w.width)) ||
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
      if (w.pattern !== undefined && !['solid', 'striped'].includes(w.pattern))
        throw Error('Invalid cable pattern');
      if (w.color2 !== undefined && !/^#[\da-f]{6}$/i.test(w.color2))
        throw Error('Invalid secondary cable color');
      if (w.autoColor !== undefined && typeof w.autoColor !== 'boolean')
        throw Error('Invalid cable color mode');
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
        if (Math.abs(p.x) > COORD_LIMIT || Math.abs(p.y) > COORD_LIMIT)
          throw Error('Free line points must stay within the drawing area');
      for (const p of [point(doc, w.from), ...w.bends, point(doc, w.to)])
        if (
          !Number.isFinite(p.x) ||
          !Number.isFinite(p.y) ||
          Math.abs(p.x) > COORD_LIMIT + 5000 ||
          Math.abs(p.y) > COORD_LIMIT + 5000
        )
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
        Object.assign(n, rackPosition(parent, u, s));
        slots = Array.from({ length: s }, (_, i) => parent.id + ':U' + (u + i));
      } else if (parent.kind === 'us_panel' && Electrical.breaker(n)) {
        if (!/^B([1-9]|1[0-2])$/.test(n.slot)) throw Error('Invalid breaker position');
        const position = Number(n.slot.slice(1));
        Object.assign(n, Electrical.mount(n, parent, position, catalog));
        slots = Array.from(
          { length: catalog[n.kind].poles },
          (_, i) => parent.id + ':B' + (position + i * 2)
        );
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
      Electrical.connection(doc, w, catalog);
      if (Electrical.cable(doc, w, catalog) === 'romex')
        w.conductors = Electrical.conductors(doc, w, catalog);
      if (['ac', 'romex'].includes(Electrical.cable(doc, w, catalog)))
        Object.assign(w, Electrical.style(doc, w, catalog));
      for (const e of [w.from, w.to])
        if (e.node) {
          const n = doc.nodes.find((n) => n.id === e.node),
            p = ports(n).find((p) => p.id === e.port),
            key = e.node + ':' + e.port;
          if (p.media !== 'signal' && !Electrical.canBranch(p) && used.has(key))
            throw Error('Physical connector already has a cable');
          if (p.media !== 'signal' && !Electrical.canBranch(p)) used.add(key);
        }
    }
    if (doc.nodes.some((n) => Math.abs(n.x) > COORD_LIMIT || Math.abs(n.y) > COORD_LIMIT))
      throw Error('Mounted equipment exceeds the drawing area');
    Electrical.settle(doc, catalog);
    return doc;
  }
  function snap(doc, n, x, y) {
    const s = size(n),
      occupied = (parent, slot) =>
        doc.nodes.some((v) => v.id !== n.id && v.parent === parent && v.slot === slot);
    for (const parent of doc.nodes) {
      if (parent.id === n.id || parent.parent) continue;
      if (
        parent.kind === 'us_panel' &&
        Electrical.breaker(n) &&
        x + s.w / 2 > parent.x + catalog.us_panel.breakerX - 30 &&
        x + s.w / 2 < parent.x + catalog.us_panel.breakerX + catalog.us_panel.breakerColumn * 2 &&
        y + s.h / 2 > parent.y + catalog.us_panel.breakerY - 20 &&
        y + s.h / 2 < parent.y + catalog.us_panel.breakerY + catalog.us_panel.breakerPitch * 6
      ) {
        const row = Math.max(
            0,
            Math.min(
              6 - catalog[n.kind].poles,
              Math.round((y - parent.y - catalog.us_panel.breakerY) / catalog.us_panel.breakerPitch)
            )
          ),
          side = x + s.w / 2 > parent.x + catalog.us_panel.w / 2 ? 1 : 0,
          position = row * 2 + side + 1;
        const wanted = new Set(Array.from({ length: catalog[n.kind].poles }, (_, i) => position + i * 2));
        if (
          doc.nodes.some(
            (v) =>
              v.id !== n.id &&
              v.parent === parent.id &&
              Array.from(
                { length: catalog[v.kind].poles || 0 },
                (_, i) => Number(v.slot.slice(1)) + i * 2
              ).some((p) => wanted.has(p))
          )
        )
          throw Error('Those breaker positions are occupied');
        return Electrical.mount(n, parent, position, catalog);
      }
      if (parent.kind === 'rack' && catalog[n.kind].rackSize) {
        const units = parent.rackUnits,
          ru = catalog[n.kind].rackSize;
        if (
          x + s.w / 2 > parent.x &&
          x + s.w / 2 < parent.x + rackGeometry().width &&
          y + s.h / 2 > parent.y + 24 &&
          y + s.h / 2 < parent.y + size(parent).h - 24
        ) {
          const u = Math.max(
            1,
            Math.min(
              units + 1 - ru,
              Math.round(units + 1 - ru - (y - parent.y - rackGeometry().y) / rackGeometry().unit)
            )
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
            ...rackPosition(parent, u, ru),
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
      x: Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, Math.round(x / 10) * 10)),
      y: Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, Math.round(y / 10) * 10))
    };
  }
  function move(doc, n, x, y) {
    if (isProgram(n) && n.program) {
      P.layout(doc, catalog);
      const snapshot = clone(doc),
        nested = [n, ...P.descendants(doc, n)],
        maxX = Math.max(...nested.map((v) => v.x - n.x)),
        maxY = Math.max(...nested.map((v) => v.y - n.y));
      try {
        P.drop(
          doc,
          n,
          Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT - maxX, x)),
          Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT - maxY, y)),
          catalog
        );
        if (doc.nodes.some((v) => Math.abs(v.x) > COORD_LIMIT || Math.abs(v.y) > COORD_LIMIT))
          throw Error('Move the container away from the drawing edge first.');
      } catch (error) {
        doc.nodes = snapshot.nodes;
        doc.wires = snapshot.wires;
        P.layout(doc, catalog);
        throw error;
      }
      return;
    }
    const following = isProgram(n) ? programFollowers(doc, n) : new Set();
    const previousParent = n.parent;
    const children = [...doc.nodes.filter((v) => v.parent === n.id), ...following];
    const group = [n, ...children],
      dest = snap(doc, n, x, y);
    if (dest.parent && (Math.abs(dest.x) > COORD_LIMIT || Math.abs(dest.y) > COORD_LIMIT))
      throw Error('Move the rack or motherboard away from the drawing edge first.');
    const dx = Math.max(
      -COORD_LIMIT - Math.min(...group.map((v) => v.x)),
      Math.min(COORD_LIMIT - Math.max(...group.map((v) => v.x)), dest.x - n.x)
    );
    const dy = Math.max(
      -COORD_LIMIT - Math.min(...group.map((v) => v.y)),
      Math.min(COORD_LIMIT - Math.max(...group.map((v) => v.y)), dest.y - n.y)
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
  const rackCable = (doc, w) =>
    [w.from, w.to].some((e) => e.node && catalog[doc.nodes.find((n) => n.id === e.node)?.kind]?.rackSize);
  function automaticCable(doc, w) {
    const fixed = Electrical.style(doc, w, catalog);
    if (fixed) return fixed;
    const list = doc.wires.filter((v) => rackCable(doc, v) && !Electrical.cable(doc, v, catalog)),
      index = list.indexOf(w);
    return Cables.automatic(index < 0 ? list.length : index);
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
          !Electrical.canBranch(p) &&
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
      width: 1,
      dash: 'solid',
      start: 'none',
      end: 'arrow',
      label: '',
      ...style
    };
    Electrical.connection(doc, w, catalog);
    if (Electrical.cable(doc, w, catalog) === 'romex') w.conductors = Electrical.conductors(doc, w, catalog);
    const rackCable = [from, to].some(
      (e) => e.node && catalog[doc.nodes.find((n) => n.id === e.node)?.kind]?.rackSize
    );
    if (rackCable && (style.autoColor === true || style.color === undefined)) {
      w.autoColor = true;
      Object.assign(w, automaticCable(doc, w));
    } else if (style.autoColor === true) delete w.autoColor;
    const fixed = Electrical.style(doc, w, catalog);
    if (fixed) Object.assign(w, fixed);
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
    const original = doc.nodes.find((n) => n.id === identity);
    const doomed = new Set([
      identity,
      ...doc.nodes.filter((n) => n.parent === identity).map((n) => n.id),
      ...(original ? [...P.descendants(doc, original)].map((n) => n.id) : [])
    ]);
    const loose = doc.wires
      .filter(
        (w) =>
          (w.id === identity || doomed.has(w.from.node) || doomed.has(w.to.node)) &&
          Electrical.cable(doc, w, catalog) === 'romex'
      )
      .flatMap((w) => [w.from, w.to]);
    doc.nodes = doc.nodes.filter((n) => !doomed.has(n.id));
    doc.wires = doc.wires.filter(
      (w) =>
        w.id !== identity &&
        !doomed.has(w.from.node) &&
        !doomed.has(w.to.node) &&
        ![w.from, w.to].some((e) => loose.some((p) => e.node === p.node && e.port?.startsWith(p.port + '_')))
    );
  }
  function route(doc, w) {
    const a = point(doc, w.from),
      b = point(doc, w.to);
    const electrical = ElectricalRouting.route(doc, w, {
      point,
      ports,
      catalog: () => catalog,
      type: (d, v) => Electrical.cable(d, v, catalog),
      external: (a, b, excluded) =>
        Routing.route(
          { nodes: doc.nodes.filter((n) => !excluded.has(n.id) && !excluded.has(n.parent)) },
          { from: a, to: b, bends: [] },
          {
            point,
            ports,
            size: (n) => {
              const s = size(n);
              return Electrical.kind(n) ? { ...s, h: s.h + 40 } : s;
            },
            catalog: () => catalog
          },
          [a, a, { x: b.x, y: a.y }, b, b]
        )
    });
    if (electrical) return electrical;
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
    return Routing.route(
      doc,
      w,
      { point, ports, size, catalog: () => catalog },
      ps.filter((p, i) => !i || p.x !== ps[i - 1].x || p.y !== ps[i - 1].y)
    );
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
  const wireAPI = () => ({
    point,
    ports,
    size,
    catalog: () => catalog,
    route,
    unbundled: (doc, w) => ['conductor', 'romex'].includes(Electrical.cable(doc, w, catalog))
  });
  const displayRoute = (doc, w) => WireView.direct(doc, w, wireAPI())?.points || route(doc, w);
  function connectionLabel(doc, w) {
    const name = (e) => {
      if (!e.node) return `(${Math.round(e.x)}, ${Math.round(e.y)})`;
      const n = doc.nodes.find((n) => n.id === e.node),
        p = ports(n).find((p) => p.id === e.port);
      return (n.label || catalog[n.kind].label) + ' · ' + p.label;
    };
    return (w.label ? w.label + ' · ' : '') + name(w.from) + ' → ' + name(w.to);
  }
  function crossingMask(w, ps, body, gaps, scope) {
    if (!gaps?.length) return body;
    const xs = ps.map((p) => p.x),
      ys = ps.map((p) => p.y),
      x = Math.min(...xs) - 10,
      y = Math.min(...ys) - 10,
      width = Math.max(...xs) - x + 10,
      height = Math.max(...ys) - y + 10,
      key = scope + 'cross-' + w.id;
    return `<defs><mask id="${key}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="${x}" y="${y}" width="${width}" height="${height}"><rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#fff"/>${gaps.map((p) => `<circle data-wire-crossing="" cx="${p.x}" cy="${p.y}" r="2.1" fill="#000"/>`).join('')}</mask></defs><g mask="url(#${key})">${body}</g>`;
  }
  function traceSVG(document, identity, unitsPerPixel = 1) {
    const doc = normalize(document),
      w = visibleWires(doc).find((w) => w.id === identity);
    if (!w) return '';
    const ps = displayRoute(doc, w),
      scope = 'diagram-trace-' + ++renderSerial + '-';
    return `<g data-connection-trace="${esc(identity)}" pointer-events="none">${Cables.stroke(w, ps, roundedPath(ps), scope + 'stripe', Electrical.cable(doc, w, catalog) === 'ac' ? Math.max(4, w.width) : Math.max(1.6, Math.min(3, w.width)))}${[ps[0], ps.at(-1)].map((p, i) => `<circle data-trace-end="${i ? 'to' : 'from'}" cx="${p.x}" cy="${p.y}" r="${7 * unitsPerPixel}" fill="none" stroke="${i ? '#d57c15' : '#047eaf'}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`).join('')}</g>`;
  }
  function hardware(n, scope) {
    if (n.kind === 'rack' || catalog[n.kind].rackSize)
      return Rack.render(n, catalog, { rect, circle, line, label, screw, esc }, scope);
    if (catalog[n.kind].group === 'Computer hardware')
      return components.render(n, catalog[n.kind], { rect, circle, line, label, screw });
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
    if (isProgram(n) && n.program) return programArtwork(n);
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
      const path = (
        cols === 12
          ? [0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1][i]
          : [0, 1, 1, 0, 1, 0, 0, 1][i % 8]
      )
        ? `M${cx} ${cy}h${cell}v${cell - 1.4}l-1.4 1.4h-${cell - 2.8}l-1.4 -1.4Z`
        : `M${cx} ${cy}h${cell}v${cell}h-${cell}Z`;
      out += `<g data-contact="${i + 1}" data-contact-row="${Math.floor(i / cols)}" data-contact-column="${i % cols}"><path d="${path}" fill="url(#${gid})" stroke="#889092" stroke-width=".45"/><path d="${path}" transform="translate(${cx * 0.18} ${cy * 0.18}) scale(.82)" fill="#03070a"/>${rect(cx + cell * 0.43, cy + cell * 0.38, 0.9, 1.4, '#c5b484', '#86774b', 0.12)}</g>`;
    }
    return out;
  }
  function connector(p, n, scope, connected = false) {
    if (Electrical.kind(n)) {
      const art = ElectricalArt.connector(p, n, { rect, circle, line, label }, connected);
      if (art !== null) return art;
    }
    if (catalog[n.kind].rackSize) {
      const art = Rack.connector(n, p, { rect, circle, line, label }, connected);
      if (art !== null) return art;
    }
    const x = p.x,
      y = p.y;
    if (n.kind === 'motherboard' && p.id === 'USB')
      return (
        rect(x - 12, y - 6, 24, 12, '#d3e0e9', '#587184', 1) +
        rect(x - 10, y - 4, 20, 8, '#2b4356', '#7994a5', 0.5) +
        Array.from({ length: 19 }, (_, i) =>
          rect(x - 8.8 + (i % 10) * 1.9, y - 2.8 + Math.floor(i / 10) * 4, 1, 1.5, '#c8b271', 'none', 0)
        ).join('')
      );
    if (n.kind === 'patch_panel' && p.face === 'rear') {
      let out =
        rect(x - 4.4, y - 8, 8.8, 16, '#b8c8b5', '#506c57', 0.7) + line(x, y - 7, x, y + 7, '#6e866d', 0.7);
      const colors = ['#d9e4db', '#d29c65', '#d9e4db', '#71a579', '#d9e4db', '#84a9c7', '#d9e4db', '#ac8e6c'];
      for (let i = 0; i < 8; i++) {
        const cx = x + (i % 2 ? 2.1 : -2.1),
          cy = y - 6 + Math.floor(i / 2) * 4;
        out +=
          rect(cx - 1.5, cy, 3, 3, colors[i], '#6e7f6e', 0.2) +
          line(cx, cy + 0.4, cx, cy + 2.5, '#334c3b', 0.5);
      }
      return out;
    }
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
      return `<g data-connector="atx24" transform="translate(${x} ${y}) rotate(90) scale(1.45 .7)">${powerSocket({ ...p, x: 0, y: 0, columns: 12 }, n, scope)}</g>`;
    if (n.kind === 'psu')
      return `<g data-connector="${p.id === 'ATX24' ? 'atx24' : 'minifit'}">${powerSocket(p, n, scope)}</g>`;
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
        Array.from({ length: 8 }, (_, i) =>
          line(x - 3 + i * 0.85, y - 2, x - 3 + i * 0.85, y, '#d1b879', 0.45)
        ).join('') +
        (n.kind === 'patch_panel' ? '' : rect(x + 2.5, y - 4, 2, 1, '#76d4a3', '#76d4a3', 0))
      );
    if (p.media === 'power') {
      if (catalog[n.kind].rackSize)
        return (
          rect(x - 9, y - 7, 18, 14, '#17232e', '#93a5af', 1) +
          `<path data-connector="iec" d="M${x - 6} ${y - 2}L${x - 3} ${y - 5}H${x + 3}L${x + 6} ${y - 2}V${y + 5}H${x - 6}Z" fill="#263847" stroke="#627887" stroke-width=".7"/>` +
          line(x - 4, y - 2, x - 4, y + 2, '#c0bda9', 1.7) +
          line(x + 4, y - 2, x + 4, y + 2, '#c0bda9', 1.7) +
          line(x, y - 4, x, y - 1, '#c0bda9', 1.7)
        );
      if (p.label === 'SATA' || ['hdd', 'ssd'].includes(n.kind))
        return (
          rect(x - 12, y - 3, 24, 6, '#1f2c35', '#b89b68', 0.6) +
          Array.from({ length: 15 }, (_, i) =>
            line(x - 10 + i * 1.4, y - 1, x - 10 + i * 1.4, y + 2, '#cfac65', 0.7)
          ).join('')
        );
      if (/FAN/.test(p.label))
        return (
          rect(x - 6, y - 3, 12, 6, '#d4d9d1', '#778c88', 0.7) +
          Array.from({ length: 4 }, (_, i) =>
            rect(x - 4.5 + i * 3, y - 1, 1.5, 2.5, '#5a6868', '#6e7d7a', 0)
          ).join('')
        );
      const columns = /8/.test(p.label) ? 4 : 3;
      return `<g data-connector="minifit" transform="translate(${x} ${y}) scale(.5)">${powerSocket({ ...p, x: 0, y: 0, columns }, n, scope)}</g>`;
    }
    if (p.media === 'sata')
      return (
        rect(x - 9, y - 4, 18, 8, '#243b4b', '#b3c6d2', 0.7) +
        `<path data-connector="sata" d="M${x - 7} ${y - 1}H${x + 6}V${y + 2}" fill="none" stroke="#c4aa6e" stroke-width="1.6"/>` +
        Array.from({ length: 7 }, (_, i) =>
          line(x - 6 + i * 1.6, y - 2, x - 6 + i * 1.6, y + 1, '#ddc58b', 0.6)
        ).join('')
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
    const external =
      spec.group === 'Computer hardware' ||
      spec.shape === 'network_logic' ||
      spec.rackSize ||
      Electrical.kind(n);
    const lines = (n.program ? catalog[n.kind].code?.name || catalog[n.kind].label : n.label)
      .split('\n')
      .slice(0, bp || n.program ? 1 : 8);
    const font =
      bp || program
        ? Math.min(
            n.fontSize,
            ((s.w - 32) * n.fontSize) / Math.max(1, textWidth(lines[0], n.fontSize, program))
          )
        : n.fontSize;
    const x = fence ? 26 : text ? 10 : bp || n.program ? 12 : s.w / 2,
      anchor = bp || fence || text || n.program ? 'start' : 'middle';
    const y = fence
      ? 8
      : text
        ? font + 10
        : bp || n.kind === 'rack' || n.program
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
  function nodeSVG(n, interactive, scope, unitsPerPixel = 1, connected = new Set(), doc, electrical) {
    const s = size(n),
      spec = catalog[n.kind],
      bp = isBlueprint(n),
      program = isProgram(n),
      rackGear = !!spec.rackSize,
      l = labelLayout(n);
    const transform = `translate(${n.labelOffsetX || 0} ${n.labelOffsetY || 0}) rotate(${n.labelRotation || 0} ${l.x} ${l.y})`;
    const title =
      (rackGear && n.parent) || Electrical.breaker(n) || n.kind === 'cpu'
        ? ''
        : `<g ${interactive ? 'data-label-owner="' + esc(n.id) + '"' : ''} transform="${transform}">${n.kind === 'fence' ? rect(12, -14, Math.min(s.w - 24, Math.max(80, l.width + 24)), 30, '#f0f7fc', n.color, 6) : ''}${interactive ? rect(l.left - 4, l.top - 3, Math.max(16, l.width + 8), l.height + 6, 'transparent', 'none', 2) : ''}<text x="${l.x}" y="${l.y}" text-anchor="${l.anchor}" fill="${n.textColor}" font-size="${l.font}" font-family="${program ? 'monospace' : 'Arial,sans-serif'}" paint-order="stroke fill" stroke="${bp || program || n.kind === 'rack' ? 'none' : '#f0f7fc'}" stroke-width="2" ${interactive ? '' : 'pointer-events="none"'}>${l.lines.map((line, i) => `<tspan x="${l.x}" dy="${i ? l.font * 1.25 : 0}">${esc(line)}</tspan>`).join('')}</text></g>`;
    return `<g data-node="${esc(n.id)}" transform="translate(${n.x} ${n.y})" ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(n.label || spec.label) + '"' : ''}>${n.kind === 'text' && interactive ? rect(0, 0, s.w, s.h, 'transparent', 'none', 2) : ''}${Electrical.kind(n) ? ElectricalArt.render(n, catalog, electrical, doc, Electrical, { rect, circle, line, label }, interactive) : artwork(n, scope)}${title}${ports(
      n
    )
      .filter((p) => portVisible(n, p, doc) && !n.program)
      .map(
        (p) =>
          `<g data-port="${esc(p.id)}" data-owner="${esc(n.id)}" ${interactive ? 'tabindex="-1" role="button" aria-label="' + esc((n.label || n.kind) + ' · ' + p.label) + '"' : ''}><title>${esc(p.label)} · ${esc(p.media)}${p.face ? ' · ' + p.face : ''}</title>${connector(p, n, scope, connected.has(p.id))}${bp ? `<text x="${p.x ? s.w - 12 : 12}" y="${p.y + 4}" text-anchor="${p.x ? 'end' : 'start'}" fill="#dbe5ed" font-size="11" font-family="Arial,sans-serif" pointer-events="none">${esc(p.label)}</text>` : ''}${interactive ? `<circle data-port-hit="" cx="${p.x}" cy="${p.y}" r="${22 * unitsPerPixel}" fill="transparent" stroke="transparent"/>` : ''}</g>`
      )
      .join(
        ''
      )}${n.kind === 'patch_panel' ? Rack.labels(n, catalog, { rect, label, esc }, interactive) : ''}</g>`;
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
    if (p.ac) {
      body +=
        rect(-8, -10, 16, 20, '#202b34', '#627a87', 6) +
        rect(-3, 8, 6, 8, '#15191f', '#344b5b', 2) +
        line(-5, -5, 5, -5, '#4d616e', 0.8) +
        line(-5, 1, 5, 1, '#4d616e', 0.8);
      return `<g data-seated-plug="nema5" transform="translate(${point.x} ${point.y}) rotate(${rotation})"><title>Grounded plug seated in wall outlet</title>${body}</g>`;
    }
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
  function powerTags(doc, w, ps) {
    if (Electrical.cable(doc, w, catalog) !== 'ac') return [];
    return ['from', 'to'].flatMap((side) => {
      const far = w[side === 'from' ? 'to' : 'from'],
        n = doc.nodes.find((n) => n.id === far.node);
      if (!n) return [];
      const points = side === 'from' ? ps : [...ps].reverse();
      let remaining = 30,
        p = points[0];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len >= remaining) {
          p = { x: a.x + ((b.x - a.x) * remaining) / len, y: a.y + ((b.y - a.y) * remaining) / len };
          break;
        }
        remaining -= len;
        p = b;
      }
      const text = (n.label || catalog[n.kind].label).replace(/\s+/g, ' ').slice(0, 48);
      return [{ x: p.x, y: p.y - 7, text, width: textWidth(text, 8), side }];
    });
  }
  function wireSVG(doc, w, interactive, scope, unitsPerPixel = 1, endsOnly = false, layout) {
    const ps = layout?.routes.get(w.id) || route(doc, w),
      a = ps[0],
      b = ps.at(-1),
      angles = wireAngles(ps);
    const endMarkup = (side) => {
      const p = side === 'from' ? a : b,
        e = w[side],
        marker = side === 'from' ? w.start : w.end;
      const n = e.node && doc.nodes.find((n) => n.id === e.node),
        port = n && ports(n).find((p) => p.id === e.port),
        shownPort =
          port && layout?.directs.get(w.id)
            ? { ...port, direction: layout.directs.get(w.id).directions[side] }
            : port;
      const seated = n && !['signal', 'electrical', 'romex'].includes(port.media);
      const art = seated
        ? seatedPlug(p, shownPort, n, w.color, scope)
        : ending(marker, p, side === 'from' ? angles.start : angles.end, w.color, w.width);
      return interactive && endsOnly
        ? `<g data-wire-end="${side}" tabindex="0" role="button" aria-label="Reconnect ${side === 'from' ? 'start' : 'end'}"><title>Tap to reconnect this line end</title><circle data-wire-end-dot="" cx="${p.x}" cy="${p.y}" r="${5 * unitsPerPixel}" fill="#f8fcff" stroke="#186ba7" stroke-width="1.5" vector-effect="non-scaling-stroke"/><circle data-wire-end-hit="" cx="${p.x}" cy="${p.y}" r="${26 * unitsPerPixel}" fill="transparent" stroke="transparent"/></g>`
        : `<g pointer-events="none">${art}</g>`;
    };
    if (endsOnly)
      return `<g data-wire-selection="" data-wire="${esc(w.id)}"><g pointer-events="none" data-wire-highlight="">${Cables.stroke(w, ps, roundedPath(ps), scope + 'highlight-' + w.id, Math.max(1.4, Math.min(3, w.width)))}</g>${endMarkup('from')}${endMarkup('to')}</g>`;
    const l = wireLabelLayout(doc, w),
      caption = w.label
        ? `<g ${interactive ? 'data-wire-label="' + esc(w.id) + '"' : ''} transform="rotate(${w.labelRotation || 0} ${l.x} ${l.y})">${interactive ? rect(l.x - 4, l.y - l.font - 3, Math.max(16, l.width + 8), l.font + 12, 'transparent', 'none') : ''}<text x="${l.x}" y="${l.y}" fill="${w.color}" font-size="${l.font}" stroke="#fff" stroke-width="2" paint-order="stroke" font-family="Arial,sans-serif">${esc(w.label)}</text></g>`
        : '';
    const width =
        Electrical.cable(doc, w, catalog) === 'ac'
          ? Math.max(4, w.width)
          : Math.min(w.width, layout?.widths.get(w.id) || w.width),
      parts = layout?.parts.get(w.id) || [ps],
      strokes = parts
        .map((part, i) =>
          Cables.stroke(w, part, roundedPath(part), scope + 'stripe-' + w.id + '-' + i, width)
        )
        .join(''),
      body =
        crossingMask(w, ps, strokes, layout?.gaps.get(w.id), scope) +
        powerTags(doc, w, ps)
          .map(
            (tag) =>
              `<g data-ac-label="${tag.side}" pointer-events="none"><title>${esc(tag.text)}</title>${rect(tag.x - tag.width / 2 - 4, tag.y - 9, tag.width + 8, 13, '#f8fafb', '#526674', 2)}${label(tag.x, tag.y, tag.text, '#152d3d', 8, 'middle')}</g>`
          )
          .join('');
    return `<g data-wire-body="" data-wire="${esc(w.id)}" ${layout?.directs.has(w.id) ? 'data-patch-cord=""' : ''} ${layout?.summary.has(w.id) ? 'data-wire-summary=""' : ''} ${layout?.widths.has(w.id) ? 'data-bundle-lane="' + w.id + '"' : ''} ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(w.label || connectionLabel(doc, w)) + '"' : ''}><g pointer-events="none">${body}</g>${interactive ? parts.flatMap((part) => part.slice(1).map((p, i) => `<path data-wire-segment="${i}" d="M${part[i].x} ${part[i].y}L${p.x} ${p.y}" fill="none" stroke="transparent" stroke-width="22" vector-effect="non-scaling-stroke"/>`)).join('') : ''}${endMarkup('from')}${endMarkup('to')}${caption}</g>`;
  }
  function tint(color, white = 0.86) {
    return (
      '#' +
      [1, 3, 5]
        .map((i) =>
          Math.round(parseInt(color.slice(i, i + 2), 16) * (1 - white) + 255 * white)
            .toString(16)
            .padStart(2, '0')
        )
        .join('')
    );
  }
  function programArtwork(n) {
    const g = P.size(n) || size(n);
    let out =
      rect(0, 0, g.w, g.h, tint(n.color, 0.82), '#6b8da3', 12) +
      rect(0, 12, 5, g.h - 24, n.color, 'none', 2) +
      rect(0, 0, g.w, 38, n.color, '#6b8da3', 10);
    if (g.body)
      out +=
        `<g data-program-interior="">${rect(g.body.x, g.body.y, g.body.w, g.body.h, tint(n.color, 0.9), '#8aa2b4', 9)}</g>` +
        `<g data-program-body-hint="">${label(g.body.x + 12, g.body.y + g.body.h - 10, 'Drop statements here', '#111', 10)}</g>`;
    for (const row of g.rows || []) {
      const filled =
        !!row.child ||
        !!String(
          n.program.source !== undefined && row.field.key === 'source'
            ? n.program.source
            : n.program.values[row.field.key] || ''
        ).trim();
      out +=
        `<g data-program-field-row="" ${filled ? '' : 'data-empty-param=""'}>` +
        label(12, row.y + 24, row.field.label, '#111', 11);
      if (!row.child) {
        const value =
            (n.program.source !== undefined && row.field.key === 'source'
              ? n.program.source
              : n.program.values[row.field.key]) || '…',
          columns = Math.max(8, Math.floor((g.w - 126) / 7)),
          lines = value
            .split('\n')
            .flatMap((line) => line.match(new RegExp('.{1,' + columns + '}', 'gu')) || ['']),
          count = Math.max(1, Math.floor((row.h - 14) / 16));
        out +=
          `<g data-program-input-box="">${rect(96, row.y + 4, g.w - 108, row.h - 10, tint(n.color, 0.87), '#a0b7c6', 7)}</g>` +
          `<g data-program-value=""><title>${esc(value)}</title>${lines
            .slice(0, count)
            .map((line, i) =>
              label(
                103,
                row.y + 22 + i * 16,
                i === count - 1 && lines.length > count ? line.slice(0, -1) + '…' : line,
                '#111',
                12
              )
            )
            .join('')}</g>`;
      }
      out += '</g>';
    }
    return out;
  }
  function bundleSVG(layout, interactive, doc) {
    const longest = new Map();
    for (const g of layout.groups) {
      const key = g.ids.join(','),
        length = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y),
        score = length * (Math.abs(g.b.y - g.a.y) > 1 ? 2 : 1);
      if (score > (longest.get(key)?.score || 0)) longest.set(key, { g, score });
    }
    return layout.groups
      .map((g) => {
        const length = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y);
        if (length < 20 && !g.summary) return '';
        const targetable = interactive && length >= 20,
          acOnly = g.ids.every(
            (id) =>
              Electrical.cable(
                doc,
                doc.wires.find((w) => w.id === id),
                catalog
              ) === 'ac'
          ),
          count = g.ids.length,
          caption = length > 70 && longest.get(g.ids.join(','))?.g === g;
        return `<g data-bundle="${g.ids.join(',')}" data-bundle-width="${g.width}" ${targetable ? 'data-wire="' + g.ids[0] + '" role="button" tabindex="0"' : ''}><title>${count} cables. Tap to cycle cables; the selected cable is highlighted.</title>${g.summary ? `<path data-cable-trunk="" d="M${g.a.x} ${g.a.y}L${g.b.x} ${g.b.y}" fill="none" stroke="${acOnly ? '#15191f' : '#162b3a'}" stroke-width="${acOnly ? 5.2 : 3.6}" stroke-linecap="round"/>` : ''}${targetable ? `<path d="M${g.a.x} ${g.a.y}L${g.b.x} ${g.b.y}" fill="none" stroke="transparent" stroke-width="${Math.max(16, g.width + 4)}" vector-effect="non-scaling-stroke"/>` : ''}${caption ? label((g.a.x + g.b.x) / 2, (g.a.y + g.b.y) / 2 + 3, g.summary ? count + ' cables' : count, '#111', g.summary ? 8 : 9, 'middle') : ''}</g>`;
      })
      .join('');
  }
  function hitPort(doc, p, radius, owner) {
    let nearest;
    for (const n of doc.nodes) {
      if (n.program || (owner && n.id !== owner)) continue;
      const s = size(n);
      if (p.x < n.x - radius || p.y < n.y - radius || p.x > n.x + s.w + radius || p.y > n.y + s.h + radius)
        continue;
      for (const port of ports(n).filter((port) => portVisible(n, port, doc))) {
        const point = { x: n.x + port.x, y: n.y + port.y },
          distance = Math.hypot(p.x - point.x, p.y - point.y);
        if (distance <= radius && (!nearest || distance < nearest.distance))
          nearest = { node: n.id, port: port.id, point, distance };
      }
    }
    return nearest;
  }
  const editingRoute = (doc, w) =>
    w.bends.length ? route(doc, w) : Routing.editingPoints(displayRoute(doc, w));
  const snapPoint = (p) => ({
    x: Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, Math.round(p.x / 20) * 20)),
    y: Math.max(-COORD_LIMIT, Math.min(COORD_LIMIT, Math.round(p.y / 20) * 20))
  });
  const snapBends = (points) =>
    points.map(snapPoint).filter((p, i, ps) => !i || p.x !== ps[i - 1].x || p.y !== ps[i - 1].y);
  const wireTools = {
    snapPoint,
    snapBends,
    removeBend: (w, index) => {
      if (!Number.isInteger(index) || index < 0 || index >= w.bends.length)
        throw Error('Choose an existing bend');
      w.bends.splice(index, 1);
    },
    distanceToRoute: (points, p) => Routing.closestSegment(points, p),
    bundleAt: (doc, p, radius) => {
      const wires = visibleWires(doc),
        routes = new Map(wires.map((w) => [w.id, displayRoute(doc, w)]));
      const hit = Routing.bundles(wires, routes)
        .map((g) => ({ g, hit: Routing.closestSegment([g.a, g.b], p) }))
        .filter((v) => v.hit && v.hit.distance <= radius)
        .sort((a, b) => a.hit.distance - b.hit.distance)[0];
      return hit?.g.ids
        .sort((a, b) => wires.findIndex((w) => w.id === a) - wires.findIndex((w) => w.id === b))
        .join(',');
    },
    route: editingRoute,
    closestSegment: (doc, w, p) => Routing.closestSegment(editingRoute(doc, w), p),
    moveSegment: (doc, w, index, dx, dy, points = editingRoute(doc, w)) => {
      w.bends = snapBends(Routing.moveSegment(points, index, dx, dy));
    },
    insertBend: (doc, w, p) => {
      w.bends = snapBends(Routing.insertBend(displayRoute(doc, w), p));
    },
    autoColor: (doc, w) => automaticCable(doc, w).color,
    autoStyle: automaticCable
  };
  function programDepth(n, doc) {
    let depth = 0;
    while (n?.program?.parent && depth < 25) {
      depth++;
      n = doc.nodes.find((v) => v.id === n.program.parent);
    }
    return depth;
  }
  function readableText(markup) {
    return markup.replace(/<text\b[^>]*>/g, (tag) => {
      if (tag.includes('data-printed-label')) return tag;
      const font = Number(tag.match(/font-size="([\d.]+)"/)?.[1]) || 14;
      return (
        tag.slice(0, -1).replace(/\s(?:fill|stroke|stroke-width|paint-order|stroke-linejoin)="[^"]*"/g, '') +
        ` fill="#111111" stroke="#ffffff" stroke-width="${Math.max(0.8, Math.min(3, font * 0.13))}" paint-order="stroke fill" stroke-linejoin="round">`
      );
    });
  }
  function svg(
    doc,
    {
      interactive = false,
      viewBox,
      grid = false,
      unitsPerPixel = 1,
      selectedWire = '',
      wireView = 'clean'
    } = {}
  ) {
    doc = normalize(doc);
    const b = bounds(doc),
      vb = viewBox || `${b.x} ${b.y} ${b.w} ${b.h}`;
    const [gx, gy, gw, gh] = vb.split(/\s+/).map(Number);
    if (![gx, gy, gw, gh].every(Number.isFinite) || gw <= 0 || gh <= 0)
      throw Error('Invalid diagram viewport');
    const scope = 'diagram-render-' + ++renderSerial + '-';
    const step = 20 * Math.max(1, 2 ** Math.ceil(Math.log2(gw / 1400)));
    const wires = visibleWires(doc),
      layout = WireView.build(doc, wires, wireAPI(), wireView),
      connected = new Map(doc.nodes.map((n) => [n.id, new Set()])),
      electrical = Electrical.solve(doc, catalog);
    for (const w of doc.wires) for (const e of [w.from, w.to]) if (e.node) connected.get(e.node)?.add(e.port);
    return readableText(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${b.w}" height="${b.h}" viewBox="${vb}" role="img" aria-label="Diagram" class="lab-diagram-svg">${grid ? `<defs><pattern id="${scope}grid" width="${step}" height="${step}" patternUnits="userSpaceOnUse"><circle cx="0" cy="0" r="${step / 20}" fill="#88afc9"/></pattern></defs><rect data-diagram-grid x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="url(#${scope}grid)"/>` : ''}${[
        ...doc.nodes
      ]
        .sort(
          (a, b) =>
            Number(b.kind === 'fence') - Number(a.kind === 'fence') ||
            Number(!!a.parent) - Number(!!b.parent) ||
            programDepth(a, doc) - programDepth(b, doc) ||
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
        .map((n) => nodeSVG(n, interactive, scope, unitsPerPixel, connected.get(n.id), doc, electrical))
        .join('')}${wires
        .map((w) => wireSVG(doc, w, interactive, scope, unitsPerPixel, false, layout))
        .join('')}${bundleSVG(layout, interactive, doc)}${
        interactive && wires.some((w) => w.id === selectedWire)
          ? wireSVG(
              doc,
              doc.wires.find((w) => w.id === selectedWire),
              true,
              scope,
              unitsPerPixel,
              true,
              layout
            )
          : ''
      }</svg>`
    );
  }
  const api = {
    ready,
    prepare,
    coordinateLimit: COORD_LIMIT,
    empty,
    clone,
    equal,
    id,
    esc,
    make,
    size,
    rackGeometry,
    rackPosition,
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
    hitPort,
    wireTools,
    electrical: {
      kind: Electrical.kind,
      breaker: Electrical.breaker,
      cable: (doc, w) => Electrical.cable(doc, w, catalog),
      solve: (doc) => Electrical.solve(normalize(doc), catalog),
      toggle: (doc, id) => Electrical.toggle(doc, id, catalog),
      mount: (n, p, s) => Electrical.mount(n, p, s, catalog),
      canBranch: Electrical.canBranch
    },
    displayRoute,
    connectionLabel,
    traceSVG,
    catalog: () => catalog,
    setCatalog: (c) => (catalog = c)
  };
  root.LabDiagramModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
