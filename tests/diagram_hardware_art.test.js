const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require.resolve('../static/js/diagram-hardware-art.js'), 'utf8');
function fixture(fetch) {
  const context = vm.createContext({ fetch, AbortSignal, URL, Blob, Uint8Array, btoa });
  vm.runInContext(source, context);
  return context.LabDiagramHardware;
}
const art = (name) => ({
  src: `/static/diagram-hardware/${name}.webp?v=test`,
  width: 100,
  height: 80,
  box: [2, 2, 96, 76]
});
const image = () => new Response(new Uint8Array([82, 73, 70, 70, 4, 0, 0, 0, 87, 69, 66, 80]));
test('built-in hardware artwork deduplicates loads, bounds concurrency and embeds exports once per kind', async () => {
  let active = 0,
    peak = 0,
    calls = 0;
  const H = fixture(async () => {
    calls++;
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    return image();
  });
  const catalog = Object.fromEntries(['board', 'gpu', 'psu', 'server'].map((k) => [k, { art: art(k) }]));
  catalog.server.art.view = 'front';
  const doc = { nodes: ['board', 'board', 'gpu', 'psu', 'server'].map((kind) => ({ kind, view: 'rear' })) };
  assert.equal(H.needs(doc, catalog), true);
  assert.deepEqual(await Promise.all([H.prepare(doc, catalog), H.prepare(doc, catalog)]), [0, 0]);
  assert.equal(calls, 3);
  assert.equal(peak, 2);
  assert.equal(H.needs(doc, catalog), false);
  const svg = H.defs(doc, catalog, 'export-');
  assert.equal((svg.match(/<image /g) || []).length, 3);
  assert.match(svg, /href="data:image\/webp;base64,/);
  assert.doesNotMatch(svg, /blob:|https?:/);
  assert.match(H.defs(doc, catalog, 'editor-', false), /href="blob:/);
  assert.match(H.render(doc.nodes[0], catalog, 'export-', { w: 100, h: 80 }), /viewBox="2 2 96 76"/);
  doc.nodes.at(-1).view = 'front';
  assert.equal(await H.prepare(doc, catalog), 0);
  assert.equal(calls, 4);
});
test('artwork errors retry and invalid paths, bounds, file sizes and signatures fail closed', async () => {
  let calls = 0;
  const H = fixture(async () => {
    if (++calls === 1) throw Error('offline');
    return image();
  });
  const catalog = { psu: { art: art('psu') } },
    doc = { nodes: [{ kind: 'psu' }] };
  assert.equal(await H.prepare(doc, catalog), 1);
  assert.equal(H.needs(doc, catalog), true);
  assert.equal(await H.prepare(doc, catalog), 0);
  for (const change of [
    { src: 'https://example.com/image.webp' },
    { box: [0, 0, 101, 80] },
    { box: [NaN, 0, 50, 50] },
    { width: 5000 }
  ]) {
    const invalid = fixture(async () => {
      throw Error('should not fetch');
    });
    assert.equal(await invalid.prepare(doc, { psu: { art: { ...art('psu'), ...change } } }), 1);
  }
  for (const response of [
    new Response('not an image'),
    new Response('', { headers: { 'Content-Length': '2000001' } }),
    new Response(new Uint8Array(2000001))
  ]) {
    assert.equal(await fixture(async () => response).prepare(doc, catalog), 1);
  }
});
