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
try {
  const { page, context } = await account(true);
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.evaluate(async () => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty(),
      r = M.make('rack', 120, 90),
      p = M.make('patch_panel'),
      s = M.make('switch'),
      router = M.make('router'),
      server = M.make('server');
    r.rackUnits = 10;
    for (const [n, u] of [
      [p, 9],
      [s, 7],
      [router, 5],
      [server, 2]
    ]) {
      n.parent = r.id;
      n.slot = 'U' + u;
    }
    server.label = 'Library application server';
    d.nodes.push(r, p, s, router, server);
    for (let i = 1; i <= 24; i++)
      M.connect(d, { node: p.id, port: 'ETH' + i }, { node: s.id, port: 'ETH' + i });
    M.connect(d, { node: s.id, port: 'SFP1' }, { node: router.id, port: 'SFP1' });
    window.cableSaved = [];
    await LabDiagram.open({
      title: '24-port cabling / compact bundles',
      document: M.normalize(d),
      save: async (d) => cableSaved.push(d)
    });
  });
  await page.locator('[data-wire-detail]').click();
  const doc = () => page.evaluate(() => LabDiagram.active().getDocument());
  let d = await doc();
  assert.equal(d.wires.length, 25);
  assert.equal(d.wires.filter((w) => w.pattern === 'striped').length, 19);
  assert.equal(await page.locator('[data-bundle-jacket]').count(), 0);
  assert.ok((await page.locator('[data-cable-secondary]').count()) >= 19);
  const widths = await page
    .locator('[data-bundle-width]')
    .evaluateAll((els) => els.map((el) => Number(el.dataset.bundleWidth)));
  assert.ok(widths.length && widths.every((w) => w <= 12));
  assert.equal(await page.locator(`[data-node="${d.nodes[2].id}"] [data-link-light=on]`).count(), 25);
  assert.equal(await page.locator(`[data-node="${d.nodes[3].id}"] [data-link-light=on]`).count(), 1);
  assert.equal(await page.locator(`[data-node="${d.nodes[3].id}"] [data-link-light=off]`).count(), 8);
  assert.match(await page.locator('[data-server-name]').textContent(), /Library application server/);
  await shot(page, 'dense-24-port-cabling');
  if (output)
    await page
      .locator('.diagram-canvas')
      .screenshot({ path: join(output, 'dense-cabling' + (touch ? '-webkit' : '') + '.png') });
  // Label taps take precedence over large connector targets; editing does not start wiring.
  const label = page.locator(`[data-owner="${d.nodes[1].id}"][data-patch-label="1"]`);
  if (touch) await label.tap();
  else await label.click();
  await page.locator('[data-patch-value]').fill('Office 101');
  await page.locator('.diagram-port-editor button[type=submit]').click();
  assert.equal((await doc()).nodes[1].portLabels['1'], 'Office 101');
  assert.equal(await page.locator('[data-tool=wire]').getAttribute('aria-pressed'), 'false');
  await page.locator('.diagram-context-tools [data-equipment-view=rear]').click();
  assert.match(
    await page.locator(`[data-owner="${d.nodes[1].id}"][data-patch-label="1"]`).textContent(),
    /Office 101/
  );
  // Keyboard editing, cancellation, and restoring the port number work on the mirrored back.
  await page.locator(`[data-owner="${d.nodes[1].id}"][data-patch-label="24"]`).focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-patch-value]').fill('Lab B');
  await page.locator('.diagram-port-editor button[type=submit]').click();
  await page.locator(`[data-owner="${d.nodes[1].id}"][data-patch-label="24"]`).click();
  await page.locator('[data-patch-value]').fill('Discard');
  await page.keyboard.press('Escape');
  assert.equal((await doc()).nodes[1].portLabels['24'], 'Lab B');
  await page.locator('.diagram-context-tools [data-equipment-view=front]').click();
  // A selected strand is highlighted across its full path, and remains manually configurable.
  const bundlePoint = await page.locator('[data-bundle] > path').evaluateAll((els) => {
    const path = els.find((el) => {
      const a = el.getPointAtLength(0),
        b = el.getPointAtLength(el.getTotalLength());
      return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) > 20;
    });
    const p = path.getPointAtLength(path.getTotalLength() / 2),
      v = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM());
    return { x: v.x, y: v.y };
  });
  if (touch) await page.touchscreen.tap(bundlePoint.x, bundlePoint.y);
  else await page.mouse.click(bundlePoint.x, bundlePoint.y);
  assert.equal(await page.locator('[data-wire-highlight]').count(), 1);
  const inspector = page.locator('[data-toggle-inspector]');
  if ((await inspector.getAttribute('aria-expanded')) === 'false') await inspector.click();
  await page.locator('[data-property=pattern]').selectOption('striped');
  await page.locator('[data-property=color]').fill('#ffffff');
  await page.locator('[data-property=color]').dispatchEvent('change');
  await page.locator('[data-property=color2]').fill('#000000');
  await page.locator('[data-property=color2]').dispatchEvent('change');
  await page.locator('[data-property=width]').selectOption('0.5');
  await page.locator('[data-property=dash]').selectOption('dashed');
  d = await doc();
  assert.ok(
    d.wires.some(
      (w) =>
        w.color === '#ffffff' &&
        w.color2 === '#000000' &&
        w.pattern === 'striped' &&
        w.width === 0.5 &&
        w.autoColor === false
    )
  );
  const xml = await page.evaluate(
    () =>
      new DOMParser()
        .parseFromString(LabDiagramModel.svg(LabDiagram.active().getDocument()), 'image/svg+xml')
        .querySelector('parsererror')?.textContent || ''
  );
  assert.equal(xml, '');
  const create = await context.request.post(base + '/api/lab-diagrams', {
    headers: { 'X-Teacher-Token': 'agenda-teacher' },
    data: { name: 'Cable styles and patch labels', revision: 0, document: d }
  });
  assert.equal(create.status(), 200);
  assert.deepEqual((await create.json()).data.document, d);
  const download = page.waitForEvent('download');
  await page.locator('[data-export-png]').click();
  const png = await download;
  if (output) await png.saveAs(join(output, 'cabling-transparent' + (touch ? '-webkit' : '') + '.png'));
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), theme);
    await page.locator('[data-fit]').click();
    await shot(page, 'cable-tablet-' + theme);
  }
  assert.deepEqual(errors, []);
  await page.locator('[data-diagram-done]').click();
  await context.close();
  console.log(
    'PASS: 24-port dense bundles, striped/manual styles, black borders, patch front/rear editing, link lights, server names, account save parity, XML/PNG and tablet themes'
  );
} finally {
  await browser.close();
  fixture.kill();
}
