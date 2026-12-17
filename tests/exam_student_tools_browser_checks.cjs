// Isolated accounts only. Chrome and WebKit exercise the production exam UI/API.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {mkdirSync}=require('node:fs');
const {join}=require('node:path');
const {chromium,webkit}=require('playwright');
(async()=>{
  const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:join(__dirname,'..'),stdio:['ignore','pipe','pipe']});
  let logs='',browser,page;fixture.stderr.on('data',chunk=>logs=(logs+chunk).slice(-3000));
  const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit',errors=[],th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
  try{
    const base=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error(logs)),30000);fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code)));fixture.stdout.on('data',c=>{text+=c;for(const line of text.split(/\r?\n/))try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}});});
    browser=await(touch?webkit:chromium).launch({headless:true,...(!touch?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
    const request=await browser.newContext();
    async function api(path,data,headers=th){const response=await request.request.fetch(base+path,{method:data?'POST':'GET',headers,data});const body=await response.json();assert.ok(response.ok(),path+' '+JSON.stringify(body));return body;}
    const questions=[{id:'choice',type:'multiple_choice',question:'Choose the language used in this course.',options:['Python','Ethernet','Router'],correctAnswer:0,points:2},
      {id:'multi',type:'multiple_choice',question:'Choose both programming languages.',options:['Python','JavaScript','Ethernet'],correctAnswers:[0,1],multiSelect:true,points:2},
      {id:'written',type:'written',question:'Explain why the example works.',points:3},
      {id:'code',type:'coding_response',question:'Print a message.\n```python\nprint("reference")\n```',codeLanguage:'python',starterCode:'print("starter")',points:3}];
    async function create(name,practice=false){const result=await api('/api/assignments/create',{name,examTopics:'Programming',task:'Answer each question carefully.',classId:'agenda-class',assignmentType:'exam',examDate:'2026-12-09',examPauseOnViolation:!practice,quiz:{questions}});await api(`/api/lab-exams/${result.assignment.id}/teacher`,{action:'open'});return result.assignment;}
    async function account(){const context=await browser.newContext({viewport:touch?{width:820,height:1180}:{width:1440,height:960},hasTouch:touch,isMobile:touch});await context.addInitScript(touch=>{if(!touch)Object.defineProperty(navigator,'platform',{value:'Linux x86_64'});sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({userToken:'agenda-student',currentUser:{email:'student@example.test',role:'student'}}));},touch);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dialog=>{errors.push('Unexpected native dialog: '+dialog.message());dialog.dismiss();});await page.goto(base,{waitUntil:'networkidle'});await page.waitForFunction(()=>EagleIDE?.getContext?.().USER_TOKEN);await page.bringToFront();return{page,context};}
    const assignment=await create('Student tool regression');
    ({page}=await account());
    let reportGets=0,draftWrites=0;page.on('request',r=>{if(r.method()==='GET'&&[`${base}/api/lab-reports/${assignment.id}/report`,`${base}/api/lab-reports/${assignment.id}/draft`].includes(r.url()))reportGets++;if(r.method()==='PUT'&&r.url().includes('/draft'))draftWrites++;});
    await page.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),assignment);
    const root=page.locator('.lab-exam-document');await root.locator('.exam-student-sidebar').waitFor();
    assert.equal(reportGets,0,'Start bundles report and draft instead of two extra reads');
    const code=root.locator('[data-report-section="code"]'),written=root.locator('[data-report-section="written"] textarea'),choice=root.locator('[data-report-section="choice"]');
    await page.waitForFunction(()=>document.querySelector('[data-report-section="code"] .CodeMirror'));
    const cmSize=await code.locator('.CodeMirror').evaluate(el=>getComputedStyle(el).fontSize);const blockStyle=await code.locator('.lab-code-block > code').evaluate(el=>({size:getComputedStyle(el).fontSize,family:getComputedStyle(el).fontFamily}));const writtenSize=await written.evaluate(el=>getComputedStyle(el).fontSize);
    await written.fill('The example demonstrates a clear process.');
    await page.evaluate(()=>document.querySelector('[data-report-section="code"] .CodeMirror').CodeMirror.setValue('print("my response")'));
    await page.evaluate(()=>EagleLab.getState().report.save());
    const beforeTools=draftWrites;
    await root.locator('[data-exam-font]').selectOption('verdana');await root.locator('[data-exam-size]').selectOption('24');
    await page.waitForFunction(()=>document.querySelector('[data-reading-status]').textContent==='Reading settings saved');
    const preferences=await api('/api/lab-exams/preferences',null,sh);assert.deepEqual(preferences.preferences,{font:'verdana',size:24});
    assert.equal(await code.locator('.CodeMirror').evaluate(el=>getComputedStyle(el).fontSize),cmSize);assert.deepEqual(await code.locator('.lab-code-block > code').evaluate(el=>({size:getComputedStyle(el).fontSize,family:getComputedStyle(el).fontFamily})),blockStyle);assert.equal(await written.evaluate(el=>getComputedStyle(el).fontSize),writtenSize);
    assert.equal(await choice.locator('.lab-report-prompt .lab-report-prose').evaluate(el=>getComputedStyle(el).fontSize),'24px');
    const input=choice.locator('input').first(),eliminate=choice.locator('[data-exam-eliminate]').first();
    await input.check();await eliminate.click();assert.equal(await input.isChecked(),true);assert.equal(await eliminate.getAttribute('aria-pressed'),'true');await eliminate.click();assert.equal(await eliminate.getAttribute('aria-pressed'),'false');
    await code.locator('[data-exam-autocomplete]').uncheck();assert.equal(await page.evaluate(()=>LabExams.isPaused()),false);
    await code.locator('[data-code-reset]').click();await root.locator('.exam-tool-confirm').waitFor();await root.locator('.exam-tool-confirm').getByRole('button',{name:'Go back',exact:true}).click();
    assert.equal(await code.locator('.CodeMirror').evaluate(el=>el.CodeMirror.getValue()),'print("my response")');
    await code.locator('[data-code-reset]').click();await root.locator('.exam-tool-confirm').getByRole('button',{name:'Continue',exact:true}).click();
    assert.equal(await code.locator('.CodeMirror').evaluate(el=>el.CodeMirror.getValue()),'print("starter")');
    await root.locator('[data-exam-highlight]').click();
    await choice.locator('.lab-report-prompt .lab-report-prose').click({position:{x:35,y:10}});
    assert.ok(await choice.locator('.is-highlighted').count()>0);assert.equal(await page.evaluate(()=>String(window.getSelection())),'');
    await choice.locator('[data-exam-clear-highlights]').click();assert.equal(await choice.locator('.is-highlighted').count(),0);await root.locator('[data-exam-highlight]').click();
    await root.locator('[data-exam-calculator]').click();const calculator=root.locator('.exam-calculator');
    for(const key of ['7','+','5','='])await calculator.getByRole('button',{name:key,exact:true}).click();assert.equal(await calculator.locator('output').textContent(),'12');
    await root.locator('[data-exam-calculator]').click();assert.equal(await calculator.isVisible(),false);
    await choice.locator('[data-exam-tag]').click();assert.equal(await choice.evaluate(el=>el.classList.contains('exam-question-tagged')),true);
    await root.locator('[data-report-submit]').click();await root.locator('.exam-tool-confirm').filter({hasText:'Questions tagged for review:'}).waitFor();await root.locator('.exam-tool-confirm').getByRole('button',{name:'Go back',exact:true}).click();
    await root.locator('[data-report-close]').click();await root.locator('.exam-tool-confirm').filter({hasText:'pause the exam'}).waitFor();await root.locator('.exam-tool-confirm').getByRole('button',{name:'Go back',exact:true}).click();assert.equal(await page.evaluate(()=>LabExams.isPaused()),false);
    await written.evaluate(el=>{el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false});window.dispatchEvent(new Event('blur'));});
    await page.waitForTimeout(1100);assert.equal(await page.evaluate(()=>LabExams.isPaused()),false,'Native spell-check menu does not pause');
    await written.evaluate(el=>{const event=new InputEvent('beforeinput',{bubbles:true,cancelable:true,inputType:'insertReplacementText',data:'demonstrates'});el.dispatchEvent(event);if(event.defaultPrevented)throw Error('Spell correction blocked');Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>true});window.dispatchEvent(new Event('focus'));});
    // A real sustained focus loss, without an owned native menu, still pauses.
    await page.evaluate(()=>{window.__examRoot=document.querySelector('.lab-exam-document');Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false});window.dispatchEvent(new Event('blur'));});
    await page.locator('.lab-exam-gate').filter({hasText:'Browser lost focus'}).waitFor();
    await api(`/api/lab-exams/${assignment.id}/teacher`,{action:'resume',email:'student@example.test'});
    await page.evaluate(()=>{Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>true});window.dispatchEvent(new Event('focus'));});
    const resumed=Date.now();await page.locator('.lab-exam-gate button').first().click();await page.waitForFunction(()=>!LabExams.isPaused());
    assert.equal(await page.evaluate(()=>document.querySelector('.lab-exam-document')===window.__examRoot),true,'Approved resume retains question DOM and editors');
    assert.equal(reportGets,0);console.log('Approved resume milliseconds:',Date.now()-resumed);
    assert.equal(await written.inputValue(),'The example demonstrates a clear process.');
    await page.evaluate(()=>EagleLab.getState().report.save());
    for(const width of [1440,1024,820,768,600,390]){
      // Windows touch viewport emulation is not iPad multitasking; keep the
      // synthetic screen dimensions aligned with each requested device width.
      await page.evaluate(width=>{Object.defineProperty(screen,'width',{configurable:true,value:width});},width);
      await page.setViewportSize({width,height:1000});
      await page.waitForFunction(()=>Math.abs(parseFloat(getComputedStyle(document.body).getPropertyValue('--exam-view-height'))-visualViewport.height)<1);
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      for(const light of [false,true]){await page.evaluate(light=>document.body.classList.toggle('light-mode',light),light);const box=await root.locator('.lab-report-window').boundingBox();assert.ok(box.y<2&&box.height>=998,'Exam fills height '+JSON.stringify({width,box}));assert.ok(box.x<2&&box.width<=width+1);assert.ok(await root.locator('.lab-report-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Question page has no horizontal overflow');}
    }
    if(process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`exam-tools-${touch?'webkit':'chrome'}-narrow.png`)});}
    // Return to a full viewport, submit, grade and release exact own-answer review.
    await page.evaluate(()=>Object.defineProperty(screen,'width',{configurable:true,value:820}));await page.setViewportSize({width:820,height:1180});
    if(process.env.EAGLE_LAB_SCREENSHOT_DIR){await root.locator('.lab-report-page').evaluate(el=>el.scrollTop=0);for(const light of [false,true]){await page.evaluate(light=>document.body.classList.toggle('light-mode',light),light);await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`exam-tools-${touch?'webkit':'chrome'}-${light?'light':'dark'}.png`)});}}
    await choice.locator('[data-exam-tag]').click();
    await root.locator('[data-report-submit]').click();const incomplete=root.locator('[data-incomplete-confirm]');if(await incomplete.isVisible())await incomplete.getByRole('button',{name:/Submit/i}).click();
    await page.waitForFunction(()=>!LabExams.isActive());
    const roster=await api(`/api/lab-exams/${assignment.id}/teacher?summary=1`),attempt=roster.students.find(s=>s.email==='student@example.test').attempts.at(-1);
    let revision=attempt.gradingRevision||0;for(const [questionId,score] of [['written',2],['code',3]]){const grade=await api(`/api/lab-exams/${assignment.id}/grade`,{email:'student@example.test',attemptId:attempt.id,questionId,score,revision});revision=grade.revision;}
    await api(`/api/lab-exams/${assignment.id}/teacher`,{action:'release_test',includeSolutions:true,email:'student@example.test',attemptId:attempt.id});
    await page.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true},{review:true}),assignment);
    const review=page.locator('.lab-report-overlay');await review.locator('.exam-review-correct').first().waitFor();assert.match(await review.locator('[data-report-section="written"]').innerText(),/2 \/ 3/);assert.equal(await review.locator('[data-report-section="written"] .exam-original-text').innerText(),'The example demonstrates a clear process.');assert.equal(await review.locator('[data-report-submit]').count(),0);
    await review.locator('[data-report-close]').first().click();
    await page.context().close();({page}=await account());const practice=await create('Practice policy regression',true);await page.evaluate(a=>EagleFeatures.openLabReport(a.id,{id:a.id,name:a.name,examMode:true}),practice);await page.locator('.exam-student-sidebar').waitFor();await page.waitForFunction(()=>document.querySelector('[data-exam-font]').value==='verdana'&&document.querySelector('[data-exam-size]').value==='24');
    await page.evaluate(()=>{Object.defineProperty(document,'hasFocus',{configurable:true,value:()=>false});window.dispatchEvent(new Event('blur'));});await page.waitForTimeout(1100);assert.equal(await page.evaluate(()=>LabExams.isPaused()),false,'Practice focus changes do not pause');
    await api(`/api/lab-exams/${practice.id}/teacher`,{action:'lock',email:'student@example.test'});await page.waitForFunction(()=>!LabExams.isActive()||LabExams.isPaused(),{},{timeout:12000});
    assert.deepEqual(errors,[]);console.log(`PASS ${touch?'WebKit':'Chrome'} exam tools, reading settings, spellcheck/reset, tags, review, fast resume, practice policy and secure teacher locks`);
  }catch(error){console.error(logs);if(page&&process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,`exam-tools-failure-${touch?'webkit':'chrome'}.png`)}).catch(()=>{});}throw error;}
  finally{await browser?.close();fixture.kill();}
})().catch(error=>{console.error(error);process.exitCode=1;});
