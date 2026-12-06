/* Trusted built-in artwork only; documents contain kinds, never image URLs. */
(function (root) {
  'use strict';
  const loaded = new Map(),
    pending = new Map(),
    queue = [];
  let running = 0;
  function pump() {
    while (running < 2 && queue.length) {
      running++;
      const { run, resolve, reject } = queue.shift();
      run()
        .then(resolve, reject)
        .finally(() => {
          running--;
          pump();
        });
    }
  }
  function load(art) {
    if (loaded.has(art.src)) return Promise.resolve();
    if (pending.has(art.src)) return pending.get(art.src);
    const job = new Promise((resolve, reject) => {
      queue.push({
        resolve,
        reject,
        run: async () => {
          if (
            !/^\/static\/diagram-hardware\/[a-z0-9-]+\.webp\?v=[\w-]+$/.test(art.src) ||
            ![art.width, art.height].every((v) => Number.isInteger(v) && v > 0 && v <= 4096) ||
            art.width * art.height > 8000000 ||
            !Array.isArray(art.box) ||
            art.box.length !== 4 ||
            !art.box.every(Number.isFinite) ||
            art.box[0] < 0 ||
            art.box[1] < 0 ||
            art.box[2] <= 0 ||
            art.box[3] <= 0 ||
            art.box[0] + art.box[2] > art.width ||
            art.box[1] + art.box[3] > art.height
          )
            throw Error('Invalid built-in artwork');
          const response = await fetch(art.src, { cache: 'force-cache', signal: AbortSignal.timeout(15000) });
          if (!response.ok || Number(response.headers.get('Content-Length')) > 2000000)
            throw Error('Hardware artwork could not load');
          const bytes = new Uint8Array(await response.arrayBuffer());
          if (
            bytes.length > 2000000 ||
            bytes.length < 12 ||
            String.fromCharCode(...bytes.slice(0, 4)) !== 'RIFF' ||
            String.fromCharCode(...bytes.slice(8, 12)) !== 'WEBP'
          )
            throw Error('Invalid hardware image');
          let binary = '';
          for (let i = 0; i < bytes.length; i += 16384)
            binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
          loaded.set(art.src, {
            data: 'data:image/webp;base64,' + btoa(binary),
            url: URL.createObjectURL(new Blob([bytes], { type: 'image/webp' }))
          });
        }
      });
      pump();
    }).finally(() => pending.delete(art.src));
    pending.set(art.src, job);
    return job;
  }
  async function prepare(doc, catalog) {
    const assets = new Map();
    for (const node of doc.nodes || []) {
      const art = catalog[node.kind]?.art;
      if (art && (!art.view || node.view === art.view)) assets.set(art.src, art);
    }
    const results = await Promise.allSettled([...assets.values()].map(load));
    return results.filter((r) => r.status === 'rejected').length;
  }
  function get(node, catalog) {
    const art = catalog[node.kind]?.art;
    return art && (!art.view || node.view === art.view) && loaded.has(art.src) ? art : null;
  }
  function defs(doc, catalog, scope, inline = true) {
    const kinds = new Map();
    for (const n of doc.nodes) {
      const art = get(n, catalog);
      if (art) kinds.set(n.kind, art);
    }
    return (
      '<defs>' +
      [...kinds]
        .map(
          ([kind, art]) =>
            `<image id="${scope}art-${kind}" width="${art.width}" height="${art.height}" href="${inline ? loaded.get(art.src).data : loaded.get(art.src).url}"/>`
        )
        .join('') +
      '</defs>'
    );
  }
  function render(node, catalog, scope, size) {
    const art = get(node, catalog);
    if (!art) return null;
    const backing = art.contain ? `<rect width="${size.w}" height="${size.h}" rx="2" fill="#202326"/>` : '';
    return (
      backing +
      `<svg width="${size.w}" height="${size.h}" viewBox="${art.box.join(' ')}" preserveAspectRatio="${art.contain ? 'xMidYMid meet' : 'none'}" overflow="hidden"><use href="#${scope}art-${node.kind}"/></svg>`
    );
  }
  const needs = (doc, catalog) =>
    (doc.nodes || []).some((n) => {
      const a = catalog[n.kind]?.art;
      return a && (!a.view || a.view === n.view) && !loaded.has(a.src);
    });
  root.LabDiagramHardware = { prepare, get, defs, render, needs };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramHardware;
})(typeof window === 'object' ? window : globalThis);
