// Use only the temporary lesson_plan_browser_fixture.py --lab classroom.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
let fixture;
let base=process.env.EAGLE_LAB_TEST_URL;
const output=process.env.EAGLE_LAB_SCREENSHOT_DIR;
if(!base){
  fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
  base=await new Promise((resolve,reject)=>{
    let data='';const timer=setTimeout(()=>{fixture.kill();reject(Error('Fixture startup timed out'));},30000);
    fixture.on('error',reject);fixture.on('exit',code=>reject(Error('Fixture exited '+code)));
    fixture.stdout.on('data',chunk=>{data+=chunk;for(const line of data.split(/\r?\n/)){try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row.url);}}catch{}}});
  });
}
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||''))throw Error('Use the isolated --lab fixture URL');
const browser=await chromium.launch({headless:true,executablePath:process.env.EAGLE_LAB_BROWSER});
const errors=[];
const teacherHeaders={'X-Teacher-Token':'agenda-teacher'};
async function account(session){
  const context=await browser.newContext({viewport:{width:1500,height:1000}});
  await context.addInitScript(value=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(value)),session);
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.goto(base,{waitUntil:'networkidle'});await page.locator('#eagleLabViewBtn').click();
  await page.waitForFunction(()=>window.LabReportEditor);
  return {page,context};
}
async function screenshot(page,name){if(output){mkdirSync(output,{recursive:true});await page.screenshot({path:join(output,name+'.png')});}}
async function printPreview(page,button,name){
  await page.evaluate(()=>{window.print=()=>window.__printed=true;window.__printed=false;});
  await button.click();await page.waitForFunction(()=>window.__printed);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('.lab-print-sheet').isVisible(),true);
  assert.equal(await page.locator('.lab-print-sheet').evaluate(el=>getComputedStyle(el).page),'eagle-lab-report');
  const command=page.locator('.lab-print-sheet .lab-copy-text').first();
  if(await command.count())assert.ok(await command.evaluate(el=>parseFloat(getComputedStyle(el).borderLeftWidth)>=3),'Copyable commands retain a visible border without print backgrounds');
  await screenshot(page,name);
  if(output)await page.pdf({path:join(output,name+'.pdf'),printBackground:false,preferCSSPageSize:true});
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
}
try{
  const {page:teacher,context:tc}=await account({teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}});
  const assets=await teacher.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=300;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#16354d';ctx.fillRect(0,0,640,300);ctx.fillStyle='white';ctx.font='28px sans-serif';ctx.fillText('Physical router → switch → workstation',35,150);
    const png=canvas.toDataURL('image/png').split(',')[1];
    const stream=canvas.captureStream(10),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
    recorder.ondataavailable=e=>chunks.push(e.data);
    const finished=new Promise(resolve=>recorder.onstop=resolve);recorder.start();
    await new Promise(resolve=>setTimeout(resolve,250));ctx.fillText('Verify the link lights',35,210);
    await new Promise(resolve=>setTimeout(resolve,250));recorder.stop();await finished;stream.getTracks().forEach(t=>t.stop());
    const video=new Blob(chunks,{type:'video/webm'}),bytes=new Uint8Array(await video.arrayBuffer());
    return {png,video:btoa(String.fromCharCode(...bytes))};
  });
  const builderItems=[];
  for(const kind of ['image','video']){
    await teacher.evaluate(()=>{window.builderQuestions=[];LabReportEditor.open({questions:window.builderQuestions,onChange:()=>{},counter:{value:1},classId:'agenda-class'});});
    const editor=teacher.locator('.lab-section-editor');
    await editor.locator('[name=type]').selectOption(kind);
    await editor.locator('[name=question]').fill(kind==='image'?'Compare your hardware with this diagram.':'Follow the video demonstration.');
    const file={name:kind==='image'?'diagram.png':'demo.webm',mimeType:kind==='image'?'image/png':'video/webm',buffer:Buffer.from(kind==='image'?assets.png:assets.video,'base64')};
    if(kind==='image'){
      await editor.locator('[data-media]').evaluate((el,{base64,name,mime})=>{
        const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],name,{type:mime}));
        el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
      },{base64:assets.png,name:file.name,mime:file.mimeType});
    }else await editor.locator('[data-media-file]').setInputFiles(file);
    await editor.getByText('Upload complete.',{exact:true}).waitFor();
    await editor.getByRole('button',{name:'Add section',exact:true}).click();
    builderItems.push((await teacher.evaluate(()=>window.builderQuestions))[0]);
  }
  builderItems[0].id='diagram';builderItems[1].id='video';
  const result=await tc.request.post(base+'/api/assignments/create',{headers:teacherHeaders,data:{
    name:'Hardware investigation',task:'Investigate the physical network. Record your evidence and explain your measurements. Compare the link lights, addresses and service ports before drawing your conclusions. Use {hostname} and {ip -br addr}. Save your findings for the next lesson.',classId:'agenda-class',assignmentType:'lab_report',allowSubmissionAnyTime:true,
    quiz:{questions:[{id:'intro',type:'text_box',question:'Equipment: router, switch, workstation. Disconnect power before changing cables.\nCommands to record:\n{hostname\nip -br addr\nss -lnt}'},...builderItems,
      {id:'notes',type:'written',question:'Describe the connection and your observations.','points':6},
      {id:'port',type:'fill_blank',question:'What port did you test?',acceptedAnswers:['8000'],points:2},
      {id:'steps',type:'procedure',question:'Verify the physical setup.',steps:['Connect the cable.','Check the link lights.'],points:2},
      {id:'photo',type:'image_upload',question:'Upload a screenshot or photograph showing your result.',points:5}]}}});
  assert.equal(result.status(),200,await result.text());const report=(await result.json()).assignment;
  assert.equal(report.quiz.totalPoints,15);
  await tc.request.post(base+'/api/assignments/update',{headers:teacherHeaders,data:{assignmentId:report.id,active:true}});
  const folder=await tc.request.post(base+'/api/assignments/folders',{headers:teacherHeaders,data:{classId:'agenda-class',action:'create',name:'Hardware labs'}});
  await tc.request.post(base+'/api/assignments/folders',{headers:teacherHeaders,data:{classId:'agenda-class',action:'move',folderId:(await folder.json()).folders[0].id,assignmentId:report.id}});
  const {page:student,context:sc}=await account({userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}});
  await student.locator('#eagleLabReportList details summary').filter({hasText:'Hardware labs'}).waitFor();
  await student.locator(`#eagleLabReportList [data-lab-report="${report.id}"]`).click();
  const form=student.locator('.lab-report-fullscreen');await form.waitFor();
  assert.match(await form.locator('.lab-report-description').innerText(),/Save your findings for the next lesson/);
  const excerpt=await form.locator(`[data-lab-report="${report.id}"] .eagle-lab-report-excerpt`).innerText();
  assert.ok(excerpt.startsWith('Investigate the physical network.')&&excerpt.length<=180);
  assert.doesNotMatch(excerpt,/Autosaves while you work/);
  const toggle=form.getByRole('button',{name:'Toggle report sidebar'});
  await toggle.click();assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  assert.equal(await form.locator('.lab-report-navigation').evaluate(el=>el.inert),true);
  await toggle.click();await student.keyboard.press('Escape');
  assert.equal(await toggle.getAttribute('aria-expanded'),'false');
  await toggle.click();
  await form.locator('[data-report-question=notes]').fill('Draft retained when opening the manual.');
  await form.locator('[data-report-manual]').click();
  const manual=student.locator('.lab-manual-overlay.lab-report-fullscreen');await manual.waitFor();
  assert.equal(await student.locator('.lab-report-fullscreen').count(),1);
  assert.equal(await manual.locator('[data-float-minimize]').count(),0);
  assert.equal(await manual.locator('.lab-report-navigation > :last-child').getAttribute('data-report-manual'),'');
  await manual.locator('.lab-manual-search input').fill('network');
  await manual.locator('[data-chapter=network]').click();
  await screenshot(student,'manual-full-page');
  await manual.locator(`[data-lab-report="${report.id}"]`).click();await form.waitFor();
  assert.equal(await form.locator('[data-report-question=notes]').inputValue(),'Draft retained when opening the manual.');
  assert.equal(await form.locator('[data-float-minimize]').count(),0);
  assert.equal(await form.locator('[data-report-question]').count(),5); // two checklist steps
  await form.locator('[data-report-image] img').waitFor({state:'visible'});
  await form.locator('[data-report-video] video').waitFor({state:'visible'});
  await form.locator('[data-report-question=notes]').fill('The workstation link light is green. The test server answered successfully.');
  await form.locator('[data-report-question=port]').fill('8000');
  for(const checkbox of await form.locator('input[type=checkbox]').all())await checkbox.check();
  const imageBox=form.locator('[data-image-response=photo]');
  await imageBox.locator('[data-upload-file]').setInputFiles({name:'wrong.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});
  await imageBox.getByText(/Choose an image file/).waitFor();
  await imageBox.locator('.lab-upload-drop').evaluate((el,base64)=>{
    const data=new DataTransfer();data.items.add(new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],'evidence.png',{type:'image/png'}));
    el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:data}));
  },assets.png);
  await imageBox.locator('img').waitFor({state:'visible'});
  await form.getByText('4 of 4 responses complete · 100%',{exact:true}).waitFor();
  await form.getByText('Saved',{exact:true}).waitFor();
  for(const light of [false,true]){
    await student.evaluate(light=>document.body.classList.toggle('light-mode',light),light);
    await screenshot(student,'report-full-page-'+(light?'light':'dark'));
  }
  await student.setViewportSize({width:390,height:844});
  assert.equal(await toggle.getAttribute('aria-expanded'),'true'); // explicit preference survives resizing
  await form.getByRole('button',{name:'Hide report sidebar'}).click();
  assert.equal(await form.evaluate(el=>el.scrollWidth<=innerWidth),true);
  const panel=await form.locator('.lab-report-window').boundingBox();assert.ok(panel.y>=0&&panel.y+panel.height<=845);
  await screenshot(student,'report-full-page-mobile');await student.setViewportSize({width:1500,height:1000});
  await form.getByRole('button',{name:'Close for now'}).click();await form.waitFor({state:'detached'});
  let releaseStatus;
  const statusGate=new Promise(resolve=>releaseStatus=resolve);
  await student.route('**/api/eagle-lab/bootstrap*',async route=>{await statusGate;await route.continue();});
  const refreshedReports=student.waitForResponse(response=>response.url()===base+'/api/assignments');
  await student.locator('#eagleLabRefreshBtn').click();await refreshedReports;
  await student.locator(`#eagleLabReportList [data-lab-report="${report.id}"]`).click();
  await form.waitFor();assert.equal(await student.locator('#eagleLabRefreshBtn').isDisabled(),true,'Reports open while server probes are pending');
  releaseStatus();await student.waitForFunction(()=>!document.querySelector('#eagleLabRefreshBtn').disabled);await student.unroute('**/api/eagle-lab/bootstrap*');
  assert.match(await form.locator('[data-report-question=notes]').inputValue(),/link light/);
  await form.locator('[data-response-image]').scrollIntoViewIfNeeded();
  await form.locator('[data-response-image] img').waitFor({state:'visible'});
  await form.getByRole('button',{name:'Submit report',exact:true}).click();
  await form.getByText('Submitted',{exact:true}).waitFor();
  await printPreview(student,form.getByRole('button',{name:'Print completed report',exact:true}),'report-completed-print');
  await form.getByRole('button',{name:'Close for now'}).click();
  await tc.request.post(base+'/api/assignments/update',{headers:teacherHeaders,data:{assignmentId:report.id,active:false}});
  await student.locator('#eagleLabRefreshBtn').click();
  await student.locator(`#eagleLabReportList [data-lab-report="${report.id}"]`).click();
  assert.equal(await form.locator('[data-report-submit]').count(),0);
  assert.equal(await form.locator('[data-report-question=notes]').isDisabled(),true);
  await form.getByRole('button',{name:'Close for now'}).click();
  await teacher.locator('#ideViewBtn').click();await teacher.locator('#roleMenuBtn').click();await teacher.locator('#teacherDashboardBtn').click();
  await teacher.locator('[data-view=dash-assignments]').click();await teacher.locator('#teacherAssignmentsClassSelect').selectOption('agenda-class');
  await teacher.locator('#assignmentLibrarySearch').fill('Hardware investigation');
  await teacher.locator(`.assignment-title-row[data-id="${report.id}"]`).click();
  await teacher.getByRole('button',{name:'Edit assignment',exact:true}).click();
  await teacher.locator('.lab-composer-preview').waitFor();
  await screenshot(teacher,'report-composer');
  const edited=teacher.waitForResponse(response=>response.url().endsWith('/api/assignments/update')&&response.request().method()==='POST');
  await teacher.locator('.assignment-composer .modal-save-btn').click();
  assert.equal((await edited).status(),200);
  await teacher.locator('.assignment-composer').waitFor({state:'detached'});
  await teacher.getByRole('tab',{name:'Submissions',exact:true}).click();
  await screenshot(teacher,'report-submission-roster');
  await teacher.locator('.grade-quiz-btn').click();
  const grade=teacher.locator('.lab-report-grading');await grade.waitFor();
  assert.equal(await grade.locator('.lab-report-text-box').count(),1);
  await grade.locator('[data-response-image]').scrollIntoViewIfNeeded();
  await grade.locator('[data-response-image] img').waitFor({state:'visible'});
  assert.equal(await grade.locator('.quiz-manual-score').count(),4);
  await grade.locator('.quiz-manual-score[data-question-id=photo]').fill('4');
  await grade.locator('.quiz-score-save-status[data-question-id=photo]').getByText('Saved',{exact:true}).waitFor();
  await screenshot(teacher,'report-grading');
  await printPreview(teacher,grade.getByRole('button',{name:'Print completed report',exact:true}),'report-teacher-print');
  await printPreview(teacher,grade.getByRole('button',{name:'Print blank report',exact:true}),'report-blank-print');
  assert.deepEqual(errors,[]);
  await tc.close();await sc.close();
  console.log('PASS: author image/video uploads, folders, full-page desktop/mobile, autosave recovery, image responses, submission, closed report, grading and both print layouts');
}finally{await browser.close();fixture?.kill();}
