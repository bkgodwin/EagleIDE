// Actual dashboard/card/composer clicks and in-exam diagrams in an isolated class.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',v=>stderr+=v);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr.slice(-2000))),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr.slice(-2000))));fixture.stdout.on('data',v=>{output+=v;for(const line of output.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],shots=process.env.EAGLE_LAB_SCREENSHOT_DIR;
const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
let browser,currentStudent,currentTeacher;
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
    await page.goto(base,{waitUntil:'networkidle'});await page.waitForFunction(()=>EagleIDE.connection.canRun());return{page,context};
  }
  const {page:teacher,context:tc}=await account(true);
  currentTeacher=teacher;
  const questions=[{id:'drawing',type:'diagram_response',question:'Draw and label a process. You may use the Python code viewer.',diagram:{version:1,nodes:[],wires:[]},points:6},{id:'notes',type:'written',question:'Explain the diagram.',points:4}];
  const created=await tc.request.post(base+'/api/assignments/create',{headers:th,data:{classId:'agenda-class',name:'Diagram security exam',task:'Work inside this exam.',assignmentType:'lab_report',examMode:true,examRandomizeQuestions:false,examRandomizeChoices:false,quiz:{questions}}});
  assert.equal(created.status(),200,await created.text());const a=(await created.json()).assignment;
  await teacher.evaluate(()=>EagleIDE.getContext().openLessonPlanDashboard());
  await teacher.locator('#teacherDashboardModal [data-view=dash-assignments]').click();
  await teacher.locator('#teacherActiveClassSelect').selectOption('agenda-class');
  const card=teacher.locator(`[data-exam-card="${a.id}"]`);await card.waitFor();
  assert.equal(await teacher.evaluate(()=>!!window.EagleLab),false,'Dashboard works before The Lab is loaded');
  await card.click();
  const monitor=teacher.locator('.lab-exam-dashboard');await monitor.waitFor();
  assert.equal(await teacher.locator('#topbarPrimary').isVisible(),true,'The site navbar stays visible in the teacher monitor');
  assert.equal(await teacher.locator('#topbarPrimary').evaluate(el=>el.inert||!!el.closest('[inert]')),false);
  assert.equal(await monitor.getAttribute('aria-modal'),null,'Monitor is a page rather than a fullscreen modal');
  await monitor.locator('[data-exam-action=open]:not([disabled])').waitFor();
  assert.equal(await monitor.evaluate(el=>{const b=el.querySelector('h1').getBoundingClientRect();return el.contains(document.elementFromPoint(b.left+5,b.top+5));}),true,'Monitor page is interactive below the site navbar');
  await monitor.locator('[data-exam-action=open]').click();
  await monitor.locator('[data-class-state]').filter({hasText:'Open to class'}).waitFor();
  await shot(teacher,'exam-monitor');
  await monitor.locator('[data-close]').click();
  await teacher.locator(`.assignment-title-row[data-id="${a.id}"]`).click();
  await teacher.locator('#assignmentWorkspace [data-assignment-exam]').waitFor();
  assert.equal(await teacher.locator('#assignmentWorkspace .lock-assignment-btn').isVisible(),false);
  await teacher.locator('#assignmentWorkspace [data-assignment-exam]').click();await monitor.waitFor();await monitor.locator('[data-close]').click();

  // Options follow the selected type and hidden values cannot leak into exams.
  await teacher.locator('#newAssignmentBtn').click();
  const composer=teacher.locator('.assignment-composer');await composer.waitFor();
  assert.equal(await composer.locator('#modalLabExamMode').isVisible(),false);
  await composer.locator('#composer-tab-rules').click();assert.equal(await composer.locator('#modalAssignmentMultiFile').isVisible(),true);
  await composer.locator('#modalAssignmentMultiFile').check();await composer.locator('#modalAssignmentFileAttempts').fill('5');
  await composer.locator('#composer-tab-details').click();await composer.locator('#modalAssignmentType').selectOption('lab_report');
  await composer.locator('#modalLabExamMode').check();
  await composer.locator('#modalAssignmentName').fill('Composer exam');await composer.locator('#modalAssignmentTask').fill('An exam made in the composer.');
  await composer.locator('#composer-tab-rules').click();
  assert.equal(await composer.locator('#modalAssignmentMultiFile').isVisible(),false);
  assert.equal(await composer.locator('#modalAssignmentDueAt').isVisible(),false);
  assert.equal(await composer.locator('#modalAssignmentSubmissionAccess').isVisible(),false);
  assert.equal(await composer.locator('[data-exam-rules]').isVisible(),true);
  await composer.locator('#composer-tab-questions').click();
  assert.equal(await composer.locator('#modalAssignmentMaxQuizSubmissions').isVisible(),false);
  await composer.locator('#addQuestionBtn').click();
  const section=teacher.locator('.lab-section-editor');await section.locator('[name=question]').fill('Explain your answer.');await section.getByRole('button',{name:'Add section',exact:true}).click();
  const savedPromise=teacher.waitForResponse(r=>r.url()===base+'/api/assignments/create'&&r.request().method()==='POST');
  await composer.locator('.modal-save-btn').click();const saved=await savedPromise;assert.equal(saved.status(),200,await saved.text());
  const payload=saved.request().postDataJSON();assert.equal(payload.examMode,true);assert.equal(payload.allowMultiFileSubmission,false);assert.equal(payload.maxFileSubmissions,0);assert.equal(payload.dueAt,'');assert.equal(payload.submissionAccess,'any');assert.equal(payload.quizSettings.maxSubmissions,0);
  await composer.waitFor({state:'detached'});await teacher.locator('#teacherDashCloseBtn').click();

  const {page:student,context:sc}=await account(false);currentStudent=student;await student.bringToFront();
  await student.locator('#eagleLabViewBtn').click();
  await student.waitForFunction(()=>window.EagleLab?.classId()==='agenda-class');
  await student.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),a);
  const report=student.locator('.lab-exam-document');await report.waitFor();
  assert.equal(await report.evaluate(el=>el.parentElement===document.body),true);
  assert.equal(await student.locator('.app-shell').isVisible(),false);
  assert.equal(await student.locator('#eagleLabReportList').isVisible(),false);
  assert.equal(await report.locator('.lab-report-navigation,[data-report-nav-toggle],[data-report-print]').count(),0);
  assert.equal((await report.locator('[data-report-close]').first().innerText()).trim(),'Pause and exit');
  await report.locator('[data-report-question=notes]').fill('The process transforms an input into an output.');
  await shot(student,'exam-only');
  const denied=[];student.on('response',r=>{if(r.status()===423&&/lab-diagrams|diagram-settings/.test(r.url()))denied.push(r.url());});
  await report.locator('[data-enter-diagram]').click();
  const diagram=student.locator('.lab-exam-surface.lab-diagram-editor');await diagram.waitFor();
  assert.equal(await diagram.locator('.diagram-saved-picker').isVisible(),false);
  assert.equal(await diagram.locator('[data-export-json]').isVisible(),false);
  await diagram.locator('[data-symbol-search]').fill('process');await diagram.locator('[data-add=process]').click();
  if(!await diagram.locator('[data-property=label]').isVisible())await diagram.locator('[data-toggle-inspector]').click();
  await diagram.locator('[data-property=label]').fill('Transform the input');await diagram.locator('[data-property=label]').dispatchEvent('change');
  assert.equal(await diagram.locator('[data-property=color]').getAttribute('type'),'text','Exam colors avoid an OS dialog that could look like a focus violation');
  await diagram.locator('[data-code-viewer]').click();
  await diagram.locator('.diagram-source-editor .CodeMirror').click();await student.keyboard.press('ControlOrMeta+A');await student.keyboard.type('value = input("Diagram: ")\nprint(value)');
  const run=diagram.locator('[data-run-python]');await run.waitFor();await student.waitForFunction(()=>!document.querySelector('.lab-exam-surface [data-run-python]').disabled);
  assert.equal(await diagram.locator('[data-open-python]').isVisible(),false);
  await run.click();const stdin=diagram.locator('[data-python-stdin] input');await student.waitForFunction(()=>!document.querySelector('.lab-exam-surface [data-python-stdin] input').disabled);
  await stdin.fill('Exam diagram output');await diagram.locator('[data-python-stdin] button').click();await diagram.locator('[data-python-output]').filter({hasText:'Exam diagram output'}).waitFor();await diagram.locator('[data-python-output]').filter({hasText:'[Finished]'}).waitFor();
  assert.equal(await student.evaluate(()=>LabExams.isPaused()),false);
  assert.deepEqual(denied,[]);
  assert.equal((await sc.request.get(base+'/api/lab-diagrams',{headers:sh})).status(),423,'Personal diagrams remain blocked');
  await shot(student,'exam-diagram');
  await diagram.locator('[data-diagram-done]').click();await diagram.waitFor({state:'detached'});
  assert.equal(await student.evaluate(()=>LabExams.isPaused()),false);
  const answer=JSON.parse(await report.locator('[data-report-question=drawing]').inputValue());assert.ok(answer.nodes.some(n=>n.kind==='process'&&n.label==='Transform the input'));
  await report.locator('[data-enter-diagram]').click();await diagram.waitFor();
  await student.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await student.locator('.lab-exam-gate:not([hidden])').waitFor();
  const paused=await tc.request.get(`${base}/api/lab-exams/${a.id}/teacher?summary=1`,{headers:th}).then(r=>r.json());assert.equal(paused.students[0].attempts[0].status,'paused');assert.equal(paused.students[0].attempts[0].answeredCount,2);
  const approved=await tc.request.post(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th,data:{action:'resume',email:'student@example.test'}});assert.equal(approved.status(),200);
  await student.locator('.lab-exam-gate button').click();await student.locator('.lab-exam-document:not(.lab-exam-paused)').waitFor();
  assert.match(await student.locator('[data-report-question=drawing]').inputValue(),/Transform the input/);
  // Fast resume retains the registered diagram surface instead of discarding it.
  if(await diagram.isVisible())await diagram.locator('[data-diagram-done]').click();
  await student.locator('.lab-exam-document [data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());

  await teacher.bringToFront();await teacher.evaluate(()=>EagleIDE.getContext().openLessonPlanDashboard());await teacher.locator('#teacherDashboardModal [data-view=dash-assignments]').click();
  await teacher.locator(`[data-exam-card="${a.id}"]`).click();await monitor.waitFor();
  const row=monitor.locator('[data-email="student@example.test"]');await row.locator('[data-student-review]').click();
  await monitor.locator('[data-review-content] [data-enter-diagram]').click();
  const reviewDiagram=teacher.locator('.diagram-exam-review');await reviewDiagram.waitFor();assert.equal(await reviewDiagram.evaluate(el=>{const b=el.querySelector('h1').getBoundingClientRect();return el.contains(document.elementFromPoint(b.left+3,b.top+3));}),true);await reviewDiagram.locator('[data-diagram-done]').click();await reviewDiagram.waitFor({state:'detached'});
  await monitor.locator('[data-review-content] .quiz-manual-score[data-question-id=drawing]').fill('6');await monitor.locator('[data-review-content] .quiz-manual-score[data-question-id=drawing]').press('Tab');
  await monitor.locator('[data-review-content] .quiz-manual-score[data-question-id=notes]').fill('4');await monitor.locator('[data-review-content] .quiz-manual-score[data-question-id=notes]').press('Tab');
  await monitor.locator('[data-review-content] .quiz-score-save-status[data-question-id=notes]').filter({hasText:'Saved'}).waitFor();
  assert.equal(await monitor.locator('[data-review-content] .quiz-manual-score[data-question-id=drawing]').inputValue(),'6');
  await monitor.locator('[data-back]').click();await monitor.locator('[data-refresh]').click();
  await row.locator('details summary').click();await row.locator('[data-student-action=retest]').click();await monitor.locator('[data-status]').filter({hasText:'Retest granted'}).waitFor();
  await student.bringToFront();await student.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),a);await report.waitFor();
  assert.equal(await report.locator('[data-report-question=drawing]').inputValue(),'');
  await report.locator('[data-report-close]').first().click();await report.waitFor({state:'detached'});
  await student.locator('.lab-exam-gate:not([hidden])').waitFor();assert.equal(await student.locator('.app-shell').isVisible(),false);
  await teacher.bringToFront();await monitor.locator('[data-exam-action=close]').click();await monitor.locator('[data-class-state]').filter({hasText:'Closed to class'}).waitFor();
  await student.bringToFront();await student.waitForFunction(()=>!LabExams.isActive());assert.equal(await student.locator('.app-shell').isVisible(),true);
  // An exam selected inside a live server workspace must also be a report-only
  // document. A remote close must release it through the active heartbeat path.
  await tc.request.post(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th,data:{action:'retest',email:'student@example.test'}});
  await student.route('**/api/eagle-lab/servers/*/launch',route=>route.fulfill({json:{ok:true,data:{transport:'path',url:base+'/fixture-exam-console',ticket:'exam-console-test',clipboard_key:'exam-console-test'}}}));
  await student.route('**/fixture-exam-console',route=>route.fulfill({contentType:'text/html',body:'<p>Temporary synthetic console</p>'}));
  await student.locator('#eagleLabViewBtn').click();
  await student.waitForFunction(()=>!document.querySelector('#labTabDataCenter').disabled);
  await student.locator('[data-lab-tab=data-center]').click();await student.locator('[data-lab-server]').first().click();await student.getByRole('button',{name:'Connect to PVE'}).click();
  await student.locator('.eagle-lab-workspace').waitFor();await student.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),a);await report.waitFor();
  assert.equal(await report.evaluate(el=>el.parentElement===document.body),true);assert.equal(await student.locator('.eagle-lab-workspace').isVisible(),false);assert.equal(await student.locator('#topbarPrimary').isVisible(),false);
  await shot(student,'exam-from-console');
  const closeActive=await tc.request.post(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th,data:{action:'close'}});assert.equal(closeActive.status(),200);
  await student.waitForFunction(()=>!LabExams.isActive());await report.waitFor({state:'detached'});
  // Render a synthetic 30-student class without changing server account data.
  const summary=await tc.request.get(`${base}/api/lab-exams/${a.id}/teacher?summary=1`,{headers:th}).then(r=>r.json());
  const classGrid={...summary,students:Array.from({length:30},(_,i)=>({...summary.students[0],email:`grid-${i}@example.test`,name:`Student ${String(i+1).padStart(2,'0')}`,access:'inherit',attempts:i%4===3?[]:[{...summary.students[0].attempts[0],status:['paused','active','submitted'][i%4],reason:i%4===0?'Student exited fullscreen':'',questionCount:2,answeredCount:1,gradingPending:false,resumeAllowed:false}]}))};
  await teacher.route(`**/api/lab-exams/${a.id}/teacher?summary=1`,route=>route.fulfill({json:classGrid}));
  await teacher.bringToFront();await monitor.locator('[data-refresh]').click();await teacher.waitForFunction(()=>document.querySelectorAll('.exam-monitor-student-card').length===30);
  assert.equal(await monitor.locator('.exam-monitor-student-card').first().getAttribute('class'),'exam-monitor-student-card is-paused','Paused students needing approval sort first');
  await shot(teacher,'exam-monitor-class-grid');
  if(!touch){const grid=await monitor.evaluate(el=>({last:el.querySelector('.exam-monitor-student-card:last-child').getBoundingClientRect().bottom,height:innerHeight,columns:getComputedStyle(el.querySelector('[data-roster]')).gridTemplateColumns,first:el.querySelector('.exam-monitor-student-card').getBoundingClientRect().toJSON()}));assert.ok(grid.last<=grid.height,'30 students fit the desktop screen: '+JSON.stringify(grid));}
  await monitor.locator('.exam-monitor-student-card [data-student-review]').first().focus();
  await teacher.evaluate(()=>{window.__focusBeforeRefresh=document.activeElement;document.querySelector('.lab-exam-dashboard [data-refresh]').click();});
  await teacher.waitForFunction(()=>document.activeElement!==window.__focusBeforeRefresh&&document.activeElement?.matches('[data-student-review]'));
  await monitor.locator('[data-status-filter=paused]').click();assert.equal(await monitor.locator('.exam-monitor-student-card').count(),8);
  await monitor.locator('[data-status-filter=all]').click();await monitor.locator('[data-search]').fill('Student 12');assert.equal(await monitor.locator('.exam-monitor-student-card').count(),1);await monitor.locator('[data-search]').fill('');
  for(const light of [false,true]){
    await teacher.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
    await teacher.setViewportSize({width:390,height:844});
    assert.equal(await monitor.evaluate(el=>el.scrollWidth<=el.clientWidth),true,'Narrow monitor has no horizontal overflow');
    await shot(teacher,`exam-monitor-grid-${light?'light':'dark'}-narrow`);
  }
  await teacher.locator('#eagleLabViewBtn').click();await monitor.waitFor({state:'detached'});assert.equal(await teacher.locator('#teacherDashboardModal').isVisible(),false,'Site navigation leaves the monitor and old teacher modal');
  await teacher.locator('[data-lab-tab=infra]').click();await teacher.locator('#networkHubTools').waitFor();
  assert.equal(await teacher.locator('.lab-tabs').isVisible(),true,'Infra Sim landing retains Lab section navigation');
  await teacher.locator('[data-lab-tab=manual]').click();await teacher.locator('#labManualMount').waitFor();
  await teacher.locator('[data-lab-tab=infra]').click();await teacher.locator('#wifiSampleSite').click();await teacher.locator('#wifiWorkspace').waitFor();
  assert.equal(await teacher.locator('.lab-tabs').isVisible(),false,'An open Infra Sim project keeps its full workspace');
  await teacher.getByRole('button',{name:'Back to Infra Sim',exact:true}).click();
  assert.equal(await teacher.locator('.lab-tabs').isVisible(),true,'Lab section navigation returns with the Infra Sim library');
  await teacher.locator('[data-lab-tab=reports]').click();await teacher.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),a);
  const teacherPreview=await teacher.locator('.lab-report-overlay [data-exam-dashboard]').evaluateHandle(el=>el.closest('.lab-report-overlay'));
  await teacher.locator('.lab-report-overlay [data-exam-dashboard]').click();await monitor.waitFor();
  assert.equal(await monitor.evaluate(el=>!!el.closest('[inert]')),false,'Teacher preview opens an interactive monitor');
  await teacher.locator('#ideViewBtn').click();await monitor.waitFor({state:'detached'});
  assert.equal(await teacher.locator('.app-shell').evaluate(el=>el.inert),false,'Site navigation restores the active app after closing a teacher preview');
  assert.equal(await teacherPreview.evaluate(el=>el.isConnected),false,'Navigating away also closes the previous teacher practice report');
  await teacherPreview.dispose();
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',checks:'real teacher dashboard/card buttons, composer visibility and payload, exam-only student view, isolated diagram execution, focus pause/resume, grading, blank retest, pause and exit, class close, HTTP randomUUID fallback'}));
}catch(error){console.error(stderr.slice(-3000));if(currentStudent)console.error(await currentStudent.evaluate(()=>({paused:LabExams.isPaused(),connection:EagleIDE.connection.canRun(),running:EagleIDE.getContext().isProgramRunning,source:document.querySelector('.lab-exam-surface .CodeMirror')?.CodeMirror?.getValue(),status:document.querySelector('[data-python-status]')?.textContent,gate:document.querySelector('.lab-exam-gate')?.textContent})).catch(()=>({}))); console.error(JSON.stringify({errors,infra:await currentTeacher?.locator('#networkLoading').textContent().catch(()=>null)}));throw error;}
finally{await browser?.close();fixture.kill();}
