// Temporary fixture only. No real keys, model requests or student records.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--mock-ai','--mock-openrouter'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',v=>stderr+=v);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr.slice(-2000))),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr.slice(-2000))));fixture.stdout.on('data',v=>{output+=v;for(const line of output.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],shots=process.env.EAGLE_LAB_SCREENSHOT_DIR;
let browser,currentPage;
async function shot(page,name){if(shots){mkdirSync(shots,{recursive:true});await page.screenshot({path:join(shots,`${name}-${touch?'ipad':'desktop'}.png`)});}}
try{
  browser=await (touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  async function account(role){const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1500,height:1000},...(touch?{hasTouch:true,isMobile:true}:{})});await context.addInitScript(role=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(role==='admin'?{adminToken:'agenda-admin'}:role==='teacher'?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',role:'student'}})),role);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(base,{waitUntil:'networkidle'});return{page,context};}
  const {page:admin,context:ac}=await account('admin');currentPage=admin;
  await admin.locator('#roleMenuBtn').click();await admin.locator('#adminSettingsBtn').click();await admin.locator('[data-admin-settings-section=ai]').click();
  const settings=admin.locator('#openRouterSettings');await settings.locator('[data-router-key]').fill('fixture-openrouter-browser-key');
  await settings.locator('[data-router-model=default] option[value="fixture/default"]').waitFor({state:'attached'});
  await settings.locator('[data-router-provider]').selectOption('openrouter');
  for(const [feature,model] of [['default','default'],['grading','grading'],['notebook','notebook'],['explain','explain'],['chat','chat'],['exam_questions','questions']])await settings.locator(`[data-router-model=${feature}]`).selectOption('fixture/'+model);
  await settings.locator('[data-router-save]').click();await settings.locator('[data-router-status]').filter({hasText:'Saved.'}).waitFor();
  assert.equal(await settings.locator('[data-router-key]').inputValue(),'');
  const config=await ac.request.get(base+'/api/config').then(r=>r.text());assert.doesNotMatch(config,/fixture-openrouter-browser-key|ai_openrouter_key/);
  await shot(admin,'openrouter-settings-dark');await admin.evaluate(()=>document.body.classList.add('light-mode'));await shot(admin,'openrouter-settings-light');
  await admin.setViewportSize({width:640,height:1000});assert.equal(await settings.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1),true);await shot(admin,'openrouter-settings-narrow');
  const {page:teacher,context:tc}=await account('teacher');currentPage=teacher;
  await teacher.evaluate(()=>EagleIDE.getContext().openLessonPlanDashboard());await teacher.locator('#teacherDashboardModal [data-view=dash-assignments]').click();await teacher.locator('#newExamBtn').click();
  const builder=teacher.locator('.exam-builder');await builder.locator('[data-format=multiple_choice]').click();
  const editor=teacher.locator('.exam-question-editor');await editor.locator('[data-build-with-ai]').click();
  const ai=teacher.locator('.exam-ai-dialog');await ai.locator('[data-ai-description]').fill('A Python code tracing question.');await ai.locator('[data-ai-code]').check();await ai.locator('[data-ai-focus=analyze]').click();await ai.locator('[data-ai-rigor]').fill('7');
  await ai.locator('[data-ai-build]').click();await ai.locator('[data-ai-key]').filter({hasText:'42'}).waitFor();
  await shot(teacher,'ai-question-proposal');
  await ai.locator('[data-ai-feedback]').fill('simulate provider failure');await ai.locator('[data-ai-revise]').click();await ai.locator('[data-ai-status]').filter({hasText:'credits'}).waitFor();
  assert.equal(await ai.locator('[data-ai-accept]').isEnabled(),true,'An error retains the previous reviewable proposal');
  await ai.locator('[data-ai-feedback]').fill('Clarify the wording.');await ai.locator('[data-ai-revise]').click();await ai.locator('[data-ai-preview]').filter({hasText:'Revised:'}).waitFor();
  await ai.locator('[data-ai-accept]').click();await ai.waitFor({state:'detached'});assert.match(await editor.locator('[name=question]').inputValue(),/Revised:/);assert.equal(await editor.locator('[name=codeSnippet]').inputValue(),'print(6 * 7)');
  await editor.getByRole('button',{name:'Save question',exact:true}).click();
  await builder.locator('[data-remix="0"]').click();assert.equal(await ai.locator('[data-ai-options]').isVisible(),false);await ai.locator('[data-ai-description]').fill('Use an alternate scenario.');await ai.locator('[data-ai-build]').click();await ai.locator('[data-ai-preview]').filter({hasText:'Alternate:'}).waitFor();await ai.locator('[data-ai-accept]').click();
  await builder.locator('.exam-version-list').filter({hasText:'Alternate:'}).waitFor();await shot(teacher,'ai-remix-pool');
  await builder.locator('[data-format=written]').click();await editor.locator('[data-build-with-ai]').click();await ai.locator('[data-ai-description]').fill('Explain a variable.');await ai.locator('[data-ai-build]').click();await ai.locator('[data-ai-proposal]').waitFor();await ai.locator('[data-ai-decline]').click();assert.equal(await ai.locator('[data-ai-proposal]').isVisible(),false);await ai.locator('[data-ai-close]').click();assert.equal(await editor.locator('[name=question]').inputValue(),'');await editor.locator('[data-cancel]').click();
  await builder.locator('[data-close]').click();
  await teacher.locator('#teacherDashboardModal .modal-close-btn').first().click().catch(()=>teacher.evaluate(()=>document.getElementById('teacherDashboardModal').style.display='none'));
  await teacher.locator('#ideViewBtn').click();await teacher.evaluate(()=>EagleIDE.getContext().setEditorSnapshot({code:'print(1)',language:'python',fileName:'ai.py',draft:true}));
  await teacher.locator('#aiTabBtn').click();await teacher.locator('#aiExplainBtn').click();await teacher.locator('#aiOutput').filter({hasText:'OpenRouter browser fixture response.'}).waitFor();assert.equal(await teacher.locator('#aiExplainBtn').isEnabled(),true);
  await teacher.locator('#assistantTabBtn').click();await teacher.locator('#assistantInput').fill('Explain this code');await teacher.locator('#assistantSend').click();await teacher.locator('#assistantChat').filter({hasText:'OpenRouter browser fixture response.'}).waitFor();assert.equal(await teacher.locator('#assistantSend').isEnabled(),true);
  const changed=await ac.request.post(base+'/api/admin/ai/openrouter',{headers:{'X-Admin-Token':'agenda-admin'},data:{provider:'ollama'}});assert.equal(changed.status(),200);
  const local=await tc.request.post(base+'/api/explain',{headers:{'X-Teacher-Token':'agenda-teacher'},data:{classId:'agenda-class',code:'print(1)'}});assert.equal(local.status(),200);assert.equal((await local.json()).text,'AI browser fixture response.');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',providers:['openrouter','ollama']}));
}catch(error){if(currentPage)await shot(currentPage,'openrouter-failure');throw error;}
finally{await browser?.close();fixture.kill();}
