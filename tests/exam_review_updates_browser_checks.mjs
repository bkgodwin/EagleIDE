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
  const questions=[
    {id:'code',type:'coding_response',question:'Print two.',points:1,codeLanguage:'python',solutionExplanation:'print(2)'},
    {id:'written',type:'written',question:'Describe two.',points:1,solutionExplanation:'Two is one plus one.'},
    {id:'choice',type:'multiple_choice',question:'Select two.',points:1,options:['Two','One'],correctAnswer:0},
    {id:'blank',type:'fill_blank',question:'One plus one is ___.',points:1,acceptedAnswers:['two','2']}
  ];
  const {assignment:a}=await api('/api/assignments/create',{name:'Review and refresh checks',examTopics:'Numbers',classId:'agenda-class',assignmentType:'exam',examDate:'2026-12-09',examPauseOnViolation:false,quiz:{questions}});
  const teacher=page=await account(true);
  await teacher.evaluate(a=>ExamBuilder.open(a),a);
  await teacher.locator('[data-format=coding_response]').click();
  const editor=teacher.locator('.exam-question-editor');await editor.locator('[name=solutionExplanation]').fill('print(2)');
  let request;
  await teacher.route('**/api/exams/questions/ai',async route=>{request=route.request().postDataJSON();await route.fulfill({json:{ok:true,question:{id:'proposal',type:'coding_response',question:'Print two.',points:1,codeLanguage:'python',starterCode:'',solutionExplanation:'print(2)'},answerGuide:'Print the number two.'}});});
  await editor.locator('[data-build-with-ai]').click();const ai=teacher.locator('.exam-ai-dialog');
  await ai.locator('[data-ai-description]').fill('Print the number two.');await ai.locator('[data-ai-length]').fill('1');await ai.locator('[data-ai-build]').click();
  await ai.locator('[data-ai-accept]').click();assert.equal(request.questionLength,1);assert.equal(await editor.locator('[name=solutionExplanation]').inputValue(),'print(2)');
  await editor.getByRole('button',{name:'Save question',exact:true}).click();await teacher.locator('.exam-question-editor').waitFor({state:'detached'});
  await teacher.locator('[data-bulk-open]').click();assert.equal(await teacher.locator('[data-bulk-length]').inputValue(),'2');await teacher.locator('[data-bulk-length]').fill('5');assert.match(await teacher.locator('[data-bulk-length-label]').textContent(),/Full paragraph/);await teacher.locator('[data-bulk-close]').click();
  await teacher.locator('.exam-builder [data-close]').click();
  await teacher.evaluate(a=>ExamUI.preview({assignmentId:a.id}),a);
  await teacher.locator('[data-report-section=written] textarea').fill('Retain this preview draft.');await teacher.evaluate(()=>EagleLab.getState().report.save());
  await teacher.reload({waitUntil:'networkidle'});await teacher.locator('.lab-exam-gate').waitFor();assert.equal(await teacher.evaluate(()=>LabExams.isPaused()),true);
  await teacher.locator('.lab-exam-gate button').first().click();await teacher.locator('.exam-student-sidebar').waitFor();
  assert.equal(await teacher.locator('[data-report-section=written] textarea').inputValue(),'Retain this preview draft.');
  await teacher.reload({waitUntil:'networkidle'});await teacher.locator('[data-end-preview]').waitFor();
  const ended=teacher.waitForResponse(r=>r.request().method()==='DELETE'&&r.url().includes('/api/exams/preview/'));await teacher.locator('[data-end-preview]').click();await ended;await teacher.waitForFunction(()=>!LabExams.isActive());
  await teacher.evaluate(a=>EagleFeatures.openExamDashboard(a),a);const monitor=teacher.locator('.lab-exam-dashboard');
  await monitor.locator('.exam-control-group').filter({hasText:'Attempts & preview'}).locator('summary').click();await monitor.locator('[data-class-attempts]').fill('2');await monitor.locator('[data-exam-action=set_attempts]').click();await monitor.locator('[data-status]').filter({hasText:'Class attempt limit updated'}).waitFor();
  assert.equal((await api(`/api/lab-exams/${a.id}/teacher?summary=1`)).attemptLimit,2);await api(`/api/lab-exams/${a.id}/teacher`,{action:'open'});
  const student=page=await account(false);await student.bringToFront();await student.evaluate(a=>EagleFeatures.openLabReport(a.id,a),a);const root=student.locator('.lab-exam-document');await root.locator('.exam-student-sidebar').waitFor();
  assert.equal(await root.locator('.exam-review-solution').count(),0);const bubble=root.locator('.lab-report-options input').first();assert.equal((await bubble.boundingBox()).width,30);assert.ok((await bubble.locator('..').boundingBox()).height>=52);
  assert.deepEqual(await root.locator('[data-exam-font] option').evaluateAll(items=>items.map(item=>item.value)),['arial','verdana','times','georgia','trebuchet']);
  await root.locator('[data-exam-eliminate]').first().click();
  for(const light of [false,true]){await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);const style=await root.locator('.is-eliminated label > span').evaluate(el=>({color:getComputedStyle(el).color,opacity:getComputedStyle(el).opacity,decoration:getComputedStyle(el).textDecorationLine}));assert.equal(style.color,'rgb(243, 108, 120)');assert.equal(style.opacity,'0.65');assert.match(style.decoration,/line-through/);}
  const start=await api(`/api/lab-exams/${a.id}/session`,{action:'heartbeat',clientId:await student.evaluate(()=>LabExams.clientId())},sh);
  const answer=[{questionId:'code',answer:'print("original")'},{questionId:'written',answer:'Original written response.'},{questionId:'choice',answer:0},{questionId:'blank',answer:'two'}];
  await api('/api/quiz/submit',{assignmentId:a.id,quizResponses:answer},{...sh,'X-Exam-Client':await student.evaluate(()=>LabExams.clientId())});await student.evaluate(()=>{EagleLab.getState().report.cancel();LabExams.finished();});
  const gradedRoster=await api(`/api/lab-exams/${a.id}/teacher?summary=1`);let revision=gradedRoster.students.find(s=>s.email==='student@example.test').attempts.at(-1).gradingRevision||0;for(const questionId of ['code','written']){const result=await api(`/api/lab-exams/${a.id}/grade`,{email:'student@example.test',attemptId:start.attempt.id,questionId,score:1,revision});revision=result.revision;}
  await teacher.bringToFront();await monitor.locator('[data-refresh]').click();await monitor.locator('[data-email="student@example.test"] [data-student-review]').click();await monitor.locator('.exam-review-solution .hljs-number').waitFor();
  assert.match((await monitor.locator('.exam-review-solution').allTextContents()).join(' '),/Two is one plus one/);
  const aiGraded=teacher.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/ai-grade'));await monitor.locator('[data-ai-all]').click();const aiResult=await aiGraded;assert.equal(aiResult.status(),200,await aiResult.text());await monitor.locator('[data-status]').filter({hasText:'AI scores saved'}).waitFor();
  const manual=monitor.locator('[data-report-section=written] .quiz-manual-score');assert.equal(await manual.inputValue(),'0.5');await manual.fill('1');const manualSaved=teacher.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes('/grade'));await manual.press('Tab');assert.equal((await manualSaved).status(),200);
  await monitor.locator('[data-exam-action=close]').click();await monitor.locator('[data-status]').filter({hasText:'The class exam is closed.'}).waitFor();
  await monitor.locator('.exam-control-group').filter({hasText:'Publish results'}).locator('summary').click();
  for(const include of [false,true]){
    await monitor.locator('[data-exam-action=release_test]').click();const dialog=teacher.locator('.exam-review-release-dialog');await dialog.waitFor();const released=teacher.waitForResponse(r=>r.request().method()==='POST'&&r.url().includes(`/api/lab-exams/${a.id}/teacher`));await dialog.locator(`[value=${include?'solutions':'questions'}]`).click();const releaseResponse=await released;assert.equal(releaseResponse.request().postDataJSON().includeSolutions,include);await monitor.locator('[data-status]').filter({hasText:'available for student review'}).waitFor();
    const review=await api(`/api/lab-exams/${a.id}/review`,null,sh);assert.equal(review.solutionsReleased,include);
    await student.bringToFront();await student.evaluate(a=>EagleFeatures.openLabReport(a.id,a,{review:true}),a);const view=student.locator('.lab-report-overlay');await view.waitFor();
    assert.equal(await view.locator('.exam-review-solution').count(),include?4:0);assert.equal(await view.locator('.exam-review-correct').count(),include?1:0);assert.equal(await view.locator('[data-report-section=written] .exam-original-text').innerText(),'Original written response.');
    if(include){
      assert.equal(await view.locator('.exam-review-solution .hljs-number').count(),1);
      for(const width of [390,820,1440]){
        await student.setViewportSize({width,height:1000});await student.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        for(const light of [false,true]){
          await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
          const panel=await view.locator('.lab-report-window').boundingBox();assert.ok(panel.x+panel.width<=width+1,'Review panel fits '+JSON.stringify({width,panel}));const heading=await view.locator('.lab-report-window > header h2').boundingBox();assert.ok(heading.width>=200,'Review title has room at '+width);
          assert.ok(await view.locator('.lab-report-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Review fits viewport at '+width);
        }
      }
      await student.setViewportSize({width:touch?820:1440,height:1000});await student.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if(process.env.EAGLE_LAB_SCREENSHOT_DIR){
        mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});
        await student.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`solutions-${touch?'webkit':'chromium'}.png`)});
        await view.locator('[data-report-section=code] .exam-review-solution').scrollIntoViewIfNeeded();
        await student.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`solution-code-${touch?'webkit':'chromium'}.png`)});
      }
    }
    await view.locator('[data-report-close]').first().click();await teacher.bringToFront();
  }
  assert.deepEqual(errors,[]);console.log(`PASS ${touch?'WebKit':'Chromium'} solution authoring, AI length, preview refresh/resume/exit, class attempts, review choices, highlighted solutions and choice controls`);
}catch(error){console.error(logs);if(page&&process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`updates-failure-${touch?'webkit':'chromium'}.png`)}).catch(()=>{});}throw error;}
finally{await browser?.close();fixture.kill();}
