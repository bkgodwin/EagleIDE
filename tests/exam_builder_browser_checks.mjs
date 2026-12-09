// Isolated teacher authoring, agenda, private student attempt and accommodations.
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
let browser,currentPage;
async function shot(page,name){if(shots){mkdirSync(shots,{recursive:true});await page.screenshot({path:join(shots,`${name}-${touch?'ipad':'desktop'}.png`)});}}
try{
  browser=await (touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  async function account(teacher){
    const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1500,height:1000},...(touch?{screen:{width:820,height:1180},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}:{})});
    await context.addInitScript(teacher=>{
      Object.defineProperty(crypto,'randomUUID',{value:undefined,configurable:true});
      sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(teacher?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}}));
      // Deterministic speech boundary: verify the gesture text, not audio hardware.
      window.__spoken=[];
      // Headless Windows WebKit omits the system speech bridge. Stub only that
      // device boundary; the production API detection/fallback stays untouched.
      if(!window.SpeechSynthesisUtterance)window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
      if(!window.speechSynthesis)Object.defineProperty(window,'speechSynthesis',{value:{cancel(){},getVoices(){return[];}}});
      window.speechSynthesis.speak=utterance=>window.__spoken.push(utterance.text);
    },teacher);
    const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(base,{waitUntil:'networkidle'});return{page,context};
  }
  const {page:teacher,context:tc}=await account(true);currentPage=teacher;
  await teacher.evaluate(()=>EagleIDE.getContext().openLessonPlanDashboard());
  await teacher.locator('#teacherDashboardModal [data-view=dash-assignments]').click();
  await teacher.locator('#newExamBtn').click();
  const builder=teacher.locator('.exam-builder');await builder.waitFor();
  await builder.locator('[data-name]').fill('Dedicated foundations exam');
  const today=await teacher.evaluate(()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Chicago'}));
  await builder.locator('[data-date]').fill(today);
  await builder.locator('[data-count]').fill('1');await builder.locator('[data-time]').fill('20');
  await builder.locator('[data-format=multiple_choice]').click();
  const editor=teacher.locator('.exam-question-editor');await editor.waitFor();
  await editor.locator('[name=question]').fill('What does this code print?');
  await editor.locator('[data-choice-text="0"]').fill('42');
  await editor.locator('[data-choice-text="1"]').fill('24');
  await editor.locator('[data-add-option]').click();
  await editor.locator('[data-choice-text="2"]').fill('An error');
  await editor.locator('[name=examCorrectOption]').first().check();
  await editor.locator('[name=codeSnippet]').fill('print(6 * 7)');
  await editor.locator('[name=shellEnabled]').check();
  await editor.locator('.lab-section-preview').filter({hasText:'What does this code print?'}).waitFor();
  await shot(teacher,'question-editor');
  await editor.getByRole('button',{name:'Save question',exact:true}).click();
  await builder.locator('[data-star="0"]').click();
  await builder.locator('[data-version="0"]').click();
  await editor.locator('[name=question]').fill('Analyze the alternative code.');await editor.locator('[name=codeSnippet]').fill('print(7 * 6)');
  await editor.getByRole('button',{name:'Save question',exact:true}).click();
  await builder.locator('[data-tab=archive]').click();await builder.locator('[data-search]').fill('alternative');
  await builder.locator('[data-reuse]').first().waitFor();
  await builder.locator('[data-tab=formats]').click();
  await shot(teacher,'exam-builder-dark');
  await teacher.evaluate(()=>document.body.classList.add('light-mode'));await shot(teacher,'exam-builder-light');
  await teacher.setViewportSize({width:640,height:1000});await shot(teacher,'exam-builder-narrow');
  assert.equal(await builder.evaluate(el=>el.scrollWidth<=innerWidth),true);
  await teacher.setViewportSize(touch?{width:820,height:1180}:{width:1500,height:1000});
  await builder.locator('[data-save]').click();await builder.waitFor({state:'detached'});
  const a=await tc.request.get(base+'/api/assignments',{headers:th}).then(r=>r.json()).then(d=>d.assignments.find(a=>a.name==='Dedicated foundations exam'));
  assert.equal(a.assignmentType,'exam');assert.equal(a.examOpen,false);
  const accommodations=await tc.request.post(base+'/api/teacher/classes/agenda-class/accommodations',{headers:th,data:{studentEmail:'student@example.test',accommodations:{extendedWeekdays:1,examTimeMultiplier:1.5,examReadAloud:true}}});assert.equal(accommodations.status(),200);
  const {page:student,context:sc}=await account(false);currentPage=student;
  const card=student.locator('.agenda-exam-card:visible').filter({hasText:'Dedicated foundations exam'});await card.waitFor();
  assert.equal(await card.getByRole('button',{name:'Start',exact:true}).count(),0);
  assert.match(await card.innerText(),/30 minutes/);assert.match(await card.innerText(),/50% extra/);
  await student.locator('#eagleLabViewBtn').click();
  await student.locator('#eagleLabReportList .eagle-lab-report-card').first().waitFor();
  assert.equal(await student.locator(`[data-lab-report="${a.id}"]`).count(),0);
  await student.locator('#wikiViewBtn').click();
  const open=await tc.request.post(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th,data:{action:'open'}});assert.equal(open.status(),200);
  await card.getByRole('button',{name:'Start',exact:true}).click();
  const report=student.locator('.lab-exam-document');await report.waitFor();
  assert.match(await report.locator('.exam-timer').innerText(),/time ×1.5/);
  await report.locator('.exam-speak').first().click();assert.ok((await student.evaluate(()=>window.__spoken)).length);
  const reference=report.locator('.lab-reference-code .CodeMirror');await reference.waitFor();assert.equal(await reference.evaluate(el=>el.CodeMirror.getOption('readOnly')),true);
  await report.locator('[data-code-run]').click();await report.locator('.lab-coding-shell pre').filter({hasText:'42'}).waitFor();
  await report.locator('.lab-coding-shell pre').filter({hasText:'[Finished]'}).waitFor();
  const client=await student.evaluate(()=>LabExams.clientId());
  const view=await sc.request.get(`${base}/api/lab-reports/${a.id}/report`,{headers:{...sh,'X-Exam-Client':client}});assert.doesNotMatch(await view.text(),/correctAnswer|versions|choiceOrder/);
  await shot(student,'exam-student');
  // The answer displayed as 42 is selected independently of its shuffled index.
  await report.locator('.lab-report-options label').filter({hasText:/^42/}).locator('input').check();
  await report.locator('[data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());
  await card.filter({hasText:'100.0% · A'}).waitFor();
  const jsCreated=await tc.request.post(base+'/api/assignments/create',{headers:th,data:{name:'JavaScript written exam',classId:'agenda-class',assignmentType:'exam',examDate:today,quiz:{questions:[{id:'js',type:'coding_response',question:'Print a greeting in JavaScript.',codeLanguage:'javascript',starterCode:'console.log("Hello exam");',points:5}]}}});
  assert.equal(jsCreated.status(),200,await jsCreated.text());const js=(await jsCreated.json()).assignment;
  await tc.request.post(`${base}/api/lab-exams/${js.id}/teacher`,{headers:th,data:{action:'open'}});
  const jsCard=student.locator('.agenda-exam-card:visible').filter({hasText:'JavaScript written exam'});
  await jsCard.getByRole('button',{name:'Start',exact:true}).click();await report.waitFor();
  await report.locator('[data-code-run]').click();await report.locator('.lab-coding-shell pre').filter({hasText:'Hello exam'}).waitFor();await report.locator('.lab-coding-shell pre').filter({hasText:'[Finished]'}).waitFor();
  await report.locator('[data-report-submit]').first().click();await student.waitForFunction(()=>!LabExams.isActive());
  await jsCard.filter({hasText:'In progress'}).waitFor();
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',exam:a.id}));
}catch(error){if(currentPage)await shot(currentPage,'exam-builder-failure');throw error;}
finally{await browser?.close();fixture.kill();}
