/* Native SVG electrical devices, open boxes, screw terminals and NM breakouts. */
(function (root) {
  'use strict';
  function render(n, catalog, state, doc, E, h, interactive) {
    const { rect: r, circle: c, line: l, label: t } = h,
      spec = catalog[n.kind],
      s = state.status.get(n.id) || {};
    const screw = (x, y) => c(x, y, 3, '#bdc8cc', '#556773') + l(x - 2, y, x + 2, y, '#556773', 0.8);
    const control = (x, y, w, h, label) =>
      `<g data-electrical-toggle="${n.id}" ${interactive ? `tabindex="0" role="button" aria-label="${label}"` : ''}>${r(x, y, w, h, 'transparent', 'none', 2)}</g>`;
    let out = '';
    if (n.kind === 'us_panel') {
      out +=
        r(5, 5, 350, 490, '#8fa6b5', '#39576c', 5) +
        r(12, 12, 336, 476, '#c6d2d9', '#e4ecf0', 3) +
        r(24, 29, 312, 438, '#b6c6d0', '#7d98aa', 2);
      out += l(16, 15, 344, 15, '#edf3f6', 1) + l(16, 485, 344, 485, '#698598', 1);
      for (const y of [110, 205, 300, 395])
        for (const x of [15, 345]) out += c(x, y, 6, '#a6bbc8', '#6c889b') + c(x, y, 4.4, 'none', '#cbd8e0');
      // Insulated backpan and interleaved copper bus fingers, seen with the dead-front removed.
      out += `<path d="M149 97L140 113L169 125M211 97L220 113L191 125" fill="none" stroke="#b78757" stroke-width="5" stroke-linejoin="round"/>`;
      out +=
        r(96, 126, 168, 275, '#657e90', '#3e5b70', 3) +
        r(161, 125, 16, 272, '#bc895c', '#735a46', 1) +
        r(183, 125, 16, 272, '#b07951', '#735a46', 1);
      for (const x of [38, 322]) {
        out +=
          r(x - 10, 132, 20, 252, '#647f90', '#3d5c71', 2) + r(x - 7, 138, 14, 240, '#c4d2d9', '#758e9f', 1);
      }
      out += t(38, 126, 'NEUTRAL', '#344c5d', 7, 'middle') + t(322, 126, 'GROUND', '#344c5d', 7, 'middle');
      out +=
        l(38, 387, 38, 403, '#b07b4b', 3) +
        l(38, 403, 322, 403, '#b07b4b', 3) +
        l(322, 403, 322, 387, '#b07b4b', 3) +
        c(307, 403, 4, '#5a9c76', '#3b6656');
      for (let row = 0; row < 6; row++) {
        const y = 140 + row * 42;
        for (const x of [104, 190])
          out +=
            r(x, y, 66, 40, '#536d7e', '#8da4b3', 1) +
            r(x + 4, y + 4, 58, 32, '#3c586c', '#6f889a', 1) +
            l(x + 8, y + 34, x + 58, y + 34, '#7e96a5', 1);
        out += r(row % 2 ? 160 : 182, y + 4, 18, 21, '#344f62', '#8097a6', 2);
        out +=
          l(151, y + 14, 209, y + 14, row % 2 ? '#ae754d' : '#c49061', 6) +
          r(165, y + 8, 30, 13, '#d8ac78', '#765b42', 1);
        out +=
          t(89, y + 23, row * 2 + 1, '#263d4d', 11, 'middle') +
          t(273, y + 23, row * 2 + 2, '#263d4d', 11, 'middle');
      }
      const tripped = n.switchState === 'tripped',
        on = n.switchState === 'on';
      out +=
        r(133, 35, 94, 68, '#344b5c', '#1b3448', 4) +
        r(138, 40, 84, 58, '#21394b', '#60798c', 2) +
        l(180, 42, 180, 96, '#102b40', 1);
      for (const x of [149, 211])
        out +=
          r(x - 8, 39, 16, 16, '#7b8f9e', '#b3c3cd', 1) +
          screw(x, 47) +
          r(x - 7, 90, 14, 13, '#b58255', '#745b45', 1);
      out +=
        r(156, on ? 62 : tripped ? 69 : 79, 48, 12, '#152d40', '#7c93a4', 2) +
        t(180, on ? 71 : tripped ? 78 : 88, '100', '#e9f0f4', 8, 'middle');
      if (tripped) out += r(203, 59, 9, 7, '#dc4255', '#842d3d', 1);
      out += t(
        180,
        104,
        tripped ? 'TRIPPED' : on ? 'MAIN ON' : 'MAIN OFF',
        tripped ? '#aa2135' : '#213d52',
        10,
        'middle'
      );
      out += control(153, 57, 53, 35, 'Toggle main breaker');
      out +=
        r(102, 435, 156, 27, '#d7e2e8', '#7893a5', 2) +
        t(180, 446, 'EAGLE · LOAD CENTER', '#29475d', 9, 'middle') +
        t(180, 456, '120 / 240 V · 1 PH · MAIN 100 A', '#29475d', 6, 'middle');
      for (const [x, y] of [
        [13, 18],
        [347, 18],
        [13, 482],
        [347, 482]
      ])
        out += screw(x, y);
    } else if (spec.poles) {
      const tripped = n.switchState === 'tripped',
        on = n.switchState === 'on',
        flip = n.parent && Number(n.slot.slice(1)) % 2 === 1;
      const box = (x, y, w, h, ...args) => r(flip ? 66 - x - w : x, y, w, h, ...args),
        txt = (x, y, ...args) => t(flip ? 66 - x : x, y, ...args);
      out +=
        r(1, 1, 64, spec.h - 2, '#2a4051', '#142e42', 2) + r(3, 3, 60, spec.h - 6, '#314c60', '#698295', 1);
      for (let i = 0; i < spec.poles; i++) {
        const y = i * 42;
        out +=
          box(5, y + 5, 37, 31, '#233c50', '#142e42', 2) +
          box(45, y + 17, 16, 22, '#8495a0', '#172f43', 1) +
          box(47, y + 19, 12, 17, '#c1cbd0', '#617c8c', 1);
        const handle = on ? 17 : tripped ? 23 : 29;
        out +=
          box(handle, y + 13, 13, 16, '#152c3e', '#9db0bc', 1.2) +
          box(handle + 2, y + 16, 9, 10, '#203b50', '#435e71', 1) +
          txt(handle + 6, y + 23, n.amps, '#eef5fa', 7, 'middle');
        out +=
          txt(23, y + 9, 'I · ON', '#cbdbe5', 4.8, 'middle') +
          txt(23, y + 36, 'O · OFF', '#cbdbe5', 4.8, 'middle') +
          box(5, y + 9, 5, 5, tripped ? '#ed4558' : '#6e8798', '#1d3b50', 0.5);
        for (const yy of [y + 3, y + 39]) out += l(5, yy, 61, yy, '#6e889b', 0.7);
      }
      if (spec.poles === 2) out += box(on ? 20 : tripped ? 26 : 32, 23, 7, 38, '#152e41', '#738e9f', 1);
      out += control(flip ? 24 : 4, 7, 38, spec.h - 12, 'Toggle circuit breaker');
      out += `<title>${tripped ? 'Tripped: click once for OFF, again for ON' : on ? 'Breaker ON' : 'Breaker OFF'}</title>`;
    } else if (n.kind === 'us_splice') {
      out += r(8, 8, 124, 50, '#c5d5df', '#57768d', 4) + r(12, 12, 116, 29, '#dce7ed', '#91a9b8', 2);
      for (let i = 0; i < 5; i++)
        out +=
          r(15 + i * 24, 12, 15, 29, '#dc913b', '#976331', 2) +
          l(18 + i * 24, 16, 27 + i * 24, 16, '#f5bf78', 1);
    } else if (n.kind === 'us_junction') {
      out += r(40, 20, 140, 205, '#aebfc8', '#546f81', 6) + r(48, 28, 124, 189, '#dbe5ea', '#78909e', 3);
      for (const [y, text, color] of [
        [79, 'HOT', '#b99a53'],
        [117, 'NEUTRAL', '#bacad4'],
        [155, 'GROUND', '#77a98f']
      ]) {
        out += r(68, y - 12, 88, 25, color, '#5f7a89', 3) + t(110, y - 17, text, '#29475c', 8, 'middle');
      }
      out += screw(110, 39) + screw(110, 205);
    } else {
      if (n.kind === 'us_light')
        out += `<g data-round-lamp-base="">${c(90, 110, 72, '#d7e1e2', '#718d9e')}${c(90, 110, 66, '#f0f0e5', '#aabdc2')}${c(90, 110, 52, '#f9f8ed', '#c9d5d3')}${screw(40, 110)}${screw(140, 110)}</g>`;
      else {
        out += r(41, 17, 98, 177, '#aebdc6', '#5c788b', 6) + r(47, 25, 86, 161, '#f2f1e8', '#8d9d9e', 7);
        out += screw(90, 29) + screw(90, 181);
      }
      if (n.kind === 'us_duplex') {
        for (const y of [82, 133])
          out +=
            r(60, y - 20, 60, 40, '#fffdf1', '#bbc5c2', 16) +
            r(76, y - 10, 3, 13, '#283f4c', 'none', 0.4) +
            r(101, y - 10, 3, 16, '#283f4c', 'none', 0.4) +
            `<path d="M85 ${y + 11}a5 5 0 0 1 10 0v4H85Z" fill="#283f4c"/>`;
        out += t(90, 166, '15A · 125V', '#6d7c7c', 7, 'middle');
      } else if (n.kind === 'us_switch' || n.kind === 'us_three_way') {
        out +=
          r(69, 59, 42, 94, '#d6ddd8', '#94a5a6', 5) +
          r(78, n.switchState === 'on' ? 63 : 105, 24, 44, '#fffdf0', '#8d9e9f', 4);
        out += t(90, 94, n.kind === 'us_three_way' ? '3-WAY' : 'ON', '#596e77', 7, 'middle');
        if (n.kind === 'us_switch') out += t(90, 125, 'OFF', '#596e77', 7, 'middle');
        out += control(
          67,
          56,
          46,
          100,
          'Flip ' + (n.kind === 'us_three_way' ? 'three-way' : 'single-pole') + ' switch'
        );
      } else if (n.kind === 'us_light') {
        out +=
          c(90, 92, 48, '#e5e7df', '#91a5aa') +
          c(90, 85, 33, s.powered ? '#ffdf75' : '#f4f3dc', s.powered ? '#deaa30' : '#aab8b9');
        if (s.powered)
          out += c(90, 85, 43, '#ffdc61', 'none').replace('fill="#ffdc61"', 'fill="#ffdc61" opacity=".22"');
        out +=
          r(75, 109, 30, 22, '#9baab1', '#5e7a8b', 3) +
          l(77, 114, 103, 114, '#536e80', 1) +
          l(77, 120, 103, 120, '#536e80', 1) +
          t(90, 147, n.watts + ' W', '#3c5563', 9, 'middle');
      } else if (n.kind === 'us_240') {
        out +=
          c(90, 105, 37, '#293c49', '#728c9c') +
          r(66, 91, 6, 20, '#0d1d29', 'none', 1) +
          r(108, 91, 6, 20, '#0d1d29', 'none', 1) +
          r(86, 76, 8, 12, '#0d1d29', 'none', 1) +
          `<path d="M85 122v13h12v-5h-6v-8Z" fill="#0d1d29"/>` +
          t(90, 152, '14-30R', '#455f6f', 8, 'middle');
      }
    }
    // A jacket reaches the entry; the exposed black/white/bare/red ends remain unconnected.
    for (const p of spec.ports.filter((p) => p.media === 'romex')) {
      const w = doc.wires.find((w) => [w.from, w.to].some((e) => e.node === n.id && e.port === p.id));
      if (!w) continue;
      const ps = spec.ports.filter((q) => q.breakoutOf === p.id && E.visible(doc, n, q, catalog));
      const y = p.y + (p.direction === 'down' ? -12 : 12);
      out += l(p.x, p.y, p.x, y, '#74674c', 7) + l(p.x, p.y, p.x, y, '#dfbc6e', 5);
      for (const q of ps)
        out += `<path data-nm-tail="${q.conductor}" d="M${p.x} ${y}Q${q.x} ${y} ${q.x} ${q.y}" fill="none" stroke="#423f38" stroke-width="2.9"/><path d="M${p.x} ${y}Q${q.x} ${y} ${q.x} ${q.y}" fill="none" stroke="${E.colors[q.conductor]}" stroke-width="2.1"/>`;
    }
    if (['us_light', 'us_duplex', 'us_240'].includes(n.kind)) {
      if (s.live)
        out += `<g data-electrical-live=""><title>${s.powered ? 'Powered' : 'Hot terminal live'}</title><path d="M150 116l-10 17h9l-3 14 14-21h-10l5-10Z" fill="#efb617" stroke="#604c26" stroke-width="1"/></g>`;
      if (s.fault) out += t(spec.w / 2, spec.h - 4, s.fault, '#b42f49', 10, 'middle');
    }
    return `<g data-electrical-device="${n.kind}" data-powered="${!!s.powered}" data-breaker-state="${n.switchState || ''}">${out}</g>`;
  }
  function connector(p, n, h) {
    const { rect: r, circle: c, line: l, label: t } = h,
      x = p.x,
      y = p.y;
    if (p.ac) return ''; // The socket face is already part of the receptacle artwork.
    if (p.media === 'romex')
      return (
        c(x, y, 6, '#dfc27d', '#566f7b') +
        c(x, y, 2.5, '#617680', 'none') +
        t(x, y - 9, p.id, '#3b566a', 7, 'middle')
      );
    if (p.media !== 'electrical') return null;
    const color =
      p.conductor === 'white'
        ? '#d4e0e6'
        : p.conductor === 'ground'
          ? '#579676'
          : p.conductor === 'red'
            ? '#c8a360'
            : p.id === 'COM' && n.kind === 'us_three_way'
              ? '#334951'
              : '#c8a360';
    return (
      (p.breakoutOf
        ? c(x, y, 3.4, '#c58a54', '#4a5a62')
        : c(x, y, 4.5, color, '#496574') + l(x - 2.8, y, x + 2.8, y, '#425562', 1)) +
      t(
        x,
        y + 12,
        p.breakoutOf ? { black: 'BK', white: 'WH', ground: 'G', red: 'RD' }[p.conductor] : p.id,
        '#263d4c',
        6,
        'middle'
      )
    );
  }
  root.LabDiagramElectricalArt = { render, connector };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramElectricalArt;
})(typeof window === 'object' ? window : globalThis);
