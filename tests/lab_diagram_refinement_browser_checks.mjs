// Only temporary synthetic classrooms. Starts and stops its own --lab fixture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
const module = process.env.EAGLE_LAB_PLAYWRIGHT_MODULE || 'playwright';
const { chromium, webkit } = await import(isAbsolute(module) ? pathToFileURL(module).href : module);
const fixture = spawn(
  process.env.EAGLE_LAB_PYTHON || 'python',
  ['tests/lesson_plan_browser_fixture.py', '--lab'],
  { cwd: new URL('..', import.meta.url), stdio: ['ignore', 'pipe', 'ignore'] }
);
const base = await new Promise((resolve, reject) => {
  let text = '';
  const timeout = setTimeout(() => reject(Error('Fixture startup timed out')), 30000);
  fixture.on('error', reject);
  fixture.on('exit', (code) => reject(Error('Fixture exited ' + code)));
  fixture.stdout.on('data', (data) => {
    text += data;
    for (const line of text.split(/\r?\n/)) {
      try {
        const row = JSON.parse(line);
        if (row.url) {
          clearTimeout(timeout);
          resolve(row.url);
        }
      } catch {}
    }
  });
});
const touch = process.env.EAGLE_LAB_TEST_ENGINE === 'webkit';
const browser = await (touch ? webkit : chromium).launch(
  touch ? { headless: true } : { headless: true, executablePath: process.env.EAGLE_LAB_BROWSER }
);
const errors = [],
  output = process.env.EAGLE_LAB_SCREENSHOT_DIR;
