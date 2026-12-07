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
async function point(page, e, dx = 0, dy = 0) {
  return page.evaluate(
    async ({ e, dx, dy }) => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const p = LabDiagramModel.point(LabDiagram.active().getDocument(), e),
        svg = document.querySelector('.diagram-canvas>svg'),
        v = new DOMPoint(p.x, p.y).matrixTransform(svg.getScreenCTM());
      return { x: v.x + dx, y: v.y + dy };
    },
    { e, dx, dy }
  );
}
async function tap(page, p) {
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}
async function control(page, locator) {
  const b = await locator.boundingBox();
  await tap(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
}
async function wireUI(page, a, p, b, q) {
  await tap(page, await point(page, { node: a.id, port: p }));
  await tap(page, await point(page, { node: b.id, port: q }));
}
const getDoc = (page) => page.evaluate(() => LabDiagram.active().getDocument());
try {
  const { page, context } = await account(true);
  await page.evaluate(async () => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty(),
      p = M.make('us_panel', 40, 80),
      b = M.make('us_breaker1'),
      s = M.make('us_switch', 800, 120),
      l = M.make('us_light', 1240, 120);
    d.nodes.push(p, b, s, l);
    Object.assign(b,M.electrical.mount(b,p,1));
    window.electricalSaved = [];
    await LabDiagram.open({
      title: 'Classroom electrical circuit',
      document: M.normalize(d),
      save: async (d) => electricalSaved.push(d)
    });
  });
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-fit]').click();
  let d = await getDoc(page);
  const [p, b, s, l] = d.nodes;
  await wireUI(page, p, 'NM1', l, 'NM1');
  assert.equal(await page.locator('[data-nm-tail]').count(), 6);
  assert.equal(await page.locator(`[data-node="${l.id}"] [data-powered="true"]`).count(), 0);
  for (const [a, x, z, y] of [
    [p, 'NM1_BK', b, 'LOAD1'],
    [p, 'NM1_WH', p, 'N1'],
    [p, 'NM1_G', p, 'G1'],
    [l, 'NM1_BK', s, 'COM'],
    [s, 'OUT', l, 'H'],
    [l, 'NM1_WH', l, 'N'],
    [l, 'NM1_G', l, 'G']
  ])
    await wireUI(page, a, x, z, y);
  assert.equal((await getDoc(page)).wires.length, 8);
  assert.equal(await page.locator(`[data-node="${l.id}"] [data-powered="true"]`).count(), 1);
  await shot(page, 'electrical-powered');
  await control(page, page.locator(`[data-electrical-toggle="${s.id}"]`));
  assert.equal((await getDoc(page)).nodes[2].switchState, 'off');
  assert.equal(await page.locator(`[data-node="${l.id}"] [data-powered="true"]`).count(), 0);
  await page.locator(`[data-electrical-toggle="${s.id}"]`).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator(`[data-node="${l.id}"] [data-powered="true"]`).count(), 1);
  await page.keyboard.press('Enter');
  assert.equal((await getDoc(page)).nodes[2].switchState, 'off');
  await page.keyboard.press('Enter');
  assert.equal((await getDoc(page)).nodes[2].switchState, 'on');
  // A native wiring gesture creates a real short, then the branch requires two reset clicks.
  // Build the fault via an unused neutral and a junction's shared hot screws.
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty(),
      p = M.make('us_panel', 40, 50),
      b = M.make('us_breaker1'),
      j = M.make('us_junction', 850, 100);
    d.nodes.push(p, b, j);
    Object.assign(b,M.electrical.mount(b,p,1));
    M.connect(d, { node: b.id, port: 'LOAD1' }, { node: j.id, port: 'B1' });
    await LabDiagram.open({
      title: 'Short circuit and reset',
      document: M.normalize(d),
      save: async (d) => electricalSaved.push(d)
    });
  });
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-fit]').click();
  d = await getDoc(page);
  let faultEnd = await point(page, { node: d.nodes[2].id, port: 'B4' }),
    neutral = await point(page, { node: d.nodes[0].id, port: 'N12' });
  await tap(page, faultEnd);
  await tap(page, neutral);
  assert.equal((await getDoc(page)).nodes[1].switchState, 'tripped');
  await shot(page, 'electrical-tripped');
  const handle = () => page.locator(`[data-electrical-toggle="${d.nodes[1].id}"]`);
  await control(page, handle());
  assert.equal((await getDoc(page)).nodes[1].switchState, 'off');
  await control(page, handle());
  assert.equal((await getDoc(page)).nodes[1].switchState, 'tripped');
  const fault = (await getDoc(page)).wires.at(-1);
  await page.locator(`[data-wire-body][data-wire="${fault.id}"]`).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Delete');
  await control(page, handle());
  await control(page, handle());
  assert.equal((await getDoc(page)).nodes[1].switchState, 'on');
  await page.locator('[data-diagram-done]').click();
  // Enlarged socket hit regions work away from the visible jack, with AC styles and endpoint tags.
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty(),
      a = M.make('switch', 80, 70),
      r = M.make('us_duplex', 680, 70);
    a.view = 'rear';
    a.label = 'Classroom switch';
    r.label = 'West wall outlet';
    d.nodes.push(a, r);
    await LabDiagram.open({
      title: 'AC cable selection',
      document: d,
      save: async (d) => electricalSaved.push(d)
    });
  });
  await page.locator('[data-toggle-palette]').click();
  await page.locator('[data-fit]').click();
  d = await getDoc(page);
  const a = await point(page, { node: d.nodes[0].id, port: 'POWER' }, 0, -21);
  const canvasTop = await page.locator('.diagram-canvas').evaluate((e) => e.getBoundingClientRect().y);
  await tap(page, a);
  assert.equal(await page.locator('[data-tool="wire"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.diagram-canvas').evaluate((e) => e.getBoundingClientRect().y), canvasTop);
  await tap(page, await point(page, { node: d.nodes[1].id, port: 'AC1' }));
  let ac = (await getDoc(page)).wires[0];
  assert.equal(ac.color, '#15191f');
  assert.equal(ac.width, 4);
  assert.equal(ac.pattern, 'solid');
  assert.equal(await page.locator('[data-ac-label]').count(), 2);
  assert.match(await page.locator('.diagram-canvas>svg').textContent(), /West wall outlet/);
  await shot(page, 'ac-cable-labels');
  const palette = page.locator('[data-toggle-palette]');
  await palette.click();
  assert.equal(
    await page.locator('[data-symbol-category="US electrical"] [data-add="us_duplex"]').count(),
    1
  );
  assert.equal(
    await page.locator('[data-symbol-category="Rack equipment|Power"] [data-add="us_duplex"]').count(),
    1
  );
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty(),
      p = M.make('us_panel', 30, 20),
      b1 = M.make('us_breaker1'),
      b2 = M.make('us_breaker2'),
      b3 = M.make('us_breaker1');
    d.nodes.push(p, b1, b2, b3);
    for (const [b, slot] of [
      [b1, 1],
      [b2, 3],
      [b3, 4]
    ])
      Object.assign(b, M.electrical.mount(b, p, slot));
    b2.switchState = 'off';
    b3.switchState = 'tripped';
    for (const [kind, x, y] of [
      ['us_switch', 800, 20],
      ['us_three_way', 1240, 20],
      ['us_light', 1680, 20],
      ['us_duplex', 800, 380],
      ['us_240', 1240, 380],
      ['us_junction', 1680, 380],
      ['us_splice', 800, 850]
    ])
      d.nodes.push(M.make(kind, x, y));
    await LabDiagram.open({ title: 'US electrical symbol anatomy', document: d, readOnly: true });
  });
  await page.locator('[data-toggle-palette]').click();
  const inspector = page.locator('[data-toggle-inspector]');
  if ((await inspector.getAttribute('aria-expanded')) === 'true') await inspector.click();
  await page.locator('[data-fit]').click();
  assert.equal(await page.locator('[data-round-lamp-base]').count(), 1);
  await shot(page, 'electrical-symbol-gallery');
  const exported = page.waitForEvent('download');
  await page.locator('[data-export-svg]').click();
  const svg = await exported;
  if (output) {
    const target = join(output, 'electrical-gallery' + (touch ? '-webkit' : '') + '.svg');
    await svg.saveAs(target);
    assert.match(readFileSync(target, 'utf8'), /data-round-lamp-base/);
  }
  for (const theme of ['light', 'dark']) {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.locator('[data-fit]').click();
    await shot(page, 'electrical-tablet-' + theme);
  }
  assert.deepEqual(errors, []);
  await page.locator('[data-diagram-done]').click();
  assert.ok(await page.evaluate(() => electricalSaved.length >= 3));
  await context.close();
  console.log(
    'PASS: native NM/conductor circuit construction, lights, mouse/touch/keyboard switches, actual faults and double reset, enlarged AC targets, black cords and tags, palette aliases, all-symbol anatomy/export and tablet themes'
  );
} finally {
  await browser.close();
  fixture.kill();
}
