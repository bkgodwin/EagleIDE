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
  await page.setViewportSize({ width: 1700, height: 1150 });
  await page.evaluate(async () => {
    await EagleFeatures.load('labDiagrams');
    const M = LabDiagramModel,
      d = M.empty();
    for (const [i, view] of ['front', 'rear'].entries()) {
      const rack = M.make('rack', 100 + i * 550, 100);
      rack.rackUnits = 18;
      rack.view = view;
      rack.label = view === 'front' ? 'Front / 19-inch rack' : 'Rear / 19-inch rack';
      d.nodes.push(rack);
      for (const [kind, u] of [
        ['patch_panel', 17],
        ['switch', 15],
        ['core_switch', 13],
        ['router', 11],
        ['server', 8],
        ['ups', 4],
        ['pdu', 2]
      ]) {
        const n = M.make(kind);
        n.parent = rack.id;
        n.slot = 'U' + u;
        n.view = view;
        d.nodes.push(n);
      }
    }
    window.rackFamilyDoc = M.normalize(d);
    await LabDiagram.open({
      title: '19-inch rack equipment / common chassis family',
      document: rackFamilyDoc,
      save: async () => true
    });
  });
  const getDoc = () => page.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(await page.locator('[data-rack-family=eagle]').count(), 14);
  assert.equal(await page.locator('[data-port-count="8"]').count(), 9);
  const check = await page.evaluate(() => {
    const d = LabDiagram.active().getDocument(),
      M = LabDiagramModel,
      svg = M.svg(d),
      xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const rack = d.nodes[0],
      u1 = d.nodes.find((n) => n.kind === 'patch_panel'),
      u2 = d.nodes.find((n) => n.kind === 'server');
    return {
      xmlError: xml.querySelector('parsererror')?.textContent || '',
      one: M.size(u1),
      two: M.size(u2),
      unit: M.rackGeometry().unit,
      bounds: [...document.querySelectorAll('[data-rack-face]')].map((el) => {
        const b = el.getBBox(),
          n = d.nodes.find((n) => n.id === el.closest('[data-node]').dataset.node),
          s = M.size(n);
        return { kind: n.kind, view: n.view, x: b.x, y: b.y, w: b.width, h: b.height, limit: s };
      })
    };
  });
  assert.equal(check.xmlError, '');
  assert.ok(Math.abs(check.one.w / check.unit - 19 / 1.75) < 0.002);
  for (const b of check.bounds)
    assert.ok(b.x >= -1 && b.y >= -1 && b.w <= b.limit.w + 2 && b.h <= b.limit.h + 2, JSON.stringify(b));
  if (output) {
    mkdirSync(output, { recursive: true });
    await page
      .locator('.diagram-canvas')
      .screenshot({ path: join(output, 'rack-family' + (touch ? '-webkit' : '') + '.png') });
  }
  // Persist through the real account API: server/client must agree on fractional U geometry.
  const doc = await getDoc();
  const created = await context.request.post(base + '/api/lab-diagrams', {
    headers: { 'X-Teacher-Token': 'agenda-teacher' },
    data: { name: 'Rack geometry check', revision: 0, document: doc }
  });
  assert.equal(created.status(), 200);
  const saved = await created.json();
  assert.deepEqual(saved.data.document, doc);
  const rearRack = doc.nodes.find((n) => n.kind === 'rack' && n.view === 'rear');
  await page.locator(`[data-node="${rearRack.id}"]`).focus();
  await page.keyboard.press('Enter');
  await page.locator('.diagram-context-tools [data-equipment-view=front]').click();
  assert.equal(await page.locator('[data-rack-face$="-rear"]').count(), 0);
  assert.equal((await getDoc()).wires.length, doc.wires.length);
  await page.locator('.diagram-context-tools [data-equipment-view=rear]').click();
  // Camera and mounted equipment stay usable at tablet widths in both themes.
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => document.documentElement.setAttribute('data-theme', theme), theme);
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.locator('[data-fit]').click();
    await shot(page, 'rack-family-tablet-' + theme);
    assert.equal(await page.locator('[data-rack-family=eagle]').count(), 14);
  }
  assert.deepEqual(errors, []);
  await page.locator('[data-diagram-done]').click();
  await context.close();
  console.log(
    'PASS: complete rack family front/rear, shared finish, 19-inch proportions, artwork bounds/XML, saved geometry parity, face switching and tablet themes'
  );
} finally {
  await browser.close();
  fixture.kill();
}