async function shot(page, name) {
  if (output) {
    mkdirSync(output, { recursive: true });
    await page.screenshot({ path: join(output, name + (touch ? '-webkit' : '') + '.png') });
  }
}
async function account(teacher = false) {
  const context = await browser.newContext({
    viewport: touch ? { width: 1024, height: 1366 } : { width: 1500, height: 1000 },
    hasTouch: true,
    isMobile: touch
  });
  await context.addInitScript(
    (session) => {
      if (window === window.top) sessionStorage.setItem('eagle-auth-session-v1', JSON.stringify(session));
    },
    teacher
      ? { teacherToken: 'agenda-teacher', currentTeacher: { email: 'teacher@example.test', role: 'teacher' } }
      : {
          userToken: 'agenda-student',
          currentUser: { email: 'student@example.test', name: 'Jamie Lee', role: 'student' }
        }
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.locator('#eagleLabViewBtn').click();
  await page.evaluate(() => EagleFeatures.load('labDiagramPreview'));
  await page.waitForFunction(() => window.LabReportEditor && window.LabDiagramModel);
  await page.evaluate(() => LabDiagramModel.ready());
  return { page, context };
}
async function add(page, kind) {
  const button = page.locator(`[data-add="${kind}"]`);
  if (await page.locator('.lab-diagram-editor').evaluate((el) => el.classList.contains('palette-collapsed')))
    await page.locator('[data-toggle-palette]').click();
  const categories = await button.evaluate((el) => {
    const result = [];
    for (let p = el.parentElement; p; p = p.parentElement)
      if (p.matches('details')) result.unshift(p.dataset.symbolCategory);
    return result;
  });
  for (const category of categories) {
    const d = page.locator(`[data-symbol-category="${category}"]`);
    if (!(await d.evaluate((el) => el.open))) await d.locator(':scope > summary').click();
  }
  await button.click();
}
async function position(page, x, y) {
  await page.locator('[name=posX]').fill(String(x));
  await page.locator('[name=posY]').fill(String(y));
  await page.locator('[data-position]').click();
}
async function props(page) {
  const button = page.locator('[data-toggle-inspector]');
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click();
}
async function openDocument(page, kind = 'empty') {
  await page.evaluate(async (kind) => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty();
    if (kind === 'controls') {
      const n = M.make('text', 250, 160);
      n.label = 'Free label';
      d.nodes.push(n, M.make('process', 620, 240));
      M.connect(d, { x: 150, y: 430 }, { x: 630, y: 430 }, { label: 'Wire label' });
    }
    if (kind === 'networking') {
      const keys = Object.keys(M.catalog()).filter((k) => M.catalog()[k].shape === 'network_logic');
      keys.forEach((k, i) => d.nodes.push(M.make(k, 120 + (i % 4) * 240, 120 + Math.floor(i / 4) * 190)));
      const f = M.make('fence', 70, 65);
      f.label = 'Logical network symbols';
      f.fenceWidth = 1040;
      f.fenceHeight = 650;
      d.nodes.push(f);
    }
    if (kind === 'free') {
      d.nodes.push(M.make('process', 600, 100));
      M.connect(d, { x: 100, y: 145 }, { x: 400, y: 145 });
    }
    if (kind === 'psu') d.nodes.push(M.make('psu', 100, 100));
    if (kind === 'world') {
      d.nodes.push(M.make('process', -120000, -75000), M.make('process', -119600, -75000));
      M.connect(d, { node: d.nodes[0].id, port: 'right' }, { node: d.nodes[1].id, port: 'left' });
    }
    if (kind === 'hardware') {
      const board = M.make('motherboard', 100, 100);
      d.nodes.push(board);
      for (const [k, x, y] of [
        ['cpu', 295, 235],
        ['ram', 450, 200],
        ['gpu', 120, 419],
        ['m2', 260, 545],
        ['hdd', 740, 120],
        ['ssd', 950, 120],
        ['psu', 720, 440],
        ['fan', 1010, 430]
      ]) {
        const n = M.make(k, x, y);
        d.nodes.push(n);
        M.move(d, n, x, y);
      }
      const rack = M.make('rack', 1270, 80);
      d.nodes.push(rack);
      for (const [k, u] of [
        ['switch', 15],
        ['core_switch', 13],
        ['router', 11],
        ['patch_panel', 9],
        ['server', 6],
        ['ups', 2],
        ['pdu', 1]
      ]) {
        const n = M.make(k);
        n.parent = rack.id;
        n.slot = 'U' + u;
        d.nodes.push(n);
      }
      const a = d.nodes.find((n) => n.kind === 'switch'),
        b = d.nodes.find((n) => n.kind === 'server');
      const psu = d.nodes.find((n) => n.kind === 'psu');
      M.connect(
        d,
        { node: psu.id, port: 'ATX24' },
        { node: board.id, port: 'ATX24' },
        { color: '#b87835', width: 5 }
      );
      M.connect(
        d,
        { node: a.id, port: 'ETH1' },
        { node: b.id, port: 'ETH1' },
        { start: 'rj45', end: 'rj45', color: '#248da0', width: 3 }
      );
      M.connect(
        d,
        { node: a.id, port: 'ETH2' },
        { node: b.id, port: 'ETH2' },
        { color: '#248da0', width: 3 }
      );
      for (const [i, end] of [
        'arrow',
        'rj45',
        'fiber',
        'usb',
        'sata',
        'power',
        'atx',
        'fan',
        'hdmi',
        'dot',
        'square'
      ].entries())
        M.connect(
          d,
          { x: 700, y: 750 + i * 30 },
          { x: 1050, y: 750 + i * 30 },
          { start: end, end, width: (i % 4) + 1, color: '#326b9c' }
        );
    }
    if (kind === 'blocks') {
      for (const [k, x, y] of [
        ['function', 100, 100],
        ['py_input', 100, 174],
        ['loop', 100, 248],
        ['program', 124, 296],
        ['py_return', 100, 398],
        ['py_compare', 380, 100],
        ['py_logic', 380, 200],
        ['ue_begin_play', 750, 100],
        ['ue_move', 1140, 100],
        ['ue_texture', 750, 420],
        ['ue_land_blend', 1140, 420]
      ])
        d.nodes.push(M.make(k, x, y));
      M.connect(d, { node: d.nodes[7].id, port: 'out0' }, { node: d.nodes[8].id, port: 'in0' });
    }
    window.refinementSaved = [];
    await LabDiagram.open({
      document: M.normalize(d),
      title:
        kind === 'hardware'
          ? 'Hardware & cable reference'
          : kind === 'blocks'
            ? 'Python & Unreal Engine 5'
            : 'Interaction checks',
      save: async (doc) => refinementSaved.push(doc)
    });
  }, kind);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function png(page, name) {
  assert.equal(
    await page.evaluate(
      () =>
        new DOMParser()
          .parseFromString(LabDiagramModel.svg(LabDiagram.active().getDocument()), 'image/svg+xml')
          .querySelector('parsererror')?.textContent || ''
    ),
    '',
    name
  );
  const before = await page.evaluate(() => LabDiagram.active().getDocument());
  const size = await page.evaluate(() => {
    const b = LabDiagramModel.bounds(LabDiagram.active().getDocument()),
      s = Math.min(2, 8192 / b.w, 8192 / b.h, Math.sqrt(24000000 / (b.w * b.h)));
    return { width: Math.ceil(b.w * s), height: Math.ceil(b.h * s), b, s };
  });
  const pending = page.waitForEvent('download');
  await page.locator('[data-export-png]').click();
  const download = await pending.catch(async (error) => {
      throw Error(
        name + ': ' + (await page.locator('[data-diagram-status]').textContent()) + '\n' + error.message
      );
    }),
    path = join(output || tmpdir(), name + (touch ? '-webkit' : '') + '.png');
  await download.saveAs(path);
  const result = await page.evaluate(
    async ({ base64, size }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + base64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height).data;
      let opaque = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) opaque++;
      const art = LabDiagram.active()
        .getDocument()
        .nodes.filter((n) => LabDiagramModel.catalog()[n.kind].group === 'Computer hardware')
        .map((n) => {
          const s = LabDiagramModel.size(n),
            colors = new Set();
          let opaque = 0,
            count = 0;
          for (
            let y = Math.ceil((n.y + s.h * 0.15 - size.b.y) * size.s);
            y < (n.y + s.h * 0.85 - size.b.y) * size.s;
            y += 2
          )
            for (
              let x = Math.ceil((n.x + s.w * 0.15 - size.b.x) * size.s);
              x < (n.x + s.w * 0.85 - size.b.x) * size.s;
              x += 2
            ) {
              const p = (y * c.width + x) * 4;
              count++;
              if (d[p + 3] > 200) {
                opaque++;
                colors.add(`${d[p]},${d[p + 1]},${d[p + 2]}`);
              }
            }
          return { kind: n.kind, coverage: opaque / count, colors: colors.size };
        });
      return {
        width: c.width,
        height: c.height,
        corners: [d[3], d[(c.width - 1) * 4 + 3], d[(c.height - 1) * c.width * 4 + 3], d.at(-1)],
        opaque,
        art
      };
    },
    { base64: readFileSync(path).toString('base64'), size }
  );
  assert.deepEqual(
    { width: result.width, height: result.height },
    { width: size.width, height: size.height }
  );
  assert.deepEqual(result.corners, [0, 0, 0, 0]);
  assert.ok(result.opaque > 1000);
  for (const art of result.art) {
    assert.ok(art.coverage > 0.8, JSON.stringify(art));
    assert.ok(art.colors > 4, JSON.stringify(art));
  }
  assert.deepEqual(await page.evaluate(() => LabDiagram.active().getDocument()), before);
}
try {
  if (output) mkdirSync(output, { recursive: true });
  const { page, context } = await account(true);
  const health = await context.request.get(base + '/health');
  assert.equal(health.status(), 200);
  assert.equal((await health.json()).ok, true);
  const runOutput = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const socket = io({ forceNew: true }),
          timeout = setTimeout(() => {
            socket.disconnect();
            reject(Error('Runner timed out'));
          }, 15000);
        let output = '';
        socket.on('output', (event) => {
          output += event.data || '';
        });
        socket.on('finished', () => {
          clearTimeout(timeout);
          socket.disconnect();
          resolve(output);
        });
        socket.on('connect', () =>
          socket.emit('run_code', {
            code: 'print("diagram runner fixture")',
            language: 'python',
            user_token: 'agenda-student',
            file_path: ''
          })
        );
      })
  );
  assert.ok(runOutput.includes('diagram runner fixture'));
  await openDocument(page);
  assert.equal(await page.locator('[data-symbol-category][open]').count(), 0);
  assert.equal(await page.locator('.diagram-palette-hint').count(), 0);
  const programming = page.locator('[data-symbol-category="Programming"]');
  await programming.locator(':scope > summary').click();
  await page.waitForFunction(() =>
    [...document.querySelectorAll('[data-symbol-category="Programming"] details')].every((el) => el.open)
  );
  assert.ok((await programming.locator('[data-add]:visible').count()) < 60);
  await programming.locator('[data-program-level=advanced]').click();
  assert.ok((await programming.locator('[data-add]:visible').count()) > 100);
  await page.locator('[data-diagram-done]').click();
  await openDocument(page);
  const viewBox = () =>
    page
      .locator('.diagram-canvas > svg')
      .getAttribute('viewBox')
      .then((s) => s.split(' ').map(Number));
  let navBox = await page.locator('.diagram-canvas').boundingBox();
  await page.mouse.move(navBox.x + navBox.width * 0.62, navBox.y + navBox.height * 0.5);
  const beforeZoom = await viewBox();
  if (touch) {
    // Playwright mobile WebKit has no native wheel API; exercise its wheel handler.
    await page.locator('.diagram-canvas').dispatchEvent('wheel', {
      deltaY: -240,
      clientX: navBox.x + navBox.width * 0.62,
      clientY: navBox.y + navBox.height * 0.5
    });
  } else await page.mouse.wheel(0, -240);
  await page.waitForFunction(
    (w) => Number(document.querySelector('.diagram-canvas > svg').getAttribute('viewBox').split(' ')[2]) < w,
    beforeZoom[2]
  );
  const afterZoom = await viewBox();
  assert.ok(Math.abs(beforeZoom[0] + beforeZoom[2] * 0.62 - afterZoom[0] - afterZoom[2] * 0.62) < 1);
  const beforePan = await viewBox();
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(navBox.x + navBox.width * 0.7, navBox.y + navBox.height * 0.6, { steps: 8 });
  await page.mouse.up({ button: 'middle' });
  const afterPan = await viewBox();
  assert.notEqual(afterPan[0], beforePan[0]);
  assert.equal(afterPan[2], beforePan[2]);
  assert.equal(
    await page.locator('[data-symbol-category="Computer hardware"] > summary small').textContent(),
    '9'
  );
  assert.equal(
    await page.locator('[data-symbol-category="Rack equipment"] > summary small').textContent(),
    '9'
  );
  await page.locator('[data-symbol-search]').fill('CPU');
  await page.locator('[data-add=cpu]').waitFor({ state: 'visible' });
  let canvas = await page.locator('.diagram-canvas').boundingBox(),
    item = await page.locator('[data-add=cpu]').boundingBox();
  await page.mouse.move(item.x + item.width / 2, item.y + item.height / 2);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.65, canvas.y + canvas.height * 0.5, { steps: 15 });
  assert.equal(await page.locator('.diagram-symbol-ghost').count(), 1);
  await page.mouse.up();
  assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).nodes.length, 1);
  assert.equal(await page.locator('.diagram-symbol-ghost').count(), 0);
  if (!touch) {
    await page.locator('[data-symbol-search]').fill('SSD');
    const handle = page.locator('[data-drag-symbol=ssd]');
    await handle.scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const h = await handle.boundingBox(),
      cdp = await context.newCDPSession(page),
      start = { x: h.x + h.width / 2, y: h.y + h.height / 2 };
    canvas = await page.locator('.diagram-canvas').boundingBox();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let i = 1; i <= 12; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x: start.x + ((canvas.x + canvas.width * 0.7 - start.x) * i) / 12,
            y: start.y + ((canvas.y + canvas.height * 0.6 - start.y) * i) / 12
          }
        ]
      });
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).nodes.length, 2);
  } else {
    await page.locator('[data-symbol-search]').fill('SSD');
    await page.locator('[data-add=ssd]').tap();
    assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).nodes.length, 2);
  }
  // Ports automatically enter wiring, including a live preview; cancel restores selection.
  await page.locator('[data-fit]').click();
  const port = page.locator('[data-port=SATA]').first();
  if (touch) await port.tap();
  else await port.click();
  assert.equal(await page.locator('[data-tool=wire]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-wire-preview]').count(), 1);
  await page.locator('[data-cancel-wire]').click();
  assert.equal(await page.locator('[data-tool=select]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-symbol-search]').fill('Landscape');
  assert.equal(await page.locator('[data-add^=ue_land_]:visible').count(), 4);
  await page.locator('[data-symbol-search]').fill('unlikely-no-match');
  assert.equal(await page.locator('.diagram-empty-search').count(), 1);
  await page.locator('[data-symbol-search]').fill('');
  assert.equal(await page.locator('[data-symbol-category][open]').count(), 0);
  await png(page, 'interaction-transparent');
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'free');
  await page.evaluate(() => {
    const svg = document.querySelector('.diagram-canvas > svg'),
      p = svg.createSVGPoint();
    p.x = 175;
    p.y = 145;
    const screen = p.matrixTransform(svg.getScreenCTM());
    window.refinementWirePoint = { x: screen.x, y: screen.y };
  });
  const wirePoint = await page.evaluate(() => refinementWirePoint);
  await page.mouse.click(wirePoint.x, wirePoint.y);
  await page.locator('[data-wire-end=to]').click();
  assert.equal(await page.locator('[data-tool=wire]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-port=left]').click();
  assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).wires[0].to.port, 'left');
  assert.equal(await page.locator('[data-tool=select]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'controls');
  const controlsBefore = await page.evaluate(() => LabDiagram.active().getDocument());
  const freeText = controlsBefore.nodes[0].id,
    processId = controlsBefore.nodes[1].id;
  let labelBox = await page.locator(`[data-node="${freeText}"] [data-label-owner]`).boundingBox();
  await page.mouse.move(labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(labelBox.x + labelBox.width / 2 + 45, labelBox.y + labelBox.height / 2 + 35, {
    steps: 8
  });
  await page.mouse.up();
  assert.ok(
    (await page.evaluate(() => LabDiagram.active().getDocument())).nodes[0].x > controlsBefore.nodes[0].x
  );
  await props(page);
  await page.locator('[data-property=fontSize]').fill('48');
  await page.locator('[data-property=fontSize]').dispatchEvent('change');
  await page.locator('[data-fit]').click();
  let resize = await page.locator('[data-text-resize]').boundingBox();
  await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
  await page.mouse.down();
  await page.mouse.move(resize.x + resize.width / 2 + 50, resize.y + resize.height / 2 + 25, { steps: 8 });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => LabDiagram.active().getDocument())).nodes[0].fontSize > 48);
  await page.locator('[data-property=labelRotation]').fill('30');
  await page.locator('[data-property=labelRotation]').dispatchEvent('change');
  assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).nodes[0].labelRotation, 30);
  await page.locator('[data-fit]').click();
  const rotation = await page.locator('[data-text-rotate]').boundingBox();
  await page.mouse.move(rotation.x + rotation.width / 2, rotation.y + rotation.height / 2);
  await page.mouse.down();
  await page.mouse.move(rotation.x + rotation.width / 2 + 45, rotation.y + rotation.height / 2 + 35, {
    steps: 8
  });
  await page.mouse.up();
  assert.notEqual((await page.evaluate(() => LabDiagram.active().getDocument())).nodes[0].labelRotation, 30);
  labelBox = await page.locator(`[data-node="${processId}"] [data-label-owner]`).boundingBox();
  await page.mouse.move(labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(labelBox.x + labelBox.width / 2 + 40, labelBox.y + labelBox.height / 2 + 25, {
    steps: 8
  });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const movedLabel = (await page.evaluate(() => LabDiagram.active().getDocument())).nodes[1];
  assert.equal(movedLabel.x, controlsBefore.nodes[1].x);
  assert.ok(movedLabel.labelOffsetX > 0);
  labelBox = await page.locator('[data-wire-label]').boundingBox();
  await page.mouse.move(labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(labelBox.x + labelBox.width / 2 + 30, labelBox.y + labelBox.height / 2 - 20, {
    steps: 8
  });
  await page.mouse.up();
  assert.ok((await page.evaluate(() => LabDiagram.active().getDocument())).wires[0].labelOffsetX > 0);
  await page.locator('[data-property=fontSize]').fill('22');
  await page.locator('[data-property=fontSize]').dispatchEvent('change');
  await page.locator('[data-property=labelRotation]').fill('-15');
  await page.locator('[data-property=labelRotation]').dispatchEvent('change');
  assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).wires[0].fontSize, 22);
  await page.locator('[data-tool=fence]').click();
  canvas = await page.locator('.diagram-canvas').boundingBox();
  await page.mouse.move(canvas.x + 40, canvas.y + 60);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 340, canvas.y + 260, { steps: 10 });
  await page.mouse.up();
  let fenced = await page.evaluate(() => LabDiagram.active().getDocument()),
    fence = fenced.nodes.find((n) => n.kind === 'fence');
  assert.ok(fence && fence.fenceWidth >= 120);
  assert.equal(await page.locator('.diagram-canvas [data-node]').first().getAttribute('data-node'), fence.id);
  resize = await page.locator('[data-fence-resize]').boundingBox();
  await page.mouse.move(resize.x + resize.width / 2, resize.y + resize.height / 2);
  await page.mouse.down();
  await page.mouse.move(resize.x + resize.width / 2 + 35, resize.y + resize.height / 2 + 35, { steps: 8 });
  await page.mouse.up();
  assert.ok(
    (await page.evaluate(() => LabDiagram.active().getDocument())).nodes.find((n) => n.kind === 'fence')
      .fenceWidth > fence.fenceWidth
  );
  await page.locator('[data-fit]').click();
  await shot(page, 'labels-and-fence');
  await png(page, 'labels-fence-transparent');
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'psu');
  assert.equal(await page.locator('[data-port=ATX24] [data-contact]').count(), 24);
  assert.equal(await page.locator('[data-port=ATX24] [data-contact-row="0"]').count(), 12);
  assert.equal(await page.locator('[data-port=ATX24] [data-contact-row="1"]').count(), 12);
  await shot(page, 'psu-24-pin-panel');
  await png(page, 'psu-24-pin-transparent');
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'hardware');
  assert.equal(await page.locator('.diagram-canvas image').count(), 0);
  assert.equal(await page.locator('[data-component-art]').count(), 9);
  assert.equal(
    await page
      .locator('.diagram-canvas text')
      .evaluateAll((els) =>
        els.every((el) => el.getAttribute('fill') === '#111111' && el.getAttribute('stroke') === '#ffffff')
      ),
    true
  );
  const hardwareState = await page.evaluate(() => LabDiagram.active().getDocument()),
    serverId = hardwareState.nodes.find((n) => n.kind === 'server').id;
  // Select the equipment through its keyboard control, independent of its dense rear I/O.
  await page.locator(`[data-node="${serverId}"]`).focus();
  await page.keyboard.press('Enter');
  await props(page);
  const viewChoice = page.locator('.diagram-inspector .diagram-view-choice');
  await viewChoice.locator('[data-equipment-view=front]').click();
  assert.equal(await page.locator(`[data-node="${serverId}"] [data-port]`).count(), 0);
  await shot(page, 'server-front-selected');
  await viewChoice.locator('[data-equipment-view=rear]').click();
  assert.equal(await page.locator(`[data-node="${serverId}"] [data-port=POWER2]`).count(), 1);
  assert.deepEqual((await page.evaluate(() => LabDiagram.active().getDocument())).wires, hardwareState.wires);
  const bundle = page.locator('[data-bundle]').first();
  assert.equal((await bundle.getAttribute('data-bundle')).split(',').length, 2);
  await bundle.click();
  await page.locator('[data-property=label]').fill('Cable A');
  await page.locator('[data-property=label]').dispatchEvent('change');
  await bundle.click();
  await page.locator('[data-property=label]').fill('Cable B');
  await page.locator('[data-property=label]').dispatchEvent('change');
  assert.equal(
    await page.evaluate(
      () =>
        LabDiagram.active()
          .getDocument()
          .wires.filter((w) => ['Cable A', 'Cable B'].includes(w.label)).length
    ),
    2
  );
  await shot(page, 'server-back-selected');
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-toggle-inspector]').click();
  await page.locator('[data-fit]').click();
  await shot(page, 'hardware-reference');
  await png(page, 'hardware-transparent');
  const hardwareBeforePan = await page.evaluate(() => LabDiagram.active().getDocument());
  const boardBox = await page.locator('[data-component-art=motherboard]').boundingBox();
  await page.locator('[data-tool=wire]').click();
  await page.mouse.move(boardBox.x + boardBox.width * 0.5, boardBox.y + boardBox.height * 0.5);
  const hardwareView = await viewBox();
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(boardBox.x + boardBox.width * 0.5 + 65, boardBox.y + boardBox.height * 0.5 + 35, {
    steps: 8
  });
  await page.mouse.up({ button: 'middle' });
  assert.notEqual((await viewBox())[0], hardwareView[0]);
  assert.deepEqual(await page.evaluate(() => LabDiagram.active().getDocument()), hardwareBeforePan);
  assert.equal(await page.locator('[data-wire-preview]').count(), 0);
  // Grid fills even when panned far beyond the former fixed rectangle.
  await page.locator('[data-tool=pan]').click();
  const gridStart = await page.locator('[data-diagram-grid]').getAttribute('x');
  canvas = await page.locator('.diagram-canvas').boundingBox();
  await page.mouse.move(canvas.x + canvas.width * 0.6, canvas.y + canvas.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * 0.3, canvas.y + canvas.height * 0.3, { steps: 8 });
  await page.mouse.up();
  assert.notEqual(await page.locator('[data-diagram-grid]').getAttribute('x'), gridStart);
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'world');
  const world = await page.evaluate(() => LabDiagram.active().getDocument());
  await page.locator(`[data-node="${world.nodes[0].id}"]`).click();
  await props(page);
  await position(page, -850000, 900000);
  assert.equal((await page.evaluate(() => LabDiagram.active().getDocument())).nodes[0].x, -850000);
  await position(page, -120100, -75100);
  await page.locator('[data-fit]').click();
  assert.ok((await viewBox())[0] < -120000);
  await png(page, 'negative-world-transparent');
  await page.locator('[data-diagram-done]').click();
  assert.ok(await page.evaluate(() => refinementSaved.at(-1).nodes[0].x < 0));
  const worldSaved = await context.request.post(base + '/api/lab-diagrams', {
    headers: { 'X-Teacher-Token': 'agenda-teacher' },
    data: {
      name: 'Signed world fixture',
      revision: 0,
      document: await page.evaluate(() => refinementSaved.at(-1))
    }
  });
  assert.equal(worldSaved.status(), 200, await worldSaved.text());
  const savedWorld = (await worldSaved.json()).data;
  const worldReload = await context.request.get(base + '/api/lab-diagrams/' + savedWorld.id, {
    headers: { 'X-Teacher-Token': 'agenda-teacher' }
  });
  assert.equal((await worldReload.json()).data.document.nodes[0].x, -120100);
  await openDocument(page, 'networking');
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-toggle-inspector]').click();
  await page.locator('[data-fit]').click();
  await shot(page, 'networking-reference');
  await png(page, 'networking-transparent');
  await page.locator('[data-diagram-done]').click();
  await openDocument(page, 'blocks');
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-toggle-inspector]').click();
  await page.locator('[data-fit]').click();
  await png(page, 'blocks-transparent');
  await shot(page, 'blocks-reference');
  await page.evaluate(() => document.body.classList.add('light-mode'));
  await shot(page, 'blocks-light');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.locator('[data-fit]').click();
  await shot(page, 'blocks-tablet-light');
  assert.equal(
    await page.locator('.lab-diagram-editor').evaluate((el) => el.scrollWidth > el.clientWidth),
    false
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-fit]').click();
  await shot(page, 'blocks-phone-light');
  assert.equal(
    await page.locator('.lab-diagram-editor').evaluate((el) => el.scrollWidth > el.clientWidth),
    false
  );
  await page.evaluate(() => document.body.classList.remove('light-mode'));
  await shot(page, 'blocks-phone-dark');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.locator('[data-fit]').click();
  await shot(page, 'blocks-tablet-dark');
  await page.locator('[data-diagram-done]').click();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(
    'PASS: collapsed nested palette/search/counts, mouse palette drag, ' +
      (touch ? 'WebKit tap controls' : 'native touch grip drag') +
      ', automatic wiring/reconnection, text movement/size/rotation, fences, hardware front/back views, networking symbols, infinite grid, transparent PNGs and responsive light/dark layouts'
  );
} finally {
  await browser.close();
  fixture.kill();
}
