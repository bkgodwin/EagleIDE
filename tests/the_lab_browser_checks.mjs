// Temporary synthetic accounts only. No production servers or credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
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
  const timer = setTimeout(() => reject(Error('Fixture startup timed out')), 30000);
  fixture.on('error', reject);
  fixture.on('exit', (code) => reject(Error('Fixture exited ' + code)));
  fixture.stdout.on('data', (chunk) => {
    text += chunk;
    for (const line of text.split(/\r?\n/)) {
      try {
        const row = JSON.parse(line);
        if (row.url) {
          clearTimeout(timer);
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
  return { page, context };
}
async function activate(page, tab) {
  const target = page.locator(`[data-lab-tab="${tab}"]`);
  if (touch) await target.tap();
  else await target.click();
}
async function bounds(page) {
  const result = await page.evaluate(() => {
    const panel = document.querySelector('[role=tabpanel]:not([hidden])'),
      r = panel.getBoundingClientRect();
    return {
      left: r.left,
      right: r.right,
      width: innerWidth,
      overflow:
        document.querySelector('#labPageScroll').scrollWidth >
        document.querySelector('#labPageScroll').clientWidth + 1
    };
  });
  assert.ok(result.left >= 0 && result.right <= result.width + 1 && !result.overflow, JSON.stringify(result));
}
try {
  const { page, context } = await account();
  let releaseStatus;
  const statusGate = new Promise((resolve) => (releaseStatus = resolve));
  await page.route('**/api/eagle-lab/bootstrap?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('status') !== 'deferred') await statusGate;
    await route.continue();
  });
  await page.locator('#eagleLabViewBtn').click();
  await page.locator('[data-lab-report]').first().waitFor();
  assert.equal(
    await page.evaluate(() => !!window.LabDiagramModel),
    false,
    'The landing page does not load the Simulator geometry engine'
  );
  await activate(page, 'data-center');
  await page.waitForFunction(() => document.querySelectorAll('[data-lab-server].is-checking').length === 3);
  assert.equal(await page.locator('[data-lab-server].is-up').count(), 0);
  await page.evaluate(() => (window.__serverCards = [...document.querySelectorAll('[data-lab-server]')]));
  await shot(page, 'data-center-checking');
  releaseStatus();
  await page.waitForFunction(() => document.querySelectorAll('[data-lab-server].is-up').length === 3);
  assert.ok(
    await page.evaluate(() =>
      window.__serverCards.every(
        (card) =>
          card.isConnected && card === document.querySelector(`[data-lab-server="${card.dataset.labServer}"]`)
      )
    ),
    'Status refresh preserves the server buttons'
  );
  await shot(page, 'data-center-online');
  await bounds(page);
  await activate(page, 'reports');
  assert.equal(await page.locator('#eagleLabClassSelect').isVisible(), true);
  await shot(page, 'the-lab-home');
  await page.locator('#labReportSearch').fill('no-such-report');
  assert.equal(await page.locator('[data-lab-report]:visible').count(), 0);
  await page.locator('#labReportSearch').fill('');
  await page.locator('[data-lab-report]').first().click();
  const report = page.locator('#eagleLabReportWorkspace .lab-report-embedded');
  await report.waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('.app-shell').inert), false);
  assert.equal(await page.locator('.site-primary-nav').isVisible(), true);
  assert.equal(await report.locator('[data-report-print]').count(), 2);
  assert.equal(await page.evaluate(() => location.pathname), '/lab');
  assert.ok(
    await report.evaluate(
      (el) =>
        !!(
          document.querySelector('#eagleLabReportList').compareDocumentPosition(el) &
          Node.DOCUMENT_POSITION_FOLLOWING
        )
    )
  );
  await report.locator('[data-report-question="notes"]').fill('Retained while moving between The Lab tabs.');
  await activate(page, 'manual');
  await page.locator('#labManualMount .lab-manual-window').waitFor();
  assert.equal(await page.locator('.app-shell').evaluate((el) => el.inert), false);
  await page.locator('.lab-manual-search input').fill('network');
  await shot(page, 'lab-manual-tab');
  await activate(page, 'reports');
  assert.equal(
    await report.locator('[data-report-question="notes"]').inputValue(),
    'Retained while moving between The Lab tabs.'
  );
  await page.waitForFunction(() => document.querySelector('.lab-report-save-state').textContent === 'Saved');
  await page.locator('#wikiViewBtn').click();
  await page.waitForFunction(() => document.body.classList.contains('wiki-mode'));
  assert.equal(await report.isVisible(), false);
  await page.locator('#eagleLabViewBtn').click();
  await activate(page, 'reports');
  assert.equal(
    await report.locator('[data-report-question="notes"]').inputValue(),
    'Retained while moving between The Lab tabs.'
  );
  await shot(page, 'in-page-report');
  await page.evaluate(() => {
    window.print = () => (window.__printed = true);
  });
  for (const button of await report.locator('[data-report-print]').all()) {
    await page.evaluate(() => (window.__printed = false));
    await button.click();
    await page.waitForFunction(() => window.__printed);
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('.lab-print-sheet').isVisible(), true);
    if (!touch)
      assert.equal(
        await page.locator('.lab-print-sheet').evaluate((el) => getComputedStyle(el).page),
        'eagle-lab-report'
      );
    await page.emulateMedia({ media: 'screen' });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  }
  await activate(page, 'simulator');
  const library = page.locator('.lab-simulator-library');
  await library.waitFor();
  assert.equal(await library.getAttribute('aria-modal'), null);
  assert.equal(await page.locator('.app-shell').evaluate((el) => el.inert), false);
  await library.locator('[data-new-name]').fill('The Lab navigation check');
  await library.locator('[data-new-diagram]').click();
  await page.locator('.lab-diagram-editor').waitFor();
  const process = page.locator('[data-add="process"]');
  await process.evaluate((el) => {
    for (let parent = el.parentElement; parent; parent = parent.parentElement)
      if (parent.matches('details')) parent.open = true;
  });
  await process.click();
  await page.waitForFunction(() => LabDiagram.active().getDocument().nodes.length === 1);
  await page.locator('[data-diagram-done]').click();
  await page.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-lab-tab="simulator"]').getAttribute('aria-selected'), 'true');
  await library.getByRole('heading', { name: 'The Lab navigation check' }).waitFor();
  await shot(page, 'simulator-tab');
  await activate(page, 'manual');
  await activate(page, 'simulator');
  assert.equal(await page.locator('.lab-simulator-library').count(), 1);
  let releaseDiagram;
  const diagramGate = new Promise((resolve) => (releaseDiagram = resolve));
  await page.route('**/api/lab-diagrams', async (route) => {
    if (route.request().method() === 'POST') await diagramGate;
    await route.continue();
  });
  await library.locator('[data-new-name]').fill('Saved while changing tabs');
  await library.locator('[data-new-diagram]').click();
  await activate(page, 'manual');
  releaseDiagram();
  await page.waitForFunction(() => !document.querySelector('[data-new-diagram]').disabled);
  assert.equal(
    await page.locator('.lab-diagram-editor').count(),
    0,
    'A delayed diagram creation does not reopen the hidden Simulator'
  );
  await page.unroute('**/api/lab-diagrams');
  await activate(page, 'simulator');
  await library.getByRole('heading', { name: 'Saved while changing tabs' }).waitFor();
  // Keyboard activation skips unavailable tabs and keeps the main page navigable.
  await page.locator('[data-lab-tab="simulator"]').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('[data-lab-tab="manual"]').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('Home');
  assert.equal(await page.locator('[data-lab-tab="reports"]').getAttribute('aria-selected'), 'true');
  // An in-flight report open cannot pull the student away from another tab.
  await report.getByRole('button', { name: 'Close for now' }).first().click();
  let releaseReport;
  const reportGate = new Promise((resolve) => (releaseReport = resolve));
  await page.route('**/api/lab-reports/*/report', async (route) => {
    await reportGate;
    await route.continue();
  });
  await page.locator('[data-lab-report]').first().click();
  await activate(page, 'manual');
  releaseReport();
  await page.waitForFunction(() => !EagleLab.getState().reportOpening);
  assert.equal(await page.locator('.lab-report-embedded:not(.lab-manual-overlay)').count(), 0);
  assert.equal(await page.locator('[data-lab-tab="manual"]').getAttribute('aria-selected'), 'true');
  await page.unroute('**/api/lab-reports/*/report');
  // Narrow screens and both palettes must retain reachable navigation and fields.
  for (const light of [false, true]) {
    await page.evaluate((light) => document.body.classList.toggle('light-mode', light), light);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const tab of ['reports', 'data-center', 'simulator', 'manual']) {
      await activate(page, tab);
      await bounds(page);
      await shot(page, `${tab}-${light ? 'light' : 'dark'}-mobile`);
    }
  }
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.evaluate(() => document.body.classList.remove('light-mode'));
  await activate(page, 'data-center');
  // Console report/manual windows remain floating, with the same live iframe.
  await page.route('**/api/eagle-lab/servers/*/launch', (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: {
          transport: 'path',
          url: base + '/fixture-lab-console',
          ticket: 'fixture',
          clipboard_key: 'fixture-only'
        }
      }
    })
  );
  await page.route('**/fixture-lab-console', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<h1>Retained server session</h1>' })
  );
  await page.locator('[data-lab-server]').first().click();
  await page.getByRole('button', { name: 'Connect to PVE' }).click();
  const workspace = page.locator('.eagle-lab-workspace');
  await workspace.waitFor();
  await workspace.locator('iframe').waitFor();
  await page.evaluate(() => (window.__consoleFrame = document.querySelector('.eagle-lab-workspace iframe')));
  await workspace.locator('[data-workspace-report]').selectOption({ index: 1 });
  await workspace.locator('[data-workspace-open-report]').click();
  const floating = page.locator('.lab-report-overlay:not(.lab-report-fullscreen) .lab-report-window');
  await floating.waitFor();
  assert.equal(await floating.locator('[data-report-print]').count(), 0);
  await floating.getByRole('button', { name: 'Close for now' }).first().click();
  await workspace.locator('[data-workspace-manual]').click();
  assert.equal(await page.locator('.lab-manual-overlay:not(.lab-report-fullscreen)').count(), 1);
  assert.ok(
    await page.evaluate(() => window.__consoleFrame === document.querySelector('.eagle-lab-workspace iframe'))
  );
  await page.locator('.lab-manual-window [data-manual-close]').click();
  await workspace.locator('[data-workspace-exit]').click();
  await workspace.waitFor({ state: 'detached' });
  // An enabled class with no server grants still has reports, Simulator and manual.
  const noServers = await context.request.put(base + '/api/eagle-lab/teacher/classes/agenda-class', {
    headers: { 'X-Teacher-Token': 'agenda-teacher' },
    data: { enabled: true, server_ids: [] }
  });
  assert.equal(noServers.status(), 200, await noServers.text());
  await page.evaluate(() => EagleLab.show());
  assert.equal(await page.locator('[data-lab-tab="data-center"]').isVisible(), false);
  await activate(page, 'reports');
  await page.locator('[data-lab-report]').first().waitFor();
  const { page: teacher, context: teacherContext } = await account(true);
  await teacher.locator('#eagleLabViewBtn').click();
  await teacher.locator('[data-lab-report]').first().waitFor();
  assert.equal(await teacher.evaluate(() => !!window.LabDiagramModel), false);
  const reference = await teacherContext.request.post(base + '/api/assignments/create', {
    headers: { 'X-Teacher-Token': 'agenda-teacher' },
    data: {
      classId: 'agenda-class',
      name: 'Lazy reference report',
      assignmentType: 'lab_report',
      allowSubmissionAnyTime: true,
      quiz: {
        questions: [
          {
            id: 'ref',
            type: 'diagram',
            question: 'Study this schematic.',
            diagram: { version: 1, nodes: [], wires: [] }
          },
          { id: 'answer', type: 'written', question: 'Explain the diagram.', points: 1 }
        ]
      }
    }
  });
  assert.equal(reference.status(), 200, await reference.text());
  await teacher.evaluate((id) => EagleLab.openReportById(id), (await reference.json()).assignment.id);
  await teacher.locator('.lab-report-embedded').waitFor();
  await teacher.locator('.lab-diagram-preview>svg').waitFor();
  assert.equal(await teacher.locator('[data-report-print]').count(), 4);
  const practice = teacher.locator('#eagleLabReportWorkspace');
  for (const end of ['header', '.lab-report-actions']) {
    await practice.locator('[data-report-question=answer]').fill('Practice to reset from ' + end);
    await practice.locator(end + ' [data-report-reset]').click();
    await teacher.waitForFunction(() => document.querySelector('[data-report-question=answer]').value === '');
    assert.equal(
      await practice
        .locator(end + ' [data-report-reset]')
        .evaluate((el) => getComputedStyle(el).borderRadius),
      '0px'
    );
  }
  // Many reports stay in one square-card row instead of increasing the page height.
  const teacherHeaders = { 'X-Teacher-Token': 'agenda-teacher' };
  const folderResult = await context.request.post(base + '/api/assignments/folders', {
    headers: teacherHeaders,
    data: { classId: 'agenda-class', action: 'create', name: 'Systems investigations' }
  });
  assert.equal(folderResult.status(), 200, await folderResult.text());
  const folderId = (await folderResult.json()).folders.find((f) => f.name === 'Systems investigations').id;
  for (let i = 1; i <= 8; i++) {
    const created = await context.request.post(base + '/api/assignments/create', {
      headers: teacherHeaders,
      data: {
        classId: 'agenda-class',
        name: 'Shelf report ' + i,
        task: 'Inspect the Linux guest network interfaces and document service connectivity.',
        assignmentType: 'lab_report',
        allowSubmissionAnyTime: true,
        quiz: {
          questions: [
            { id: 'notes', type: 'written', question: 'Record the interface configuration.', points: 1 }
          ]
        }
      }
    });
    assert.equal(created.status(), 200, await created.text());
    const id = (await created.json()).assignment.id;
    assert.equal(
      (
        await context.request.post(base + '/api/assignments/update', {
          headers: teacherHeaders,
          data: { assignmentId: id, active: true }
        })
      ).status(),
      200
    );
    assert.equal(
      (
        await context.request.post(base + '/api/assignments/folders', {
          headers: teacherHeaders,
          data: { classId: 'agenda-class', action: 'move', folderId, assignmentId: id }
        })
      ).status(),
      200
    );
  }
  await page.locator('#labReportsRefresh').click();
  const folder = page.locator(`[data-report-folder="${folderId}"]`);
  await folder.waitFor();
  assert.equal(await folder.evaluate((el) => el.open), false);
  assert.ok((await folder.boundingBox()).height < 60);
  await folder.locator('summary').click();
  const shelf = folder.locator('.lab-report-shelf'),
    cards = shelf.locator('[data-lab-report]');
  assert.equal(await cards.count(), 8);
  const geometry = await shelf.evaluate((el) => ({
    scroll: el.scrollWidth,
    width: el.clientWidth,
    height: el.clientHeight,
    cards: [...el.querySelectorAll('button')].map((card) => {
      const r = card.getBoundingClientRect();
      return { w: r.width, h: r.height, top: r.top };
    })
  }));
  assert.ok(geometry.scroll > geometry.width);
  assert.ok(geometry.height < 230, JSON.stringify(geometry));
  assert.ok(
    geometry.cards.every((c) => Math.abs(c.w - c.h) < 1 && Math.abs(c.top - geometry.cards[0].top) < 1)
  );
  const bar = folder.locator('[data-shelf-scroll]');
  await bar.waitFor();
  await bar.focus();
  await page.keyboard.press('End');
  await page.waitForFunction((id) => {
    const el = document.querySelector(`[data-report-folder="${id}"] .lab-report-shelf`);
    return Math.abs(el.scrollLeft - (el.scrollWidth - el.clientWidth)) < 2;
  }, folderId);
  await page.keyboard.press('Home');
  await page.waitForFunction(
    (id) => document.querySelector(`[data-report-folder="${id}"] .lab-report-shelf`).scrollLeft === 0,
    folderId
  );
  await cards.last().click();
  const shelfReport = page.locator('#eagleLabReportWorkspace .lab-report-window');
  await shelfReport.waitFor();
  const scroll = await shelf.evaluate((el) => el.scrollLeft);
  assert.ok(scroll > 0);
  for (const end of ['header', '.lab-report-actions']) {
    const buttons = shelfReport.locator(end + ' .lab-report-command');
    assert.equal(await buttons.count(), 3);
    assert.ok(
      await buttons.evaluateAll((items) => items.every((el) => getComputedStyle(el).borderRadius === '0px'))
    );
  }
  await shelfReport.locator('.lab-report-actions [data-report-close]').click();
  assert.equal(await folder.evaluate((el) => el.open), true);
  assert.ok(Math.abs((await shelf.evaluate((el) => el.scrollLeft)) - scroll) < 2);
  await folder.locator('summary').click();
  await page.locator('#labReportSearch').fill('Shelf report 8');
  assert.equal(await folder.evaluate((el) => el.open), true);
  assert.equal(await shelf.locator('[data-lab-report]:visible').count(), 1);
  await page.locator('#labReportSearch').fill('');
  assert.equal(await folder.evaluate((el) => el.open), false);
  await folder.locator('summary').focus();
  await page.keyboard.press('Enter');
  await cards.first().click();
  await shelfReport.waitFor();
  await shelfReport.locator('header [data-report-close]').click();
  for (const light of [false, true]) {
    await page.evaluate((light) => document.body.classList.toggle('light-mode', light), light);
    await page.setViewportSize({ width: 390, height: 844 });
    await bounds(page);
    await shelf.evaluate((el) => (el.scrollLeft = 0));
    if (touch) {
      const scrollbar = folder.locator('[data-shelf-scroll]');
      await scrollbar.waitFor();
      const box = await scrollbar.boundingBox();
      await scrollbar.tap({ position: { x: box.width * 0.8, y: box.height / 2 } });
    } else {
      await shelf.hover();
      await page.mouse.wheel(500, 0);
    }
    await page.waitForFunction(
      (id) => document.querySelector(`[data-report-folder="${id}"] .lab-report-shelf`).scrollLeft > 0,
      folderId
    );
    await shot(page, 'compact-report-shelf-' + (light ? 'light' : 'dark'));
  }
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.evaluate(() => document.body.classList.remove('light-mode'));
  await page.locator('[data-lab-home]').click();
  await shot(page, 'compact-lab-home');
  assert.equal(await page.locator('.lab-art-caption').textContent(), 'Welcome to the lab');
  const background = await page
    .locator('#eagleLabView')
    .evaluate((el) => getComputedStyle(el).getPropertyValue('--lab-bg').trim());
  assert.equal(background, '#03080f');
  const health = await context.request.get(base + '/health');
  assert.equal((await health.json()).ok, true);
  assert.deepEqual(errors, []);
  console.log(
    'PASS: compact square report shelves, folder/search/scroll state, paired print/close/reset controls, The Lab tabs, autosave, Simulator, keyboard, mobile themes, class grants and retained console iframe'
  );
} finally {
  await browser.close();
  fixture.kill();
}
