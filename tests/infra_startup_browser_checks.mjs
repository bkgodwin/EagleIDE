// Isolated startup checks, including responses retained from before the Lab update.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
const module=process.env.EAGLE_LAB_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(isAbsolute(module)?pathToFileURL(module).href:module);
const fixture=spawn(process.env.EAGLE_LAB_PYTHON||'python',['tests/lesson_plan_browser_fixture.py','--lab','--public-access'],{cwd:new URL('..',import.meta.url),stdio:['ignore','pipe','pipe']});
let logs='';fixture.stderr.on('data',c=>logs=(logs+c).slice(-4000));
const {url}=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(Error(logs)),30000);fixture.on('exit',code=>reject(Error('Fixture exited '+code+' '+logs)));fixture.stdout.on('data',c=>{text+=c;for(const line of text.split(/\r?\n/)){try{const row=JSON.parse(line);if(row.url){clearTimeout(timer);resolve(row);}}catch{}}});});
const browser=await chromium.launch({headless:true,executablePath:process.env.EAGLE_LAB_BROWSER});
try{
  for(const role of ['teacher','student','guest']){
    const context=await browser.newContext();
    if(role!=='guest')await context.addInitScript(role=>sessionStorage.setItem('eagle-auth-session-v1',JSON.stringify(role==='teacher'?{teacherToken:'agenda-teacher',currentTeacher:{email:'teacher@example.test',role:'teacher'}}:{userToken:'agenda-student',currentUser:{email:'student@example.test',role:'student'}})),role);
    const page=await context.newPage(),errors=[],stale=[];
    page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
    // Old immutable URLs must never be reused with the new document.
    await page.route('**/static/js/**',async route=>{
      const asset=new URL(route.request().url());
      const legacy={'/static/js/infra-sim.js':'20261207-lab','/static/js/eagle-lab.js':'20261207-infra','/static/js/diagram-editor.js':'20261206-the-lab','/static/js/lab-infra-settings.js':'20261207-lab'};
      if(legacy[asset.pathname]===asset.searchParams.get('v')){
        stale.push(asset.pathname);
        await route.fulfill({contentType:'application/javascript',body:asset.pathname.endsWith('/infra-sim.js')?'document.getElementById("wifiLabsClass").addEventListener("change",()=>{});':'throw new Error("Stale cached Lab script");'});
      }else await route.continue();
    });
    await page.goto(url,{waitUntil:'networkidle'});
    await page.locator('#eagleLabViewBtn').click();
    await page.locator('#labTabInfra').click();
    await page.waitForFunction(()=>typeof window.EagleInfra?.show==='function');
    await page.locator('#networkWifiBtn').waitFor();
    assert.equal(await page.locator('#labPanelInfra').isVisible(),true);
    assert.equal(await page.locator('#wifiLabsClass').count(),0);
    await page.locator('#networkWifiBtn').click();await page.locator('#wifiViewport').waitFor();
    await page.locator('[data-lab-home]').click();await page.locator('#labTabInfra').click();await page.locator('#wifiViewport').waitFor();
    assert.deepEqual(stale,[]);assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS '+role+' Infra startup, editor and return navigation with legacy cache responses');
  }
}finally{await browser.close();fixture.kill();}
