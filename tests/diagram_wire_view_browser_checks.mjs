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
async function scene(page, adjacent = true) {
  await page.evaluate(async (adjacent) => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty(),
      r = M.make('rack', 120, 90),
      p = M.make('patch_panel'),
      s = M.make('switch');
    r.rackUnits = 10;
    p.parent = r.id;
    p.slot = 'U9';
    s.parent = r.id;
    s.slot = adjacent ? 'U8' : 'U5';
    d.nodes.push(r, p, s);
    for (let i = 1; i <= 24; i++)
      M.connect(d, { node: p.id, port: 'ETH' + i }, { node: s.id, port: 'ETH' + i });
    window.viewSaved = [];
    await LabDiagram.open({
      title: adjacent ? 'Adjacent ports / short patch cords' : 'Longer runs / clean cable overview',
      document: M.normalize(d),
      save: async (d) => viewSaved.push(d)
    });
  }, adjacent);
}
async function point(page, e) {
  return page.evaluate((e) => {
    const svg = document.querySelector('.diagram-canvas > svg'),
      p = LabDiagramModel.point(LabDiagram.active().getDocument(), e),
      v = new DOMPoint(p.x, p.y).matrixTransform(svg.getScreenCTM());
    return { x: v.x, y: v.y };
  }, e);
}
try {
  const { page, context } = await account(true);
  await scene(page);
  let d = await page.evaluate(() => LabDiagram.active().getDocument());
  const before = JSON.stringify(d),
    p = await point(page, { node: d.nodes[2].id, port: 'ETH12' });
  assert.equal(await page.locator('[data-wire-detail]').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('[data-patch-cord]').count(), 24);
  assert.equal(await page.locator('[data-cable-trunk]').count(), 0);
  await shot(page, 'short-patch-cords');
  if (output)
    await page
      .locator('.diagram-canvas')
      .screenshot({ path: join(output, 'short-cords' + (touch ? '-webkit' : '') + '.png') });
  // Native hover and touch pinning trace the same physical port without remounting the SVG.
  await page.evaluate(() => (window.traceSvg = document.querySelector('.diagram-canvas > svg')));
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.move(p.x, p.y);
  await page.waitForFunction(() => document.querySelector('[data-connection-trace]'));
  assert.equal(
    await page.evaluate(() => traceSvg === document.querySelector('.diagram-canvas > svg')),
    !touch
  );
  assert.match(await page.locator('[data-trace-label]').textContent(), /Port 12.*ETH12/);
  assert.equal(await page.locator('[data-trace-end]').count(), 2);
  assert.ok(
    await page
      .locator('[data-wire-body]:not([data-traced])')
      .first()
      .evaluate((el) => Number(getComputedStyle(el).opacity) < 0.2)
  );
  await shot(page, 'trace-adjacent-port');
  if (!touch) {
    const box = await page.locator('.diagram-canvas').boundingBox();
    await page.mouse.move(box.x + 30, box.y + box.height - 30);
    await page.waitForFunction(() => !document.querySelector('[data-connection-trace]'));
    await page.mouse.click(p.x, p.y);
  }
  await page.waitForSelector('[aria-label="Clear connection trace"]');
  await page.locator('[aria-label="Clear connection trace"]').click();
  assert.equal(await page.locator('[data-connection-trace]').count(), 0);
  const camera = await page.locator('.diagram-canvas > svg').getAttribute('viewBox');
  await page.locator('[data-wire-detail]').click();
  assert.equal(await page.locator('.diagram-canvas > svg').getAttribute('viewBox'), camera);
  assert.equal(await page.locator('[data-wire-detail]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-patch-cord]').count(), 24);
  await page.locator('[data-wire-detail]').click();
  assert.equal(JSON.stringify(await page.evaluate(() => LabDiagram.active().getDocument())), before);
  assert.equal(await page.evaluate(() => viewSaved.length), 0);
  // Explicit bend editing begins from the visible short cord and can return to automatic routing.
  const tapPoint = await point(page, { node: d.nodes[2].id, port: 'ETH12' });
  if (touch) await page.touchscreen.tap(tapPoint.x, tapPoint.y);
  else await page.mouse.click(tapPoint.x, tapPoint.y);
  const inspector = page.locator('[data-toggle-inspector]');
  if ((await inspector.getAttribute('aria-expanded')) === 'false') await inspector.click();
  await page.locator('[data-explicit-bends]').click();
  let edited = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.ok(edited.wires[11].bends.length > 0);
  assert.ok(edited.wires[11].bends.every((p) => p.x % 20 === 0 && p.y % 20 === 0));
  assert.deepEqual(edited.wires[11].from, d.wires[11].from);
  assert.deepEqual(edited.wires[11].to, d.wires[11].to);
  await page.locator('[data-clear-bends]').click();
  assert.equal(JSON.stringify(await page.evaluate(() => LabDiagram.active().getDocument())), before);
  await page.locator('[data-diagram-done]').click();
  await scene(page, false);
  d = await page.evaluate(() => LabDiagram.active().getDocument());
  const longBefore = JSON.stringify(d);
  assert.ok((await page.locator('[data-cable-trunk]').count()) > 0);
  assert.equal(await page.locator('[data-bundle-lane]').count(), 0);
  assert.match(await page.locator('.diagram-canvas > svg').textContent(), /12 cables/);
  await shot(page, 'clean-long-runs');
  if (output)
    await page
      .locator('.diagram-canvas')
      .screenshot({ path: join(output, 'clean-long-runs' + (touch ? '-webkit' : '') + '.png') });
  await page.locator('[data-bundle]').first().focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-connection-trace]').count(), 1);
  assert.match(await page.locator('[data-trace-label]').textContent(), /Port.*ETH/);
  await page.keyboard.press('Escape');
  await page.locator('[data-wire-detail]').click();
  assert.equal(await page.locator('[data-cable-trunk]').count(), 0);
  assert.equal(await page.locator('[data-bundle-lane]').count(), 24);
  await shot(page, 'detailed-long-runs');
  assert.equal(JSON.stringify(await page.evaluate(() => LabDiagram.active().getDocument())), longBefore);
  await page.locator('[data-wire-detail]').click();
  // Export matches the current display mode and remains a transparent, bounded PNG.
  const download = page.waitForEvent('download');
  await page.locator('[data-export-svg]').click();
  const svg = await download;
  if (output) {
    const path = join(output, 'clean-overview' + (touch ? '-webkit' : '') + '.svg');
    await svg.saveAs(path);
    assert.match(readFileSync(path, 'utf8'), /data-cable-trunk/);
  }
  const pngWait = page.waitForEvent('download');
  await page.locator('[data-export-png]').click();
  const png = await pngWait;
  if (output) await png.saveAs(join(output, 'clean-overview' + (touch ? '-webkit' : '') + '.png'));
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), theme);
    await page.locator('[data-fit]').click();
    await shot(page, 'overview-tablet-' + theme);
  }
  assert.deepEqual(errors, []);
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      r = M.make('rack', 100, 100),
      a = M.make('patch_panel'),
      b = M.make('switch'),
      d = M.empty();
    r.rackUnits = 4;
    a.parent = r.id;
    a.slot = 'U4';
    b.parent = r.id;
    b.slot = 'U3';
    d.nodes.push(r, a, b);
    M.connect(d, { node: a.id, port: 'ETH1' }, { node: b.id, port: 'ETH1' });
    window.readonlyViewDoc = M.normalize(d);
    await LabDiagram.open({ title: 'Read-only cable inspection', document: readonlyViewDoc, readOnly: true });
  });
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-fit]').click();
  const readDoc = await page.evaluate(() => LabDiagram.active().getDocument()),
    readPoint = await point(page, { node: readDoc.nodes[2].id, port: 'ETH1' });
  if (touch) await page.touchscreen.tap(readPoint.x, readPoint.y);
  else await page.mouse.click(readPoint.x, readPoint.y);
  assert.equal(await page.locator('[data-connection-trace]').count(), 1);
  await page.locator('[data-wire-detail]').click();
  assert.deepEqual(await page.evaluate(() => LabDiagram.active().getDocument()), readDoc);
  await page.locator('[data-diagram-done]').click();
  await context.close();
  console.log(
    'PASS: short adjacent cords, crossing gaps, clean/detailed long routes, native hover/touch traces, endpoint labels, unchanged source, export modes and tablet themes'
  );
} finally {
  await browser.close();
  fixture.kill();
}
