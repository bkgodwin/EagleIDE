// Real Python/JavaScript exam runs, including an active-exam page refresh.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
const moduleName=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',x=>stderr+=x);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr)),30000);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr)));fixture.stdout.on('data',x=>{output+=x;for(const line of output.split(/\r?\n/))try{const value=JSON.parse(line);if(value.url){clearTimeout(timer);resolve(value.url);}}catch{}});});
let browser;
try {
  browser=await chromium.launch({headless:true,...(process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.addInitScript(()=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({userToken:'agenda-student',currentUser:{email:'student@example.test',name:'Jamie Lee',role:'student'}})));
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
  async function post(path,headers,data) {const r=await context.request.post(base+path,{headers,data});assert.equal(r.status(),200,await r.text());return r.json();}
  for(const [language,source,expected] of [['python','print(6 * 7)','42'],['javascript','console.log("Exam run restored");','Exam run restored']]) {
    const {assignment}=await post('/api/assignments/create',th,{classId:'agenda-class',name:language+' execution exam',examTopics:'Coding',assignmentType:'exam',examDate:'2026-12-16',examQuestionCount:1,quiz:{questions:[{id:'code',type:'coding_response',question:'Run the starter code.',codeLanguage:language,starterCode:source,points:2}]}});
    const endpoint='/api/lab-exams/'+assignment.id;
    await post(endpoint+'/teacher',th,{action:'open'});
    await post(endpoint+'/session',sh,{action:'start',clientId:'a'.repeat(32)});
    await post(endpoint+'/session',sh,{action:'pause',clientId:'a'.repeat(32),reason:'navigation'});
    await page.goto(base,{waitUntil:'networkidle'});
    // A paused exam still restricts resources. Class metadata must remain available
    // so the shared connection can finish restoring the authenticated session.
    await page.waitForFunction(()=>window.EagleIDE?.connection?.canRun());
    await page.locator('.lab-exam-gate').waitFor();
    await post(endpoint+'/teacher',th,{action:'resume',email:'student@example.test'});
    await page.locator('.lab-exam-gate button').first().click();
    const report=page.locator('.lab-exam-document');await report.waitFor();
    async function run() {
      await report.locator('[data-code-run]').click();
      await report.locator('.lab-coding-shell pre').filter({hasText:expected}).waitFor();
      await report.locator('.lab-coding-shell pre').filter({hasText:'[Finished]'}).waitFor();
      assert.doesNotMatch(await report.locator('.lab-coding-shell pre').innerText(),/unavailable|connection error/i);
    }
    await run();
    await page.reload({waitUntil:'networkidle'});
    await page.waitForFunction(()=>window.EagleIDE?.connection?.canRun());
    await page.locator('.lab-exam-gate').waitFor();
    await post(endpoint+'/teacher',th,{action:'resume',email:'student@example.test'});
    await page.locator('.lab-exam-gate button').first().click();await report.waitFor();
    await run();
    await report.locator('[data-report-submit]').first().click();
    await page.waitForFunction(()=>!LabExams.isActive());
  }
  assert.deepEqual(errors,[]);
  console.log('Python and JavaScript exam execution survives active-exam refresh.');
} finally {await browser?.close();fixture.kill();}
