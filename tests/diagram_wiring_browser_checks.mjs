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
async function openScene(page, scene) {
  await page.evaluate(async (scene) => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty();
    if (scene === 'rack') {
      const rack = M.make('rack', 140, 80);
      rack.rackUnits = 10;
      d.nodes.push(rack);
      for (const [kind, u] of [
        ['patch_panel', 9],
        ['switch', 7],
        ['router', 5],
        ['core_switch', 3]
      ]) {
        const n = M.make(kind);
        n.parent = rack.id;
        n.slot = 'U' + u;
        d.nodes.push(n);
      }
      M.normalize(d);
      for (let i = 1; i <= 6; i++)
        M.connect(d, { node: d.nodes[1].id, port: 'ETH' + i }, { node: d.nodes[2].id, port: 'ETH' + i });
    } else if (scene === 'wire') M.connect(d, { x: 100, y: 200 }, { x: 700, y: 200 });
    else {
      const n = M.make('py_if', 100, 100);
      n.program.values.condition = 'True';
      d.nodes.push(n);
      const p = M.make('program');
      p.program.values.arg0 = '"Hello"';
      Object.assign(p.program, { parent: n.id, slot: 'body', order: 0 });
      d.nodes.push(p);
    }
    window.rackSaved = [];
    await LabDiagram.open({
      title: 'Rack and block checks',
      document: M.normalize(d),
      save: async (doc) => rackSaved.push(doc)
    });
  }, scene);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}
