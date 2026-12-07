// Only synthetic accounts, temporary data, and loopback servers.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium,webkit}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--public-access'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let logs='';fixture.stderr.on('data',c=>logs=(logs+c).slice(-4000));
const row=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error(logs)),30000);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+logs)));fixture.stdout.on('data',c=>{text+=c;for(const line of text.split(/\r?\n/)){try{const value=JSON.parse(line);if(value.url){clearTimeout(timer);resolve(value);}}catch{}}});});
const touch=process.env.EAGLE_LAB_TEST_ENGINE==='webkit';
const browser=await(touch?webkit:chromium).launch(touch?{headless:true}:{headless:true,executablePath:process.env.EAGLE_LAB_BROWSER});
const errors=[];
async function shot(page,name){const dir=process.env.EAGLE_LAB_SCREENSHOT_DIR;if(dir){mkdirSync(dir,{recursive:true});await page.screenshot({path:join(dir,name+(touch?'-touch':'')+'.png')});}}
async function pageFor(role){
 const ctx=await browser.newContext({viewport:touch?{width:1024,height:1366}:{width:1510,height:980},hasTouch:touch,isMobile:touch});
 if(role)await ctx.addInitScript(role=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify({userToken:role==='student'?'agenda-student':'agenda-classless',currentUser:{email:role==='student'?'student@example.test':'visitor@example.test',role:'student'}})),role);
 const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());await page.goto(row.url,{waitUntil:'networkidle'});return page;
}
async function run(page,source,input){return page.evaluate(({source,input})=>new Promise((resolve,reject)=>{
 const socket=window.io(),ctx=window.EagleIDE.getContext();let output='',sent=false;
 const timer=setTimeout(()=>{socket.disconnect();reject(Error('Run timed out '+output));},15000);
 socket.on('connect',()=>socket.emit('run_code',{code:source,language:'python',user_token:ctx.USER_TOKEN||'',file_path:''}));
 socket.on('output',value=>{output+=value.data||'';if(!sent&&input!=null&&output.includes('[[_IDE_INPUT_]]')){sent=true;socket.emit('send_input',{data:input,user_token:ctx.USER_TOKEN||''});}});
 socket.on('finished',()=>{clearTimeout(timer);socket.disconnect();resolve(output);});
}),{source,input});}
try{
 const page=await pageFor();
 await page.locator('#publicAgendaPrompt').filter({hasText:'First, select a teacher'}).waitFor();
 assert.equal(await page.locator('.site-portals article').count(),3);
 assert.ok(await page.locator('#topbarPrimary').evaluate(n=>n.clientHeight<80));
 await page.locator('#wikiNavBtn').click();assert.equal(await page.locator('#wikiNavBtn').isVisible(),true);
 await page.locator('#publicAgendaTeacher').selectOption({label:'Alex Rivera'});
 await page.locator('#publicAgendaClass').selectOption('agenda-class');
 await page.waitForFunction(()=>document.querySelector('#publicAgendaPrompt').hidden);
 await shot(page,'public-wiki-home');
 const h={'X-Teacher-Token':'agenda-teacher'};
 const asset=await page.request.post(row.url+`/api/teacher/classes/agenda-class/lesson-plans/${row.week}/assets`,{headers:h,data:{path:'loops.py'}}).then(r=>r.json());assert.equal(asset.ok,true);
 const plan=await page.request.get(row.url+`/api/teacher/classes/agenda-class/lesson-plans?week=${row.week}`,{headers:h}).then(r=>r.json());
 const saved=await page.request.put(row.url+`/api/teacher/classes/agenda-class/lesson-plans/${row.week}`,{headers:h,data:{expected_version:plan.plan.version,days:{...plan.plan.days,monday:{...plan.plan.days.monday,attachment_ids:[asset.asset.id]}},notes_markdown:'PRIVATE NOTE SHOULD STAY PRIVATE',notes_public:false}});assert.equal(saved.status(),200);
 await page.locator('#publicAgendaClass').selectOption('agenda-section');await page.locator('#publicAgendaClass').selectOption('agenda-class');
 await page.locator('#studentLessonPlanHost [data-asset-id]').click();
 await page.waitForFunction(()=>!document.body.classList.contains('wiki-mode'));
 assert.match(await page.evaluate(()=>window.EagleIDE.getContext().getEditorSnapshot().code),/for number/);
 assert.equal(await page.locator('#workspaceSwitchBtn').isVisible(),false);
 assert.match(await run(page,'print("guest hello")'),/guest hello/);
 assert.match(await run(page,'import math'),/Imports are unavailable/);
 assert.match(await run(page,'open("no.txt", "w")'),/File operations are unavailable/);
 await page.locator('#eagleLabViewBtn').click();
 await page.locator('#labDataCenterCard').waitFor();
 for(const id of ['labDataCenterCard','labTabDataCenter']){assert.equal(await page.locator('#'+id).isVisible(),true);assert.equal(await page.locator('#'+id).isDisabled(),true);}
 await page.evaluate(()=>window.EagleLab.selectTab('data-center'));assert.equal(await page.locator('#labPanelReports').isVisible(),true);
 await page.locator('#labTabReports').focus();await page.keyboard.press('ArrowRight');await page.locator('.lab-diagram-library').waitFor();
 await page.locator('#eagleLabManualBtn').click();await page.locator('.lab-manual-window').waitFor();
 await page.locator('#eagleLabDiagramBtn').click();await page.locator('[data-guest-diagram]').click();await page.locator('.lab-diagram-editor').waitFor();
 await page.locator('[data-diagram-done]').click();
 await page.locator('#labTabInfra').click();await page.locator('#networkWifiBtn').click();await page.locator('#wifiViewport').waitFor();
 assert.ok(await page.locator('#wifiWorkspace').evaluate(n=>n.clientWidth>innerWidth-40));
 assert.equal(await page.locator('#labTabDataCenter').evaluate(n=>n.hidden),false);assert.equal(await page.locator('#labTabDataCenter').isDisabled(),true);
 await shot(page,'public-infra-fullscreen');
 await page.locator('[data-lab-home]').click();assert.equal(await page.locator('#labPanelReports').isVisible(),true);
 const sharing=await page.request.post(row.url+'/api/teacher/classes/agenda-class/lesson-plans/sharing',{headers:h}).then(r=>r.json());
 const shared=await pageFor();await shared.goto(sharing.public_url,{waitUntil:'networkidle'});await shared.locator('[data-asset-id]').click();
 await shared.waitForURL('**/ide');await shared.waitForFunction(()=>window.EagleIDE?.getContext?.().getEditorSnapshot().code.includes('for number'));
 assert.equal(await shared.evaluate(()=>window.name),'');
 const classless=await pageFor('classless');
 assert.equal((await classless.request.get(row.url+'/api/files/list',{headers:{'X-User-Token':'agenda-classless'}})).status(),403);
 assert.equal((await classless.request.get(row.url+'/api/lab-diagrams',{headers:{'X-User-Token':'agenda-classless'}})).status(),401);
 assert.match(await run(classless,'__import__("math")'),/Imports are unavailable/);
 await classless.locator('#ideViewBtn').click();await classless.locator('#languageSelector').selectOption('javascript');
 assert.equal(await classless.evaluate(()=>window.EagleIDE.getContext().getEditorSnapshot().language),'javascript');
 const student=await pageFor('student');await student.locator('#eagleLabViewBtn').click();
 await student.locator('#labDataCenterCard').waitFor();
 await student.waitForFunction(()=>!document.querySelector('#labDataCenterCard').disabled&&!document.querySelector('#labTabDataCenter').disabled);
 assert.deepEqual(await student.locator('[data-lab-open]').evaluateAll(nodes=>nodes.filter(n=>!n.hidden).map(n=>n.dataset.labOpen)),await student.locator('[data-lab-tab]').evaluateAll(nodes=>nodes.filter(n=>!n.hidden&&n.dataset.labTab!=='reports').map(n=>n.dataset.labTab)));
 await shot(student,'lab-datacenter-card');
 await student.locator('#labDataCenterCard').click();await student.locator('#labPanelDataCenter').waitFor();
 await student.locator('[data-lab-home]').click();await student.locator('#labTabInfra').click();
 await student.locator('#networkWifiBtn').waitFor();assert.equal(await student.locator('#wifiLabsClass').count(),0);
 assert.equal((await student.request.get(row.url+'/api/network/bootstrap?class_id=other-class',{headers:{'X-User-Token':'agenda-student'}})).status(),404);
 await student.locator('[data-lab-home]').click();await student.locator('#labTabDataCenter').waitFor();
 assert.deepEqual(errors,[]);console.log('PASS public agenda, ephemeral code, restricted runners, classless account, public Lab tools, full-screen Infra, class scope, and existing Data Center grant');
}catch(error){console.error(logs);throw error;}finally{await browser.close();fixture.kill();}
