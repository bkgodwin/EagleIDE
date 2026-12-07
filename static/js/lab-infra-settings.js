/* Class-owner Infra controls. Progress and editor assets are requested separately. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = (...args) => window.EagleLab.api(...args);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const identity = () => window.EagleIDE?.getContext?.().TEACHER_TOKEN || '';
  let account=identity(), classId='', generation=0, data=null, progress=null, progressPending=null;
  const drafts=new Map(), labDrafts=new Map(), writes=new Set();
  const path = id => `/api/network/teacher/classes/${encodeURIComponent(id)}`;
  const current = (version, key) => version===generation && key===identity();
  const status = text => { $('labInfraStatus').textContent=text; };
  function values() {
    return {access:{infra:$('labInfraEnabled').checked},scenario_visibility:Object.fromEntries(
      [...$('labInfraScenarios').querySelectorAll('input')].map(input=>[input.dataset.infraScenario,input.checked]))};
  }
  function changed() {
    if(!data)return;
    const value=values();drafts.set(classId,value);
    status('Unsaved Infra Sim access changes.');count();
  }
  function count() {
    const inputs=[...$('labInfraScenarios').querySelectorAll('input')];
    $('labInfraScenarioCount').textContent=`${inputs.filter(i=>i.checked).length}/${inputs.length} enabled`;
    $('labInfraSave').disabled=!drafts.has(classId)||writes.has(classId);
    $('labInfraDiscard').disabled=!drafts.has(classId)||writes.has(classId);
  }
  function renderAccess() {
    const draft=drafts.get(classId);
    $('labInfraEnabled').checked=draft?.access.infra??data.access.infra;
    $('labInfraScenarios').innerHTML=data.scenarios.map(item=>`<label class="admin-setting-toggle"><input type="checkbox" data-infra-scenario="${esc(item.id)}" ${(draft?.scenario_visibility[item.id]??item.visible)?'checked':''}><span><strong>${esc(item.title)}</strong><small>${esc(item.description)}</small></span></label>`).join('');
    $('labInfraRules').disabled=false;
    $('labInfraPreview').disabled=!data.global_access.infra;
    status(draft?'Unsaved Infra Sim access changes.':!data.global_access.infra?'Infra Sim is disabled school-wide. Class settings can still be saved.':'Access settings are saved.');
    count();
  }
  function renderLabs() {
    $('networkTeacherInfraLabList').innerHTML=data.infra_labs?.map(lab=>{
      const draft=labDrafts.get(`${classId}/${lab.id}`)||lab;
      return `<article class="lab-settings-assignment" data-infra-lab="${esc(lab.id)}"><div><h4>${esc(lab.title)}</h4><p>${esc(lab.description)}</p></div><label><input type="checkbox" data-infra-lab-assigned="${esc(lab.id)}" ${draft.assigned?'checked':''}> Assign to class</label><label>Allowed submissions<input type="number" min="0" max="2147483647" step="1" data-infra-lab-allowance="${esc(lab.id)}" value="${draft.submissions}"></label><div class="infra-actions"><button class="btn run" type="button" data-infra-lab-save="${esc(lab.id)}">Save assignment</button><button class="btn secondary" type="button" data-infra-lab-preview="${esc(lab.id)}" data-title="${esc(lab.title)}" ${data.global_access.infra?'':'disabled title="Infra Sim is disabled school-wide"'}>Preview lab</button></div><p data-lab-save-status role="status"></p></article>`;
    }).join('') || '<p>Lab settings are temporarily unavailable. Refresh to try again.</p>';
  }
  async function open(id) {
    if(account!==identity()){drafts.clear();labDrafts.clear();account=identity();}
    classId=id;data=null;progress=null;progressPending=null;
    const version=++generation,key=identity();
    $('labInfraRules').disabled=true;$('labInfraAssignments').open=false;$('labInfraProgress').open=false;
    $('networkTeacherInfraLabList').replaceChildren();$('labInfraScenarios').replaceChildren();$('labInfraProgressContent').replaceChildren();
    status(id?'Loading Infra Sim settings…':'Create a class to configure Infra Sim.');
    if(!id)return;
    try {
      const result=await api(`${path(id)}?include_progress=0`);
      if(!current(version,key))return;
      data=result;renderAccess();renderLabs();
    } catch(error){if(current(version,key))status(error.message);}
  }
  async function save() {
    if(!data||writes.has(classId)||!drafts.has(classId))return;
    const id=classId,draft=drafts.get(id),version=generation,key=identity();
    writes.add(id);count();status('Saving Infra Sim access…');
    try {
      const result=await api(`${path(id)}/settings`,{method:'PUT',body:JSON.stringify(draft)});
      if(key!==identity())return;
      if(drafts.get(id)===draft)drafts.delete(id);
      if(current(version,key)){
        data.access=result.access;
        data.scenarios.forEach(item=>{item.visible=result.scenario_visibility[item.id];});
        renderAccess();
      }
      window.EagleLabAccess?.refresh(null,true);
    } catch(error){if(current(version,key))status(`Changes kept. ${error.message}`);}
    finally{writes.delete(id);if(current(version,key))count();}
  }
  function renderProgress(result) {
    const roster=result.starter_roster||[],lessons=result.starter_labs.length;
    const starter=`<h4>Starter Labs</h4><div class="lab-settings-table"><table><thead><tr><th>Student</th><th>Current completion</th><th>Best completion</th></tr></thead><tbody>${roster.map(s=>`<tr><th scope="row">${esc(s.name)}</th><td>${s.progress?.completed||0}/${lessons}</td><td>${s.progress?.best_completed||0}/${lessons}</td></tr>`).join('')}</tbody></table></div>`;
    $('labInfraProgressContent').innerHTML=starter+(result.infra_labs||[]).map(lab=>`<details class="lab-settings-disclosure"><summary>${esc(lab.title)}</summary><div class="lab-settings-table"><table><thead><tr><th>Student</th><th>Latest</th><th>Best</th><th>Submissions</th><th>Progress</th><th>Actions</th></tr></thead><tbody>${lab.students.map(s=>`<tr><th scope="row">${esc(s.name)}</th><td>${s.latest?Number(s.latest.score)+'%':'—'}</td><td>${s.best==null?'—':Number(s.best)+'%'}</td><td>${s.attempts}/${lab.submissions||'Unlimited'}</td><td>${s.started?s.completed+'/5 sections':'Not started'}</td><td><button class="btn secondary" type="button" data-infra-lab-reset="${esc(lab.id)}" data-email="${esc(s.email)}" ${s.started?'':'disabled'}>Reset attempts</button></td></tr>`).join('')}</tbody></table></div></details>`).join('');
    $('labInfraProgressStatus').textContent=!roster.length?'No students are enrolled.':!result.infra_labs?'Lab scores are temporarily unavailable.':'Progress loaded on demand.';
  }
  async function loadProgress(force=false) {
    if(!data||(!force&&progress)||progressPending)return;
    const version=generation,key=identity();
    $('labInfraProgressStatus').textContent='Loading student progress…';
    const request=api(path(classId));progressPending=request;
    try{const result=await request;if(current(version,key)){progress=result;renderProgress(result);}}
    catch(error){if(current(version,key))$('labInfraProgressStatus').textContent=error.message;}
    finally{if(progressPending===request)progressPending=null;}
  }
  async function assignment(button) {
    const id=classId,lab=button.dataset.infraLabSave||button.dataset.infraLabReset;
    const version=generation,key=identity(),lock=`${id}/${lab}`;
    if(writes.has(lock))return;
    const row=button.closest('article'),reset=!!button.dataset.infraLabReset;
    let body, draft;
    if(reset){
      if(!confirm('Reset attempts and submitted answers for this student? Their design is kept.'))return;
      body={email:button.dataset.email};
    } else {
      const input=row.querySelector('input[type="number"]');
      if(!input.reportValidity()||input.value==='')return;
      body={assigned:row.querySelector('input[type="checkbox"]').checked,submissions:Number(input.value)};
      draft=labDrafts.get(lock);
    }
    writes.add(lock);button.disabled=true;
    const target=row?.querySelector('[data-lab-save-status]')||$('labInfraProgressStatus');
    try {
      await api(`${path(id)}/infra-labs/${encodeURIComponent(lab)}${reset?'/reset':''}`,{method:reset?'POST':'PUT',body:JSON.stringify(body)});
      if(key!==identity())return;
      if(!reset&&labDrafts.get(lock)===draft)labDrafts.delete(lock);
      if(current(version,key)){
        target.textContent=reset?'Attempts reset.':labDrafts.has(lock)?'Saved. Newer edits remain unsaved.':'Assignment saved.';
        if(reset){progress=null;await loadProgress(true);}
      }
    } catch(error){if(current(version,key))target.textContent=`Changes kept. ${error.message}`;}
    finally{writes.delete(lock);button.disabled=false;}
  }
  document.querySelectorAll('[data-lab-settings-section]').forEach(button=>button.addEventListener('click',()=>$(button.dataset.labSettingsSection).scrollIntoView({block:'start',behavior:'auto'})));
  $('labInfraRules').addEventListener('change',changed);
  $('labInfraSave').addEventListener('click',save);
  $('labInfraDiscard').addEventListener('click',()=>{if(!data)return;drafts.delete(classId);renderAccess();});
  $('labInfraRules').addEventListener('click',event=>{
    const button=event.target.closest('[data-infra-scenarios]');if(!button)return;
    $('labInfraScenarios').querySelectorAll('input').forEach(input=>{input.checked=button.dataset.infraScenarios==='all';});changed();
  });
  $('networkTeacherInfraLabList').addEventListener('input',event=>{
    const row=event.target.closest('[data-infra-lab]');if(!row)return;
    labDrafts.set(`${classId}/${row.dataset.infraLab}`,{assigned:row.querySelector('input[type="checkbox"]').checked,submissions:row.querySelector('input[type="number"]').value});
    row.querySelector('[data-lab-save-status]').textContent='Unsaved assignment changes.';
  });
  $('labInfraSettings').addEventListener('click',async event=>{
    const button=event.target.closest('button');if(!button)return;
    if(button.dataset.infraLabSave||button.dataset.infraLabReset)assignment(button);
    if(button.dataset.infraLabPreview){
      const id=classId,key=identity();button.disabled=true;
      try{await window.EagleFeatures.load('infraSim');if(key!==identity()||id!==classId)return;$('teacherDashboardModal').style.display='none';await window.EagleInfra.preview({id:button.dataset.infraLabPreview,classId:id,title:button.dataset.title});}
      catch(error){status(error.message);}finally{button.disabled=false;}
    }
  });
  $('labInfraPreview').addEventListener('click',()=>{$('teacherDashboardModal').style.display='none';window.EagleLab.show({tab:'infra'});});
  $('labInfraProgress').addEventListener('toggle',()=>{if($('labInfraProgress').open)loadProgress();});
  $('labInfraProgressRefresh').addEventListener('click',()=>loadProgress(true));
  window.addEventListener('eagle-context-updated',()=>{if(account!==identity()){generation++;account=identity();data=null;drafts.clear();labDrafts.clear();writes.clear();$('labInfraRules').disabled=true;['labInfraScenarios','networkTeacherInfraLabList','labInfraProgressContent'].forEach(id=>$(id).replaceChildren());status('');}});
  window.LabInfraSettings={open};
})();
