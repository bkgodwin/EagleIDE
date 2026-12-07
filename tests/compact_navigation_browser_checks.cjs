// Opt-in: synthetic accounts and files in an isolated loopback fixture only.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {mkdirSync} = require('node:fs');
const {join} = require('node:path');
const {chromium, webkit} = require('playwright');

(async () => {
  const fixture = spawn(process.env.EAGLE_LAB_PYTHON || 'python',
    ['tests/lesson_plan_browser_fixture.py', '--lab', '--public-access'],
    {cwd: join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe']});
  let logs = '', browser;
  fixture.stderr.on('data', chunk => { logs = (logs + chunk).slice(-4000); });
  try {
    const base = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('Fixture timeout: ' + logs)), 30000);
      fixture.on('error', reject);
      fixture.on('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code + ': ' + logs)); });
      fixture.stdout.on('data', chunk => {
        output += chunk;
        for (const line of output.split(/\r?\n/)) {
          try { const row = JSON.parse(line); if (row.url) { clearTimeout(timer); resolve(row.url); } } catch {}
        }
      });
    });
    const touch = process.env.EAGLE_LAB_TEST_ENGINE === 'webkit';
    browser = await (touch ? webkit : chromium).launch({headless: true,
      ...(!touch && process.env.EAGLE_LAB_BROWSER ? {executablePath: process.env.EAGLE_LAB_BROWSER} : {})});
    const errors = [];
    const widths = [1440, 1366, 1194, 1180, 1024, 834, 820, 810, 768, 600, 430, 390];
    async function bounds(page, selector) {
      return page.locator(selector).evaluate(node => {
        const b = node.getBoundingClientRect();
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return {left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width,
          height: b.height, hit: node.contains(hit), overflow: node.scrollWidth - node.clientWidth};
      });
    }
    for (const role of (process.env.EAGLE_NAV_ROLES || 'teacher,student,guest').split(',')) {
      const context = await browser.newContext({viewport: {width: 1024, height: 900}, hasTouch: true, isMobile: true});
      if (role !== 'guest') await context.addInitScript(role => {
        sessionStorage.setItem('eagle-auth-session-v1', JSON.stringify(role === 'teacher'
          ? {teacherToken: 'agenda-teacher', currentTeacher: {email: 'teacher@example.test', role}}
          : {userToken: 'agenda-student', currentUser: {email: 'student@example.test', role: 'student'}}));
      }, role);
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', dialog => dialog.accept());
      await page.goto(base, {waitUntil: 'networkidle'});
      assert.deepEqual(await (await page.request.get(base + '/health')).json(), {ok: true});
      await page.locator('#ideViewBtn').click();
      await page.waitForFunction(() => EagleIDE.connection.canRun());
      await page.evaluate(() => document.fonts.ready);
      if (role !== 'guest') {
        await page.waitForFunction(() => document.querySelector('#classSelector').options.length > 0);
        await page.evaluate(() => {
          // Stress long class names without modifying the fixture's authorization.
          document.querySelector('#classSelector').selectedOptions[0].textContent = 'Computer Science and Programming · Very Long Class Name · Period 2';
        });
        const token = role === 'teacher' ? {'X-Teacher-Token': 'agenda-teacher'} : {'X-User-Token': 'agenda-student'};
        const name = `navigation-long-filename-${role}.py`;
        assert.equal((await page.request.post(base + '/api/files/create', {headers: token, data: {name}})).ok(), true);
        await page.evaluate(name => EagleIDE.getContext().openWorkspacePath(name), name);
        await page.waitForFunction(name => EagleIDE.getContext().getCurrentFile()?.path === name, name);
      }
      await page.evaluate(() => eagleEditor.setValue('print("navigation smoke test")'));
      await page.locator('#runBtn').click();
      await page.waitForFunction(() => document.querySelector('#output').textContent.includes('navigation smoke test')
        && document.querySelector('#runBtn').textContent.includes('Run'));
      for (const width of widths) {
        await page.setViewportSize({width, height: 900});
        await page.waitForFunction(width => !!document.querySelector('.ide-primary-controls').closest('.ide-tools-panel') === (width < 600), width);
        for (const light of [false, true]) {
          await page.evaluate(light => document.body.classList.toggle('light-mode', light), light);
          const header = await bounds(page, '#topbarPrimary');
          if (header.overflow > 1) console.log(await page.locator('#topbarPrimary').evaluate(node =>
            [...node.querySelectorAll('.topbar-primary-left,.topbar-primary-center,.topbar-primary-actions,.topbar-primary-actions > *,#ideToolsMenu')]
              .map(el => ({id: el.id || el.className, display: getComputedStyle(el).display,
                left: el.getBoundingClientRect().left, width: el.getBoundingClientRect().width}))));
          assert.ok(header.height <= 66, `${role}/${width}: header grew to ${header.height}`);
          assert.ok(header.overflow <= 1, `${role}/${width}: header overflows by ${header.overflow}`);
          const controls = ['#wikiViewBtn', '#ideViewBtn', '#eagleLabViewBtn', '#ideToolsMenu > summary',
            role === 'guest' ? '#loginBtn' : '#roleMenuBtn'];
          if (role !== 'guest') controls.push('#activeFileChip', '#notebookOpenBtn');
          if (width >= 600) controls.push(role === 'guest' ? '#languageSelector' : '#classSelector');
          let previous;
          for (const selector of controls) {
            assert.equal(await page.locator(selector).isVisible(), true, `${role}/${width}: ${selector} missing`);
            const box = await bounds(page, selector);
            assert.ok(box.width >= 24 && box.left >= 0 && box.right <= width + 1 && box.hit,
              `${role}/${width}: ${selector} clipped/covered: ${JSON.stringify(box)}`);
            assert.ok(box.top >= header.top && box.bottom <= header.bottom + 1,
              `${role}/${width}/${light}: ${selector} wrapped: ${JSON.stringify({header,box})}`);
            if (selector.startsWith('#wiki') || selector === '#ideViewBtn' || selector === '#eagleLabViewBtn') {
              if (previous) assert.ok(previous.right <= box.left + 1, 'Navigation overlaps');
              previous = box;
            }
          }
          const tools = page.locator('#ideToolsMenu');
          await tools.locator('summary').click();
          for (const selector of ['#themeToggleBtn', '#layoutToggleBtn', '#fontRange', '#autocompleteBtn',
            ...(width < 600 ? [role === 'guest' ? '#languageSelector' : '#classSelector'] : []),
            ...(role === 'teacher' ? ['#streamingToggleBtn', '#teacherNotebookPromptBtn', '#teacherAttachAgendaBtn'] : [])]) {
            assert.equal(await page.locator(selector).isVisible(), true, `${role}/${width}: ${selector} missing from Tools`);
            const box = await bounds(page, selector);
            assert.ok(box.left >= 0 && box.right <= width + 1 && box.hit, `${selector} menu clipped/covered`);
          }
          const menu = await bounds(page, '.ide-tools-panel');
          assert.ok(menu.overflow <= 1, 'Tools panel overflows horizontally');
          assert.equal((await bounds(page, '#topbarPrimary')).height, header.height, 'Opening Tools adds height');
          await page.keyboard.press('Escape');
          assert.equal(await tools.evaluate(node => node.open), false);
          assert.equal(await tools.locator('summary').evaluate(node => node === document.activeElement), true);
          const shell = await bounds(page, '.shell-panel-header');
          assert.ok(shell.height <= 66, `Shell toolbar grew: ${shell.height}`);
          for (const selector of ['#runBtn', '#stepModeBtn', '#paneViewBtn', '#rightEdgeToggleBtn']) {
            if (!await page.locator(selector).isVisible()) continue;
            const box = await bounds(page, selector);
            assert.ok(box.hit && box.width >= 24 && box.right <= width, `${role}/${width}: ${selector} clipped`);
          }
        }
      }
      await page.setViewportSize({width: 820, height: 1180});
      const tools = page.locator('#ideToolsMenu');
      await tools.locator('summary').click();
      await page.locator('#layoutToggleBtn').click();
      assert.equal(await page.locator('body').evaluate(node => node.classList.contains('workspace-horizontal')), true);
      await page.locator('#fontRange').fill('18');
      await page.locator('#fontRange').dispatchEvent('input');
      assert.equal(await page.locator('#fontVal').innerText(), '18');
      await page.locator('#themeToggleBtn').click();
      await page.locator('#autocompleteBtn').click();
      await page.locator('#editorPanel').click({position: {x: 8, y: 80}});
      assert.equal(await tools.evaluate(node => node.open), false, 'Outside tap closes Tools');
      if (process.env.EAGLE_LAB_SCREENSHOT_DIR) {
        mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR, {recursive: true});
        await page.screenshot({path: join(process.env.EAGLE_LAB_SCREENSHOT_DIR, `navigation-${touch ? 'webkit' : 'chromium'}-${role}.png`)});
        await tools.locator('summary').click();
        await page.screenshot({path: join(process.env.EAGLE_LAB_SCREENSHOT_DIR, `navigation-tools-${touch ? 'webkit' : 'chromium'}-${role}.png`)});
        await page.keyboard.press('Escape');
      }
      await page.locator('#wikiViewBtn').click();
      assert.equal(await page.locator('#wikiNavBtn').isVisible(), true);
      await page.locator('#eagleLabViewBtn').click();
      await page.locator('#labPanelReports').waitFor();
      assert.ok((await bounds(page, '#topbarPrimary')).height <= 66);
      await context.close();
      console.log(`PASS ${touch ? 'WebKit' : 'Chromium'} ${role}: ${widths.length} widths, both themes, header/tool controls and navigation`);
    }
    assert.deepEqual(errors, []);
  } catch (error) { console.error(logs); throw error; }
  finally { await browser?.close(); fixture.kill(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
