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
  if (!touch) await page.setViewportSize({ width: 1800, height: 1200 });
  await page.evaluate(async () => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty(),
      p = M.make('us_panel', 40, 40),
      breaker = M.make('us_breaker1'),
      a = M.make('us_three_way', 800, 80),
      b = M.make('us_three_way', 1240, 80),
      l = M.make('us_light', 1240, 500),
      spare = M.make('us_light', 800, 500);
    d.nodes.push(p, breaker, a, b, l, spare);
    Object.assign(breaker, M.electrical.mount(breaker, p, 1));
    const wire = (a, p, b, q) => M.connect(d, { node: a.id, port: p }, { node: b.id, port: q });
    wire(p, 'NM1', a, 'NM1');
    wire(a, 'NM2', b, 'NM1');
    wire(b, 'NM2', l, 'NM1');
    for (const [x, s, y, t] of [
      [p, 'NM1_BK', breaker, 'LOAD1'],
      [p, 'NM1_WH', p, 'N1'],
      [p, 'NM1_G', p, 'G1'],
      [a, 'NM1_BK', a, 'COM'],
      [a, 'NM2_BK', a, 'T1'],
      [a, 'NM2_RD', a, 'T2'],
      [b, 'NM1_BK', b, 'T1'],
      [b, 'NM1_RD', b, 'T2'],
      [b, 'NM2_BK', b, 'COM'],
      [l, 'NM1_BK', l, 'H'],
      [l, 'NM1_WH', l, 'N'],
      [l, 'NM1_G', l, 'G']
    ])
      wire(x, s, y, t);
    wire(a, 'NM1_WH', a, 'N');
    wire(a, 'NM1_G', a, 'G');
    for (const lead of ['NM1', 'NM2']) {
      wire(b, lead + '_WH', b, 'N');
      wire(b, lead + '_G', b, 'G');
    }
    window.refineSaved = [];
    await LabDiagram.open({
      title: 'Three-way circuit · feed / travelers / load',
      document: M.normalize(d),
      save: async (d) => refineSaved.push(d)
    });
  });
  async function layout() {
    await page.locator('[data-toggle-palette]').click();
    if ((await page.locator('[data-toggle-inspector]').getAttribute('aria-expanded')) === 'true')
      await page.locator('[data-toggle-inspector]').click();
    await page.locator('[data-fit]').click();
  }
  await layout();
  let d = await getDoc(page);
  const [p, breaker, a, b, l, spare] = d.nodes;
  const lamp = () => page.locator(`[data-node="${l.id}"] [data-powered="true"]`),
    states = async () => {
      const d = await getDoc(page);
      return [a, b, breaker].map((v) => d.nodes.find((n) => n.id === v.id).switchState);
    };
  assert.equal(await lamp().count(), 0);
  await wireUI(page, a, 'NM2_WH', a, 'N');
  await wireUI(page, a, 'NM2_G', a, 'G');
  assert.equal(await lamp().count(), 1);
  await wireUI(page, a, 'N', spare, 'N');
  await wireUI(page, a, 'G', spare, 'G');
  assert.equal(
    (await getDoc(page)).wires.filter((w) => [w.from, w.to].some((e) => e.node === a.id && e.port === 'N'))
      .length,
    3
  );
  await page.locator('[aria-label="Clear connection trace"]').click();
  await shot(page, 'three-way-clean-wiring');
  for (const [id, on] of [
    [a.id, false],
    [b.id, true],
    [a.id, false],
    [b.id, true]
  ]) {
    await control(page, page.locator(`[data-electrical-toggle="${id}"]`));
    assert.equal(await lamp().count(), on ? 1 : 0);
    assert.equal((await states())[2], 'on');
  }
  let box = await page.locator(`[data-electrical-toggle="${a.id}"]`).boundingBox(),
    before = await states(),
    x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  assert.deepEqual(await states(), before);
  await page.mouse.move(x + 70, y + 45, { steps: 8 });
  await page.mouse.up();
  assert.deepEqual(await states(), before);
  assert.notEqual((await getDoc(page)).nodes.find((n) => n.id === a.id).x, a.x);
  box = await page.locator(`[data-electrical-toggle="${a.id}"]`).boundingBox();
  const scale = await page.evaluate(() => document.querySelector('.diagram-canvas>svg').getScreenCTM().a);
  assert.ok(box.width / scale <= 31 && box.height / scale <= 49);
  await page.locator(`[data-electrical-toggle="${a.id}"]`).focus();
  await page.keyboard.press('Enter');
  assert.notDeepEqual(await states(), before);
  await page.keyboard.press('Enter');
  assert.deepEqual(await states(), before);
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty();
    M.connect(
      d,
      { x: 40, y: 100 },
      { x: 940, y: 400 },
      {
        bends: [
          { x: 200, y: 100 },
          { x: 200, y: 400 },
          { x: 700, y: 400 }
        ]
      }
    );
    await LabDiagram.open({
      title: 'Grid-snapped bend editing',
      document: d,
      save: async (d) => refineSaved.push(d)
    });
  });
  await layout();
  await page.locator('[data-wire-body]').focus();
  await page.keyboard.press('Enter');
  const unchanged = JSON.stringify(await getDoc(page));
  await tap(page, await point(page, { x: 200, y: 400 }));
  assert.equal(await page.locator('[data-delete-bend]').count(), 1);
  assert.equal(JSON.stringify(await getDoc(page)), unchanged);
  let at = await point(page, { x: 200, y: 400 });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 37, at.y + 23, { steps: 8 });
  await page.mouse.up();
  let w = (await getDoc(page)).wires[0];
  assert.ok(w.bends[1].x % 20 === 0 && w.bends[1].y % 20 === 0);
  const ends = [w.from, w.to];
  await shot(page, 'selected-bend-delete-button');
  await page.keyboard.press('Delete');
  w = (await getDoc(page)).wires[0];
  assert.equal(w.bends.length, 2);
  assert.deepEqual([w.from, w.to], ends);
  await page.locator('[data-undo]').click();
  await page.locator('[data-wire-body]').focus();
  await page.keyboard.press('Enter');
  w = (await getDoc(page)).wires[0];
  await tap(page, await point(page, w.bends[0]));
  await page.locator('[data-delete-bend]').click();
  assert.equal((await getDoc(page)).wires[0].bends.length, 2);
  assert.equal((await getDoc(page)).wires.length, 1);
  await page.locator('[data-undo]').click();
  await page.locator('[data-wire-body]').focus();
  await page.keyboard.press('Enter');
  w = (await getDoc(page)).wires[0];
  await tap(page, await point(page, w.bends[0]));
  await page.keyboard.press('ArrowRight');
  assert.equal((await getDoc(page)).wires[0].bends[0].x, w.bends[0].x + 20);
  await page.locator('[data-diagram-done]').click();
  const panelSVG = await page.evaluate(() => {
    const M = LabDiagramModel,
      d = M.empty(),
      p = M.make('us_panel', 0, 0);
    d.nodes.push(p);
    const wire = (a, x, b, y) => M.connect(d, { node: a.id, port: x }, { node: b.id, port: y });
    const breakers = {};
    for (const [slot, kind] of [
      [1, 'us_breaker1'],
      [2, 'us_breaker1'],
      [3, 'us_breaker2'],
      [4, 'us_breaker1'],
      [6, 'us_breaker1'],
      [7, 'us_breaker1'],
      [8, 'us_breaker1'],
      [9, 'us_breaker1'],
      [10, 'us_breaker1'],
      [11, 'us_breaker1'],
      [12, 'us_breaker1']
    ]) {
      const b = M.make(kind);
      Object.assign(b, M.electrical.mount(b, p, slot));
      d.nodes.push(b);
      breakers[slot] = b;
    }
    const slots = { 1: 1, 2: 3, 4: 7, 5: 9, 6: 11, 7: 2, 8: 4, 9: 6, 10: 8, 11: 10, 12: 12 };
    for (let i = 1; i <= 12; i++) {
      const n = M.make(i === 2 ? 'us_240' : 'us_light', 900 + (i % 3) * 500, Math.floor(i / 3) * 400);
      d.nodes.push(n);
      wire(p, 'NM' + i, n, 'NM1');
      wire(p, 'NM' + i + '_WH', p, i < 7 ? 'N1' : 'N7');
      wire(p, 'NM' + i + '_G', p, i < 7 ? 'G1' : 'G7');
      if (slots[i]) wire(p, 'NM' + i + '_BK', breakers[slots[i]], 'LOAD1');
      if (i === 2) wire(p, 'NM2_RD', breakers[3], 'LOAD2');
      wire(n, 'NM1_BK', n, i === 2 ? 'X' : 'H');
      wire(n, 'NM1_WH', n, 'N');
      wire(n, 'NM1_G', n, 'G');
      if (i === 2) wire(n, 'NM1_RD', n, 'Y');
    }
    return M.svg(d, { viewBox: '-20 -20 660 800' });
  });
  const preview = await context.newPage();
  await preview.setViewportSize({ width: 700, height: 840 });
  await preview.setContent(
    '<style>body{margin:0;background:#bad0df}svg{display:block;width:660px;height:800px}</style>' + panelSVG
  );
  assert.equal(await preview.locator('[data-nm-breakout]').count(), 24);
  const boxes = await preview
    .locator('[data-node]')
    .first()
    .locator('[data-nm-breakout]')
    .evaluateAll((els) =>
      els.map((el) => {
        const b = el.getBBox();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      })
    );
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i],
        b = boxes[j];
      assert.ok(
        a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
        'NM breakout groups must not overlap'
      );
    }
  await shot(preview, 'panel-gutters-printed-breakers');
  await preview.close();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(
    'PASS: complete three-way NM circuit, shared terminal clicks, all switch states, drag without toggling, small handles, keyboard focus, grid snapping, bend selection/Delete/red X, undo and dense panel gutters'
  );
} finally {
  await browser.close();
  fixture.kill();
}
