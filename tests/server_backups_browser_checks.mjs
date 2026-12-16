// Opt-in, synthetic deployment only. Exercises the real OS pause and public front.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module = process.env.EAGLE_PLAYWRIGHT_MODULE || 'playwright';
const {chromium, webkit} = await import(module.includes(':') ? pathToFileURL(module).href : module);
const fixture = spawn(process.env.EAGLE_LAB_PYTHON || 'python', ['tests/lesson_plan_browser_fixture.py', '--lab', '--server-backups', '--backup-link-log'], {cwd: new URL('..', import.meta.url), detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']});
let browser, logs = '', base;
fixture.stderr.on('data', chunk => {logs = (logs + chunk).slice(-6000);});
const touch = process.env.EAGLE_LAB_TEST_ENGINE === 'webkit';
try {
  base = await new Promise((resolve, reject) => {
    let output = ''; const timer = setTimeout(() => reject(Error('Fixture timeout: ' + logs)), 35000);
    fixture.on('error', reject); fixture.on('exit', code => reject(Error('Fixture exited ' + code + ': ' + logs)));
    fixture.stdout.on('data', chunk => {output += chunk; for (const line of output.split(/\r?\n/)) try {const row = JSON.parse(line); if (row.url) {clearTimeout(timer); resolve(row.url);}} catch {}});
  });
  browser = await (touch ? webkit : chromium).launch({headless: true, ...(!touch && process.env.EAGLE_LAB_BROWSER ? {executablePath: process.env.EAGLE_LAB_BROWSER} : {})});
  const context = await browser.newContext({viewport: {width: 1440, height: 1000}}), errors = [];
  await context.addInitScript(() => sessionStorage.setItem('eagle-auth-session-v1', JSON.stringify({adminToken: 'agenda-admin'})));
  const admin = await context.newPage(); admin.on('pageerror', error => errors.push(error.message)); admin.on('dialog', dialog => dialog.accept());
  await admin.goto(base, {waitUntil: 'networkidle'});
  await admin.locator('#roleMenuBtn').click(); await admin.locator('#adminSettingsBtn').click(); await admin.locator('[data-admin-settings-section="backups"]').click();
  await admin.locator('#backupNow:not([disabled])').waitFor();
  assert.match(await admin.locator('#backupTiming').textContent(), /Not measured yet/);
  await admin.locator('#backupKeep').fill('2'); await admin.locator('#backupSave').click();
  await admin.waitForFunction(() => document.querySelector('#backupSave').disabled);
  const settings = await context.request.get(base + '/api/admin/backups', {headers: {'X-Admin-Token': 'agenda-admin'}});
  assert.equal((await settings.json()).settings.keep, 2);
  await admin.evaluate(() => {const input = document.createElement('textarea'); input.id = 'backupDraftProbe'; input.value = 'Unsaved classroom work'; document.body.append(input);});
  const standby = admin.locator('#backupStandby');
  await admin.locator('#backupNow').click(); await standby.waitFor({timeout: 15000});
  assert.match(await standby.textContent(), /Backup in progress\. Please Standby/);
  const blocked = await context.request.post(base + '/api/files/create', {data: {name: 'should-not-exist.py'}, headers: {'X-User-Token': 'agenda-student'}});
  assert.equal(blocked.status(), 503); assert.equal((await blocked.json()).backup_in_progress, true);
  const publicState = await (await context.request.get(base + '/api/backup/status')).json();
  assert.equal(publicState.active, true); assert.equal('backups' in publicState, false);
  const newcomer = await context.newPage(); await newcomer.goto(base, {waitUntil: 'domcontentloaded'});
  assert.match(await newcomer.locator('h1').textContent(), /Backup in progress/);
  for (const light of [false, true]) for (const width of [390, 820, 1440]) {
    await admin.setViewportSize({width, height: 900}); await admin.evaluate(light => document.body.classList.toggle('light-mode', light), light);
    if (await standby.count()) {
      assert.ok(await standby.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
      if (process.env.EAGLE_LAB_SCREENSHOT_DIR) {mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR, {recursive: true}); await admin.screenshot({path: join(process.env.EAGLE_LAB_SCREENSHOT_DIR, `backup-${touch ? 'webkit' : 'chromium'}-${width}-${light ? 'light' : 'dark'}.png`)});}
    }
  }
  await standby.waitFor({state: 'detached', timeout: 60000});
  assert.equal(await admin.locator('#backupDraftProbe').inputValue(), 'Unsaved classroom work');
  await admin.waitForFunction(() => document.querySelector('#backupTiming').textContent.includes('seconds'));
  const listed = await (await context.request.get(base + '/api/admin/backups', {headers: {'X-Admin-Token': 'agenda-admin'}})).json();
  assert.equal(listed.backups.length, 1, JSON.stringify(listed)); assert.equal(listed.backups[0].kind, 'forced');
  assert.ok(listed.estimated_seconds > 0); assert.ok(listed.backups[0].bytes > 0);
  assert.equal(listed.backups[0].links_count, 384); assert.equal(listed.backups[0].link_accounts, 128);
  await admin.locator('#backupLinkSummary').click();
  await admin.waitForFunction(() => document.querySelector('#backupLinkPage').textContent.includes('1–100 of 384'));
  for (const offset of [101,201,301]) {
    await admin.locator('#backupLinkNext').click();
    await admin.waitForFunction(offset => document.querySelector('#backupLinkPage').textContent.startsWith(offset + '–'), offset);
  }
  assert.match(await admin.locator('#backupLinkRows').textContent(), /link_test_127/);
  assert.equal(listed.backups[0].path_issue_count,128);
  await admin.locator('#backupPathDetails > summary').click();
  await admin.waitForFunction(() => document.querySelector('#backupPathPage').textContent.includes('1–100 of 128'));
  await admin.locator('#backupPathNext').click();
  await admin.waitForFunction(() => document.querySelector('#backupPathPage').textContent.includes('101–128 of 128'));
  assert.match(await admin.locator('#backupPathRows').textContent(),/link_test_127/);
  await admin.locator('#backupPathSearch').fill('link_test_127');
  await admin.waitForFunction(() => document.querySelector('#backupPathPage').textContent.includes('1–1 of 1'));
  await admin.locator('#backupLinkSearch').fill('link_test_127');
  await admin.waitForFunction(() => document.querySelector('#backupLinkPage').textContent.includes('1–3 of 3'));
  assert.match(await admin.locator('#backupLinkRows').textContent(), /link_test_127/);
  assert.equal((await context.request.get(base + '/backups/' + listed.backups[0].name)).status(), 404);
  assert.equal((await context.request.delete(base + '/api/admin/backups', {headers: {'X-Admin-Token': 'agenda-admin'}, data: {name: listed.backups[0].name}})).status(), 409);
  await admin.setViewportSize({width: 390, height: 900}); assert.ok(await admin.locator('#backupsPane').evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  await admin.locator('#backupNow').click(); await standby.waitFor();
  assert.match(await standby.textContent(), /Estimated total/);
  await standby.waitFor({state: 'detached', timeout: 60000});
  await admin.waitForFunction(() => document.querySelectorAll('#backupList tr').length === 2);
  await admin.locator('#backupList tr').filter({hasText: listed.backups[0].name}).getByRole('button', {name: 'Delete', exact: true}).click();
  await admin.waitForFunction(() => document.querySelectorAll('#backupList tr').length === 1);
  assert.deepEqual(errors, []);
  console.log('PASS: complete backup with exact distinct filenames, 128 compatibility warnings and 384 inert links, both paged/searchable reports, OS pause, retained drafts and responsive admin.');
} catch (error) {console.error(logs); throw error;}
finally {
  await browser?.close();
  if (process.platform === 'win32') await new Promise(resolve => {const stop = spawn('taskkill', ['/PID', String(fixture.pid), '/T', '/F'], {stdio: 'ignore'}); stop.on('exit', resolve); stop.on('error', resolve);});
  else try {process.kill(-fixture.pid, 'SIGKILL');} catch {}
}
