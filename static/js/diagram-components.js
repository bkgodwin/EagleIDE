/* Native vector hardware. Geometry comes from the shared catalog, never images. */
(function (root) {
  'use strict';
  function render(n, spec, helpers) {
    const { rect: R, circle: C, line: L, label: T, screw: S } = helpers;
    const edge = '#587184',
      metal = '#d8e3ea',
      inset = '#edf3f7',
      dark = '#293e50',
      pcb = '#b8d1c3';
    const plate = (x, y, w, h, fill = metal, r = 3) => R(x, y, w, h, fill, edge, r);
    const holes = (points) =>
      points.map(([x, y]) => C(x, y, 4.5, '#eef4e9', '#6f897a') + C(x, y, 2, '#526a61')).join('');
    const vents = (x, y, cols, rows, dx = 6, dy = 5) =>
      Array.from({ length: cols * rows }, (_, i) =>
        R(x + (i % cols) * dx, y + Math.floor(i / cols) * dy, dx - 2, dy - 2, '#3b5364', 'none', 1)
      ).join('');
    const ic = (x, y, w, h) => plate(x, y, w, h, dark, 1) + L(x + 3, y + 3, x + w - 3, y + 3, '#8ca3b2', 0.8);
    const rotor = (x, y, r) =>
      C(x, y, r, '#e1eaf0', edge) +
      Array.from(
        { length: 7 },
        (_, i) =>
          `<path d="M${x} ${y - 3}Q${x + r * 0.65} ${y - r} ${x + r * 0.88} ${y - r * 0.1}Q${x + r * 0.42} ${y + r * 0.3} ${x + 2} ${y + 3}Z" fill="#7d97aa" stroke="#4a657a" stroke-width=".7" transform="rotate(${(i * 360) / 7} ${x} ${y})"/>`
      ).join('') +
      C(x, y, r * 0.22, '#cbdbe5', edge);
    let out = '';
    if (n.kind === 'motherboard') {
      out = plate(0, 0, 488, 610, pcb, 5) + plate(6, 6, 476, 598, 'none', 3);
      // Restrained buses, distinct sockets and sensible ATX placement.
      for (let i = 0; i < 10; i++)
        out += `<path d="M${280 + i * 3} 260V${290 + i * 4}H${95 + i * 9}V${550 - i * 4}" fill="none" stroke="#8bad9c" stroke-width="1"/>`;
      out += holes([
        [12, 12],
        [476, 12],
        [12, 306],
        [476, 306],
        [12, 598],
        [476, 598],
        [300, 120],
        [300, 570]
      ]);
      // Rear I/O housings: video, USB stacks, LAN and audio. Ports are drawn on top.
      out += plate(5, 57, 51, 262, '#e1e8ec', 2);
      for (const [y, h] of [
        [64, 52],
        [121, 74],
        [203, 25],
        [234, 26],
        [264, 53]
      ])
        out += plate(8, y, 45, h, '#a9bdca', 1);
      out += plate(87, 49, 64, 51, '#819aaa', 2) + plate(117, 117, 39, 139, '#819aaa', 2);
      for (let i = 0; i < 8; i++) out += L(94 + i * 7, 56, 94 + i * 7, 94, '#dce8ef', 2);
      for (let i = 0; i < 15; i++) out += L(122, 124 + i * 8, 151, 124 + i * 8, '#dce8ef', 2);
      for (let i = 0; i < 6; i++)
        out += plate(166 + i * 21, 119, 15, 22, '#789085', 1) + C(173 + i * 21, 106, 5, '#d7e4df', '#6e887b');
      const cpu = spec.mounts.find((m) => m.kind === 'cpu');
      out +=
        plate(cpu.x - 10, cpu.y - 10, 106, 106, '#d7e1e4', 3) + plate(cpu.x, cpu.y, 86, 86, '#40564f', 1);
      for (let i = 0; i < 12; i++)
        for (let j = 0; j < 12; j++)
          out += C(cpu.x + 5 + i * 6.9, cpu.y + 5 + j * 6.9, 0.85, '#c1ad70', 'none');
      out += `<path d="M${cpu.x + 89} ${cpu.y - 4}V${cpu.y + 90}Q${cpu.x + 96} ${cpu.y + 97} ${cpu.x + 101} ${cpu.y + 88}V${cpu.y + 8}" fill="none" stroke="#73858d" stroke-width="3"/>`;
      out += T(cpu.x + 43, cpu.y + 126, 'CPU SOCKET', '#111', 9, 'middle');
      for (const m of spec.mounts.filter((m) => m.kind === 'ram')) {
        out +=
          plate(m.x - 2, m.y - 2, 20, 274, '#e4ebdf', 1) + plate(m.x + 4, m.y + 5, 8, 260, '#2b413b', 0.5);
        for (let j = 0; j < 36; j++)
          out += L(m.x + 5, m.y + 9 + j * 7, m.x + 11, m.y + 9 + j * 7, '#b6a56e', 0.7);
        out +=
          plate(m.x - 4, m.y - 7, 24, 10, '#d9e3d4', 1) + plate(m.x - 4, m.y + 267, 24, 10, '#d9e3d4', 1);
      }
      out += T(381, 364, 'DIMM 1–4', '#111', 9, 'middle');
      // Main x16 slot meets the graphics card's edge fingers.
      const gpu = spec.mounts.find((m) => m.kind === 'gpu');
      out +=
        plate(gpu.x + 47, gpu.y + 94, 194, 15, '#dce6dc', 1) +
        plate(gpu.x + 52, gpu.y + 99, 177, 4, '#32483e', 0) +
        plate(gpu.x + 230, gpu.y + 92, 15, 19, '#edf3e8', 2);
      for (const y of [488, 550])
        out +=
          plate(68, y, 198, 13, '#dce6dc', 1) +
          plate(73, y + 4, 181, 4, '#32483e', 0) +
          plate(250, y - 2, 15, 17, '#edf3e8', 1);
      const m2 = spec.mounts.find((m) => m.kind === 'm2');
      out +=
        plate(m2.x + 109, m2.y + 2, 15, 28, '#42594c', 1) +
        C(m2.x + 4, m2.y + 16, 4, '#dce5d9', '#6d8474') +
        T(m2.x + 56, m2.y + 23, 'M.2', '#111', 8, 'middle');
      out += plate(317, 367, 101, 64, '#819aaa', 3);
      for (let i = 0; i < 11; i++) out += L(324 + i * 8, 372, 324 + i * 8, 426, '#dce8ef', 2);
      out +=
        T(367, 405, 'CHIPSET', '#111', 10, 'middle') +
        C(91, 369, 24, '#d5e1e7', edge) +
        C(91, 369, 18, 'none', '#f6fafb') +
        T(91, 373, '3V', '#111', 9, 'middle');
      for (const [x, y, w, h] of [
        [52, 434, 28, 33],
        [282, 527, 27, 34],
        [363, 541, 30, 29]
      ])
        out += ic(x, y, w, h);
      for (let i = 0; i < 8; i++)
        out += C(38 + (i % 2) * 18, 462 + Math.floor(i / 2) * 25, 5, '#d6e3dd', '#728c7f');
      return `<g data-component-art="motherboard">${out}</g>`;
    }
    if (n.kind === 'cpu') {
      out =
        plate(0, 0, 86, 86, '#a4c1ae', 2) +
        `<path d="M12 6H74L80 12V30H77V56H80V74L74 80H12L6 74V56H9V30H6V12Z" fill="${metal}" stroke="${edge}"/>`;
      out +=
        L(17, 16, 69, 16, '#f8fbfc', 2) +
        T(43, 47, 'CPU', '#111', 14, 'middle') +
        `<path d="M3 75L11 83H3Z" fill="#d8b867"/>`;
      return `<g data-component-art="cpu">${out}</g>`;
    }
    if (n.kind === 'ram') {
      out = plate(0, 0, 16, 270, pcb, 1);
      for (let i = 0; i < 8; i++) out += ic(3, 12 + i * 30, 10, 23);
      for (let i = 0; i < 40; i++) out += R(0, 6 + i * 6.3, 2, 3.8, '#bf9e50', 'none', 0);
      out += R(0, 158, 4, 7, '#edf3e8', 'none', 0);
      return `<g data-component-art="ram">${out}</g>`;
    }
    if (n.kind === 'gpu') {
      out = plate(28, 7, 270, 86, '#a7c2b3', 2) + plate(36, 11, 259, 80, '#cbdce7', 5);
      out += plate(42, 16, 247, 69, '#dae6ee', 3) + rotor(103, 50, 29) + rotor(226, 50, 29);
      out += L(144, 23, 185, 23, edge, 2) + L(144, 77, 185, 77, edge, 2);
      out += `<path d="M4 0H29V94H20V102H7V96H4Z" fill="${metal}" stroke="${edge}"/>`;
      out += S(16, 5, 2) + S(16, 93, 2) + vents(7, 11, 1, 13, 4, 6);
      for (let i = 0; i < 32; i++)
        if (i !== 8 && i !== 9) out += R(69 + i * 4.6, 94, 3.2, 7, '#c6a255', 'none', 0);
      out += T(164, 55, 'GPU', '#111', 12, 'middle');
      return `<g data-component-art="gpu">${out}</g>`;
    }
    if (n.kind === 'hdd') {
      out =
        plate(0, 0, 130, 180, '#92a9b9', 5) +
        plate(6, 5, 118, 166, metal, 4) +
        plate(17, 24, 96, 109, inset, 5);
      out +=
        C(65, 76, 35, 'none', '#b8cbd8') + C(65, 76, 8, 'none', '#b8cbd8') + L(91, 105, 65, 76, '#b8cbd8', 5);
      out +=
        plate(26, 49, 78, 51, '#f4f8fa', 2) +
        T(65, 71, 'HDD', '#111', 15, 'middle') +
        T(65, 89, '3.5 in · SATA', '#111', 7.5, 'middle');
      for (const [x, y] of [
        [10, 13],
        [120, 13],
        [10, 161],
        [120, 161]
      ])
        out += S(x, y, 2.6);
      out += plate(17, 172, 98, 8, '#aac6b5', 0);
      return `<g data-component-art="hdd">${out}</g>`;
    }
    if (n.kind === 'ssd') {
      out =
        plate(0, 0, 110, 150, '#a8bfce', 4) +
        plate(6, 6, 98, 137, metal, 3) +
        plate(15, 28, 80, 76, inset, 3);
      out += T(55, 59, 'SSD', '#111', 21, 'middle') + T(55, 78, '2.5 in · SATA', '#111', 8, 'middle');
      for (const [x, y] of [
        [7, 10],
        [103, 10],
        [7, 137],
        [103, 137]
      ])
        out += S(x, y, 2);
      out += plate(12, 143, 86, 7, '#aac6b5', 0);
      return `<g data-component-art="ssd">${out}</g>`;
    }
    if (n.kind === 'm2') {
      out = `<path d="M0 0H120V32H0V21Q9 16 0 11Z" fill="${pcb}" stroke="${edge}"/>`;
      for (let i = 0; i < 9; i++) if (i !== 6) out += R(110, 1.5 + i * 3.3, 10, 2, '#c6a255', 'none', 0);
      out += ic(15, 4, 26, 24) + ic(48, 4, 26, 24) + ic(81, 5, 21, 22) + C(4, 16, 4, 'none', '#b09354');
      return `<g data-component-art="m2">${out}</g>`;
    }
    if (n.kind === 'psu') {
      out =
        plate(0, 0, 260, 145, '#9cb3c4', 5) +
        plate(5, 5, 250, 135, metal, 3) +
        plate(12, 12, 236, 120, '#526d82', 2);
      for (const [x, y] of [
        [9, 9],
        [251, 9],
        [9, 136],
        [251, 136]
      ])
        out += S(x, y, 2.7);
      out +=
        T(88, 24, '24-PIN ATX', '#111', 8, 'middle') +
        T(208, 24, 'CPU 4+4', '#111', 8, 'middle') +
        T(72, 83, 'PCIe 6+2', '#111', 8, 'middle') +
        T(193, 83, 'SATA / PERIPHERAL', '#111', 7, 'middle');
      return `<g data-component-art="psu">${out}</g>`;
    }
    if (n.kind === 'fan') {
      out = plate(0, 0, 100, 100, '#c1d4e2', 5) + rotor(50, 50, 41);
      for (const [x, y] of [
        [8, 8],
        [92, 8],
        [8, 92],
        [92, 92]
      ])
        out += C(x, y, 3.4, '#f0f6fa', edge);
      out += `<path d="M79 78L91 85H98M78 80L90 88H98M77 82L89 91H98M76 84L88 94H98" fill="none" stroke="#526b7d" stroke-width="1.3"/>`;
      return `<g data-component-art="fan">${out}</g>`;
    }
    return null;
  }
  root.LabDiagramComponents = { render };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramComponents;
})(typeof window === 'object' ? window : globalThis);
