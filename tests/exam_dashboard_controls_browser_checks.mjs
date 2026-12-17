// Isolated teacher session controls and student original-answer/solution review.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {isAbsolute,join} from 'node:path';
import {mkdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const moduleName=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--mock-ai'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',x=>stderr+=x);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr)),30000);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr)));fixture.stdout.on('data',x=>{output+=x;for(const line of output.split(/\r?\n/))try{const value=JSON.parse(line);if(value.url){clearTimeout(timer);resolve(value.url);}}catch{}});});
let browser;const errors=[],shots=process.env.EAGLE_LAB_SCREENSHOT_DIR;
try {
  browser=await chromium.launch({headless:true,...(process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  async function account(teacher) {
    const context=await browser.newContext({viewport:{width:1500,height:1000}});
    await context.addInitScript(teacher=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(teacher?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}})),teacher);
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(base,{waitUntil:'networkidle'});
    return {page,context};
  }
  const {page:teacher,context:tc}=await account(true),th={'X-Teacher-Token':'agenda-teacher'};
  async function post(path,data) {const r=await tc.request.post(base+path,{headers:th,data});assert.equal(r.status(),200,await r.text());return r.json();}
  const {assignment}=await post('/api/assignments/create',{classId:'agenda-class',name:'Clear exam review',examTopics:'Numbers',assignmentType:'exam',examPauseOnViolation:false,examDate:'2026-12-17',examQuestionCount:4,quiz:{questions:[
    {id:'written',type:'written',question:'Explain two.',points:2,solutionExplanation:'Two is one plus one.'},
    {id:'code',type:'coding_response',question:'Print two.',points:2,codeLanguage:'python',solutionExplanation:'print(2)'},
    {id:'choice',type:'multiple_choice',question:'Select two.',points:1,options:['Two','Nine'],correctAnswer:0},
    {id:'blank',type:'fill_blank',question:'One plus one is ___.',points:1,acceptedAnswers:['2']}
  ]}});
  const endpoint='/api/lab-exams/'+assignment.id;
  await teacher.evaluate(a=>EagleFeatures.openExamDashboard(a),assignment);
  const monitor=teacher.locator('.lab-exam-dashboard');await monitor.waitFor();
  await monitor.locator('[data-exam-action=open]').click();await monitor.locator('[data-status]').filter({hasText:'The class exam is open.'}).waitFor();
  const {page:student}=await account(false);await student.evaluate(()=>StudentDashboard.open());await student.locator('[data-view=student-dash-exams]').click();
  const pane=student.locator('#studentExamsPane');await pane.locator('.student-exam-card').waitFor();
  await pane.locator('[data-exam-search]').fill('missing');assert.equal(await pane.locator('.student-exam-card').count(),0);
  await pane.locator('[data-exam-search]').fill('Clear');
  if(shots){
    mkdirSync(shots,{recursive:true});
    for(const width of [1500,390])for(const light of [false,true]){
      await student.setViewportSize({width,height:1000});await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
      await student.screenshot({path:join(shots,`student-exams-${width}-${light?'light':'dark'}.png`)});
    }
    await student.setViewportSize({width:1500,height:1000});await student.evaluate(()=>document.body.classList.remove('light-mode'));
  }
  await pane.getByRole('button',{name:'Start exam',exact:true}).click();
  const root=student.locator('.lab-exam-document');await root.waitFor();
  await root.locator('[data-report-section=written] textarea').fill('My original written answer.');
  await root.locator('[data-report-section=code] .CodeMirror').evaluate(el=>el.CodeMirror.setValue('print("original code")'));
  await root.locator('[data-report-section=blank] input').fill('3');
  await root.locator('[data-report-section=choice] label').filter({hasText:'Nine'}).locator('input').check();
  await teacher.bringToFront();await monitor.locator('[data-exam-action=pause_all]').click();
  await monitor.locator('[data-class-state]').filter({hasText:'Class paused'}).waitFor();
  await student.bringToFront();await student.locator('.lab-exam-gate').waitFor();
  await teacher.bringToFront();await monitor.locator('[data-exam-action=resume_all]').click();
  await monitor.locator('[data-status]').filter({hasText:'Class pause ended.'}).waitFor();
  await student.bringToFront();await student.locator('.lab-exam-gate button').first().click();
  await student.locator('.lab-exam-gate').waitFor({state:'hidden'});
  assert.equal(await root.locator('[data-report-section=written] textarea').inputValue(),'My original written answer.');
  await root.locator('[data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());
  await student.locator('.exam-receipt-dialog button').click();
  await teacher.bringToFront();await monitor.locator('[data-refresh]').click();
  const second=monitor.locator('[data-email="second@example.test"]');await second.locator('details>summary').click();
  await second.locator('[data-student-action=remove_student]').click();
  await monitor.locator('[data-status]').filter({hasText:'Student removed'}).waitFor();
  await monitor.locator('[data-filter]').selectOption('removed');
  await second.locator('details>summary').click();await second.locator('[data-student-action=restore_student]').click();
  await monitor.locator('[data-status]').filter({hasText:'Student restored'}).waitFor();await monitor.locator('[data-filter]').selectOption('all');
  await monitor.locator('[data-exam-action=close]').click();await monitor.locator('[data-status]').filter({hasText:'The class exam is closed.'}).waitFor();
  await monitor.locator('.exam-control-group').filter({hasText:'Publish results'}).locator('summary').click();
  await monitor.locator('[data-exam-action=release_test]').click();await teacher.locator('.exam-review-release-dialog [value=solutions]').click();
  await monitor.locator('[data-status]').filter({hasText:'Closed exams are available'}).waitFor();
  await student.bringToFront();await student.evaluate(()=>{StudentDashboard.open();StudentDashboard.refreshExams();});
  await student.locator('[data-view=student-dash-exams]').click();
  await pane.locator('[data-exam-filter]').selectOption('released');
  await pane.getByRole('button',{name:'Review released test',exact:true}).click();
  const review=student.locator('.exam-review-document');await review.waitFor();
  assert.equal(await review.locator('[data-report-section=written] .exam-original-text').innerText(),'My original written answer.');
  assert.match(await review.locator('[data-report-section=written] .exam-review-guidance').innerText(),/Two is one plus one/);
  assert.match(await review.locator('[data-report-section=code] .exam-review-answer').innerText(),/original code/);
  assert.match(await review.locator('[data-report-section=code] .exam-review-guidance').innerText(),/print\(2\)/);
  assert.match(await review.locator('[data-report-section=choice] .exam-original-answer').innerText(),/Nine/);
  assert.match(await review.locator('[data-report-section=choice] .exam-review-correct').innerText(),/Two/);
  assert.equal(await review.locator('[data-report-section=blank] .exam-original-text').innerText(),'3');
  assert.match(await review.locator('[data-report-section=blank] .exam-review-guidance').innerText(),/2/);
  if(shots)mkdirSync(shots,{recursive:true});
  for(const light of [false,true]) {
    await teacher.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
    await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
    for(const width of [1500,390]) {
      await teacher.setViewportSize({width,height:1000});await student.setViewportSize({width,height:1000});
      assert.equal(await monitor.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      assert.equal(await review.locator('.lab-report-window').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
      if(shots){await teacher.screenshot({path:join(shots,`teacher-controls-${width}-${light?'light':'dark'}.png`)});await student.screenshot({path:join(shots,`student-review-${width}-${light?'light':'dark'}.png`)});}
    }
  }
  assert.deepEqual(errors,[]);console.log('Teacher controls and student original-answer/solution review passed.');
}finally{await browser?.close();fixture.kill();}
