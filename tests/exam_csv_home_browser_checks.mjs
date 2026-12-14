// Temporary accounts only; no real AI requests, student data or server state.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--mock-ai'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let logs='',browser,page;fixture.stderr.on('data',chunk=>logs=(logs+chunk).slice(-3000));
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
try{
  const base=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error(logs)),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code)));fixture.stdout.on('data',c=>{text+=c;for(const line of text.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
  browser=await(touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1440,height:1000},hasTouch:touch,isMobile:touch});
  async function api(path,data,headers=th){const r=await context.request.fetch(base+path,{method:data?'POST':'GET',headers,data}),j=await r.json();assert.equal(r.status(),200,JSON.stringify(j));return j;}
  async function account(teacher){const p=await context.newPage();await p.addInitScript(teacher=>{Object.defineProperty(navigator,'platform',{value:'Linux x86_64'});sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(teacher?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',role:'student'}}));},teacher);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.goto(base,{waitUntil:'networkidle'});await p.waitForFunction(()=>EagleIDE?.getContext?.().TEACHER_TOKEN||EagleIDE?.getContext?.().USER_TOKEN);return p;}
  const teacher=page=await account(true);await teacher.waitForFunction(()=>EagleIDE.getContext().teacherClasses?.some(c=>c.id==='agenda-class'));await teacher.evaluate(()=>ExamBuilder.open(null,{classId:'agenda-class'}));const builder=teacher.locator('.exam-builder');await builder.locator('[data-name]').fill('CSV browser exam');await builder.locator('[data-topics]').fill('Numbers');await builder.locator('[data-date]').fill('2026-12-13');
  const downloaded=teacher.waitForEvent('download');await builder.locator('[data-csv-template]').click();assert.equal((await downloaded).suggestedFilename(),'exam-questions-template.csv');
  const template=await context.request.get(base+'/api/exams/questions/template.csv',{headers:th});assert.equal(template.status(),200);const csv=await template.body();
  await builder.locator('[data-csv-file]').setInputFiles({name:'questions.csv',mimeType:'text/csv',buffer:csv});const dialog=builder.locator('dialog');await dialog.waitFor({timeout:8000});assert.equal(await dialog.locator('ol li').count(),7);assert.equal(await builder.locator('.exam-pool-card').count(),0);await dialog.locator('[data-cancel-csv]').click();assert.equal(await builder.locator('.exam-pool-card').count(),0);
  await builder.locator('[data-csv-file]').setInputFiles({name:'questions.csv',mimeType:'text/csv',buffer:csv});await builder.locator('[data-accept-csv]').click();assert.equal(await builder.locator('.exam-pool-card').count(),7);
  await builder.locator('[data-csv-file]').setInputFiles({name:'invalid.csv',mimeType:'text/csv',buffer:Buffer.from('type,question,points\nwritten,Bad,nope')});await builder.locator('[data-save-state]').filter({hasText:'Line 2'}).waitFor();assert.equal(await builder.locator('.exam-pool-card').count(),7);
  for(const width of [390,820,1440]){await teacher.setViewportSize({width,height:1000});assert.ok(await builder.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'CSV tools fit '+width);}
  await builder.locator('[data-save]').click();await builder.waitFor({state:'detached'});
  const student=page=await account(false);await student.waitForFunction(()=>EagleIDE.getContext().studentClasses?.some(c=>c.id==='agenda-class'));await student.locator('#studentLessonPlanSection').waitFor();
  let requests=0,release;const gate=new Promise(resolve=>release=resolve);await student.route('**/api/classes/*/lesson-plans',async route=>{requests++;await gate;await route.continue();});
  const requested=student.waitForRequest(r=>r.url().includes('/api/classes/')&&r.url().includes('/lesson-plans'));const loading=student.evaluate(()=>Promise.all([LessonPlans.loadHomePlan(),LessonPlans.loadHomePlan(),LessonPlans.loadHomePlan()]));await requested;await new Promise(resolve=>setTimeout(resolve,100));assert.equal(requests,1,'Identical pending agenda requests coalesce');release();await loading;await student.unroute('**/api/classes/*/lesson-plans');assert.notEqual(await student.locator('#studentLessonPlanStatus').textContent(),'Loading lesson plan…');
  assert.deepEqual(errors,[]);console.log(`PASS ${touch?'WebKit':'Chromium'} CSV template, preview/cancel/accept/errors/save, responsive builder and coalesced agenda requests`);
}catch(error){console.error(logs);console.error('Browser status:',await page?.locator('[data-save-state]').textContent({timeout:1000}).catch(()=>''));console.error('Page errors:',errors);throw error;}finally{await browser?.close();fixture.kill();}
