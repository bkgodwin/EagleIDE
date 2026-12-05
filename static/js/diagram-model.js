/* Data-only geometry, connector snapping and SVG artwork shared by editor/print. */
(function (root) {
  'use strict';
  let catalog, pending;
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
      : (pending ||= fetch('/static/diagram-catalog.json?v=20261205', { signal: AbortSignal.timeout(15000) })
          .then((r) => {
            if (!r.ok) throw Error('Diagram symbols could not load');
            return r.json();
          })
          .then((c) => (catalog = c))
          .catch((e) => {
            pending = null;
            throw e;
          }));
  function size(n) {
    const c = catalog[n.kind];
    return {
      w: c.w,
      h:
        n.kind === 'rack'
          ? (n.rackUnits || 16) * 40 + 88
          : n.kind === 'blueprint'
            ? Math.max(100, 65 + Math.max(n.inputs.length, n.outputs.length) * 26)
            : c.h
    };
  }
  function ports(n) {
    return n.kind === 'blueprint'
      ? ['in', 'out'].flatMap((side) =>
          (n[side === 'in' ? 'inputs' : 'outputs'] || []).map((label, i) => ({
            id: side + i,
            label,
            x: side === 'in' ? 0 : 260,
            y: 55 + i * 26,
            media: 'signal'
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
      color: kind === 'motherboard' ? '#176344' : '#2563eb',
      fontSize: 16
    };
    n.textColor = ['rack', 'blueprint', 'firewall', 'network_server'].includes(kind) ? '#edf4fb' : '#15334a';
    if (kind === 'rack') n.rackUnits = 16;
    if (kind === 'blueprint') {
      n.inputs = ['Execute'];
      n.outputs = ['Then'];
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
      include(n.x + s.w, n.y + s.h + 28);
      const labelWidth =
        Math.max(
          ...n.label
            .split('\n')
            .slice(0, 8)
            .map((line) => line.length),
          0
        ) *
        n.fontSize *
        0.62;
      include(n.x + s.w / 2 - labelWidth / 2, n.y);
      include(n.x + s.w / 2 + labelWidth / 2, n.y + s.h + 28);
    }
    for (const w of doc.wires) {
      for (const p of route(doc, w)) include(p.x, p.y);
      if (w.label) {
        const a = point(doc, w.from),
          b = point(doc, w.to),
          x = (a.x + b.x) / 2,
          y = (a.y + b.y) / 2;
        include(x, y - 24);
        include(x + w.label.length * 9, y + 10);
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
        n.fontSize > 36
      )
        throw Error('Invalid diagram element');
      seen.add(n.id);
      n.textColor ||= ['rack', 'blueprint', 'firewall', 'network_server'].includes(n.kind)
        ? '#edf4fb'
        : '#15334a';
      if (!/^#[\da-f]{6}$/i.test(n.textColor)) throw Error('Invalid text color');
      if (
        n.kind === 'blueprint' &&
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
          ['none', 'dot', 'arrow', 'square', 'rj45', 'fiber', 'usb', 'sata', 'power'].includes(e)
        ) ||
        typeof w.label !== 'string' ||
        w.label.length > 200
      )
        throw Error('Invalid wire');
      seen.add(w.id);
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
    return {
      x: Math.max(0, Math.min(6000, Math.round(x / 10) * 10)),
      y: Math.max(0, Math.min(4000, Math.round(y / 10) * 10))
    };
  }
  function move(doc, n, x, y) {
    const dest = snap(doc, n, x, y),
      dx = dest.x - n.x,
      dy = dest.y - n.y;
    delete n.parent;
    delete n.slot;
    Object.assign(n, dest);
    for (const child of doc.nodes.filter((v) => v.parent === n.id)) {
      child.x += dx;
      child.y += dy;
    }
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
    return [
      a,
      ...(w.bends.length
        ? w.bends
        : [
            { x: (a.x + b.x) / 2, y: a.y },
            { x: (a.x + b.x) / 2, y: b.y }
          ]),
      b
    ];
  }
  const rect = (x, y, w, h, fill, stroke = '#64748b', rx = 3) =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}"/>`;
  const line = (x, y, a, b, stroke, width = 2) =>
    `<path d="M${x} ${y}L${a} ${b}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
  const circle = (x, y, r, fill, stroke = '#64748b') =>
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}"/>`;
  function fan(x, y, r) {
    return (
      circle(x, y, r, '#17212f') +
      Array.from(
        { length: 7 },
        (_, i) =>
          `<path d="M${x} ${y}q${r} -${r} ${r * 0.7} 0q-${r * 0.2} ${r * 0.6} -${r * 0.7} 0" fill="#637586" transform="rotate(${(i * 360) / 7} ${x} ${y})"/>`
      ).join('') +
      circle(x, y, r * 0.22, '#a0acb7')
    );
  }
  function artwork(n) {
    const { w, h } = size(n),
      c = n.color,
      k = n.kind;
    let out = '';
    if (k === 'rack') {
      out = rect(0, 0, w, h, '#17212e', '#596b80', 8) + rect(35, 35, w - 70, h - 70, '#0c1420', '#708090');
      for (let i = 0; i < n.rackUnits; i++) {
        const y = 44 + i * 40;
        out +=
          rect(44, y, 372, 40, i % 2 ? '#1e293b' : '#182336', '#344256', 0) +
          `<text x="22" y="${y + 25}" text-anchor="middle" fill="#cbd5e1" font-size="12">${n.rackUnits - i}</text>` +
          circle(36, y + 20, 3, '#070d14') +
          circle(424, y + 20, 3, '#070d14');
      }
      return out;
    }
    if (k === 'motherboard') {
      out = rect(0, 0, w, h, '#176344', '#83b8a2', 5);
      for (let i = 0; i < 24; i++)
        out += `<path d="M${20 + i * 17} 590V${270 + i * 5}L${40 + i * 17} ${250 + i * 5}V20" stroke="#9cbc7960" fill="none" stroke-width="1"/>`;
      out +=
        rect(12, 60, 65, 240, '#a4adb5') + rect(80, 75, 80, 36, '#273647') + rect(90, 255, 80, 85, '#344456');
      for (const m of catalog.motherboard.mounts) {
        const spec = catalog[m.kind];
        if (m.kind === 'gpu') {
          out += rect(m.x + 55, m.y + 74, 140, 8, '#202329', '#d6b574', 1);
          continue;
        }
        out += rect(m.x, m.y, spec.w, spec.h, '#172a26', '#c5b485', 1);
        if (m.kind === 'ram' || m.kind === 'gpu')
          out += rect(
            m.x + 3,
            m.y + 4,
            Math.max(4, spec.w - 6),
            Math.max(4, spec.h - 8),
            '#202329',
            '#d6b574',
            0
          );
      }
      for (let i = 0; i < 12; i++)
        out += circle(100 + (i % 6) * 35, 530 + Math.floor(i / 6) * 25, 8, '#a8b4af', '#354c43');
      for (const [x, y] of [
        [10, 10],
        [478, 10],
        [10, 600],
        [478, 600],
        [10, 310],
        [478, 310]
      ])
        out += circle(x, y, 4, '#17212e', '#d3c5a2');
      return out;
    }
    if (k === 'cpu')
      return (
        rect(0, 0, w, h, '#496854', '#d0b36e') +
        rect(8, 8, w - 16, h - 16, '#bac5cd', '#f1f5f9', 9) +
        rect(22, 22, 56, 56, '#d8e0e5', '#6c7a86', 4)
      );
    if (k === 'ram') {
      out = rect(0, 0, w, h, '#225344', '#809d78', 0);
      for (let i = 0; i < 8; i++) out += rect(4, 8 + i * 23, 16, 18, '#172026', '#435347', 0);
      return out + rect(1, h - 8, w - 2, 8, '#d5b362', '#d5b362', 0);
    }
    if (k === 'gpu')
      return (
        rect(0, 0, w, h, '#2c3745', '#a5b0bd') +
        fan(75, 37, 31) +
        fan(170, 37, 31) +
        rect(8, 5, 10, 68, '#a3adb7') +
        rect(55, 74, 140, 6, '#d6b463', '#bfa054', 0)
      );
    if (k === 'hdd')
      return (
        rect(0, 0, w, h, '#b3bec8', '#536575', 5) +
        circle(65, 76, 49, '#dbe2e8') +
        circle(65, 76, 13, '#a5b1bd') +
        `<path d="M112 137L53 68L71 61L119 120Z" fill="#687b8c"/>` +
        rect(18, 150, 94, 23, '#203d31')
      );
    if (k === 'ssd')
      return (
        rect(0, 0, w, h, '#26384a', '#8294a4', 6) +
        rect(12, 25, w - 24, 85, '#dce5eb', '#dce5eb') +
        `<text x="55" y="70" text-anchor="middle" fill="#16334c" font-size="22" font-weight="bold">SSD</text>`
      );
    if (k === 'm2') {
      out = rect(0, 0, w, h, '#224f40', '#90a37e', 2) + rect(2, 3, 8, 26, '#d3b25c');
      for (let i = 0; i < 3; i++) out += rect(20 + i * 29, 4, 24, 24, '#19232b');
      return out + circle(116, 16, 4, '#c8d4c9');
    }
    if (k === 'psu')
      return (
        rect(0, 0, w, h, '#26313f', '#91a0ad', 5) +
        fan(73, 60, 48) +
        rect(145, 12, 50, 96, '#121c26') +
        Array.from({ length: 12 }, (_, i) =>
          rect(150 + (i % 3) * 14, 20 + Math.floor(i / 3) * 22, 8, 14, '#465565')
        ).join('')
      );
    if (k === 'fan')
      return (
        rect(0, 0, w, h, '#1a2735', '#738393', 6) +
        fan(50, 50, 43) +
        [
          [8, 8],
          [92, 8],
          [8, 92],
          [92, 92]
        ]
          .map(([x, y]) => circle(x, y, 3, '#a8b7c5'))
          .join('')
      );
    if (catalog[k].rackSize) {
      out =
        rect(0, 0, w, h, k === 'patch_panel' ? '#344e64' : '#a8b8c6', '#536779', 2) +
        rect(5, 5, 12, h - 10, '#263849') +
        rect(w - 17, 5, 12, h - 10, '#263849');
      if (k === 'server')
        out +=
          rect(25, 8, 210, 60, '#263849') +
          Array.from({ length: 6 }, (_, i) => rect(30 + i * 33, 12, 28, 52, '#122231', '#76828d')).join('');
      if (k === 'ups')
        out += rect(30, 15, 110, 50, '#182d39') + rect(40, 25, 90, 25, '#2a7688') + fan(270, 60, 40);
      out += `<text x="25" y="${h - 7}" fill="#15334a" font-size="9">${esc(catalog[k].label)}</text>`;
      return out;
    }
    if (k === 'blueprint') return rect(0, 0, w, h, '#17212f', '#7394bf', 8) + rect(0, 0, w, 34, c, c, 6);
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
  function nodeSVG(n, interactive) {
    const s = size(n),
      labelY =
        n.kind === 'blueprint'
          ? 23
          : n.kind === 'rack'
            ? 23
            : catalog[n.kind].group === 'Computer hardware'
              ? s.h + 20
              : s.h / 2;
    const lines = n.label.split('\n').slice(0, 8);
    return `<g data-node="${esc(n.id)}" transform="translate(${n.x} ${n.y})" ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(n.label || catalog[n.kind].label) + '"' : ''}>${artwork(n)}<text x="${s.w / 2}" y="${labelY}" text-anchor="middle" fill="${n.textColor}" font-size="${n.fontSize}" font-family="Arial,sans-serif" paint-order="stroke fill" stroke="${n.textColor === '#edf4fb' ? 'none' : '#f4f7fb'}" stroke-width="2" pointer-events="none">${lines.map((l, i) => `<tspan x="${s.w / 2}" dy="${i ? n.fontSize * 1.25 : 0}">${esc(l)}</tspan>`).join('')}</text>${ports(
      n
    )
      .map((p) => {
        const fill = {
          ethernet: '#72b5e8',
          fiber: '#d29bfa',
          power: '#f5bb5e',
          sata: '#ee7996',
          usb: '#5dd4c2',
          video: '#92a1c4',
          signal: '#91c3f0'
        }[p.media];
        return `<g data-port="${esc(p.id)}" data-owner="${esc(n.id)}" ${interactive ? 'tabindex="-1" role="button" aria-label="' + esc((n.label || n.kind) + ' · ' + p.label) + '"' : ''}><title>${esc(p.label)} · ${esc(p.media)}</title>${interactive ? circle(p.x, p.y, 12, 'transparent', 'none') : ''}${p.media === 'ethernet' ? rect(p.x - 4, p.y - 4, 8, 8, '#101c2a', fill, 1) : circle(p.x, p.y, 5, fill, '#30475b')}${n.kind === 'blueprint' ? `<text x="${p.x ? 248 : 12}" y="${p.y + 4}" text-anchor="${p.x ? 'end' : 'start'}" fill="#edf4fb" font-size="12" pointer-events="none">${esc(p.label)}</text>` : ''}</g>`;
      })
      .join('')}</g>`;
  }
  function ending(kind, p, angle, color) {
    if (kind === 'none') return '';
    const shape =
      kind === 'arrow'
        ? '<path d="M-12 -6L0 0L-12 6Z"/>'
        : kind === 'dot'
          ? '<circle r="5"/>'
          : kind === 'square'
            ? '<rect x="-5" y="-5" width="10" height="10"/>'
            : `<rect x="-16" y="-7" width="16" height="14" rx="2"/><path d="M-12 -7V-11H-4V-7M-4 -4V4M-8 -4V4" fill="none" stroke="#fff" stroke-width="1.5"/><text x="-8" y="3" text-anchor="middle" fill="#fff" stroke="none" font-size="5">${esc({ rj45: 'RJ', fiber: 'LC', usb: 'USB', sata: 'SATA', power: 'PWR' }[kind])}</text>`;
    return `<g transform="translate(${p.x} ${p.y}) rotate(${angle})" fill="${color}" stroke="${color}" stroke-width="1">${shape}</g>`;
  }
  function wireSVG(doc, w, interactive) {
    const ps = route(doc, w),
      a = ps[0],
      b = ps.at(-1),
      angle = (p, q) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
    return `<g data-wire="${esc(w.id)}" ${interactive ? 'tabindex="0" role="button" aria-label="' + esc(w.label || 'Wire') + '"' : ''}><path d="${ps.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ')}" fill="none" stroke="${w.color}" stroke-width="${w.width}" stroke-linejoin="round" ${w.dash !== 'solid' ? 'stroke-dasharray="' + (w.dash === 'dotted' ? '2 5' : '10 6') + '"' : ''}/>${interactive ? `<path d="${ps.map((p, i) => (i ? 'L' : 'M') + p.x + ' ' + p.y).join(' ')}" fill="none" stroke="transparent" stroke-width="18"/>` : ''}${ending(w.start, a, angle(ps[1], a), w.color)}${ending(w.end, b, angle(ps.at(-2), b), w.color)}${w.label ? `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 9}" fill="${w.color}" font-size="14" stroke="#fff" stroke-width="3" paint-order="stroke" font-family="Arial,sans-serif">${esc(w.label)}</text>` : ''}</g>`;
  }
  function svg(doc, { interactive = false, viewBox, grid = false } = {}) {
    doc = normalize(doc);
    const b = bounds(doc),
      vb = viewBox || `${b.x} ${b.y} ${b.w} ${b.h}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" role="img" aria-label="Diagram" class="lab-diagram-svg">${grid ? '<defs><pattern id="diagram-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#b8c8da"/></pattern></defs><rect x="0" y="0" width="6500" height="6000" fill="url(#diagram-grid)"/>' : ''}${[
      ...doc.nodes
    ]
      .sort((a, b) => Number(!!a.parent) - Number(!!b.parent))
      .map((n) => nodeSVG(n, interactive))
      .join('')}${doc.wires.map((w) => wireSVG(doc, w, interactive)).join('')}</svg>`;
  }
  const api = {
    ready,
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
    svg,
    catalog: () => catalog,
    setCatalog: (c) => (catalog = c)
  };
  root.LabDiagramModel = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'object' ? window : globalThis);
