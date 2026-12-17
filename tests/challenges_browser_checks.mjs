// All accounts, progress and AI responses are synthetic and temporary.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute, join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module = process.env.EAGLE_LAB_PLAYWRIGHT_MODULE || 'playwright';
const {chromium, webkit} = await import(isAbsolute(module) ? pathToFileURL(module).href : module);
const fixture = spawn(process.env.EAGLE_LAB_PYTHON || 'python', ['-X','utf8','tests/lesson_plan_browser_fixture.py','--mock-ai'],
  {cwd: new URL('..', import.meta.url), stdio: ['ignore','pipe','pipe']});
let logs = '', browser, page;
fixture.stderr.on('data', c => logs = (logs + c).slice(-7000));
const errors = [], engine = process.env.EAGLE_LAB_TEST_ENGINE === 'webkit' ? 'webkit' : 'chromium';
try {
  const base = await new Promise((resolve, reject) => {
    let output = ''; const timer = setTimeout(() => reject(Error(logs)), 30000);
    fixture.on('error', reject); fixture.on('exit', code => reject(Error(`Fixture exited ${code}: ${logs}`)));
    fixture.stdout.on('data', c => { output += c; for (const line of output.split(/\r?\n/)) try {
      const j = JSON.parse(line); if (j.url) { clearTimeout(timer); resolve(j.url); }
    } catch {} });
  });
  browser = await (engine === 'webkit' ? webkit : chromium).launch({headless: true,
    ...(engine === 'chromium' && process.env.EAGLE_LAB_BROWSER ? {executablePath: process.env.EAGLE_LAB_BROWSER} : {})});
  const ctx = await browser.newContext({viewport: {width: 1440, height: 1000}});
  await ctx.addInitScript(() => sessionStorage.setItem('eagle-auth-session-v1', JSON.stringify({userToken: 'agenda-student', currentUser: {email: 'student@example.test', role: 'student'}})));
  page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message)); page.on('dialog', d => d.accept());
  const health = await ctx.request.get(base+'/health'); assert.equal((await health.json()).ok, true);
  await page.goto(base, {waitUntil: 'networkidle'});
  await page.waitForFunction(() => EagleIDE?.getContext?.().studentClasses?.some(c => c.id === 'agenda-class'));
  await page.locator('#ideViewBtn').click();
  await page.evaluate(() => EagleIDE.getContext().setEditorSnapshot({code: "print('Hello, World!')", language:'python', fileName:'visible-buffer.py'}));
  await page.locator('#runBtn').click();
  await page.locator('#output').filter({hasText: 'Hello, World!'}).waitFor();
  await page.waitForFunction(() => !EagleIDE.getContext().isProgramRunning);
  await page.locator('#aiChallengeTabBtn').click();
  await page.locator('.challenge-library-item').first().waitFor();
  assert.equal(await page.locator('.challenge-library-item').count(), 50);
  await page.locator('#challengeSearch').fill('hello, python'); assert.equal(await page.locator('.challenge-library-item').count(), 1);
  await page.locator('.challenge-library-item').first().click();
  assert.equal(await page.locator('#challengeRequirements li').count(), 3);
  assert.match(await page.locator('#challengeFile').textContent(), /visible-buffer.py/);
  const request = page.waitForResponse(r => r.url().endsWith('/api/challenge/submit') && r.request().method() === 'POST');
  await page.locator('#scoreBtn').click(); const response = await request;
  assert.equal(response.status(), 200, await response.text());
  assert.equal(response.request().postDataJSON().code, "print('Hello, World!')");
  assert.equal(response.request().postDataJSON().fileName, 'visible-buffer.py');
  await page.locator('#challengeScoreValue').filter({hasText:'10 / 10 pts'}).waitFor();
  assert.equal(await page.locator('#challengeFeedback li').count(), 3);
  assert.equal(await page.locator('#scoreBtn').isDisabled(), true);
  // A repeated random roll must show the saved result before a replacement.
  const catalog = await ctx.request.get(base+'/api/challenge/catalog?classId=agenda-class', {headers:{'X-User-Token':'agenda-student'}});
  const hello = (await catalog.json()).challenges[0];
  await page.route('**/api/challenge/random', route => route.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,...hello})}));
  await page.locator('#challengeRollAgain').click();
  await page.locator('#challengeRepeatScore').filter({hasText:'10 / 10 pts'}).waitFor();
  assert.equal(await page.locator('#scoreBtn').isDisabled(), true);
  await page.locator('#challengeRetry').click();
  await page.evaluate(() => window.eagleEditor.setValue("print('unrelated answer')"));
  await page.locator('#scoreBtn').click();
  await page.locator('#challengeScoreValue').filter({hasText:'0 / 10 pts'}).waitFor();
  assert.equal(await page.locator('#challengeFeedback li').count(), 3);
  await page.locator('[data-challenge-view=leaderboard]').click();
  await page.locator('#lbTable tbody tr').filter({hasText:'Jamie Lee'}).waitFor();
  assert.equal(await page.locator('#lbTable thead th').count(), 7);
  for (const key of ['score','bronze','silver','gold','name','placementScore','rank']) {
    await page.locator(`#lbTable th[data-sort=${key}] button`).click();
    assert.notEqual(await page.locator(`#lbTable th[data-sort=${key}]`).getAttribute('aria-sort'), 'none');
  }
  await page.locator('[data-challenge-view=browse]').click(); await page.locator('#challengeSearch').fill('');
  await page.locator('#challengeProgressFilter').selectOption('attempted'); assert.equal(await page.locator('.challenge-library-item').count(), 1);
  assert.match(await page.locator('.challenge-library-item').textContent(), /0 \/ 10 pts/);
  await page.locator('#challengeProgressFilter').selectOption('all'); await page.locator('#challengeDifficulty').selectOption('3');
  assert.equal(await page.locator('.challenge-library-item').count(), 50);
  assert.match(await page.locator('#challengeLevelGuide').textContent(), /Gold 29/);
  await page.locator('#challengeDifficulty').selectOption('2'); assert.match(await page.locator('#challengeLevelGuide').textContent(), /Gold unlocks at level 3/);
  for (const width of [1440,820,390]) for (const light of [false,true]) {
    await page.setViewportSize({width,height:1000}); await page.evaluate(light => document.body.classList.toggle('light-mode',light),light);
    for (const section of ['browse','practice','leaderboard']) {
      await page.locator(`[data-challenge-view=${section}]`).click();
      assert.ok(await page.locator('.challenge-app').evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${section} fits ${width}`);
      assert.equal(await page.locator('.challenge-nav button').first().evaluate(el => getComputedStyle(el).borderRadius), '0px');
      if (process.env.EAGLE_LAB_SCREENSHOT_DIR) {
        mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});
        await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR, `challenges-${section}-${engine}-${width}-${light?'light':'dark'}.png`)});
      }
    }
  }
  // Provider failures retain work and the current result; stale identity responses
  // cannot put private progress back into another account/class context.
  await page.locator('[data-challenge-view=practice]').click(); await page.locator('#challengeRetry').click();
  await page.route('**/api/challenge/submit', route => route.fulfill({status:502,contentType:'application/json',body:JSON.stringify({ok:false,error:'Synthetic AI outage'})}));
  await page.locator('#scoreBtn').click(); await page.locator('#scoreStatus').filter({hasText:'Synthetic AI outage'}).waitFor();
  assert.match(await page.locator('#challengeScoreValue').textContent(), /0 \/ 10 pts/);
  assert.equal(await page.evaluate(() => EagleIDE.getContext().getEditorSnapshot().code), "print('unrelated answer')");
  // Reload restores progress from the server rather than trusting browser scores.
  await page.reload({waitUntil:'networkidle'}); await page.locator('#ideViewBtn').click(); await page.locator('#aiChallengeTabBtn').click();
  await page.locator('.challenge-library-item').first().waitFor(); await page.locator('#challengeProgressFilter').selectOption('attempted');
  assert.match(await page.locator('.challenge-library-item').textContent(), /0 \/ 10 pts/);
  await page.locator('.challenge-library-item').click();
  let releaseRoll, startedRoll;
  const rollGate = new Promise(resolve => releaseRoll = resolve), rollStarted = new Promise(resolve => startedRoll = resolve);
  await page.unroute('**/api/challenge/random');
  await page.route('**/api/challenge/random', async route => { startedRoll(); await rollGate;
    await route.fulfill({contentType:'application/json', body:JSON.stringify({ok:true,...hello})}).catch(()=>{}); });
  await page.locator('#challengeRollAgain').click(); await rollStarted;
  await page.evaluate(() => document.getElementById('signOutBtn').click());
  await page.waitForFunction(() => !!window.EagleIDE?.getContext && !window.EagleIDE.getContext().USER_TOKEN); releaseRoll();
  await page.waitForFunction(() => document.getElementById('challengeScoreValue').textContent === '');
  assert.equal(await page.locator('#challengeTask').getAttribute('hidden'), '');
  assert.equal(await page.locator('#challengeLibrary .challenge-library-item').count(), 0);
  for (const staff of [false,true]) {
    const staffContext = await browser.newContext();
    await staffContext.addInitScript(admin => sessionStorage.setItem('eagle-auth-session-v1', JSON.stringify(admin ? {adminToken:'agenda-admin'} :
      {teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}})), staff);
    const staffPage = await staffContext.newPage(); staffPage.on('pageerror',e=>errors.push(e.message));
    await staffPage.goto(base,{waitUntil:'networkidle'}); await staffPage.locator('#ideViewBtn').click(); await staffPage.locator('#aiChallengeTabBtn').click();
    await staffPage.locator('.challenge-library-item').first().waitFor(); await staffPage.locator('.challenge-library-item').first().click();
    assert.match(await staffPage.locator('#challengeAccountStatus').textContent(), /Staff preview/);
    assert.equal(await staffPage.locator('#scoreBtn').isDisabled(),true); await staffContext.close();
  }
  assert.deepEqual(errors, []);
  console.log(`PASS ${engine}: Python execution, editor submission, feedback, repeats/replacements, filters, medals, sorting, outage, reload, stale logout responses, staff preview and desktop/tablet/mobile themes`);
} catch (error) {
  console.error(logs); console.error('Page errors:',errors);
  console.error('Status:',await page?.locator('#scoreStatus').textContent({timeout:1000}).catch(()=>'')); throw error;
} finally { await browser?.close(); fixture.kill(); }
