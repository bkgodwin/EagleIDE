// Actual dashboard/card/composer clicks and in-exam diagrams in an isolated class.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,readFileSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',v=>stderr+=v);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr.slice(-2000))),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr.slice(-2000))));fixture.stdout.on('data',v=>{output+=v;for(const line of output.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],shots=process.env.EAGLE_LAB_SCREENSHOT_DIR;
const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
let browser,currentTeacher;
async function shot(page,name){if(shots){mkdirSync(shots,{recursive:true});await page.screenshot({path:join(shots,`${name}-${touch?'ipad':'desktop'}.png`)});}}
try{
  browser=await (touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  async function account(teacher){
    const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1500,height:1050},...(touch?{hasTouch:true,isMobile:true}:{})});
    await context.addInitScript(teacher=>{
      if(window.top!==window)return;
      // Simulate a school HTTP origin where randomUUID is unavailable.
      Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true});
      sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(teacher?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}}));
    },teacher);
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(base,{waitUntil:'networkidle'});return{page,context};
  }
  const {page:teacher,context:tc}=await account(true);
  currentTeacher=teacher;

  const second={'X-User-Token':'agenda-second-student'},endpoint=id=>base+'/api/lab-exams/'+id;
  const created=await tc.request.post(base+'/api/assignments/create',{headers:th,data:{classId:'agenda-class',name:'Filtered statistics exam',task:'Complete this exam.',assignmentType:'lab_report',examMode:true,quiz:{questions:[{id:'notes',type:'written',question:'Explain your answer.',points:4},{id:'code',type:'coding_response',question:'Write code.',starterCode:'',points:4},{id:'choice',type:'multiple_choice',question:'Choose the language.',options:['Python','Ethernet'],correctAnswer:0,points:2}]}}});
  assert.equal(created.status(),200,await created.text());const a=(await created.json()).assignment;
  const call=async(path,headers,data)=>{const r=await tc.request.post(base+path,{headers,data});assert.equal(r.status(),200,await r.text());return r.json();};
  const control=(action,extra={})=>call(`/api/lab-exams/${a.id}/teacher`,th,{action,...extra});
  await control('open');
  await teacher.locator('#eagleLabViewBtn').click();await teacher.waitForFunction(()=>!!window.LabExams);
  await teacher.evaluate(a=>LabExams.teacherReview(a),a);const monitor=teacher.locator('.lab-exam-dashboard');await monitor.waitFor();
  const {page:student,context:sc}=await account(false);await student.bringToFront();await student.locator('#eagleLabViewBtn').click();await student.locator(`[data-lab-report="${a.id}"]`).first().click();
  const report=student.locator('.lab-exam-document');await report.waitFor();
  if(!touch)assert.equal(await student.evaluate(()=>!!document.fullscreenElement),true);
  await report.locator('[data-report-close]').first().click();
  await student.waitForFunction(()=>!document.fullscreenElement);
  const pause=await tc.request.get(endpoint(a.id)+'/pause-log?student_email=student@example.test',{headers:th}).then(r=>r.json());assert.equal(pause.total,1);assert.match(pause.events[0].reason,/exit|pause|left/i);
  await control('resume',{email:'student@example.test'});
  // Reopen through the existing gate/card; an approved resume starts no new attempt.
  const gate=student.locator('.lab-exam-gate:not([hidden]) button');
  if(await gate.count())await gate.first().click();else await student.locator(`[data-lab-report="${a.id}"]`).first().click();
  await student.locator('.lab-exam-document:not(.lab-exam-paused)').waitFor();
  const python=report.locator('.lab-multiple-choice label').filter({hasText:'Python'});
  // Locate the shuffled choice by its rendered text, never a canonical index.
  const choice=report.locator('label').filter({hasText:/^\s*Python\s*$/}).first();await choice.locator('input').check();
  await report.locator('[data-report-submit]').first().click();
  const warning=student.locator('.exam-incomplete-confirm');await warning.waitFor();assert.match(await warning.innerText(),/Sections [123], [123]/);
  await warning.getByRole('button',{name:/keep working/i}).click();assert.equal(await student.evaluate(()=>LabExams.isPaused()),false);
  await report.locator('[data-report-submit]').first().click();await warning.getByRole('button',{name:/submit incomplete/i}).click();
  await student.waitForFunction(()=>!LabExams.isActive());if(!touch)assert.equal(await student.evaluate(()=>!!document.fullscreenElement),false);
  const summary=()=>tc.request.get(endpoint(a.id)+'/teacher?summary=1',{headers:th}).then(r=>r.json());
  const grade=async(email,attempt,score)=>{let revision=(await summary()).students.find(s=>s.email===email).attempts.find(a=>a.id===attempt).gradingRevision||0;for(const id of ['notes','code']){const r=await call(`/api/lab-exams/${a.id}/grade`,th,{email,attemptId:attempt,questionId:id,score,revision});revision=r.revision;}};
  let state=await summary(),jamie=state.students.find(s=>s.email==='student@example.test'),first=jamie.attempts[0].id;
  await teacher.bringToFront();await monitor.locator('[data-refresh]').click();
  const jamieCard=()=>monitor.locator('[data-email="student@example.test"]');
  await jamieCard().locator('[data-pause-log]').click();await teacher.locator('.exam-pause-log [data-log-status]').filter({hasText:'1 pauses'}).waitFor();await teacher.locator('[data-log-close]').click();
  await jamieCard().locator('[data-student-review]').click();await monitor.locator('[data-review-content] .quiz-manual-score').first().waitFor();
  assert.equal(await monitor.locator('.lab-report-question:visible').count(),2);
  await monitor.locator('[data-manual-only]').uncheck();assert.equal(await monitor.locator('.lab-report-question:visible').count(),3);await monitor.locator('[data-manual-only]').check();
  for(const id of ['notes','code']){const input=monitor.locator(`.quiz-manual-score[data-question-id="${id}"]`);await input.fill('0');await input.press('Tab');await monitor.locator(`.quiz-score-save-status[data-question-id="${id}"]`).filter({hasText:'Saved'}).waitFor();}
  assert.ok(await monitor.locator('.lab-coding .CodeMirror').evaluate(el=>el.getBoundingClientRect().height)<=160);
  // Submit the other student's exam through the authenticated projected question API.
  const submitOther=async(headers,client,answerCorrect)=>{
    const started=await call(`/api/lab-exams/${a.id}/session`,headers,{action:'start',clientId:client});
    const view=await tc.request.get(base+`/api/lab-reports/${a.id}/report`,{headers:{...headers,'X-Exam-Client':client}}).then(r=>r.json());
    assert.equal(JSON.stringify(view).includes('correctAnswer'),false);
    const q=view.quiz.questions.find(q=>q.id==='choice'),value=q.options.indexOf(answerCorrect?'Python':'Ethernet');
    await call('/api/quiz/submit',{...headers,'X-Exam-Client':client},{assignmentId:a.id,quizResponses:[{questionId:'choice',answer:value},{questionId:'notes',answer:'Answer'},{questionId:'code',answer:'print(1)'}]});return started.attempt.id;
  };
  const taylor=await submitOther(second,'b'.repeat(32),false);await grade('second@example.test',taylor,3);
  await monitor.locator('[data-back]').click();await monitor.locator('[data-refresh]').click();await monitor.locator('[data-view=review]').click();await monitor.locator('[data-grade-next]:not([disabled])').waitFor();await monitor.locator('[data-grade-next]').click();await monitor.locator('.exam-monitor-review-heading h2').filter({hasText:'Taylor Morgan'}).waitFor();await monitor.locator('[data-grade-prev]').click();await monitor.locator('.exam-monitor-review-heading h2').filter({hasText:'Jamie Lee'}).waitFor();
  await monitor.locator('[data-back]').click();await monitor.locator('[data-view=insights]').click();
  const average=monitor.locator('[data-insight-summary]>div').first().locator('strong');await average.filter({hasText:'40.0%'}).waitFor();
  assert.match(await monitor.locator('[data-insight-summary]').innerText(),/20.0 pp/);
  assert.equal(await monitor.locator('.exam-score-point').count(),2);await monitor.locator('.exam-score-point').first().hover();assert.match(await monitor.locator('[data-score-tooltip]').innerText(),/Active.*Elapsed/);
  await shot(teacher,'exam-score-insights');
  await control('retest',{email:'student@example.test'});await call(`/api/lab-exams/${a.id}/session`,sh,{action:'start',clientId:'c'.repeat(32)});await monitor.locator('[data-refresh]').click();
  await monitor.locator('[data-filter]').selectOption('active');await average.filter({hasText:'20.0%'}).waitFor();assert.equal(await monitor.locator('.exam-score-point').count(),1);
  await monitor.locator('[data-filter]').selectOption('submitted');await average.filter({hasText:'60.0%'}).waitFor();
  const download=async(format)=>{const wait=teacher.waitForEvent('download');await monitor.locator(`[data-export=${format}]`).click();const d=await wait;const path=join(shots||'.tmp-exam-tests',`filtered-${touch?'webkit':'chrome'}.${format}`);await d.saveAs(path);return readFileSync(path,format==='csv'?'utf8':undefined);};
  let csv=await download('csv');assert.ok(csv.includes('Taylor Morgan'));assert.ok(!csv.includes('Jamie Lee'));assert.ok(!csv.includes('correctAnswer'));await download('pdf');
  await monitor.locator('[data-filter]').selectOption('all');await average.filter({hasText:'40.0%'}).waitFor();
  await control('close_student',{email:'student@example.test'});await control('retest',{email:'student@example.test'});const retake=await submitOther(sh,'d'.repeat(32),true);await grade('student@example.test',retake,4);await monitor.locator('[data-refresh]').click();await average.filter({hasText:'80.0%'}).waitFor();
  await monitor.locator('[data-view=students]').click();await jamieCard().locator('[data-card-attempt]').selectOption(first);await monitor.locator('[data-view=insights]').click();await average.filter({hasText:'40.0%'}).waitFor();
  csv=await download('csv');assert.ok(csv.includes('20.0'));assert.equal(csv.trim().split(/\r?\n/).length,3,'Default export is one selected attempt per filtered student');
  await monitor.locator('[data-export-history]').check();csv=await download('csv');assert.equal(csv.trim().split(/\r?\n/).length,5,'History export includes attempts only for selected group');
  await monitor.locator('[data-present]').click();await average.filter({hasText:'40.0%'}).waitFor();assert.doesNotMatch(await monitor.innerText(),/Jamie Lee|Taylor Morgan|student@example.test|second@example.test/);await monitor.locator('.exam-score-point').first().hover();assert.doesNotMatch(await monitor.locator('[data-score-tooltip]').innerText(),/Jamie|Taylor/);
  await monitor.locator('[data-filter]').selectOption('submitted');await average.filter({hasText:'40.0%'}).waitFor();csv=await download('csv');assert.doesNotMatch(csv,/Jamie|Taylor|@example.test/);await download('pdf');await shot(teacher,'exam-anonymous-insights');
  await monitor.locator('[data-present]').click();await monitor.locator('[data-view=students]').click();await jamieCard().locator('[data-card-attempt]').selectOption('highest');await monitor.locator('[data-view=insights]').click();await average.filter({hasText:'80.0%'}).waitFor();
  await monitor.locator('[data-search]').fill('Taylor');await average.filter({hasText:'60.0%'}).waitFor();await monitor.locator('[data-present]').click();await average.filter({hasText:'60.0%'}).waitFor();assert.doesNotMatch(await monitor.innerText(),/Taylor/);assert.equal(await monitor.locator('.exam-score-point').count(),1);
  await teacher.setViewportSize({width:390,height:844});await shot(teacher,'exam-insights-narrow');assert.equal(await monitor.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',checks:'incomplete confirmation; pause fullscreen exit/log; compact manual grading and arrows; highest/selected attempts; exact filtered chart/CSV/PDF; anonymous search and presentation; responsive layout'}));
}catch(error){console.error(stderr.slice(-2000));throw error;}finally{await browser?.close();fixture.kill();}
