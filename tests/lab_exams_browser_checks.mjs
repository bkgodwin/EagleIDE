// Synthetic loopback classroom only; Windows Chrome/Edge and WebKit iPad view.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mkdirSync} from 'node:fs';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let fixtureErrors='';fixture.stderr.on('data',v=>fixtureErrors+=v);
const base=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error('Fixture timed out '+fixtureErrors.slice(-2000))),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+fixtureErrors.slice(-2000))));fixture.stdout.on('data',v=>{text+=v;for(const line of text.split(/\r?\n/))try{const result=JSON.parse(line);if(result.url){clearTimeout(timer);resolve(result.url);}}catch{}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit';
let browser,currentPage;
const errors=[];
const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
try{
  browser=await (touch?webkit:chromium).launch({headless:true,...(!touch&&process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  const tc=await browser.newContext();
  async function control(id,action,data={}){const r=await tc.request.post(`${base}/api/lab-exams/${id}/teacher`,{headers:th,data:{action,...data}});assert.equal(r.status(),200,await r.text());return r.json();}
  const questions=[{id:'code',type:'coding_response',question:'Ask for a name and print a greeting.',starterCode:'# Begin here\n',codeLanguage:'python',points:5},{id:'choices',type:'multiple_choice',question:'Select both programming languages.',options:['Python','JavaScript','Ethernet'],multiSelect:true,correctAnswers:[0,1],points:3},{id:'notes',type:'written',question:'Explain your code.',points:2}];
  const created=await tc.request.post(base+'/api/assignments/create',{headers:th,data:{name:'Programming exam',task:'Keep this tab focused while completing the exam.',classId:'agenda-class',assignmentType:'lab_report',examMode:true,examRandomizeQuestions:false,examRandomizeChoices:false,quiz:{questions}}});
  assert.equal(created.status(),200,await created.text());const a=(await created.json()).assignment;
  await control(a.id,'open');
  const sc=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1440,height:1000},...(touch?{screen:{width:820,height:1180},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}:{})});
  await sc.addInitScript(touch=>{
    sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}}));
    // Desktop WebKit resizes its virtual screen along with the window. Keep the
    // simulated iPad's physical display fixed while testing Split View resizing.
    if(touch){Object.defineProperty(screen,'width',{get:()=>820});Object.defineProperty(screen,'height',{get:()=>1180});}
  },touch);
  const page=await sc.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  currentPage=page;
  await page.goto(base,{waitUntil:'networkidle'});await page.bringToFront();await page.locator('#eagleLabViewBtn').click();
  await page.locator(`[data-lab-report="${a.id}"]`).first().click();
  const report=page.locator('.lab-exam-document');await report.waitFor();
  if(!touch)assert.equal(await page.evaluate(()=>!!document.fullscreenElement),true,'Windows starts the exam in fullscreen');
  await page.waitForFunction(()=>!!document.querySelector('.lab-coding .CodeMirror')?.CodeMirror);
  assert.equal(await report.locator('.lab-coding .CodeMirror').evaluate(el=>el.dataset.editorMode),'dark');
  assert.ok(await report.locator('.lab-coding .CodeMirror').evaluate(el=>el.getBoundingClientRect().height)>=300);
  assert.equal(await sc.request.get(base+'/api/files',{headers:sh}).then(r=>r.status()),423);
  const quiz=await sc.request.get(`${base}/api/lab-reports/${a.id}/report`,{headers:{...sh,'X-Exam-Client':await page.evaluate(()=>LabExams.clientId())}});
  assert.doesNotMatch(await quiz.text(),/correctAnswer/);
  // Type through the actual CodeMirror input, run and answer the runner's stdin.
  await report.locator('.CodeMirror').click();await page.keyboard.press(touch?'Meta+A':'ControlOrMeta+A');await page.keyboard.type('pri',{delay:80});await page.locator('.eagle-completion-popup:not(.hidden)').waitFor();
  assert.equal(await page.locator('.eagle-completion-popup:not(.hidden)').evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+10,r.top+10));}),true,'Autocomplete appears above the exam document');
  await page.keyboard.press('Escape');await page.keyboard.press(touch?'Meta+A':'ControlOrMeta+A');await page.keyboard.insertText('name = input("Name: ")\nprint("Hello", name)');
  await report.locator('[data-code-run]').click();
  const stdin=report.locator('.lab-coding-shell input');await stdin.waitFor();await page.waitForFunction(()=>!document.querySelector('.lab-coding-shell input').disabled);
  await stdin.fill('Jamie');await report.locator('[data-code-send]').click();
  await report.locator('.lab-coding-shell pre').filter({hasText:'Hello Jamie'}).waitFor();
  await report.locator('.lab-coding-shell pre').filter({hasText:'[Finished]'}).waitFor();
  await report.locator('[data-report-question=choices][value="0"]').check();await report.locator('[data-report-question=choices][value="1"]').check();
  await report.locator('[data-report-question=notes]').fill('The input becomes the name in the greeting.');
  const correction=await report.locator('[data-report-question=notes]').evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertReplacementText',data:'greeting'})));
  assert.equal(correction,true,'Autocorrect must not be cancelled');
  const shortPaste=await report.locator('[data-report-question=notes]').evaluate(el=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=> 'a'.repeat(20)}});return el.dispatchEvent(event);});
  assert.equal(shortPaste,true);
  const longPaste=await report.locator('[data-report-question=notes]').evaluate(el=>{const event=new Event('paste',{bubbles:true,cancelable:true});Object.defineProperty(event,'clipboardData',{value:{getData:()=> 'a'.repeat(21)}});return el.dispatchEvent(event);});
  assert.equal(longPaste,false);
  await report.locator('.lab-coding .CodeMirror').evaluate(el=>{
    const cm=el.CodeMirror,original=cm.getValue();cm.setCursor(cm.posFromIndex(original.length));cm.replaceSelection('short paste',null,'paste');
    if(cm.getValue()!==original+'short paste')throw Error('Short code paste was blocked');
    cm.replaceSelection('a'.repeat(21),null,'paste');if(cm.getValue()!==original+'short paste')throw Error('Long code paste was allowed');
    cm.setValue(original);
  });
  const pasteAllowed=await report.locator('[data-report-question=notes]').evaluate(el=>el.dispatchEvent(new Event('paste',{bubbles:true,cancelable:true})));
  assert.equal(pasteAllowed,false);
  await page.evaluate(()=>{document.body.classList.add('light-mode');EagleEditorAppearance.applyAll();});
  assert.equal(await report.locator('.CodeMirror').evaluate(el=>el.dataset.editorMode),'dark');
  if(process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,touch?'exam-ipad.png':'exam-desktop.png')});}
  await report.locator('.lab-report-page').evaluate(el=>el.scrollTop=0);
  if(process.env.EAGLE_LAB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,touch?'exam-ipad-editor.png':'exam-desktop-editor.png')});
  if(touch)await page.setViewportSize({width:540,height:1180});
  else await page.evaluate(()=>document.exitFullscreen());
  await page.locator('.lab-exam-gate:not([hidden])').waitFor();
  let state=await tc.request.get(`${base}/api/lab-exams/${a.id}/teacher`,{headers:th}).then(r=>r.json());
  assert.equal(state.students[0].attempts[0].status,'paused');
  assert.match(state.students[0].attempts[0].reason,touch?/split screen/:/fullscreen/);
  if(touch)await page.setViewportSize({width:820,height:1180});
  await control(a.id,'resume',{email:'student@example.test'});
  await page.locator('.lab-exam-gate button').click();
  await page.locator('.lab-exam-document:not(.lab-exam-paused)').waitFor();
  assert.match(await page.locator('[data-report-question=notes]').inputValue(),/greeting/);
  await page.locator('.lab-exam-document [data-report-submit]').first().click();
  await page.waitForFunction(()=>!LabExams.isActive());
  if(!touch)assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false,'Submit restores the normal browser display');
  await page.locator(`[data-lab-report="${a.id}"] .lab-exam-card-score`).first().filter({hasText:'awaiting teacher grading'}).waitFor();
  const teacher=await tc.newPage();await teacher.addInitScript(()=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}})));
  await teacher.goto(base,{waitUntil:'networkidle'});await teacher.locator('#eagleLabViewBtn').click();await teacher.waitForFunction(()=>!!window.LabReportEditor);
  // Exercise the teacher section forms, including blank/starter code and keys.
  for(const kind of ['coding_response','multiple_choice']){
    await teacher.evaluate(kind=>{window.__sections=[];LabReportEditor.open({questions:window.__sections,onChange:()=>{},counter:{value:1},classId:'agenda-class'});document.querySelector('.lab-section-editor [name=type]').value=kind;document.querySelector('.lab-section-editor [name=type]').dispatchEvent(new Event('change'));},kind);
    const form=teacher.locator('.lab-section-editor');await form.locator('[name=question]').fill('Teacher-authored question');
    if(kind==='coding_response'){await form.locator('[name=starterCode]').fill('# Starter');await form.locator('[name=codeLanguage]').selectOption('javascript');}
    else{await form.locator('[name=options]').fill('First\nSecond\nThird');await form.locator('[name=multiSelect]').check();await form.locator('[name=correctAnswers]').fill('1, 3');}
    await form.getByRole('button',{name:'Add section',exact:true}).click();
    const q=await teacher.evaluate(()=>window.__sections[0]);assert.equal(q.type,kind);
    if(kind==='multiple_choice')assert.deepEqual(q.correctAnswers,[0,2]);else assert.equal(q.starterCode,'# Starter');
  }
  await teacher.evaluate(a=>LabExams.teacherReview(a),a);
  await teacher.locator('[data-student-review]').first().click();
  await teacher.locator('[data-review-content] .quiz-manual-score[data-question-id=code]').fill('5');await teacher.locator('[data-review-content] .quiz-manual-score[data-question-id=code]').press('Tab');
  await teacher.locator('[data-review-content] .quiz-score-save-status[data-question-id=code]').filter({hasText:'Saved'}).waitFor();
  await teacher.locator('[data-review-content] .quiz-manual-score[data-question-id=notes]').fill('2');await teacher.locator('[data-review-content] .quiz-manual-score[data-question-id=notes]').press('Tab');
  await teacher.locator('[data-review-content] .quiz-score-save-status[data-question-id=notes]').filter({hasText:'Saved'}).waitFor();
  await control(a.id,'retest',{email:'student@example.test'});
  await page.bringToFront();await page.evaluate(()=>EagleLab.show({tab:'reports'}));await page.locator(`[data-lab-report="${a.id}"]`).first().click();
  await page.locator('.lab-exam-document').waitFor();
  assert.equal(await page.locator('.lab-exam-document .CodeMirror').evaluate(el=>el.CodeMirror.getValue()),'# Begin here\n');
  assert.equal(await page.locator('[data-report-question=notes]').inputValue(),'');
  await page.reload({waitUntil:'networkidle'});await page.locator('.lab-exam-gate').waitFor();await page.locator('.lab-exam-gate button').click();
  await page.locator('.lab-exam-gate p').filter({hasText:'Paused'}).waitFor();
  await control(a.id,'close');
  await page.waitForFunction(()=>!LabExams.isActive());
  await page.waitForFunction(()=>document.querySelector('#classSelector').options.length>0);
  assert.equal(await page.evaluate(()=>EagleIDE.getContext().currentStudentClassId),'agenda-class','Class controls recover after a paused exam reload and teacher closure');
  // Ordinary coding reports retain their original draft/submission workflow.
  const jsCreate=await tc.request.post(base+'/api/assignments/create',{headers:th,data:{name:'JavaScript report',task:'Try JavaScript',classId:'agenda-class',assignmentType:'lab_report',allowSubmissionAnyTime:true,quiz:{questions:[{id:'js',type:'coding_response',question:'Print a result',codeLanguage:'javascript',starterCode:'console.log("JavaScript report works");',points:2}]}}});
  assert.equal(jsCreate.status(),200,await jsCreate.text());const jsReport=(await jsCreate.json()).assignment;
  await tc.request.post(base+'/api/assignments/update',{headers:th,data:{assignmentId:jsReport.id,active:true}});
  await page.evaluate(async a=>{await EagleLab.show({tab:'reports'});await EagleLab.openReportById(a.id,a);},jsReport);
  await page.locator('.lab-coding [data-code-run]').click();
  await page.locator('.lab-coding-shell pre').filter({hasText:'JavaScript report works'}).waitFor();
  await page.locator('.lab-coding-shell pre').filter({hasText:'[Finished]'}).waitFor();
  assert.equal((await sc.request.get(base+'/health')).status(),200);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,engine:touch?'webkit':'chromium',browser:process.env.EAGLE_LAB_BROWSER||'bundled',checks:'coding stdin/output, dark theme, multiselect, paste, API isolation, pause/resume, manual grades, retest, reload and close'}));
}catch(error){
  console.error(JSON.stringify({errors,state:await currentPage?.evaluate(()=>({paused:window.LabExams?.isPaused(),message:document.querySelector('.lab-exam-gate p')?.textContent,shell:document.querySelector('.lab-coding-shell')?.textContent,screen:[screen.width,screen.height],viewport:[innerWidth,innerHeight],orientation:window.orientation,type:screen.orientation?.type})).catch(()=>null)}));
  throw error;
}finally{await browser?.close();fixture.kill();}
