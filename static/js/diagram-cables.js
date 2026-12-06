/* Cable identities and self-contained SVG strokes, shared by editor and exports. */
(function (root) {
  'use strict';
  const solids = ['#2563eb', '#c07016', '#008779', '#9647bd', '#c24464', '#4f7f2c'];
  const colors = [...solids, '#ffffff', '#000000'];
  const pairs = colors.flatMap((color, i) =>
    colors.slice(i + 1).map((color2) => ({ color, color2, pattern: 'striped' }))
  );
  function automatic(index) {
    index = Math.max(0, index) % (solids.length + pairs.length);
    return index < solids.length
      ? { color: solids[index], color2: '#ffffff', pattern: 'solid' }
      : { ...pairs[index - solids.length] };
  }
  function stroke(w, points, path, key, width = w.width) {
    const dash = w.dash === 'dotted' ? '2 5' : w.dash === 'dashed' ? '10 6' : '',
      dashed = dash ? ` stroke-dasharray="${dash}"` : '';
    const common = `d="${path}" fill="none" stroke-linejoin="round"`;
    let out = `<path data-cable-border="" ${common} stroke="#080b0f" stroke-width="${width + Math.min(0.24, width * 0.3)}" stroke-linecap="round"${dashed}/><path data-cable-primary="" ${common} stroke="${w.color}" stroke-width="${width}" stroke-linecap="round"${dashed}/>`;
    if (w.pattern === 'striped') {
      let mask = '';
      if (dash) {
        const xs = points.map((p) => p.x),
          ys = points.map((p) => p.y),
          pad = width + 2,
          x = Math.min(...xs) - pad,
          y = Math.min(...ys) - pad,
          bw = Math.max(...xs) - x + pad,
          bh = Math.max(...ys) - y + pad;
        out += `<defs><mask id="${key}" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="${x}" y="${y}" width="${bw}" height="${bh}"><path ${common} stroke="#ffffff" stroke-width="${width + 0.1}" stroke-linecap="round"${dashed}/></mask></defs>`;
        mask = ` mask="url(#${key})"`;
      }
      const band = Math.max(2.8, width * 3);
      out += `<path data-cable-secondary="" ${common} stroke="${w.color2 || '#ffffff'}" stroke-width="${width}" stroke-dasharray="${band} ${band}" stroke-linecap="butt"${mask}/>`;
    }
    return out;
  }
  root.LabDiagramCables = { automatic, stroke, solids, colors, cycleLength: solids.length + pairs.length };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramCables;
})(typeof window === 'object' ? window : globalThis);
