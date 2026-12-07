// Only temporary synthetic classrooms. Starts and stops its own --lab fixture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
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
try {
  const { page: teacher, context: tc } = await account(true);
  // Author an actual instruction section through the section editor.
  await teacher.evaluate(() => {
    window.diagramQuestions = [];
    LabReportEditor.open({
      questions: diagramQuestions,
      onChange() {},
      counter: { value: 1 },
      classId: 'agenda-class'
    });
  });
  const author = teacher.locator('.lab-section-editor');
  await author.locator('[name=type]').selectOption('diagram');
  await author.locator('[name=question]').fill('Identify the CPU socket, memory slots and power connectors.');
  await author.locator('[data-diagram-edit]').click();
  const editor = teacher.locator('.lab-diagram-editor');
  await editor.waitFor();
  await add(teacher, 'motherboard');
  await props(teacher);
  await position(teacher, 100, 100);
  await add(teacher, 'cpu');
  await props(teacher);
  await position(teacher, 295, 235);
  let doc = await teacher.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(doc.nodes.find((n) => n.kind === 'cpu').slot, 'cpu');
  await add(teacher, 'ram');
  await props(teacher);
  await position(teacher, 450, 200);
  await add(teacher, 'psu');
  await props(teacher);
  await position(teacher, 750, 100);
  await teacher.locator('[data-tool=wire]').click();
  await props(teacher);
  const ids = Object.fromEntries(
    (await teacher.evaluate(() => LabDiagram.active().getDocument())).nodes.map((n) => [n.kind, n.id])
  );
  await teacher.locator('[name=fromNode]').selectOption(ids.psu);
  await teacher.locator('[name=fromPort]').selectOption('ATX24');
  await teacher.locator('[name=toNode]').selectOption(ids.motherboard);
  await teacher.locator('[name=toPort]').selectOption('ATX24');
  await teacher.locator('[data-connect]').click();
  await teacher.locator('[data-property=start]').selectOption('power');
  await teacher.locator('[data-property=end]').selectOption('power');
  await teacher.locator('[data-explicit-bends]').click();
  await teacher.locator('[name=bends]').fill('1050,120\n1050,340\n650,340');
  await teacher.locator('[data-set-bends]').click();
  assert.equal((await teacher.evaluate(() => LabDiagram.active().getDocument())).wires[0].bends.length, 3);
  await shot(teacher, 'diagram-hardware-author');
  await editor.locator('[data-diagram-done]').click();
  await editor.waitFor({ state: 'detached' });
  await author.getByRole('button', { name: 'Add section', exact: true }).click();
  const instruction = (await teacher.evaluate(() => diagramQuestions))[0];
  assert.equal(instruction.type, 'diagram');
  assert.equal(instruction.points, 0);
  const starter = await teacher.evaluate(() => {
    const M = LabDiagramModel,
      d = M.empty(),
      rack = M.make('rack', 100, 80),
      sw = M.make('switch');
    d.nodes.push(rack, sw);
    M.move(d, sw, 144, 124);
    return d;
  });
  const headers = { 'X-Teacher-Token': 'agenda-teacher' };
  const response = await tc.request.post(base + '/api/assignments/create', {
    headers,
    data: {
      classId: 'agenda-class',
      name: 'Diagram hardware and racks',
      assignmentType: 'lab_report',
      task: 'Complete the physical diagram.',
      allowSubmissionAnyTime: true,
      quiz: {
        questions: [
          instruction,
          {
            id: 'response',
            type: 'diagram_response',
            question: 'Install a server, patch the switch, and label your work.',
            points: 10,
            diagram: starter
          }
        ]
      }
    }
  });
  assert.equal(response.status(), 200, await response.text());
  const report = (await response.json()).assignment;
  assert.equal(report.quiz.totalPoints, 10);
  await tc.request.post(base + '/api/assignments/update', {
    headers,
    data: { assignmentId: report.id, active: true }
  });
  const { page: student, context: sc } = await account();
  await student.locator(`[data-lab-report="${report.id}"]`).click();
  const form = student.locator('.lab-report-fullscreen');
  await form.waitFor();
  await form.locator('.lab-report-diagram .lab-diagram-preview > svg').waitFor();
  assert.equal(await form.locator('[data-report-question]').count(), 1);
  await form.locator('[data-diagram-readonly=true] [data-enter-diagram]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  assert.equal(await student.locator('[data-add=cpu]').isDisabled(), true);
  await student.locator('[data-diagram-done]').click();
  await form.locator('[data-diagram-readonly=false] [data-enter-diagram]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  await add(student, 'server');
  await props(student);
  const serverPosition=await student.evaluate(()=>{
    const M=LabDiagramModel,rack=LabDiagram.active().getDocument().nodes.find(n=>n.kind==='rack');
    return M.rackPosition(rack,1,M.catalog().server.rackSize);
  });
  await position(student, serverPosition.x, serverPosition.y);
  doc = await student.evaluate(() => LabDiagram.active().getDocument());
  assert.equal(doc.nodes.find((n) => n.kind === 'server').slot, 'U1');
  await student.locator('[data-tool=wire]').click();
  await props(student);
  const gear = await student.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.map((n) => ({ id: n.id, kind: n.kind }))
  );
  await student.locator('[name=fromNode]').selectOption(gear.find((n) => n.kind === 'switch').id);
  await student.locator('[name=fromPort]').selectOption('ETH1');
  await student.locator('[name=toNode]').selectOption(gear.find((n) => n.kind === 'server').id);
  await student.locator('[name=toPort]').selectOption('ETH1');
  await student.locator('[data-connect]').click();
  await student.locator('[data-property=start]').selectOption('rj45');
  await student.locator('[data-property=end]').selectOption('rj45');
  await student.locator('[data-diagram-done]').click();
  await student.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  await form.locator('.lab-report-save-state').getByText('Saved', { exact: true }).waitFor();
  assert.equal(
    JSON.parse(await form.locator('[data-report-question=response]').inputValue()).nodes.length,
    3
  );
  await form.locator('[data-diagram-readonly=false] [data-enter-diagram]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  await student.locator('[data-reset]').click();
  assert.equal((await student.evaluate(() => LabDiagram.active().getDocument())).nodes.length, 2);
  await student.locator('[data-undo]').click();
  assert.equal((await student.evaluate(() => LabDiagram.active().getDocument())).nodes.length, 3);
  await student.locator('[data-diagram-done]').click();
  await shot(student, 'diagram-report-response');
  // The server iframe remains the very same DOM object while the tool is open.
  await form.getByRole('button', { name: 'Close for now' }).first().click();
  await student.route('**/api/eagle-lab/servers/*/launch', (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: {
          transport: 'path',
          url: base + '/fixture-diagram-console',
          ticket: 'fixture',
          clipboard_key: 'diagram-test'
        }
      }
    })
  );
  await student.route('**/fixture-diagram-console', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<input aria-label="Console work" value="Server work retained">'
    })
  );
  await student.locator('[data-lab-tab="data-center"]').click();
  await student.locator('[data-lab-server]').first().click();
  await student.getByRole('button', { name: 'Connect to PVE' }).click();
  const workspace = student.locator('.eagle-lab-workspace');
  await workspace.waitFor();
  await workspace.locator('[data-workspace-report]').selectOption(report.id);
  await workspace.locator('[data-workspace-open-report]').click();
  const popup = student.locator('.lab-report-overlay:not(.lab-report-fullscreen)');
  await popup.waitFor();
  await student.evaluate(() => {
    window.retainedLabFrame = document.querySelector('.eagle-lab-workspace iframe');
    retainedLabFrame.dataset.testIdentity = 'retained';
  });
  await popup.locator('[data-diagram-readonly=false] [data-enter-diagram]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  await add(student, 'text');
  await props(student);
  await student.locator('[data-property=label]').fill('Measured and patched');
  await student.locator('[data-property=label]').dispatchEvent('change');
  await student.locator('[data-diagram-done]').click();
  await student.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  assert.equal(
    await student.evaluate(() => document.querySelector('.eagle-lab-workspace iframe') === retainedLabFrame),
    true
  );
  assert.equal(
    await workspace.frameLocator('iframe').getByLabel('Console work').inputValue(),
    'Server work retained'
  );
  await popup.getByRole('button', { name: 'Close for now' }).first().click();
  await workspace.locator('[data-workspace-exit]').click();
  await student.locator('[data-lab-tab="reports"]').click();
  await student.locator('[data-lab-report="' + report.id + '"]').click();
  await form.getByRole('button', { name: 'Submit report', exact: true }).first().click();
  await form.getByText('Submitted', { exact: true }).waitFor();
  await student.evaluate(() => (window.print = () => (window.__diagramPrinted = true)));
  await form.getByRole('button', { name: 'Print completed report' }).first().click();
  await student.waitForFunction(() => window.__diagramPrinted);
  assert.equal(await student.locator('.lab-print-sheet .lab-diagram-preview > svg').count(), 2);
  if (!touch && output) {
    await student.pdf({
      path: join(output, 'diagram-report-print.pdf'),
      preferCSSPageSize: true,
      printBackground: true
    });
  }
  await student.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await form.getByRole('button', { name: 'Close for now' }).first().click();
  await student.locator('#eagleLabDiagramBtn').click();
  const menu = student.locator('.lab-diagram-library');
  await menu.waitFor();
  await menu.locator('[data-new-name]').fill('Personal Blueprint');
  await menu.locator('[data-new-diagram]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  await add(student, 'blueprint');
  await props(student);
  await student.locator('[data-property=label]').fill('Apply Damage');
  await student.locator('[data-property=label]').dispatchEvent('change');
  await student.locator('[data-property=inputs]').fill('Execute\nTarget\nDamage');
  await student.locator('[data-property=inputs]').dispatchEvent('change');
  await student.locator('[data-property=outputs]').fill('Then\nResult');
  await student.locator('[data-property=outputs]').dispatchEvent('change');
  // Exercise real mouse dragging and keyboard movement; Chromium also gets native touch events.
  const blueprintId = await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].id);
  await student.locator('[data-toggle-inspector]').click();
  await student.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  const graphic = student.locator(`[data-node="${blueprintId}"]`),
    box = await graphic.boundingBox();
  await graphic.hover();
  const beforeX = await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x);
  await student.mouse.move(box.x + box.width / 2, box.y + 15);
  await student.mouse.down();
  await student.mouse.move(box.x + box.width / 2 + 35, box.y + 40, { steps: 5 });
  await student.mouse.up();
  assert.ok((await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x)) > beforeX);
  await student.locator('.diagram-canvas').focus();
  const moved = await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x);
  await student.keyboard.press('ArrowRight');
  assert.equal(await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x), moved + 10);
  await student.keyboard.press(touch ? 'Meta+z' : 'Control+z');
  assert.equal(await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x), moved);
  if (!touch) {
    await student.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    const r = await graphic.boundingBox(),
      session = await sc.newCDPSession(student),
      start = { x: r.x + r.width / 2, y: r.y + 15 };
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (let i = 1; i <= 4; i++) {
      await student.evaluate(() => new Promise(requestAnimationFrame));
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: start.x + i * 10, y: start.y + i * 8 }]
      });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
    assert.ok((await student.evaluate(() => LabDiagram.active().getDocument().nodes[0].x)) > moved);
  }
  await shot(student, 'diagram-blueprint');
  await student.locator('[data-diagram-done]').click();
  await student.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  await menu.getByText('Personal Blueprint', { exact: true }).waitFor();
  await menu.locator('[data-open]').click();
  await student.locator('.lab-diagram-editor').waitFor();
  assert.equal((await student.evaluate(() => LabDiagram.active().getDocument())).nodes[0].inputs.length, 3);
  if (touch) {
    await student.locator('[data-zoom-in]').tap();
    await student.locator('[data-zoom-out]').tap();
    await student.locator('[data-toggle-inspector]').tap();
  } else {
    await student.locator('.diagram-canvas').focus();
    await student.keyboard.press('Control+z');
  }
  // A failed save retains the canvas; a later retry saves it before Done can leave.
  await props(student);
  await student.locator('[data-node]').first().click();
  await student.locator('[data-property=label]').fill('Typed while focused');
  await student.waitForFunction(
    () => LabDiagram.active().getDocument().nodes[0].label === 'Typed while focused'
  );
  await student.locator('[data-diagram-status]').getByText('Saved', { exact: true }).waitFor();
  await student.locator('[data-property=label]').fill('Retained after outage');
  await student.locator('[data-property=label]').dispatchEvent('change');
  await student.route('**/api/lab-diagrams/*', (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 503, json: { ok: false, error: 'Fixture save outage' } })
      : route.continue()
  );
  await student.locator('[data-diagram-done]').click();
  await student.locator('[data-diagram-status]').getByText('Fixture save outage', { exact: true }).waitFor();
  assert.equal(await student.locator('.lab-diagram-editor').count(), 1);
  await student.unroute('**/api/lab-diagrams/*');
  await student.locator('[data-diagram-done]').click();
  await student.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  await menu.locator('[data-library-close]').click();
  // Another account has no access to the student's personal documents.
  const students = await sc.request.get(base + '/api/lab-diagrams', {
    headers: { 'X-User-Token': 'agenda-student' }
  });
  const personal = (await students.json()).data[0];
  assert.equal((await tc.request.get(base + '/api/lab-diagrams/' + personal.id, { headers })).status(), 404);
  // Conflicting personal edits can be preserved as a new document, then reused as a copy.
  await student.locator('#eagleLabDiagramBtn').click();
  await menu.locator(`[data-open="${personal.id}"]`).click();
  await student.locator('.lab-diagram-editor').waitFor();
  const studentHeaders = { 'X-User-Token': 'agenda-student' };
  const remote = (
    await (
      await sc.request.get(base + '/api/lab-diagrams/' + personal.id, { headers: studentHeaders })
    ).json()
  ).data;
  remote.document.nodes[0].label = 'Remote version';
  assert.equal(
    (
      await sc.request.put(base + '/api/lab-diagrams/' + personal.id, {
        headers: studentHeaders,
        data: { ...remote }
      })
    ).status(),
    200
  );
  await props(student);
  await student.locator('[data-node]').first().click();
  await student.locator('[data-property=label]').fill('My retained copy');
  await student.locator('[data-property=label]').dispatchEvent('change');
  await student.locator('[data-diagram-done]').click();
  await student
    .locator('[data-diagram-status]')
    .getByText(/changed in another session/)
    .waitFor();
  await student.locator('[data-save-copy]').click();
  await student
    .locator('[data-diagram-status]')
    .getByText('Saved a new personal copy', { exact: true })
    .waitFor();
  await student.locator('.diagram-saved-picker summary').click();
  await student.locator('[data-saved-copy]').selectOption(personal.id);
  await student.locator('[data-load-copy]').click();
  await student.waitForFunction(() => LabDiagram.active().getDocument().nodes[0].label === 'Remote version');
  assert.equal(
    (await student.evaluate(() => LabDiagram.active().getDocument())).nodes[0].label,
    'Remote version'
  );
  await student.locator('[data-undo]').click();
  assert.equal(
    (await student.evaluate(() => LabDiagram.active().getDocument())).nodes[0].label,
    'My retained copy'
  );
  await student.locator('[data-diagram-done]').click();
  await student.locator('.lab-diagram-editor').waitFor({ state: 'detached' });
  await menu.getByText('Personal Blueprint copy', { exact: true }).waitFor();
  await menu.locator('[data-library-close]').click();
  const submission = await tc.request.get(base + '/api/assignments', { headers });
  const saved = (await submission.json()).assignments.find((a) => a.id === report.id);
  assert.equal(saved.submissions[0].quizResponses[0].answer.nodes.length, 4);
  const score = await tc.request.post(base + '/api/quiz/override-score', {
    headers,
    data: {
      assignmentId: report.id,
      studentEmail: 'student@example.test',
      questionId: 'response',
      manualScore: 8,
      revisionId: saved.submissions[0].revisionId
    }
  });
  assert.equal(score.status(), 200, await score.text());
  // A queued save-copy must not adopt another identity after its preceding write settles.
  await student.locator('#eagleLabDiagramBtn').click();
  await menu.locator(`[data-open="${personal.id}"]`).click();
  await student.locator('.lab-diagram-editor').waitFor();
  await props(student);
  await student.locator('[data-node]').first().click();
  let releaseWrite;
  const writeGate = new Promise((resolve) => (releaseWrite = resolve));
  await student.route('**/api/lab-diagrams/*', async (route) => {
    if (route.request().method() === 'PUT') await writeGate;
    await route.continue();
  });
  await student.locator('[data-property=label]').fill('Queued before account change');
  await student.locator('[data-property=label]').dispatchEvent('change');
  const started = student.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().includes('/api/lab-diagrams/')
  );
  await student.locator('[data-retry]').click();
  await started;
  let copiedAfterChange = 0;
  student.on('request', (request) => {
    if (request.method() === 'POST' && request.url() === base + '/api/lab-diagrams') copiedAfterChange++;
  });
  await student.locator('[data-save-copy]').click();
  await student.evaluate(() => {
    const original = LabReportContent.headers;
    LabReportContent.headers = () => ({ 'X-Teacher-Token': 'agenda-teacher' });
    window.dispatchEvent(new Event('eagle-context-updated'));
    LabReportContent.headers = original;
  });
  const settled = student.waitForResponse(
    (response) => response.request().method() === 'PUT' && response.url().includes('/api/lab-diagrams/')
  );
  releaseWrite();
  await settled;
  await student.waitForTimeout(200);
  await student.unroute('**/api/lab-diagrams/*');
  assert.equal(copiedAfterChange, 0);
  assert.equal(await student.locator('.lab-diagram-editor,.lab-diagram-library').count(), 0);
  assert.equal(await student.locator('.app-shell').evaluate((el) => el.inert), false);
  assert.deepEqual(errors, []);
  await tc.close();
  await sc.close();
  console.log(
    'PASS: teacher authoring, hardware/rack snaps, connector wires/bends, starter reset/undo, draft autosave/submission/grading/print, retained PVE iframe and private personal Blueprint diagrams' +
      (touch ? ' (WebKit touch)' : '')
  );
} finally {
  await browser.close();
  fixture.kill();
}
