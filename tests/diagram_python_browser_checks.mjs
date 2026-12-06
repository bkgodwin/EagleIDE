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
  await page.waitForFunction(() => window.LabReportEditor && window.LabDiagramModel);
  await page.evaluate(() => LabDiagramModel.ready());
  return { page, context };
}

try {
  if (output) mkdirSync(output, { recursive: true });
  const teacher = await account(true),
    headers = { 'X-Teacher-Token': 'agenda-teacher' };
  assert.deepEqual(await (await teacher.context.request.get(base + '/health')).json(), { ok: true });
  const ruleResponse = await teacher.context.request.get(
    base + '/api/eagle-lab/teacher/classes/agenda-class',
    { headers }
  );
  const rule = (await ruleResponse.json()).data.rule;
  const setting = await teacher.context.request.put(base + '/api/eagle-lab/teacher/classes/agenda-class', {
    headers,
    data: { ...rule, diagram_code_only: true }
  });
  assert.equal(setting.status(), 200, await setting.text());
  const { page, context } = await account(false);
  await page.route('**/api/eagle-lab/servers/*/launch', (route) =>
    route.fulfill({
      json: {
        ok: true,
        data: {
          transport: 'path',
          url: base + '/fixture-block-console',
          ticket: 'fixture',
          clipboard_key: 'blocks-test'
        }
      }
    })
  );
  await page.route('**/fixture-block-console', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<input aria-label="Console work" value="Server work retained">'
    })
  );
  await page.locator('[data-lab-server]').first().click();
  await page.getByRole('button', { name: 'Connect to PVE' }).click();
  await page.locator('.eagle-lab-workspace').waitFor();
  await page.evaluate(
    () => (window.blockRetainedFrame = document.querySelector('.eagle-lab-workspace iframe'))
  );
  await page.evaluate(async () => {
    await EagleFeatures.load('labDiagrams');
    window.pythonSaves = [];
    await LabDiagram.open({
      classId: 'agenda-class',
      title: 'My first Python program',
      document: LabDiagramModel.empty(),
      save: async (d) => pythonSaves.push(d)
    });
  });
  assert.equal(await page.locator('.diagram-code-only').count(), 1);
  assert.equal(await page.locator('[data-tool=wire]').isVisible(), false);
  assert.equal(
    await page.locator('[data-symbol-category]').first().getAttribute('data-symbol-category'),
    'Programming'
  );
  await page.locator('[data-symbol-category=Programming] > summary').click();
  assert.equal(await page.locator('[data-program-level=basic]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-add=py_class]').count(), 0);
  await page.locator('[data-program-level=advanced]').click();
  assert.equal(await page.locator('[data-add=py_class]').isVisible(), true);
  await page.locator('[data-program-level=basic]').click();
  await page.locator('[data-add=variable]').click();
  const doc = await page.evaluate(() => LabDiagram.active().getDocument()),
    assignment = doc.nodes.find((n) => n.kind === 'variable');
  assert.equal(assignment.program.parent, doc.nodes.find((n) => n.kind === 'py_program').id);
  const field = (id, key) => page.locator(`[data-program-node="${id}"][data-program-field="${key}"]`);
  await field(assignment.id, 'target').fill('number');
  await page.locator(`[data-program-owner="${assignment.id}"] [data-add-function=value]`).click();
  await page.locator('[data-expression-search]').fill('int');
  await page.locator('[data-expression-kind=py_builtin_int]').click();
  const integer = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_builtin_int')
  );
  await page.locator(`[data-program-owner="${integer.id}"] [data-add-function=arg0]`).click();
  await page.locator('[data-expression-search]').fill('input');
  await page.locator('[data-expression-kind=py_input]').click();
  const input = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_input')
  );
  await field(input.id, 'arg0').fill('"number: "');
  await page.locator('[data-add=program]').click();
  const print = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'program')
  );
  await field(print.id, 'arg0').fill('number * 2');
  await page.locator('[data-python-preview]').check();
  await page.locator('[data-python-source]').getByText('print(number * 2)', { exact: true }).waitFor();
  const source = await page.evaluate(() => LabDiagram.active().getPython().source);
  assert.equal(source, 'number = int(input("number: "))\nprint(number * 2)\n');
  await shot(page, 'inline-python-nested');
  await page.locator('[data-close-python]').click();
  await page.locator('[data-add=py_repeat]').click();
  const loop = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_repeat')
  );
  await field(loop.id, 'count').fill('2');
  const before = await page.evaluate(
    (id) =>
      LabDiagramModel.size(
        LabDiagram.active()
          .getDocument()
          .nodes.find((n) => n.id === id)
      ).h,
    loop.id
  );
  await page.locator('[data-add=program]').click();
  const nestedPrint = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.filter((n) => n.kind === 'program')
      .at(-1)
  );
  assert.equal(nestedPrint.program.parent, loop.id);
  await field(nestedPrint.id, 'arg0').fill('"hello"');
  const built = await page.evaluate(() => LabDiagram.active().getPython());
  assert.deepEqual(built.errors, []);
  assert.match(built.source, /for _ in range\(2\):\n    print\("hello"\)/);
  assert.ok(
    await page.evaluate(
      ({ id, before }) =>
        LabDiagramModel.size(
          LabDiagram.active()
            .getDocument()
            .nodes.find((n) => n.id === id)
        ).h > before,
      { id: loop.id, before }
    )
  );
  await page.locator('[data-code-viewer]').click();
  await page.route(
    '**/api/lab-diagrams/python/check',
    (route) => route.fulfill({ status: 503, json: { ok: false, error: 'Preview temporarily unavailable' } }),
    { times: 1 }
  );
  await page.locator('[data-open-python]').click();
  await page
    .locator('[data-python-status]')
    .getByText('Preview temporarily unavailable', { exact: true })
    .waitFor();
  assert.equal(await page.locator('.lab-diagram-editor').count(), 1);
  await page.locator('[data-open-python]').click();
  await page
    .locator('.diagram-return-to-blocks')
    .waitFor()
    .catch(async (error) => {
      const state = await page.evaluate(() => ({
        status: document.querySelector('[data-python-status]')?.textContent,
        save: document.querySelector('[data-diagram-status]')?.textContent,
        file: EagleIDE.getContext().getCurrentFile(),
        lost: EagleIDE.connection?.isLost()
      }));
      throw Error(error.message + '\n' + JSON.stringify(state) + '\n' + JSON.stringify(errors));
    });
  const opened = await page.evaluate(() => ({
    file: EagleIDE.getContext().getCurrentFile(),
    code: eagleEditor.getValue(),
    inert: document.querySelector('.app-shell').inert
  }));
  assert.equal(opened.file.path, 'My first Python program.py');
  assert.equal(opened.code, built.source);
  assert.equal(opened.inert, false);
  assert.equal(await page.locator('.eagle-lab-workspace').isVisible(), false);
  assert.equal(
    await page.evaluate(() => document.querySelector('.eagle-lab-workspace iframe') === blockRetainedFrame),
    true
  );
  const saved = await context.request.get(
    base + '/api/files/read?path=' + encodeURIComponent(opened.file.path),
    { headers: { 'X-User-Token': 'agenda-student' } }
  );
  assert.equal((await saved.json()).content, built.source);
  const outputText = await page.evaluate(
    (source) =>
      new Promise((resolve, reject) => {
        const socket = io({ forceNew: true });
        let out = '',
          sent = false;
        const timeout = setTimeout(() => {
          socket.disconnect();
          reject(Error('Python run timed out'));
        }, 15000);
        socket.on('output', (e) => {
          out += e.data || '';
          if (out.includes('number: ') && !sent) {
            sent = true;
            socket.emit('send_input', { data: '7', user_token: 'agenda-student' });
          }
        });
        socket.on('finished', () => {
          clearTimeout(timeout);
          socket.disconnect();
          resolve(out);
        });
        socket.on('connect', () =>
          socket.emit('run_code', { code: source, language: 'python', user_token: 'agenda-student' })
        );
      }),
    built.source
  );
  assert.ok(outputText.includes('14'), outputText);
  assert.equal((outputText.match(/hello/g) || []).length, 2);
  await page.locator('.diagram-return-to-blocks').click();
  await page.waitForFunction(
    () =>
      document.querySelector('.lab-diagram-editor') ||
      document.querySelector('.diagram-return-to-blocks')?.textContent?.startsWith('Could not return:')
  );
  assert.equal(
    await page.locator('.lab-diagram-editor').count(),
    1,
    await page
      .locator('.diagram-return-to-blocks')
      .textContent()
      .catch(() => JSON.stringify(errors))
  );
  await page.locator('.lab-diagram-editor').waitFor();
  assert.equal(await page.evaluate(() => LabDiagram.active().getPython().source), built.source);
  assert.equal(await page.locator('.diagram-code-only').count(), 1);
  assert.equal(
    await page.evaluate(() => document.querySelector('.eagle-lab-workspace iframe') === blockRetainedFrame),
    true
  );
  assert.equal(
    await page.locator('.eagle-lab-workspace').frameLocator('iframe').getByLabel('Console work').inputValue(),
    'Server work retained'
  );
  const handEdited = 'print("Keep this hand edited file")\n';
  await context.request.post(base + '/api/files/write', {
    headers: { 'X-User-Token': 'agenda-student' },
    data: { path: opened.file.path, content: handEdited }
  });
  await page.locator('[data-code-viewer]').click();
  await page.locator('[data-open-python]').click();
  await page.locator('.diagram-return-to-blocks').waitFor();
  assert.equal(
    await page.evaluate(() => EagleIDE.getContext().getCurrentFile().path),
    'My first Python program (2).py'
  );
  const originalFile = await context.request.get(
    base + '/api/files/read?path=' + encodeURIComponent(opened.file.path),
    { headers: { 'X-User-Token': 'agenda-student' } }
  );
  assert.equal((await originalFile.json()).content, handEdited);
  await page.locator('.diagram-return-to-blocks').click();
  await page.locator('.lab-diagram-editor').waitFor();
  await shot(page, 'python-returned-to-blocks');
  await page.locator('[data-diagram-done]').click();
  assert.equal(await page.locator('.lab-diagram-editor').count(), 0);
  assert.equal(await page.locator('.eagle-lab-workspace').isVisible(), true);
  assert.equal(
    (
      await teacher.context.request.put(base + '/api/eagle-lab/teacher/classes/agenda-class', {
        headers,
        data: { ...rule, diagram_code_only: false }
      })
    ).status(),
    200
  );
  await page.evaluate(async () =>
    LabDiagram.open({
      classId: 'agenda-class',
      title: 'Branches',
      document: LabDiagramModel.empty(),
      save: async () => true
    })
  );
  await page.locator('[data-symbol-category=Programming] > summary').click();
  await page.locator('[data-add=py_if]').click();
  assert.equal(await page.locator('[data-symbol-category=Networking]').count(), 1);
  assert.equal(await page.locator('[data-tool=wire]').isVisible(), true);
  const condition = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_if')
  );
  await field(condition.id, 'condition').fill('True');
  await page.locator('[data-add=program]').click();
  const yes = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'program')
  );
  await field(yes.id, 'arg0').fill('"yes"');
  await page.locator('[data-add=py_else]').click();
  const otherwise = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_else')
  );
  assert.equal(otherwise.program.parent, condition.program.parent);
  await page.locator('[data-add=program]').click();
  const no = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.filter((n) => n.kind === 'program')
      .at(-1)
  );
  await field(no.id, 'arg0').fill('"no"');
  assert.equal(
    await page.evaluate(() => LabDiagram.active().getPython().source),
    'if True:\n    print("yes")\nelse:\n    print("no")\n'
  );
  await page.locator('[data-code-viewer]').click();
  await page.locator('[data-open-python]').click();
  await page.locator('.diagram-return-to-blocks').waitFor();
  assert.equal(await page.evaluate(() => EagleIDE.getContext().getCurrentFile().path), 'Branches.py');
  await page.locator('.diagram-return-to-blocks').click();
  await page.locator('.lab-diagram-editor').waitFor();
  await page.locator('[data-diagram-done]').click();
  await page.locator('[data-workspace-exit]').click();
  assert.equal(await page.locator('.app-shell').evaluate((el) => el.inert), false);
  assert.deepEqual(errors, []);
  await teacher.context.close();
  await context.close();
  console.log(
    'PASS: class-only Python palette, Basic/Advanced, inline parameters, nested calls, expanding bodies, live source, Home file/IDE handoff, execution and return to blocks' +
      (touch ? ' (WebKit touch)' : '')
  );
} finally {
  await browser.close();
  fixture.kill();
}
