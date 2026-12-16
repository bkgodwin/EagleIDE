// Synthetic end-to-end coverage, saved report and bank-aware analytics in a real browser.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {isAbsolute,join} from 'node:path';
import {mkdirSync} from 'node:fs';
const moduleName=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--mock-ai'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let stderr='';fixture.stderr.on('data',x=>stderr+=x);
const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(Error('Fixture timeout '+stderr)),30000);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+stderr)));fixture.stdout.on('data',x=>{output+=x;for(const line of output.split(/\r?\n/))try{const value=JSON.parse(line);if(value.url){clearTimeout(timer);resolve(value.url);}}catch{}});});
let browser;const errors=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.EAGLE_LAB_BROWSER?{executablePath:process.env.EAGLE_LAB_BROWSER}:{})});
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.addInitScript(()=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}})));
 const page=await context.newPage(),aiRequests=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(/\/(coverage|analysis-report)$/.test(new URL(r.url()).pathname)&&r.method()==='POST')aiRequests.push({path:new URL(r.url()).pathname,body:r.postDataJSON()});});
 const th={'X-Teacher-Token':'agenda-teacher'},sh={'X-User-Token':'agenda-student'};
 async function post(path,headers,data){const r=await context.request.post(base+path,{headers,data});assert.equal(r.status(),200,await r.text());return r.json();}
 const created=await post('/api/assignments/create',th,{classId:'agenda-class',name:'Analysis exam',examTopics:'Foundations',assignmentType:'exam',examDate:'2026-12-16',examQuestionCount:1,quiz:{questions:[{id:'q1',type:'multiple_choice',question:'Choose the language.',options:['Python','Ethernet'],correctAnswer:0,points:1},{id:'q2',type:'multiple_choice',question:'Choose the protocol.',options:['TCP','Apple'],correctAnswer:0,points:1}]}});
 const assignment=created.assignment,endpoint='/api/lab-exams/'+assignment.id;
 await post(endpoint+'/teacher',th,{action:'open'});
 await post(endpoint+'/session',sh,{action:'start',clientId:'a'.repeat(32)});
 const view=await context.request.get(base+'/api/lab-reports/'+assignment.id+'/report',{headers:{...sh,'X-Exam-Client':'a'.repeat(32)}}).then(r=>r.json());
 const q=view.quiz.questions.find(q=>q.type==='multiple_choice');
 await post('/api/quiz/submit',{...sh,'X-Exam-Client':'a'.repeat(32)},{assignmentId:assignment.id,quizResponses:[{questionId:q.id,answer:0}]});
 await page.goto(base,{waitUntil:'networkidle'});await page.locator('#eagleLabViewBtn').click();await page.waitForFunction(()=>!!window.LabExams);
 await page.evaluate(a=>LabExams.teacherReview(a),assignment);const monitor=page.locator('.lab-exam-dashboard');await monitor.waitFor();
 await monitor.locator('[data-view=analytics]').click();await monitor.locator('[data-analysis-status]').filter({hasText:'Prepare coverage'}).waitFor();
 assert.equal(await monitor.locator('[data-prepare-report]').isDisabled(),true);
 assert.equal(await monitor.locator('[data-question-performance] tbody tr').count(),2);
 assert.match(await monitor.locator('[data-question-performance]').innerText(),/1 \/ 1/);
 await page.route('**/api/lab-exams/*/coverage',async route=>{const response=await route.fetch(),body=await response.json();body.thinkingNote='Synthetic model thinking notice.';await route.fulfill({response,json:body});});
 assert.equal(await monitor.locator('[data-analysis-thinking]').isChecked(),false);await monitor.locator('[data-prepare-coverage]').click();await monitor.locator('[data-analysis-content]').getByRole('cell',{name:'Reasoning',exact:true}).first().waitFor({timeout:60000});
 assert.equal(aiRequests.at(-1).body.thinking,false);assert.match(await monitor.locator('[data-thinking-result]').innerText(),/Synthetic model thinking notice/);await monitor.locator('[data-analysis-thinking]').check();const regenerated=page.waitForResponse(r=>r.url().endsWith('/coverage')&&r.request().method()==='POST');await monitor.locator('[data-prepare-coverage]').click();assert.equal((await regenerated).status(),200);await monitor.locator('[data-status]').filter({hasText:'Coverage saved.'}).waitFor({timeout:60000});await monitor.locator('[data-analysis-content]').getByRole('cell',{name:'Reasoning',exact:true}).first().waitFor({timeout:60000});assert.equal(aiRequests.at(-1).body.thinking,true);
 assert.match(await monitor.locator('[data-analysis-content]').innerText(),/Reasoning/);
 await monitor.locator('[data-prepare-report]').click();await monitor.locator('[data-analysis-narrative] h1').filter({hasText:'Class performance'}).waitFor({timeout:60000});assert.equal(await monitor.locator('[data-analysis-narrative] strong').innerText(),'Strong');assert.equal(await monitor.locator('[data-analysis-narrative] li').count(),1);assert.equal(await page.evaluate(()=>window.examReportInjected),undefined);assert.equal(aiRequests.at(-1).body.thinking,true);assert.match(aiRequests.at(-1).path,/analysis-report$/);
 assert.equal(await monitor.locator('.exam-analysis-metric').count(),4);assert.equal(await monitor.locator('.exam-analysis-panel').count(),4);assert.match(await monitor.locator('.exam-analysis-metric').nth(2).innerText(),/Students with evidence\s+1/);assert.equal(await monitor.locator('.exam-analysis-sections').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
 if(process.env.EAGLE_LAB_SCREENSHOT_DIR){mkdirSync(process.env.EAGLE_LAB_SCREENSHOT_DIR,{recursive:true});await monitor.locator('[data-deep-analytics]').screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,'exam-analytics-desktop.png')});}
 await monitor.locator('[data-question-topic]').selectOption('Reasoning');
 await monitor.locator('[data-question-order]').selectOption('low');
 assert.match(await monitor.locator('[data-question-performance] tbody tr').first().innerText(),/1 \/ 1/);
 await monitor.locator('.exam-analysis-student summary').first().click();
 await monitor.locator('.exam-analysis-student').first().getByRole('cell',{name:'Reasoning',exact:true}).waitFor();
 const individual=page.waitForEvent('download');
 await monitor.getByRole('button',{name:'Download student PDF'}).click();
 const studentPDF = await individual;
 assert.match(studentPDF.suggestedFilename(),/-Jamie-Lee-attempt-1\.pdf$/);
 if(process.env.EAGLE_LAB_SCREENSHOT_DIR)await studentPDF.saveAs(join(process.env.EAGLE_LAB_SCREENSHOT_DIR,'student-exam-report.pdf'));
 await monitor.locator('[data-view=students]').click();
 await monitor.locator('[data-email="student@example.test"] [data-student-review]').click();
 const reviewed=page.waitForEvent('download');
 await monitor.locator('[data-review-pdf]').click();
 assert.match((await reviewed).suggestedFilename(),/-Jamie-Lee-attempt-1\.pdf$/);
 await monitor.locator('[data-view=analytics]').click();

 const download=page.waitForEvent('download');await monitor.locator('[data-export=pdf]').click();assert.match((await download).suggestedFilename(),/\.pdf$/);
 await page.setViewportSize({width:390,height:844});await monitor.locator('[data-view=analytics]').click();assert.ok(await monitor.locator('[data-deep-analytics]').isVisible());await monitor.locator('.exam-analysis-panel').first().waitFor();assert.equal(await monitor.locator('.exam-analysis-sections').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);assert.equal(await monitor.locator('.exam-analysis-panel').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);if(process.env.EAGLE_LAB_SCREENSHOT_DIR){await monitor.locator('.exam-analysis-panel').first().scrollIntoViewIfNeeded();await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,'exam-analytics-mobile-panel.png')});}
 await page.evaluate(()=>document.body.classList.add('light-mode'));
 assert.equal(await monitor.locator('.exam-analysis-panel').first().evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
 assert.equal(await monitor.locator('.exam-analysis-panel').first().evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 if(process.env.EAGLE_LAB_SCREENSHOT_DIR)await page.screenshot({path:join(process.env.EAGLE_LAB_SCREENSHOT_DIR,'exam-analytics-mobile-light.png')});
 await monitor.locator('[data-present]').click();await monitor.locator('[data-view=analytics]').click();await monitor.locator('[data-analysis-content]').getByText('Class reports are hidden in anonymous presentation.').waitFor();
 await monitor.locator('.exam-analysis-student summary').first().click();
 assert.equal(await monitor.getByRole('button',{name:'Download student PDF'}).count(),0);
 assert.equal(errors.length,0,errors.join('\n'));console.log('Exam analytics browser workflow passed.');
}finally{await browser?.close();fixture.kill();}
