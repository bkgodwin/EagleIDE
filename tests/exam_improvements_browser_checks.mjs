// Synthetic accounts, local assets and a mocked provider only.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--mock-ai'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let logs='',browser,page;
fixture.stderr.on('data',c=>logs=(logs+c).slice(-3000));
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
try{
  const base=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error(logs)),30000);fixture.on('error',reject);fixture.stdout.on('data',c=>{text+=c;for(const line of text.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
  browser=await(touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1440,height:1000},hasTouch:touch,isMobile:touch});
  await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  async function api(path,data,headers=th){const r=await context.request.fetch(base+path,{method:data?'POST':'GET',headers,data});const j=await r.json();assert.equal(r.status(),200,JSON.stringify(j));return j;}
  async function account(teacher){const p=await context.newPage();await p.addInitScript(teacher=>{Object.defineProperty(navigator,'platform',{value:'Linux x86_64'});sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(teacher?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',role:'student'}}));},teacher);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.goto(base,{waitUntil:'networkidle'});await p.waitForFunction(()=>EagleIDE?.getContext?.().TEACHER_TOKEN||EagleIDE?.getContext?.().USER_TOKEN);return p;}
  assert.equal((await context.request.get(base+'/health')).status(),200);
  const questions=[{id:'choice',type:'multiple_choice',question:'Which snippet prints two?',options:['Two','Three'],correctAnswer:0,points:2},
    {id:'essay',type:'written',question:'Explain addition.',points:2},
    {id:'code',type:'coding_response',question:'Print two.',codeLanguage:'python',points:2}];
  const created=await api('/api/exams/save',{name:'Shared grading improvements',examTopics:'Addition and Python',classIds:['agenda-class','agenda-section'],batchId:'e'.repeat(32),examDate:'2026-12-10',examPauseOnViolation:false,quiz:{questions}});
  const [first,second]=created.assignments;
  const teacher=page=await account(true);await teacher.waitForFunction(()=>EagleIDE.getContext().teacherClasses?.length>=2);
  await teacher.evaluate(id=>ExamBuilder.open({id}),first.id);
  const builder=teacher.locator('.exam-builder');
  assert.equal(await builder.locator('[data-exam-class]:checked').count(),2);
  await builder.locator('[data-edit="0"]').click();
  const editor=teacher.locator('.exam-question-editor');
  await editor.locator('[data-choice-format="0"]').selectOption('python');
  await editor.locator('[data-choice-text="0"]').fill('for n in [2]:\n    print(n)');
  await editor.locator('[data-choice-format="1"]').selectOption('javascript');
  await editor.locator('[data-choice-text="1"]').fill('for (const n of [3]) {\n  console.log(n);\n}');
  await editor.locator('.lab-section-preview .lab-code-block .hljs-keyword').first().waitFor();
  await editor.locator('button[type=submit]').click();await editor.waitFor({state:'detached'});
  await builder.locator('[data-name]').fill('Linked class edit');await builder.locator('[data-save]').click();await builder.waitFor({state:'detached'});
  for(const member of [first,second]){
    const current=(await api('/api/exams/'+member.id+'/authoring')).assignment;
    assert.equal(current.name,'Linked class edit');assert.equal(current.classIds.length,2);
    assert.equal(current.quiz.questions[0].options.length,2);
    assert.match(current.quiz.questions[0].options[0],/```python\nfor n in \[2\]:\n    print\(n\)/);
  }
  await teacher.evaluate(id=>ExamBuilder.open({id}),second.id);
  assert.equal(await builder.locator('[data-exam-class]:checked').count(),2);
  await builder.locator('[data-close]').click();
  const a=(await api('/api/exams/'+first.id+'/authoring')).assignment;
  await api(`/api/lab-exams/${a.id}/teacher`,{action:'open'});
  const student=page=await account(false);await student.evaluate(a=>EagleFeatures.openLabReport(a.id,a),a);
  await student.locator('.exam-student-sidebar').waitFor();
  await student.locator('[data-report-section=choice] .lab-code-block .hljs-keyword').first().waitFor();
  assert.equal(await student.locator('[data-report-section=choice] .lab-report-options input').count(),2);
  const clientId=await student.evaluate(()=>LabExams.clientId());
  const start=await api(`/api/lab-exams/${a.id}/session`,{action:'heartbeat',clientId},sh);
  await api('/api/quiz/submit',{assignmentId:a.id,quizResponses:[{questionId:'choice',answer:0},{questionId:'essay',answer:'Combine two numbers.'},{questionId:'code',answer:'print(2)'}]},{...sh,'X-Exam-Client':clientId});
  await student.evaluate(()=>{EagleLab.getState().report.cancel();LabExams.finished();});
  await teacher.bringToFront();page=teacher;await teacher.evaluate(a=>EagleFeatures.openExamDashboard(a),a);
  const monitor=teacher.locator('.lab-exam-dashboard'),card=monitor.locator('[data-email="student@example.test"]');
  await card.waitFor();assert.equal(await card.locator('.is-scored').count(),0);
  await monitor.locator('[data-view=insights]').click();await monitor.locator('[data-score-plot] svg').waitFor();
  await monitor.locator('[data-view=students]').click();await card.locator('[data-student-review]').click();
  const requests=[];let inFlight=0,maxInFlight=0;
  await teacher.route('**/ai-grade',async route=>{requests.push(route.request().postDataJSON());inFlight++;maxInFlight=Math.max(maxInFlight,inFlight);await new Promise(resolve=>setTimeout(resolve,100));await route.continue();inFlight--;});
  await monitor.locator('[data-ai-all]').click();
  await monitor.locator('[data-status]').filter({hasText:'AI scores saved. Review'}).waitFor({timeout:60000});
  assert.equal(requests.length,2);assert.equal(maxInFlight,1);assert.deepEqual(new Set(requests.map(r=>r.questionId)),new Set(['essay','code']));assert.equal(requests[1].revision,requests[0].revision+1);
  let state=await api(`/api/lab-exams/${a.id}/teacher?summary=1`);
  assert.equal(state.students.find(s=>s.email==='student@example.test').attempts.at(-1).fullyScored,true);
  await monitor.locator('[data-view=students]').click();await card.locator('.exam-monitor-badge.is-scored').waitFor();
  assert.equal(await card.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(43, 175, 114)');
  await monitor.locator('[data-class-curve]').click();const curve=teacher.locator('.exam-policy-dialog');
  await curve.locator('[data-curve-strategy]').selectOption('additive');await curve.locator('[data-curve-amount]').fill('10');
  await curve.locator('[data-curve-preview]').click();await curve.locator('[data-curve-impact]').filter({hasText:'fully scored students'}).waitFor();
  await curve.locator('[data-curve-apply]').click();await curve.waitFor({state:'detached'});
  state=await api(`/api/lab-exams/${a.id}/teacher?summary=1`);
  const attempt=state.students.find(s=>s.email==='student@example.test').attempts.at(-1);
  assert.equal(attempt.percent,attempt.rawPercent+10);
  assert.equal((await api(`/api/lab-exams/${second.id}/teacher?summary=1`)).curve.strategy,'none');
  await monitor.locator('[data-view=insights]').click();await monitor.locator('[data-score-plot] svg .exam-score-point').waitFor();
  assert.match(await monitor.locator('[data-insight-summary]').textContent(),new RegExp(attempt.percent.toFixed(1).replace('.','\\.')+'%'));
  const initialStats=await monitor.locator('[data-insight-summary]').textContent();
  for(let i=0;i<3;i++){await monitor.locator('[data-view=students]').click();await monitor.locator('[data-view=insights]').click();assert.equal(await monitor.locator('[data-score-plot] svg').count(),1);assert.equal(await monitor.locator('[data-insight-summary]').textContent(),initialStats);}
  for(const theme of ['light','dark'])for(const width of [1440,390]){
    await teacher.evaluate(light=>document.body.classList.toggle('light-mode',light),theme==='light');await teacher.setViewportSize({width,height:1000});
    await teacher.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const size=await monitor.evaluate(el=>({scroll:el.scrollWidth,client:el.clientWidth}));assert.ok(size.scroll<=size.client+1,JSON.stringify(size));
    assert.ok(await monitor.locator('[data-score-plot] svg').isVisible());
    if(process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await teacher.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`improvements-${touch?'webkit':'chrome'}-${theme}-${width}.png`)});}
  }
  assert.deepEqual(errors,[]);console.log(`PASS ${touch?'WebKit':'Chromium'} linked class edits, multi-line highlighted code choices, optional solutions, sequential manual grading, Scored cards, class-local curves and cached responsive insights`);
}catch(error){console.error(logs);if(page&&process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`improvements-failure-${touch?'webkit':'chrome'}.png`)}).catch(()=>{});}throw error;}
finally{await browser?.close();fixture.kill();}
