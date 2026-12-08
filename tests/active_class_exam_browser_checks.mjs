// Multi-class navigation and the complete return / grade / release workflow.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--multi-class'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',v=>stderr+=v);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr.slice(-1000))),30000);fixture.on('error',reject);fixture.stdout.on('data',v=>{output+=v;for(const line of output.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],shots=process.env.EAGLE_LAB_SCREENSHOT_DIR;
const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
const reloading=new Set(),navigationAborts=[];
let browser,teacher,student;
async function shot(page,name){if(shots){mkdirSync(shots,{recursive:true});await page.screenshot({path:join(shots,`${name}-${touch?'webkit':'desktop'}.png`)});}}
async function reload(page){reloading.add(page);try{await page.reload({waitUntil:'networkidle'});}finally{reloading.delete(page);}}
try{
  browser=await (touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  async function account(role){
    const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1440,height:1000},...(touch?{hasTouch:true,isMobile:true}:{})});
    await context.addInitScript(role=>{if(window.top!==window)return;sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(role==='teacher'?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}}));},role);
    const page=await context.newPage();page.on('pageerror',e=>{
      // Desktop WebKit reports old-document fetch cancellation as an access
      // control error during a deliberate reload of the same loopback origin.
      if(touch&&reloading.has(page)&&e.message.includes(new URL(base).host)&&e.message.endsWith('due to access control checks.'))navigationAborts.push(e.message);
      else errors.push(e.message);
    });page.on('dialog',d=>d.accept());
    await page.goto(base,{waitUntil:'networkidle'});await page.waitForFunction(()=>document.querySelector('#classSelector').options.length>=2);
    return{context,page};
  }
  const tc=await account('teacher');teacher=tc.page;
  assert.equal(await teacher.locator('#classSelector').isVisible(),true,'Active class is available in the Wiki navbar');
  await teacher.locator('#classSelector').selectOption('agenda-section');await teacher.waitForFunction(()=>EagleIDE.getContext().currentTeacherClassId==='agenda-section');
  await teacher.evaluate(()=>EagleIDE.getContext().openLessonPlanDashboard());
  assert.equal(await teacher.locator('#teacherActiveClassSelect').inputValue(),'agenda-section');
  await teacher.locator('#teacherActiveClassSelect').selectOption('agenda-class');await teacher.waitForFunction(()=>EagleIDE.getContext().currentTeacherClassId==='agenda-class');
  assert.equal(await teacher.locator('#classSelector').inputValue(),'agenda-class');
  for(const id of ['teacherAssignmentsClassSelect','teacherReportsClassSelect','teacherClassesActiveSelect','teacherNotebookClassSelect','lessonPlanTeacherClass'])assert.equal(await teacher.locator('#'+id).isVisible(),false,id);
  await teacher.locator('#teacherActiveClassSelect').selectOption('agenda-section');await teacher.locator('#teacherDashCloseBtn').click();
  await teacher.locator('#eagleLabViewBtn').click();await teacher.waitForFunction(()=>window.EagleLab?.classId()==='agenda-section');
  assert.equal(await teacher.locator('#eagleLabClassSelect').isVisible(),false);
  await reload(teacher);await teacher.waitForFunction(()=>EagleIDE.getContext().currentTeacherClassId==='agenda-section');
  await teacher.evaluate(()=>{sessionStorage.removeItem('eagle-auth-session-v1');localStorage.removeItem('eagleide-active-class-v1:teacher:teacher@example.test');});await reload(teacher);
  await teacher.waitForFunction(()=>EagleIDE.getContext().currentTeacherClassId==='agenda-section');
  await teacher.locator('#classSelector').selectOption('agenda-class');await teacher.waitForFunction(()=>EagleIDE.getContext().currentTeacherClassId==='agenda-class');

  const sc=await account('student');student=sc.page;
  await student.locator('#classSelector').selectOption('agenda-section');await student.waitForFunction(()=>EagleIDE.getContext().currentStudentClassId==='agenda-section');
  await student.locator('#eagleLabViewBtn').click();await student.waitForFunction(()=>window.EagleLab?.classId()==='agenda-section');
  await student.evaluate(()=>StudentDashboard.open());
  assert.equal(await student.locator('#studentActiveClassSelect').inputValue(),'agenda-section');
  assert.equal(await student.locator('.student-select-class-btn').count(),0,'Class membership cards do not add a third active selector');
  await student.locator('#studentActiveClassSelect').selectOption('agenda-class');await student.waitForFunction(()=>EagleIDE.getContext().currentStudentClassId==='agenda-class');
  await student.locator('#studentDashCloseBtn').click();await reload(student);await student.waitForFunction(()=>EagleIDE.getContext().currentStudentClassId==='agenda-class');
  for(const light of [false,true]){
    await student.setViewportSize({width:390,height:844});await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
    assert.equal(await student.locator('#classSelector').isVisible(),true);
    for(const view of ['wikiViewBtn','ideViewBtn','eagleLabViewBtn']){
      await student.locator('#'+view).click();assert.equal(await student.locator('#classSelector').isVisible(),true);
      assert.equal(await student.locator('#topbarPrimary').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Navbar fits on narrow screens in '+view);
    }
    await shot(student,'active-class-'+(light?'light':'dark'));
  }
  await student.setViewportSize(touch?{width:820,height:1180}:{width:1440,height:1000});await student.evaluate(()=>document.body.classList.remove('light-mode'));
  const create=await tc.context.request.post(base+'/api/assignments/create',{headers:th,data:{name:'Results and return exam',task:'Complete all questions.',classId:'agenda-class',assignmentType:'lab_report',examMode:true,examRandomizeQuestions:false,examRandomizeChoices:false,quiz:{questions:[{id:'essay',type:'written',question:'Explain the result.',points:2},{id:'choice',type:'multiple_choice',question:'Choose the language.',options:['Python','Ethernet'],correctAnswer:0,points:3},{id:'code',type:'coding_response',question:'Print a value.',codeLanguage:'python',points:4}]}}});
  assert.equal(create.status(),200,await create.text());const a=(await create.json()).assignment;
  await teacher.bringToFront();await teacher.locator('#eagleLabViewBtn').click();await teacher.locator(`[data-lab-exam-dashboard="${a.id}"]`).click();
  const monitor=teacher.locator('.lab-exam-dashboard');await monitor.locator('[data-exam-action=open]:not([disabled])').waitFor();await monitor.locator('[data-exam-action=open]').click();
  await monitor.locator('[data-class-state]').filter({hasText:'Open to class'}).waitFor();
  await student.bringToFront();await student.locator('#eagleLabViewBtn').click();await student.locator(`[data-lab-report="${a.id}"]`).click();
  const report=student.locator('.lab-report-overlay');await student.locator('.lab-exam-document').waitFor();
  assert.equal(await student.evaluate(()=>EagleIDE.getContext().selectActiveClass('agenda-section')),false,'Active exam cannot switch classes');
  await report.locator('[data-report-question=essay]').fill('Original explanation');await report.locator('[data-report-question=choice][value="0"]').check();
  await report.locator('.CodeMirror').evaluate(el=>el.CodeMirror.setValue('print("original")'));
  await report.locator('[data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());
  const reviewURL=`${base}/api/lab-exams/${a.id}/review`;
  assert.equal((await sc.context.request.get(reviewURL,{headers:sh})).status(),403);
  assert.doesNotMatch(await student.locator(`[data-lab-report="${a.id}"] .lab-exam-card-score`).textContent(),/Highest score/);
  await teacher.bringToFront();await monitor.locator('[data-refresh]').click();
  const row=monitor.locator('[data-email="student@example.test"]');await row.locator('[data-student-review]:not([disabled])').waitFor();await row.locator('[data-student-review]').click();
  async function grade(id,score){const input=monitor.locator(`.quiz-manual-score[data-question-id="${id}"]`);await input.fill(String(score));await input.press('Tab');await monitor.locator(`.quiz-score-save-status[data-question-id="${id}"]`).filter({hasText:'Saved'}).waitFor();}
  await grade('essay',2);await grade('code',4);await monitor.locator('[data-release-attempt]:not([disabled])').waitFor();await monitor.locator('[data-release-attempt]').click();await monitor.locator('[data-status]').filter({hasText:'Fully graded scores are released'}).waitFor();
  const released=await sc.context.request.get(reviewURL,{headers:sh});assert.equal(released.status(),200);assert.doesNotMatch(await released.text(),/correctAnswer|acceptedAnswers/);
  await student.bringToFront();await student.locator('#eagleLabViewBtn').click();await student.locator(`[data-lab-exam-results="${a.id}"]`).click();
  await report.locator('[data-question-score=essay]').waitFor();assert.equal(await student.evaluate(()=>LabExams.isActive()),false);
  assert.equal(await report.locator('[data-report-question=essay]').inputValue(),'Original explanation');assert.equal(await report.locator('[data-report-question=essay]').isDisabled(),true);
  assert.equal(await report.locator('[data-question-score=essay]').textContent(),'Score: 2 / 2');assert.equal(await report.locator('[data-question-score=choice]').textContent(),'Score: 3 / 3');
  assert.equal(await report.locator('.CodeMirror').evaluate(el=>el.CodeMirror.getOption('readOnly')),true);assert.equal(await report.locator('[data-code-run]').isDisabled(),true);
  assert.equal(await report.locator('[data-report-submit],.quiz-manual-score').count(),0);await shot(student,'released-exam-results');
  await report.locator('[data-report-close]').first().click();
  await teacher.bringToFront();await monitor.locator('[data-back]').click();await monitor.locator('[data-refresh]').click();await row.locator('summary').click();await row.locator('[data-student-action=unsubmit]').click();await monitor.locator('[data-status]').filter({hasText:'Returned for changes'}).waitFor();
  await student.bringToFront();await student.locator('#eagleLabViewBtn').click();await student.locator(`[data-lab-report="${a.id}"]`).click();await student.locator('.lab-exam-document').waitFor();
  assert.equal(await report.locator('[data-report-question=essay]').inputValue(),'Original explanation');assert.equal(await report.locator('.CodeMirror').evaluate(el=>el.CodeMirror.getValue()),'print("original")');
  await report.locator('[data-report-question=essay]').fill('Revised explanation');await report.locator('[data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());
  const history=await tc.context.request.get(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th}).then(r=>r.json());
  const attempts=history.students.find(s=>s.email==='student@example.test').attempts;assert.equal(attempts.length,2);assert.equal(attempts[0].score,9);assert.equal(attempts[0].responses.find(r=>r.questionId==='essay').answer,'Original explanation');assert.equal(attempts[1].responses.find(r=>r.questionId==='essay').answer,'Revised explanation');
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',checks:'shared navbar/dashboard class, account persistence, Wiki/Lab scope, hidden duplicate selectors, narrow themes, Lab exam dashboard link, private grades, release and read-only scores, unsubmit retains answers and history'}));
}catch(error){console.error(stderr.slice(-1500));console.error(JSON.stringify({errors}));throw error;}
finally{await browser?.close();fixture.kill();}
