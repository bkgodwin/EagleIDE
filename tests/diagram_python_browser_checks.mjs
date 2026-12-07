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
  await page.locator('[data-lab-tab="data-center"]').click();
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
  const beforeAddCamera = await page.locator('.diagram-canvas>svg').getAttribute('viewBox');
  await page.locator('[data-add=variable]').click();
  assert.equal(await page.locator('.diagram-canvas>svg').getAttribute('viewBox'), beforeAddCamera);
  await page.locator('[data-fit]').click();
  const doc = await page.evaluate(() => LabDiagram.active().getDocument()),
    assignment = doc.nodes.find((n) => n.kind === 'variable');
  assert.equal(assignment.program.parent, doc.nodes.find((n) => n.kind === 'py_program').id);
  const field = (id, key) => page.locator(`[data-program-node="${id}"][data-program-field="${key}"]`);
  await field(assignment.id, 'target').fill('number');
  await page.locator(`[data-program-owner="${assignment.id}"] [data-add-function=value]`).click();
  await page.locator('[data-expression-search]').fill('int');
  await page.locator('[data-expression-kind=py_builtin_int]').click();
  await page.locator('[data-fit]').click();
  const integer = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_builtin_int')
  );
  await page.locator(`[data-program-owner="${integer.id}"] [data-add-function=arg0]`).click();
  await page.locator('[data-expression-search]').fill('input');
  await page.locator('[data-expression-kind=py_input]').click();
  await page.locator('[data-fit]').click();
  const input = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_input')
  );
  await field(input.id, 'arg0').fill('"number: "');
  await page.locator('[data-add=program]').click();
  await page.locator('[data-fit]').click();
  const print = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'program')
  );
  await field(print.id, 'arg0').fill('number * 2');
  await page.locator('[data-python-preview]').check();
  assert.equal(await page.locator('[data-block-code]').count(), 0);
  assert.equal(await page.locator('.diagram-source-editor .cm-s-eagle').count(), 1);
  assert.equal(await page.locator('.diagram-python-note').count(), 0);
  const source = await page.evaluate(() => LabDiagram.active().getPython().source);
  assert.equal(source, 'number = int(input("number: "))\nprint(number * 2)\n');
  await shot(page, 'inline-python-nested');
  await page.locator('[data-close-python]').click();
  await page.locator('[data-add=py_repeat]').click();
  await page.locator('[data-fit]').click();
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
  await page.locator('[data-fit]').click();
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
  assert.match(built.source, /for _ in range\(2\):\n\tprint\("hello"\)/);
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
    '**/api/lab-diagrams/python/parse',
    (route) => route.fulfill({ status: 503, json: { ok: false, error: 'Preview temporarily unavailable' } }),
    { times: 1 }
  );
  await page.locator('[data-run-python]').click();
  await page
    .locator('[data-python-status]')
    .getByText('Preview temporarily unavailable', { exact: true })
    .waitFor();
  assert.equal(await page.locator('.lab-diagram-editor').count(), 1);
  await page.locator('[data-run-python]').click();
  await page.locator('[data-python-stdin] input').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-python-stdin] input').disabled);
  assert.equal(await page.evaluate(() => EagleIDE.getContext().activeRunSource), 'diagram');
  assert.equal(
    await page.evaluate(() => EagleIDE.getContext().runNotebookCode({ code: 'print("wrong run")' })),
    false
  );
  await page.locator('[data-python-stdin] input').fill('7');
  await page.locator('[data-python-stdin] button').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-python-output]').textContent.includes('[Finished]')
  );
  const outputText = await page.locator('[data-python-output]').textContent();
  assert.ok(outputText.includes('14'), outputText);
  assert.equal((outputText.match(/hello/g) || []).length, 2);
  assert.equal(outputText.includes('[[_IDE_INPUT_]]'), false);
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
  await page.locator('[data-fit]').click();
  const condition = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_if')
  );
  await field(condition.id, 'condition').fill('True');
  await page.locator('[data-add=program]').click();
  await page.locator('[data-fit]').click();
  const yes = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'program')
  );
  await field(yes.id, 'arg0').fill('"yes"');
  await page.locator('[data-fit]').click();
  await page.locator(`[data-program-owner="${condition.id}"] [data-suggest-block=py_else]`).click();
  const otherwise = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.find((n) => n.kind === 'py_else')
  );
  assert.equal(otherwise.program.parent, condition.program.parent);
  await page.locator('[data-add=program]').click();
  await page.locator('[data-fit]').click();
  const no = await page.evaluate(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.filter((n) => n.kind === 'program')
      .at(-1)
  );
  await field(no.id, 'arg0').fill('"no"');
  assert.equal(
    await page.evaluate(() => LabDiagram.active().getPython().source),
    'if True:\n\tprint("yes")\nelse:\n\tprint("no")\n'
  );
  await page.locator('[data-code-viewer]').click();
  await page.locator('[data-open-python]').click();
  await page.locator('.diagram-return-to-blocks').waitFor();
  assert.equal(await page.evaluate(() => EagleIDE.getContext().getCurrentFile().path), 'Branches.py');
  await page.locator('.diagram-return-to-blocks').click();
  await page.locator('.lab-diagram-editor').waitFor();
  await page.locator('[data-code-viewer]').click();
  const typed =
    '# class example\nclass Counter:\n    def __init__(self, value=1):\n        self.value = value\n    def double(self):\n        return self.value * 2\n\ncounter = Counter(4)\nprint(counter.double())\n';
  const editPython = async (source) =>
    page.evaluate(
      (source) => document.querySelector('.diagram-source-editor .CodeMirror').CodeMirror.setValue(source),
      source
    );
  await editPython(typed);
  await page.waitForFunction(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.some((n) => n.kind === 'py_class' && n.program.values.name === 'Counter')
  );
  assert.equal(await page.evaluate(() => LabDiagram.active().getDocument().pythonDraft), typed);
  assert.ok((await page.locator('.diagram-source-editor .cm-keyword').count()) > 0);
  const beforeInvalid = await page.evaluate(() => LabDiagram.active().getDocument().nodes);
  await editPython('if True:\n');
  await page.waitForFunction(() =>
    document.querySelector('[data-python-status]').textContent.includes('last valid program')
  );
  assert.deepEqual(await page.evaluate(() => LabDiagram.active().getDocument().nodes), beforeInvalid);
  assert.equal(await page.evaluate(() => LabDiagram.active().getDocument().pythonDraft), 'if True:\n');
  // A late parse response must never replace newer typed code.
  let releaseParse, enteredParse;
  const parseStarted = new Promise((resolve) => (enteredParse = resolve));
  await page.route(
    '**/api/lab-diagrams/python/parse',
    async (route) => {
      await new Promise((resolve) => {
        releaseParse = resolve;
        enteredParse();
      });
      await route.continue().catch(() => {});
    },
    { times: 1 }
  );
  await editPython('old_value = 1\n');
  await page.waitForFunction(() =>
    document.querySelector('[data-python-status]').textContent.includes('Checking Python')
  );
  await parseStarted;
  await editPython('new_value = 2\nprint(new_value)\n');
  releaseParse();
  await page.waitForFunction(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.some((n) => n.program?.values.target === 'new_value')
  );
  assert.equal(
    await page.evaluate(() =>
      LabDiagram.active()
        .getDocument()
        .nodes.some((n) => n.program?.values.target === 'old_value')
    ),
    false
  );
  await editPython('while True:\n\tpass\n');
  await page.waitForFunction(() =>
    LabDiagram.active()
      .getDocument()
      .nodes.some((n) => n.kind === 'py_while')
  );
  await page.locator('[data-run-python]').click();
  await page.waitForFunction(() => EagleIDE.getContext().activeRunSource === 'diagram');
  await page.locator('[data-stop-python]').click();
  await page.waitForFunction(() => !EagleIDE.getContext().isProgramRunning);
  await editPython(typed);
  await page.evaluate(() => LabDiagram.active().flush());
  try {
    await page.waitForFunction(() =>
      LabDiagram.active()
        .getDocument()
        .nodes.some((n) => n.kind === 'py_class')
    );
  } catch (e) {
    const state = await page.evaluate(() => ({
      status: document.querySelector('[data-python-status]')?.textContent,
      source: LabDiagram.active()?.getPython().source,
      raw: document.querySelector('.diagram-source-editor .CodeMirror')?.CodeMirror.getValue(),
      nodes: LabDiagram.active()
        ?.getDocument()
        .nodes.map((n) => n.kind)
    }));
    throw Error(e.message + ' ' + JSON.stringify(state));
  }
  await page.locator('[data-run-python]').click();
  await page.waitForFunction(() =>
    document.querySelector('[data-python-output]').textContent.includes('[Finished]')
  );
  assert.match(await page.locator('[data-python-output]').textContent(), /8/);
  await shot(page, 'editable-python-and-shell');
  const originalViewport = page.viewportSize();
  await page.evaluate(() => {
    document.body.classList.add('light-mode');
    EagleEditorAppearance.applyAll();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.locator('.lab-diagram-editor').evaluate((el) => el.scrollWidth > el.clientWidth),
    false
  );
  assert.equal(
    await page.evaluate(
      () =>
        document
          .querySelector('.diagram-source-editor .CodeMirror')
          .style.getPropertyValue('--editor-keyword') ===
        eagleEditor.getWrapperElement().style.getPropertyValue('--editor-keyword')
    ),
    true
  );
  await shot(page, 'python-shell-phone-light');
  await page.evaluate(() => {
    document.body.classList.remove('light-mode');
    EagleEditorAppearance.applyAll();
  });
  await shot(page, 'python-shell-phone-dark');
  await page.setViewportSize(originalViewport);
  await page.locator('[data-open-python]').click();
  await page.locator('.diagram-return-to-blocks').waitFor();
  const exported = await page.evaluate(() => eagleEditor.getValue());
  assert.ok(exported.includes('\tdef __init__'));
  assert.equal(
    exported.split('\n').some((line) => line.startsWith(' ')),
    false
  );
  await page.locator('.diagram-return-to-blocks').click();
  await page.locator('.lab-diagram-editor').waitFor();
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty(),
      program = M.make('py_program', 100, 100),
      condition = M.make('py_if'),
      print = M.make('program'),
      variable = M.make('variable'),
      input = M.make('py_input', 900, 100);
    condition.program.values.condition = 'True';
    print.program.values.arg0 = '"Move me"';
    variable.program.values = { target: 'name', value: '"fallback"' };
    input.program.values.arg0 = '"Name? "';
    [condition, print, variable].forEach((n, i) =>
      Object.assign(n.program, { parent: program.id, slot: 'body', order: i })
    );
    d.nodes.push(program, condition, print, variable, input);
    window.dragBlocks = {
      program: program.id,
      condition: condition.id,
      print: print.id,
      variable: variable.id,
      input: input.id
    };
    await LabDiagram.open({ title: 'Native block drag', document: M.normalize(d), save: async () => true });
  });
  await page.locator('[data-fit]').click();
  const ids = await page.evaluate(() => dragBlocks);
  const worldPoint = async (nodeId, type) =>
    page.evaluate(
      ({ nodeId, type }) => {
        const d = LabDiagram.active().getDocument(),
          n = d.nodes.find((v) => v.id === nodeId),
          g = LabDiagramProgram.size(n),
          canvas = document.querySelector('.diagram-canvas'),
          box = canvas.getBoundingClientRect(),
          v = canvas.querySelector('svg').viewBox.baseVal;
        let x = n.x + 18,
          y = n.y + 18;
        if (type === 'body') {
          x = n.x + g.body.x + 70;
          y = n.y + g.body.y + 25;
        }
        if (type === 'value') {
          const row = g.rows.find((r) => r.field.key === 'value');
          x = n.x + 150;
          y = n.y + row.y + 20;
        }
        return {
          x: box.x + ((x - v.x) * box.width) / v.width,
          y: box.y + ((y - v.y) * box.height) / v.height
        };
      },
      { nodeId, type }
    );
  const beforeDragCamera = await page.locator('.diagram-canvas>svg').getAttribute('viewBox');
  const a = await worldPoint(ids.print, 'header'),
    b = await worldPoint(ids.condition, 'body');
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  );
  assert.equal(
    await page.evaluate(
      (id) =>
        LabDiagram.active()
          .getDocument()
          .nodes.find((n) => n.id === id).program.parent,
      ids.print
    ),
    undefined
  );
  assert.equal(await page.locator('[data-program-drop]').count(), 1);
  assert.ok(await page.locator('[data-program-drop]').evaluate((el) => el.getBoundingClientRect().width > 0));
  await page.mouse.up();
  assert.equal(
    await page.evaluate(
      (id) =>
        LabDiagram.active()
          .getDocument()
          .nodes.find((n) => n.id === id).program.parent,
      ids.print
    ),
    ids.condition
  );
  assert.equal(await page.locator('.diagram-canvas>svg').getAttribute('viewBox'), beforeDragCamera);
  await page.locator('[data-fit]').click();
  const c = await worldPoint(ids.input, 'header'),
    e = await worldPoint(ids.variable, 'value');
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(e.x, e.y, { steps: 12 });
  await page.mouse.up();
  assert.equal(
    await page.evaluate(
      (id) =>
        LabDiagram.active()
          .getDocument()
          .nodes.find((n) => n.id === id).program.slot,
      ids.input
    ),
    'value'
  );
  await shot(page, 'snapped-native-blocks');
  await page.locator('[data-diagram-done]').click();
  await page.evaluate(async () => {
    const M = LabDiagramModel,
      d = M.empty(),
      rack = M.make('rack', 100, 100),
      server = M.make('server');
    server.parent = rack.id;
    server.slot = 'U1';
    d.nodes.push(rack, server);
    window.adjustableRack = rack.id;
    await LabDiagram.open({ title: 'Adjustable rack', document: M.normalize(d), save: async () => true });
  });
  const rackId = await page.evaluate(() => adjustableRack);
  await page.locator(`[data-node="${rackId}"]`).click({ position: { x: 12, y: 12 } });
  await page.locator('[data-property=rackUnits]').fill('27');
  await page.locator('[data-property=rackUnits]').press('Tab');
  assert.equal(
    await page.evaluate(
      (id) =>
        LabDiagram.active()
          .getDocument()
          .nodes.find((n) => n.id === id).rackUnits,
      rackId
    ),
    27
  );
  await page.locator('[data-property=rackTop]').uncheck();
  assert.equal(await page.locator('[data-rack-support=top]').count(), 0);
  assert.equal(await page.locator('[data-rack-support=bottom]').count(), 1);
  await page.locator('[data-fit]').click();
  await shot(page, 'rack-bottom-only');
  await page.locator('[data-property=rackBottom]').uncheck();
  assert.equal(await page.locator('[data-rack-support]').count(), 0);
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
} catch (error) {
  console.error('Browser errors:', JSON.stringify(errors));
  throw error;
} finally {
  await browser.close();
  fixture.kill();
}
