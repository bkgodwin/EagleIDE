/* Calibrated 19-inch rack elevations. Shared chassis finish and connector artwork. */
(function (root) {
  'use strict';
  const finish = {
    edge: '#55758a',
    face: '#b2c4cf',
    dark: '#294452',
    inset: '#203947',
    accent: '#388a9e',
    metal: '#d6e1e7'
  };
  function render(n, catalog, a, scope) {
    const { rect: R, circle: C, line: L, label: T, screw: S, esc } = a,
      g = catalog.rack,
      spec = catalog[n.kind],
      w = spec.w,
      h = n.kind === 'rack' ? n.rackUnits * g.unitHeight + g.frameExtra : spec.h,
      rear = n.view === 'rear',
      ps = spec.ports.filter((p) => (p.face || 'front') === (rear ? 'rear' : 'front'));
    const id = scope + 'rack-' + n.id;
    let out = `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#c7d6df"/><stop offset=".12" stop-color="#adc1ce"/><stop offset="1" stop-color="#8fa9ba"/></linearGradient></defs>`;
    const metal = `url(#${id})`;
    function fan(x, y, r = 11) {
      let s = C(x, y, r, finish.inset, '#718d9e') + C(x, y, 2.3, '#7795a7', '#abc0ce');
      for (let i = 0; i < 6; i++)
        s += `<path d="M${x} ${y - 2}Q${x + r * 0.9} ${y - r} ${x + r * 0.83} ${y + 0.5}Q${x + 4} ${y + 4} ${x} ${y - 2}" fill="#56788e" stroke="#87a0b0" stroke-width=".45" transform="rotate(${i * 60} ${x} ${y})"/>`;
      return (
        s +
        C(x, y, r * 0.8, 'none', '#9bb1bf') +
        L(x - r, y, x + r, y, '#364f60', 0.5) +
        L(x, y - r, x, y + r, '#364f60', 0.5)
      );
    }
    function vents(x, y, width, height, count = 12) {
      let s = '';
      for (let i = 0; i < count; i++)
        s += R(x + (i * width) / count, y, (width / count) * 0.45, height, '#344f60', 'none', 0.7);
      return s;
    }
    function badge(x, y, wide = true) {
      return (
        R(x, y, wide ? 45 : 15, 7, finish.dark, finish.edge, 1) +
        L(x + 3, y + 2, x + 10, y + 2, finish.accent, 1.5) +
        L(x + 3, y + 4.5, x + 10, y + 4.5, finish.accent, 1.5) +
        (wide ? T(x + 14, y + 5.3, 'EAGLE', '#111', 4.8) : '')
      );
    }
    function status(x, y) {
      return (
        C(x, y, 1.4, '#67b795', '#2b5c4c') +
        T(x + 4, y + 1.6, 'SYS', '#111', 3.7) +
        C(x, y + 8, 1.4, '#7aa5c1', '#36596a') +
        T(x + 4, y + 9.6, 'ID', '#111', 3.7)
      );
    }
    if (n.kind === 'rack') {
      const x = g.mountX,
        right = x + catalog.switch.w,
        rail = 12.6,
        centers = [x + g.holeOffset, right - g.holeOffset],
        enclosed = n.rackTop !== false && n.rackBottom !== false;
      out +=
        `<g data-rack-frame="19-inch">` +
        R(0, 28, 29, h - 56, finish.dark, finish.edge, 4) +
        R(w - 29, 28, 29, h - 56, finish.dark, finish.edge, 4);
      out +=
        R(29, 36, x - 29, h - 72, '#3a5363', '#617e90', 1) +
        R(right, 36, w - right - 29, h - 72, '#3a5363', '#617e90', 1);
      if (enclosed)
        out += `<g data-rack-backplate="">${R(x + rail, g.mountY, right - x - rail * 2, n.rackUnits * g.unitHeight, '#162b3a', '#415b6c', 0)}</g>`;
      for (const [side, y] of [
        ['top', 0],
        ['bottom', h - 36]
      ])
        if (n[side === 'top' ? 'rackTop' : 'rackBottom'] !== false)
          out += `<g data-rack-support="${side}">${R(0, y, w, 36, finish.dark, finish.edge, 6)}${L(9, y + 3, w - 9, y + 3, '#7f99a9', 0.7)}${S(11, y + 12, 2.5)}${S(w - 11, y + 12, 2.5)}</g>`;
      out +=
        R(x, 36, rail, h - 72, metal, finish.edge, 1) +
        R(right - rail, 36, rail, h - 72, metal, finish.edge, 1);
      for (let i = 0; i < n.rackUnits; i++) {
        const y = g.mountY + i * g.unitHeight;
        out +=
          `<g data-rack-unit="${n.rackUnits - i}">` +
          L(x + rail, y, right - rail, y, '#637e90', 0.6) +
          T(20, y + g.unitHeight / 2 + 3, n.rackUnits - i, '#111', 8, 'middle');
        for (const cx of centers)
          for (const dy of g.holeRows)
            out += `<g data-rack-hole="" data-hole-x="${cx}" data-hole-y="${y + dy}">${R(cx - 2.2, y + dy - 2.2, 4.4, 4.4, '#182e3c', '#607e92', 0.2)}</g>`;
        out += '</g>';
      }
      return (
        out +
        L(
          x + rail,
          g.mountY + n.rackUnits * g.unitHeight,
          right - rail,
          g.mountY + n.rackUnits * g.unitHeight,
          '#637e90',
          0.6
        ) +
        '</g>'
      );
    }
    // All equipment shares the same alloy face, folded ears, seam, and teal identity strip.
    out +=
      `<g data-rack-face="${n.kind}-${rear ? 'rear' : 'front'}" data-rack-family="eagle">` +
      R(0, 0, w, h, metal, finish.edge, 1.3) +
      R(16, 1, w - 32, h - 2, finish.face, finish.edge, 1);
    for (const x of [0, w - 16]) out += R(x, 0.5, 16, h - 1, finish.dark, '#708b9c', 0.8);
    out +=
      L(16, 2, w - 16, 2, '#e1ebef', 0.6) +
      L(17, h - 1.4, w - 17, h - 1.4, '#607f92', 0.7) +
      L(17, 3, w - 17, 3, finish.accent, 1.1);
    for (const x of [g.holeOffset, w - g.holeOffset])
      for (const y of [g.holeRows[0], (spec.rackSize - 1) * g.unitHeight + g.holeRows[2]])
        out += `<g data-equipment-fastener="" data-hole-x="${x}" data-hole-y="${y}">${R(x - 3.2, y - 2.2, 6.4, 4.4, '#142d3d', '#849eae', 2)}${S(x, y, 2)}</g>`;
    const k = n.kind;
    if (k === 'patch_panel') {
      // Individual keystone apertures are the jack housings themselves: no oversized bank cutouts.
      if (rear)
        out += L(22, 30, 350, 30, '#5d7e8c', 1.1) + T(24, h - 1.2, 'T568B / IDC TERMINATIONS', '#111', 3.4);
      else out += T(24, h - 1.2, 'CAT 6 / 24 PORT KEYSTONE PATCH PANEL', '#111', 3.4);
    } else if (k === 'switch' || k === 'core_switch' || k === 'router') {
      if (rear) {
        out += badge(25, 5) + T(47, 29, 'USB CONSOLE', '#111', 3.8, 'middle');
        out += vents(83, 9, 94, 16, 24);
        for (const x of [208, 247, 286])
          out += R(x - 16, 4, 32, 25, '#90aaba', '#688599', 1) + fan(x, 17, 10.4);
        out += R(322, 5, 29, 25, finish.dark, '#718d9e', 1) + T(336, 7, 'AC', '#111', 3.6, 'middle');
      } else if (k === 'router') {
        out += badge(23, 7) + status(28, 20) + vents(61, 20, 18, 7, 5);
        for (const p of ps.filter((p) => p.media === 'ethernet')) {
          const i = Number(p.id.slice(3));
          out += T(p.x, 10, i <= 2 ? 'WAN ' + i : 'LAN ' + (i - 2), '#111', 3.8, 'middle');
          if (i <= 2) out += R(p.x - 6, 27, 12, 1.8, finish.accent, 'none', 0.4);
        }
        out += R(317, 13, 20, 14, finish.dark, finish.edge, 1) + T(327, 30, 'SFP', '#111', 3.8, 'middle');
      } else {
        const core = k === 'core_switch';
        out += badge(22, 6, !core) + status(core ? 26 : 29, core ? 18 : 20);
        const eth = ps.filter((p) => p.media === 'ethernet');
        for (let group = 0; group < eth.length / 8; group++) {
          const bank = eth.slice(group * 8, group * 8 + 8),
            xs = bank.map((p) => p.x),
            left = Math.min(...xs) - 5.8,
            right = Math.max(...xs) + 5.8;
          out +=
            `<g data-port-bank="${group + 1}" data-port-count="8">` +
            R(left, 5.1, right - left, 23.4, finish.dark, '#66869a', 0.9);
          for (const p of bank)
            out += T(p.x, p.y < 15 ? 5.2 : 32, Number(p.id.slice(3)), '#111', 3.5, 'middle');
          out += '</g>';
        }
        const sfp = ps.filter((p) => p.media === 'fiber'),
          left = Math.min(...sfp.map((p) => p.x)) - 6.2;
        out +=
          R(left, 5.1, 26.4, 23.4, finish.dark, '#66869a', 0.9) +
          T(left + 13.2, 32, 'SFP 1-4', '#111', 3.4, 'middle');
      }
    } else if (k === 'server') {
      if (!rear) {
        for (let row = 0; row < 2; row++)
          for (let col = 0; col < 4; col++) {
            const x = 25 + col * 80,
              y = 5 + row * 28,
              bh = 24;
            out +=
              `<g data-drive-carrier="">` +
              R(x, y, 77, bh, '#3b586b', '#7390a3', 1) +
              R(x + 2, y + 2, 61, bh - 4, metal, '#809cab', 1);
            out +=
              vents(x + 6, y + 6, 51, 13, 13) +
              R(x + 64, y + 3, 10, bh - 6, '#a7bdcb', '#55758a', 1) +
              L(x + 67, y + 7, x + 67, y + 20, '#2c657c', 1.8) +
              C(x + 72, y + 4, 1.1, '#73b99a', '#3b7d64') +
              '</g>';
          }
        out +=
          C(20, 12, 2.4, '#a6c3d4', '#476e88') +
          L(20, 9.5, 20, 12, '#30566e', 0.8) +
          C(352, 13, 1.4, '#70b69a', '#507a69');
        const name = n.label.replace(/\s+/g, ' ').trim() || 'Server',
          shown = name.length > 60 ? name.slice(0, 59) + '…' : name;
        out += `<g data-server-name=""><title>${esc(name)}</title>${R(66, 58.5, 240, 8, '#e5edf1', '#7895a7', 1)}${T(186, 64.7, shown, '#111', Math.min(6.4, 360 / Math.max(1, shown.length)), 'middle')}</g>`;
      } else {
        for (const x of [25, 123])
          for (const y of [6, 18])
            out +=
              R(x, y, 92, 9, '#91aabb', '#5e7f94', 0.7) +
              vents(x + 5, y + 2, 76, 5, 18) +
              S(x + 87, y + 4.5, 1.2);
        out +=
          R(24, 32, 192, 29, '#a1bacb', '#68899f', 1) +
          T(32, 39, 'MGMT', '#111', 3.6, 'middle') +
          T(150, 40, 'LAN 1-4', '#111', 3.8, 'middle');
        for (const [i, x] of [230, 294].entries()) {
          out +=
            `<g data-redundant-psu="${i + 1}">` +
            R(x, 30, 58, 32, '#8faabb', '#55758a', 1) +
            R(x + 2, 33, 27, 24, finish.dark, '#6c899b', 1) +
            fan(x + 43, 47, 10) +
            R(x + 30, 33, 3, 25, '#67a99a', '#508b80', 0.8) +
            T(x + 15, 61, 'PSU ' + (i + 1), '#111', 3.7, 'middle') +
            '</g>';
        }
      }
    } else if (k === 'ups') {
      if (!rear) {
        for (const x of [24, 232])
          out +=
            R(x, 8, 116, h - 16, '#91aabb', '#5d7f95', 2) +
            vents(x + 7, 15, 102, h - 30, 25) +
            S(x + 5, h - 12, 1.4);
        out +=
          R(147, 9, 78, h - 18, finish.dark, finish.edge, 2) +
          badge(163, 14) +
          R(156, 32, 60, 26, '#395966', '#7299a9', 2) +
          T(186, 42, 'ONLINE', '#111', 6.5, 'middle') +
          T(186, 52, '100%   230 V', '#111', 5, 'middle');
        for (const x of [165, 186, 207]) out += C(x, 70, 3, '#8aafc0', '#567e95');
        out += T(186, 88, 'UPS / BATTERY', '#111', 4.6, 'middle');
      } else {
        out +=
          R(29, 9, 143, 72, '#7f9bad', '#56778f', 2) + T(100, 85, 'PROTECTED OUTPUTS', '#111', 4.3, 'middle');
        for (const p of ps.filter((p) => p.id.startsWith('POWER')))
          out += T(p.x, p.y - 10, p.id.slice(5), '#111', 4, 'middle');
        out +=
          R(190, 9, 162, 34, '#98b1c1', '#66879d', 1) +
          T(237, 14, 'USB', '#111', 4, 'middle') +
          T(329, 12, 'AC INPUT', '#111', 4, 'middle');
        out +=
          vents(190, 54, 102, 31, 24) +
          R(308, 56, 40, 30, finish.dark, finish.edge, 1) +
          T(328, 94, 'BATTERY', '#111', 4, 'middle');
      }
    } else if (k === 'pdu') {
      if (rear) {
        for (const p of ps) out += T(p.x, 6, p.id === 'INPUT' ? 'AC' : p.id.slice(5), '#111', 4, 'middle');
        out += T(25, 31, 'PDU / IEC OUTPUTS', '#111', 3.6);
      } else {
        out +=
          badge(24, 8) +
          R(85, 7, 19, 20, '#7895a7', '#456a83', 2) +
          R(89, 10, 11, 13, '#a4504c', '#542d35', 1) +
          C(117, 17, 1.8, '#75b693', '#3e7e65');
        out += vents(150, 10, 191, 13, 36) + T(24, 29, 'POWER DISTRIBUTION / 16 A', '#111', 4);
      }
    }
    return out + '</g>';
  }
  function labels(n, catalog, a, interactive = false) {
    const { rect: R, label: T, esc } = a,
      face = n.view === 'rear' ? 'rear' : 'front';
    return catalog.patch_panel.ports
      .filter((p) => p.face === face)
      .map((p) => {
        const number = Number(p.id.replace(/\D/g, '')),
          value = n.portLabels?.[number] || String(number),
          shown = value.length > 7 ? value.slice(0, 6) + '…' : value,
          font = Math.max(2.6, Math.min(4.8, (10 / Math.max(1, shown.length)) * 1.6));
        return `<g data-patch-label="${number}" data-owner="${n.id}" ${interactive ? 'tabindex="0" role="button" aria-label="Edit patch port ' + number + ' label"' : ''}><title>Port ${number}: ${esc(value)}</title>${R(p.x - 5.5, 4, 11, 6.2, '#edf0e9', '#8c9eaa', 0.5)}${T(p.x, 8.9, shown, '#111', font, 'middle')}</g>`;
      })
      .join('');
  }
  function connector(n, p, a, connected = false) {
    const { rect: R, line: L, circle: C } = a,
      { x, y } = p;
    if (
      (p.media === 'ethernet' && p.face !== 'rear') ||
      (p.media === 'ethernet' && n.kind !== 'patch_panel')
    ) {
      const patch = n.kind === 'patch_panel',
        ow = patch ? 12.4 : 10.3,
        oh = patch ? 13 : 9.4;
      let s = R(x - ow / 2, y - oh / 2, ow, oh, patch ? '#e0e7e8' : '#96abb7', '#567387', 0.5);
      s += `<path data-rack-jack="rj45" d="M${x - 4.1} ${y - 3.7}H${x + 4.1}V${y + 2}H${x + 2.2}V${y + 3.7}H${x - 2.2}V${y + 2}H${x - 4.1}Z" fill="#152c3b" stroke="#4d6c81" stroke-width=".45"/>`;
      for (let i = 0; i < 8; i++)
        s += L(x - 3 + i * 0.85, y - 2.9, x - 3 + i * 0.85, y - 1.1, '#c6b880', 0.45);
      if (!patch)
        s += `<g data-link-light="${connected ? 'on' : 'off'}"><title>${connected ? 'Cable connected' : 'No cable'}</title>${connected ? C(x + 3.8, y - 3, 1.5, '#46ff8155', 'none') : ''}${C(x + 3.8, y - 3, 0.8, connected ? '#4dff88' : '#465b61', '#28444f')}</g>`;
      return s;
    }
    if (n.kind === 'patch_panel' && p.face === 'rear') {
      let s =
        R(x - 5.4, y - 7.4, 10.8, 14.8, '#adc2b4', '#637e73', 0.6) +
        L(x, y - 6.8, x, y + 6.8, '#6d8b7c', 0.6);
      const colors = ['#e9eae4', '#c38d58', '#e9eae4', '#739c6d', '#e9eae4', '#789fbe', '#e9eae4', '#ab8b70'];
      for (let i = 0; i < 8; i++) {
        const px = x + (i % 2 ? 2.6 : -2.6),
          py = y - 5.7 + Math.floor(i / 2) * 3.8;
        s +=
          R(px - 1.8, py - 1.3, 3.6, 2.6, colors[i], '#758675', 0.2) +
          L(px, py - 1, px, py + 1, '#3c5748', 0.6);
      }
      return s;
    }
    if (p.media === 'fiber')
      return (
        R(x - 5.5, y - 4.7, 11, 9.4, '#a8bdc8', '#526e83', 0.6) +
        R(x - 4.2, y - 3.5, 8.4, 6.7, '#172e3c', '#66899b', 0.4) +
        L(x - 3.1, y + 3.4, x + 3.1, y + 3.4, '#82a2b5', 0.8) +
        `<g data-link-light="${connected ? 'on' : 'off'}">${C(x + 4, y + 3.7, 0.75, connected ? '#4dff88' : '#465b61', '#28444f')}</g>`
      );
    if (p.media === 'power') {
      const outlet = (n.kind === 'pdu' || n.kind === 'ups') && p.id !== 'INPUT';
      let s = R(x - 9, y - 7, 18, 14, '#223a49', '#738f9f', 1);
      if (outlet) {
        s += R(x - 6.3, y - 4.9, 12.6, 9.8, '#172e3b', '#4c6c81', 0.5);
        for (const [dx, dy] of [
          [-3.5, 1.5],
          [3.5, 1.5],
          [0, -2]
        ])
          s += R(x + dx - 0.7, y + dy - 1.5, 1.4, 3, '#080f16', '#566b77', 0.2);
      } else {
        s += `<path data-connector="iec" d="M${x - 6} ${y - 2}L${x - 3} ${y - 5}H${x + 3}L${x + 6} ${y - 2}V${y + 5}H${x - 6}Z" fill="#142b39" stroke="#547589" stroke-width=".6"/>`;
        for (const [dx, dy] of [
          [-3.4, 1.3],
          [3.4, 1.3],
          [0, -2]
        ])
          s += L(x + dx, y + dy - 1.2, x + dx, y + dy + 1.2, '#c9c1a1', 1.3);
      }
      return s;
    }
    return null;
  }
  root.LabDiagramRack = { render, connector, labels };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramRack;
})(typeof window === 'object' ? window : globalThis);
