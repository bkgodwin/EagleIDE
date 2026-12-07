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
    const print = (...args) => t(...args).replace('<text ', '<text data-printed-label="" ');
    let out = '';
    if (n.kind === 'us_panel') {
      out +=
        r(5, 5, 610, 750, '#a7b8c3', '#435d70', 5) +
        r(14, 14, 592, 732, '#d6e0e6', '#f1f5f7', 3) +
        r(30, 38, 560, 680, '#c1cfd8', '#8da3b2', 2);
      for (const y of [80, 260, 440, 620])
        for (const x of [15, 605]) out += c(x, y, 6, '#b4c7d2', '#8099aa') + c(x, y, 4.2, 'none', '#dce6ec');
      for (const [x, y] of [
        [20, 22],
        [600, 22],
        [20, 738],
        [600, 738]
      ])
        out += screw(x, y);
      // Insulated center assembly: alternate bus stabs are exposed only in empty bays.
      out += r(190, 244, 240, 282, '#607786', '#3d586b', 3) + r(298, 248, 24, 274, '#243c4e', '#718a9b', 2);
      for (let row = 0; row < 6; row++) {
        const y = spec.breakerY + row * spec.breakerPitch;
        for (const x of [spec.breakerX, spec.breakerX + spec.breakerColumn])
          out +=
            r(x, y, 110, 40, '#456072', '#8da5b5', 1) + l(x + 5, y + 35, x + 105, y + 35, '#8ca4b2', 0.8);
        out +=
          r(289, y + 12, 16, 15, row % 2 ? '#b58b61' : '#cfab78', '#705b43', 1) +
          r(315, y + 12, 16, 15, row % 2 ? '#b58b61' : '#cfab78', '#705b43', 1);
        out +=
          print(181, y + 25, row * 2 + 1, '#324c61', 10) + print(439, y + 25, row * 2 + 2, '#324c61', 10);
      }
      for (const x of [160, 460]) {
        for (const y of [212, 432])
          out +=
            r(x - 13, y, 26, 189, '#758c9c', '#4d687c', 2) +
            r(x - 9, y + 5, 18, 179, '#c7d4dc', '#9db1bf', 1);
        out +=
          print(x, 204, 'NEUTRAL', '#3b5365', 7) +
          print(x, 424, 'GROUND', '#3b5365', 7) +
          c(x, 625, 5, '#4a9b74', '#315d48');
      }
      out += `<path d="M275 174V208L302 244M345 174V208L318 244" fill="none" stroke="#b58e62" stroke-width="7" stroke-linejoin="round"/>`;
      // Main molded case and two incoming lugs, with a mechanically linked handle.
      out +=
        r(244, 76, 132, 100, '#273c4c', '#112d40', 4) +
        r(250, 82, 120, 88, '#314e63', '#6d8698', 2) +
        l(310, 83, 310, 169, '#102b40', 1);
      for (const x of [275, 345]) out += r(x - 15, 86, 30, 21, '#8fa4b1', '#36556d', 2) + screw(x, 96);
      const on = n.switchState === 'on',
        trip = n.switchState === 'tripped';
      out +=
        r(270, on ? 119 : trip ? 130 : 142, 80, 14, '#132c3e', '#91a6b5', 2) +
        print(310, on ? 130 : trip ? 141 : 153, '100', '#f2f6f8', 9);
      out +=
        print(310, 70, 'MAIN 100 A', '#243f54', 10) +
        print(310, 187, trip ? 'TRIPPED' : on ? 'I  ON' : 'O  OFF', trip ? '#b42b41' : '#29485d', 9);
      if (trip) out += r(356, 116, 8, 8, '#d53e51', '#76293a', 1);
      out += control(266, 115, 88, 43, 'Toggle main breaker');
      out +=
        r(204, 700, 212, 29, '#e8eef2', '#91a8b8', 2) +
        print(310, 712, 'EAGLE LOAD CENTER', '#354e61', 8) +
        print(310, 724, '120 / 240 V · 1 PH · 12 SPACES · SERVICE BOND', '#354e61', 6);
    } else if (spec.poles) {
      const trip = n.switchState === 'tripped',
        on = n.switchState === 'on',
        flip = n.parent && Number(n.slot.slice(1)) % 2 === 1;
      const box = (x, y, w, h, ...args) => r(flip ? spec.w - x - w : x, y, w, h, ...args),
        txt = (x, y, ...args) => print(flip ? spec.w - x : x, y, ...args);
      out +=
        r(1, 1, 108, spec.h - 2, '#263b4c', '#102c40', 2) + r(3, 3, 104, spec.h - 6, '#344e61', '#70899a', 1);
      out +=
        box(5, 5, 32, spec.h - 10, '#e4e8e9', '#93a7b3', 1) +
        txt(21, 13, 'EAGLE', '#293f50', 5) +
        txt(21, spec.poles === 2 ? 30 : 24, n.amps + ' A', '#20394d', 9);
      const name = n.label === spec.label ? spec.poles + ' POLE' : n.label.slice(0, 12);
      out += txt(21, spec.poles === 2 ? 47 : 34, name, '#30495b', 5);
      for (let i = 0; i < spec.poles; i++) {
        const y = i * 42,
          x = on ? 45 : trip ? 52 : 59;
        out +=
          box(42, y + 8, 31, 27, '#172e40', '#6d879a', 2) +
          box(x, y + 13, 11, 17, '#10283b', '#a8b9c4', 1) +
          txt(x + 5.5, y + 25, n.amps, '#edf4f8', 7);
        out +=
          txt(55, y + 6, 'I  ON', '#dfe9ef', 5) +
          txt(62, y + 39, 'O  OFF', '#dfe9ef', 5) +
          box(81, y + 7, 6, 6, trip ? '#e04458' : '#7891a2', '#17374d', 0.5);
        out +=
          box(91, y + 8, 17, 26, '#8097a7', '#1c3b51', 1) + box(95, y + 13, 10, 16, '#c1ced6', '#6a879b', 1);
      }
      if (spec.poles === 2) out += box(on ? 48 : trip ? 55 : 62, 22, 5, 40, '#102a3c', '#92a9b9', 1);
      out += control(flip ? 35 : 42, 9, 33, spec.h - 15, 'Toggle circuit breaker');
    } else if (n.kind === 'us_splice') {
      out += r(8, 8, 124, 50, '#c5d5df', '#57768d', 4) + r(12, 12, 116, 29, '#dce7ed', '#91a9b8', 2);
      for (let i = 0; i < 5; i++)
        out +=
          r(15 + i * 24, 12, 15, 29, '#dc913b', '#976331', 2) +
          l(18 + i * 24, 16, 27 + i * 24, 16, '#f5bf78', 1);
    } else if (n.kind === 'us_junction') {
      out += `<g transform="translate(${spec.bodyX || 0} ${spec.bodyY || 0})">`;
      out += r(40, 20, 140, 205, '#aebfc8', '#546f81', 6) + r(48, 28, 124, 189, '#dbe5ea', '#78909e', 3);
      for (const [y, text, color] of [
        [79, 'HOT', '#b99a53'],
        [117, 'NEUTRAL', '#bacad4'],
        [155, 'GROUND', '#77a98f']
      ]) {
        out += r(68, y - 12, 88, 25, color, '#5f7a89', 3) + t(110, y - 17, text, '#29475c', 8, 'middle');
      }
      out += screw(110, 39) + screw(110, 205) + '</g>';
    } else {
      out += `<g transform="translate(${spec.bodyX || 0} ${spec.bodyY || 0})">`;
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
          75,
          n.switchState === 'on' ? 61 : 103,
          30,
          48,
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
      out += '</g>';
    }
    for (const p of spec.ports.filter((p) => p.media === 'romex')) {
      const w = doc.wires.find((w) => [w.from, w.to].some((e) => e.node === n.id && e.port === p.id));
      if (!w) continue;
      const ps = spec.ports.filter((q) => q.breakoutOf === p.id && E.visible(doc, n, q, catalog)),
        left = p.side === 'left',
        panel = n.kind === 'us_panel',
        last = ps.at(-1).y;
      const x = left ? 6 : spec.w - (panel ? 130 : 110),
        width = panel ? 124 : 104;
      out += `<g data-nm-breakout="${p.id}">`;
      out +=
        r(x, p.y - (panel ? 8 : 12), width, last - p.y + (panel ? 16 : 26), '#edf4f8', '#9cb3c3', 5) +
        print(
          left ? x + width - 8 : x + 8,
          p.y + 5,
          p.id + ' · ' + E.conductors(doc, w, catalog) + '+G',
          '#435e73',
          8,
          left ? 'end' : 'start'
        );
      const cut = p.x + (left ? 12 : -12);
      out += l(p.x, p.y, cut, p.y, '#7c6c4b', 8) + l(p.x, p.y, cut, p.y, '#dfbc6e', 6);
      for (const [i, q] of ps.entries()) {
        const offset = (panel ? 34 : 16) + i * 4,
          rail = left ? offset : spec.w - offset;
        out += `<path data-nm-tail="${q.conductor}" d="M${cut} ${p.y}H${rail}V${q.y}H${q.x}" fill="none" stroke="#4a4c46" stroke-width="2.8" stroke-linejoin="round"/><path d="M${cut} ${p.y}H${rail}V${q.y}H${q.x}" fill="none" stroke="${E.colors[q.conductor]}" stroke-width="2" stroke-linejoin="round"/>`;
      }
      out += '</g>';
    }
    if (['us_light', 'us_duplex', 'us_240'].includes(n.kind)) {
      if (s.live)
        out += `<g data-electrical-live="" transform="translate(${spec.bodyX || 0} ${spec.bodyY || 0})"><title>${s.powered ? 'Powered' : 'Hot terminal live'}</title><path d="M150 116l-10 17h9l-3 14 14-21h-10l5-10Z" fill="#efb617" stroke="#604c26" stroke-width="1"/></g>`;
      if (s.fault) out += t(spec.w / 2, spec.h - 4, s.fault, '#b42f49', 10, 'middle');
    }
    return `<g data-electrical-device="${n.kind}" data-powered="${!!s.powered}" data-breaker-state="${n.switchState || ''}">${out}</g>`;
  }
  function connector(p, n, h, connected = false) {
    const { rect: r, circle: c, line: l, label: t } = h,
      x = p.x,
      y = p.y;
    if (p.ac) return ''; // The socket face is already part of the receptacle artwork.
    if (p.media === 'romex')
      return (
        c(x, y, 6, '#dfc27d', '#566f7b') +
        c(x, y, 2.5, '#617680', 'none') +
        (connected ? '' : t(x, y - 9, p.id, '#3b566a', 7, 'middle'))
      );
    if (p.media !== 'electrical') return null;
    const print = (...args) => t(...args).replace('<text ', '<text data-printed-label="" ');
    if (p.breakoutOf) {
      const text = { black: 'Black · BK', white: 'Neutral · WH', ground: 'Ground · G', red: 'Red · RD' }[
          p.conductor
        ],
        left = p.side === 'left';
      return (
        c(x, y, 4, '#c58a54', '#4a5a62') +
        print(
          x + (left ? -7 : 7),
          y - 6,
          text,
          '#28475c',
          n.kind === 'us_panel' ? 7.5 : 8,
          left ? 'end' : 'start'
        )
      );
    }
    const color =
      p.conductor === 'white'
        ? '#e0e8ed'
        : p.conductor === 'ground'
          ? '#609e7f'
          : p.id === 'COM' && n.kind === 'us_three_way'
            ? '#293e4d'
            : '#c9a86e';
    let out = c(x, y, 4.5, color, '#496574') + l(x - 2.8, y, x + 2.8, y, '#425562', 1);
    if (n.kind.startsWith('us_breaker')) return out;
    if (p.splice)
      return (
        r(x - 12, y - 7, 24, 14, '#e3e9ee', '#6e8b9e', 2) + out + print(x, y + 17, 'N splice', '#2c4c61', 8)
      );
    return (
      out +
      print(
        x,
        y + 13,
        n.kind === 'us_panel' ? p.id.replace('BUS', 'L') : p.id,
        '#263d4c',
        n.kind === 'us_panel' ? 7 : 8,
        'middle'
      )
    );
  }

  root.LabDiagramElectricalArt = { render, connector };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramElectricalArt;
})(typeof window === 'object' ? window : globalThis);