async function screen(page, p) {
  return page.locator('.diagram-canvas > svg').evaluate((svg, p) => {
    const v = svg.viewBox.baseVal,
      b = svg.getBoundingClientRect();
    return { x: b.x + ((p.x - v.x) * b.width) / v.width, y: b.y + ((p.y - v.y) * b.height) / v.height };
  }, p);
}
async function portPoint(page, index, id) {
  return page.evaluate(
    ({ index, id }) => {
      const d = LabDiagram.active().getDocument();
      return LabDiagramModel.point(d, { node: d.nodes[index].id, port: id });
    },
    { index, id }
  );
}
async function clickAt(page, p) {
  const s = await screen(page, p);
  if (touch) await page.touchscreen.tap(s.x, s.y);
  else await page.mouse.click(s.x, s.y);
}
try {
  const { page, context } = await account(true);
  await openScene(page, 'rack');
  await page.locator('[data-wire-detail]').click();
  const before = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(new Set(before.wires.map((w) => w.color)).size, 6);
  assert.ok((await page.locator('[data-bundle-lane]').count()) >= 6);
  await shot(page, 'rack-front-bundles');
  // Adjacent ports have overlapping touch hit areas. The nearest connector must win.
  await clickAt(page, await portPoint(page, 1, 'ETH17'));
  assert.equal(await page.locator('[data-tool=wire]').getAttribute('aria-pressed'), 'true');
  await clickAt(page, await portPoint(page, 2, 'ETH17'));
  let d = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(d.wires.length, 7);
  assert.equal(d.wires.at(-1).from.port, 'ETH17');
  assert.equal(d.wires.at(-1).to.port, 'ETH17');
  // Existing cables are selected instead of starting another connection.
  await clickAt(page, { x: 100, y: 100 });
  await clickAt(page, await portPoint(page, 1, 'ETH17'));
  assert.equal(await page.locator('[data-tool=select]').getAttribute('aria-pressed'), 'true');
  const inspector = page.locator('[data-toggle-inspector]');
  if ((await inspector.getAttribute('aria-expanded')) === 'false') await inspector.click();
  await page.locator('[data-property=color]').fill('#ff6633');
  await page.locator('[data-property=color]').dispatchEvent('change');
  d = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(d.wires.at(-1).color, '#ff6633');
  assert.equal(d.wires.at(-1).autoColor, false);
  // Hover movement leaves the same SVG mounted and keeps a single stable hint.
  const p = await screen(page, await portPoint(page, 1, 'ETH18'));
  await page.evaluate(() => (window.rackSvg = document.querySelector('.diagram-canvas > svg')));
  await page.mouse.move(p.x, p.y);
  await page.mouse.move(p.x + 1, p.y + 1);
  await page.waitForFunction(() => document.querySelector('[data-port-hover]'));
  assert.equal(await page.evaluate(() => rackSvg === document.querySelector('.diagram-canvas > svg')), true);
  assert.equal(await page.locator('[data-port-hover]').count(), 1);
  // Rear view reverses the physical order of numbered terminals.
  const panel = d.nodes[1];
  await clickAt(page, { x: panel.x + 8, y: panel.y + 8 });
  await page.locator('.diagram-context-tools [data-equipment-view=rear]').click();
  const first = await portPoint(page, 1, 'REAR1'),
    last = await portPoint(page, 1, 'REAR24');
  assert.ok(first.x > last.x);
  assert.equal(await page.locator('[data-rack-face=patch_panel-rear]').count(), 1);
  await shot(page, 'rack-rear-patch-panel');
  // Removing one support also opens the backplate, without removing U guides.
  await clickAt(page, { x: d.nodes[0].x + 13, y: d.nodes[0].y + 190 });
  await page.locator('[data-property=rackTop]').uncheck();
  assert.equal(await page.locator('[data-rack-backplate]').count(), 0);
  assert.equal(await page.locator('[data-rack-support=bottom]').count(), 1);
  await shot(page, 'rack-open-braces');
  await page.locator('[data-diagram-done]').click();
  await openScene(page, 'wire');
  const original = await page.evaluate(() => LabDiagram.active().getDocument());
  const center = await screen(page, { x: 400, y: 200 });
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 35, center.y + 65, { steps: 12 });
  await page.mouse.up();
  d = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.deepEqual(d.wires[0].from, original.wires[0].from);
  assert.deepEqual(d.wires[0].to, original.wires[0].to);
  assert.equal(d.wires[0].bends.length, 4);
  assert.equal(d.wires[0].bends[1].y, d.wires[0].bends[2].y);
  assert.ok(d.wires[0].bends[1].y > 200);
  // Real native double click inserts an on-line bend; dragging it changes the route.
  const y = d.wires[0].bends[1].y,
    mid = await screen(page, { x: 400, y });
  const count = d.wires[0].bends.length;
  await page.mouse.dblclick(mid.x, mid.y);
  d = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(d.wires[0].bends.length, count + 1);
  const bend = page.locator('[data-bend="2"]');
  await bend.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  d = await page.evaluate(() => LabDiagram.active().getDocument());
  assert.ok(d.wires[0].bends[2].y >= y + 20);
  await page.locator('[data-wire-end=to]').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-tool=wire]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-cancel-wire]').click();
  await shot(page, 'wire-segment-bends');
  await page.locator('[data-diagram-done]').click();
  await openScene(page, 'program');
  const source = await page.evaluate(
    () => LabDiagramProgram.compile(LabDiagram.active().getDocument(), LabDiagramModel.catalog()).source
  );
  assert.ok(await page.locator('.program-reading').count());
  assert.equal(await page.locator('[data-program-field]').count(), 0);
  assert.ok((await page.locator('[data-program-value]:visible').count()) > 0);
  await shot(page, 'python-reading');
  const folder = page.locator('[data-symbol-category=Programming] > summary');
  await folder.click();
  assert.ok((await page.locator('[data-program-field]:visible').count()) > 0);
  const field = page.locator('[data-program-field=condition]');
  await field.fill('False');
  await field.blur();
  await folder.click();
  assert.equal(await page.locator('[data-program-field]').count(), 0);
  const changed = await page.evaluate(
    () => LabDiagramProgram.compile(LabDiagram.active().getDocument(), LabDiagramModel.catalog()).source
  );
  assert.equal(changed, source.replace('True', 'False'));
  assert.equal(await page.locator('[data-program-value]').filter({ hasText: 'False' }).count(), 1);
  for (const theme of ['dark', 'light']) {
    await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), theme);
    await page.setViewportSize({ width: 768, height: 1024 });
    await shot(page, 'python-reading-' + theme);
    assert.ok((await page.locator('[data-program-value]:visible').count()) > 0);
  }
  assert.deepEqual(errors, []);
  await page.locator('[data-diagram-done]').click();
  await context.close();
  console.log(
    'Rack artwork/mirroring/braces, dense ports, colors, segment drag, bend editing, Python reading mode and responsive themes passed (' +
      (touch ? 'WebKit touch' : 'Chromium') +
      ').'
  );
} finally {
  await browser.close();
  fixture.kill();
}
