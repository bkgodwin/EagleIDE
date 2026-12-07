/* Infra Sim's small, lazy project library. The editor is loaded on demand. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const context = () => window.EagleIDE?.getContext?.() || {};
  const currentAuthKey = () => {const c=context();return c.ADMIN_TOKEN||c.WIKI_MANAGER_TOKEN||c.TEACHER_TOKEN||c.USER_TOKEN||'';};
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = (...args) => window.EagleLab.api(...args);
  const makeId = prefix => prefix + '-' + crypto.randomUUID();
  const state = {};
  let bootstrap, pending, bootstrapKey, libraryAction=0, view=0;
  const visible = () => document.body.classList.contains('eagle-lab-mode') && !$('labPanelInfra').hidden;
  async function requestBootstrap(force=false) {
    const key=currentAuthKey();
    if(bootstrapKey!==key){bootstrapKey=key;bootstrap=null;pending=null;}
    if(pending)return pending;
    if(bootstrap&&!force)return bootstrap;
    const request=api('/api/network/bootstrap').then(data=>{if(currentAuthKey()===key)bootstrap=data;return data;}).finally(()=>{if(pending===request)pending=null;});
    pending=request;return request;
  }
  function libraryRow(title,description,attributes,{meta='',remove=''}={}) {
    return `<li class="network-hub-row"><button class="network-hub-row-open" type="button" ${attributes}><span class="network-hub-row-main"><strong>${escapeHtml(title)}</strong><small>${escapeHtml(description)}</small><small>${escapeHtml(meta)}</small></span><span aria-hidden="true">↗</span></button>${remove?`<button class="infra-delete btn secondary" type="button" ${remove} aria-label="Delete ${escapeHtml(title)}">×</button>`:''}</li>`;
  }
  function renderLibrary(data) {
    $('networkPreviewWarning').hidden=!data.admin_preview;
    $('networkGuestNote').hidden=data.can_save;
    $('networkHubTools').hidden=false;
    renderStarterCatalog(data);
    renderInfraLabCatalog(data);
    const sites = data.saved_sites || [];
    const sitesAvailable = data.wifi_storage_available !== false;
    $('wifiSavedSection').hidden = !data.can_save;
    $('wifiSavedEmpty').hidden = !sitesAvailable || sites.length > 0;
    $('wifiSavedUnavailable').hidden = sitesAvailable;
    $('wifiSavedSites').innerHTML = sites.map(item =>
      libraryRow(item.title || 'Untitled Site', '', `data-open-site="${escapeHtml(item.id)}"`,
        { meta: item.updated_at ? new Date(Number(item.updated_at) * 1000).toLocaleString() : '', remove: `data-delete-site="${escapeHtml(item.id)}"` })
    ).join('');
    const scenarios = data.scenarios || [];
    $('wifiScenariosFolder').hidden = !scenarios.length;
    $('wifiScenarioCount').textContent = scenarios.length;
    $('wifiScenarioList').innerHTML = scenarios.map(item =>
      libraryRow(item.title, item.description, `data-open-scenario="${escapeHtml(item.id)}"`)
    ).join('');
  }
  function renderInfraLabCatalog(data) {
    const teacher = data.role === 'teacher', preview = teacher || data.role === 'admin';
    const labs = data.infra_labs || [], classes = data.infra_lab_classes || [];
    $('wifiLabsFolder').hidden = !['student', 'teacher', 'admin'].includes(data.role);
    $('wifiLabsClassField').hidden = !teacher;
    let classroom;
    if (teacher) {
      const same = state.infraLabClassKey === currentAuthKey();
      const preferred = same ? state.infraLabClassId : context().currentTeacherClassId || state.teacherClassId;
      state.infraLabClassId = same && preferred === '' ? '' :
        classes.find(item => item.id === preferred)?.id || classes[0]?.id || '';
      state.infraLabClassKey = currentAuthKey();
      const select = $('wifiLabsClass');
      select.innerHTML = '<option value="">Preview without a class</option>' + classes.map(item =>
        `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
      select.value = state.infraLabClassId;
      classroom = classes.find(item => item.id === select.value);
    }
    $('wifiLabsIntro').textContent = preview
      ? 'Open any lab for a private preview. Select a class to see student access; change assignments in the class dashboard.'
      : 'Build complete networks after Starter Labs. Scores are 70% network objectives and 30% conceptual questions.';
    const enabled = classroom && labs.filter(lab => classroom.infra_enabled && classroom.assigned[lab.id]).length;
    $('wifiLabsCount').textContent = labs.length ? String(labs.length) + (classroom ? ` labs · ${enabled} enabled` : '') : '';
    $('wifiLabsEmpty').hidden = labs.length > 0;
    $('wifiLabsEmpty').textContent = data.infra_labs_available === false ? 'Lab work is temporarily unavailable. Try again later.' :
      data.role === 'student' ? 'Your teacher has not assigned a lab yet.' : 'No labs are available.';
    $('wifiLabsList').innerHTML = labs.map(lab => {
      const available = classroom && classroom.infra_enabled && classroom.assigned[lab.id];
      const access = !preview ? '' : !classroom ? 'Private preview' :
        available ? `Enabled for students · ${classroom.name}` :
        classroom.assigned[lab.id] ? `Assigned · Infra Sim access is off for ${classroom.name}` : `Not enabled for students · ${classroom.name}`;
      const meta = preview ? `<small class="wifi-lab-access" data-enabled="${classroom ? Boolean(available) : 'unknown'}">${escapeHtml(access)}</small>` :
        `<small>${escapeHtml(lab.class_name)} · ${lab.attempts}/${lab.allowance || 'Unlimited'} submissions${lab.latest ? ' · Latest ' + lab.latest.score + '%' : ''}</small>`;
      return `<li class="network-hub-row">
        <button class="network-hub-row-open" type="button" data-wifi-lab="${escapeHtml(lab.id)}"
          data-class-id="${escapeHtml(preview ? classroom?.id || '' : lab.class_id)}" data-title="${escapeHtml(lab.title)}">
          <span class="network-hub-row-main"><strong>${escapeHtml(lab.title)}</strong><small>${escapeHtml(lab.description)}</small>${meta}</span>
          <span>${preview ? 'Open Lab' : lab.submitted ? 'Review' : lab.started ? 'Continue' : 'Start'}</span>
        </button></li>`;
    }).join('');
  }

  function renderStarterCatalog(data) {
    const lessons = data.starter_labs || [], progress = data.starter_progress;
    const completed = progress?.completed || 0;
    $('wifiStarterFolder').hidden = !lessons.length;
    const attempt = progress?.attempt || 1;
    $('wifiStarterCount').textContent = data.can_save && progress ?
      `${attempt > 1 ? 'Attempt ' + attempt + ' · ' : ''}${completed} of ${lessons.length} complete` : '';
    $('wifiStarterIntro').textContent = data.can_save
      ? 'Design and connect Cedar Street Community Studio. Each lesson continues on the same saved plan.'
      : 'Follow the studio lessons as a guest. Progress ends when you leave the editor. Download Project to keep your design.';
    const button = $('wifiStarterOpen');
    button.hidden = !lessons.length;
    const repeat = $('wifiStarterRepeat');
    repeat.hidden = !data.can_save || !progress?.revision;
    repeat.dataset.revision = progress?.revision ?? '';
    button.textContent = completed === lessons.length ? 'Open finished studio' :
      progress?.updated_at ? 'Continue Starter Labs' : 'Start Starter Labs';
    $('wifiStarterLessons').innerHTML = lessons.map((entry, i) => `<li>
      <span>${escapeHtml(entry.title)}</span>
      <small data-current="${i === completed}">${i < completed ? 'Complete' : i === completed ? 'Up next' : 'Later'}</small></li>`).join('');
  }

  async function fromLibrary(button, action) {
    const key=currentAuthKey(),number=++libraryAction;
    const valid=()=>number===libraryAction&&key===currentAuthKey()&&visible()&&!$('networkLibrary').hidden;
    button.disabled=true;button.setAttribute('aria-busy','true');$('networkLoading').textContent='';
    try {await action(valid);}catch(error){if(valid()){$('networkLoading').hidden=false;$('networkLoading').textContent=error.message;}}
    finally{button.disabled=false;button.removeAttribute('aria-busy');}
  }
  async function returnToLibrary(focus) {
    if(!await window.WifiSite?.leave())return;
    $('networkLibrary').hidden=false;
    await show({force:true});
    if(visible())(focus?.isConnected?focus:$('infraSimHeading')).focus({preventScroll:true});
  }
  async function show({force=false}={}) {
    const generation=++view,key=currentAuthKey();
    if(window.WifiSite?.canResume()&&!force){window.WifiSite.resume();return;}
    $('networkLibrary').hidden=false;
    $('networkLoading').hidden=false;$('networkLoading').textContent='Loading Infra Sim…';
    try{const data=await requestBootstrap(force);if(generation!==view||key!==currentAuthKey()||!visible())return;renderLibrary(data);$('networkLoading').hidden=true;}
    catch(error){if(generation===view&&key===currentAuthKey())$('networkLoading').textContent=error.message;}
  }
  function openInfra(button, { sample = false, siteId = '', scenarioId = '', file, starter = false, repeatRevision, guidedLab } = {}) {
    return fromLibrary(button, async valid => {
      const access = await requestBootstrap();
      if (!valid()) return;
      if (access.modes?.infra === false) throw new Error('Infra Sim is disabled for this account.');
      if (!access.can_save && (starter || scenarioId) && !window.confirm(
        'This is a guest session. Progress ends when you leave the editor. You can download your project and open that file later. Continue?'
      )) return;
      const returnFocus = scenarioId ? $('wifiScenariosFolder').querySelector('summary') : siteId ? null : button;
      if (file && file.size > access.wifi_limits.project_bytes) throw new Error('Project files must be 2 MB or smaller.');
      const [saved] = await Promise.all([
        siteId ? api(`/api/network/wifi-sites/${encodeURIComponent(siteId)}`) : null,
        window.EagleFeatures.load('wifiSite'),
      ]);
      if (!valid()) return;
      let project = scenarioId
        ? await api(`/api/network/wifi-scenarios/${encodeURIComponent(scenarioId)}`, { method: 'POST' })
        : saved;
      if (guidedLab) {
        project = await api(`/api/network/wifi-labs/${encodeURIComponent(guidedLab.id)}?class_id=${encodeURIComponent(guidedLab.classId)}`, { method: 'POST' });
        project.endpoint = `/api/network/wifi-labs/${encodeURIComponent(guidedLab.id)}?class_id=${encodeURIComponent(guidedLab.classId)}`;
        project.lab_title = guidedLab.title;
      }
      if (starter) project = await api('/api/network/wifi-starter', {
        method: 'POST',
        ...(repeatRevision ? { body: JSON.stringify({ reset: 'course', revision: repeatRevision }) } : {}),
      });
      if (file) {
        const body = await file.text();
        if (!valid()) return;
        project = await api('/api/network/wifi-project/validate', { method: 'POST', body });
      }
      if (!valid()) return;
      if (guidedLab && access.role !== 'student') $('teacherDashboardModal').style.display = 'none';
      window.WifiSite.open({
        api, authKey: currentAuthKey, canSave: access.can_save, limits: access.wifi_limits, catalog: access.wifi_cabling,
        makeId, escapeHtml, onBack: () => returnToLibrary(returnFocus),
      }, { site: scenarioId || starter || guidedLab ? project.site : project, sample, imported: Boolean(file),
        briefing: scenarioId ? project.briefing : null, starter: starter || guidedLab ? project : null });
    });
  }

  async function deleteInfra(siteId) {
    if (!confirm('Delete this saved site? This cannot be undone.')) return;
    try {
      await api(`/api/network/wifi-sites/${encodeURIComponent(siteId)}`, { method: 'DELETE' });
      await show({force:true});
    } catch (error) { alert(error.message); }
  }

  $('networkWifiBtn').addEventListener('click',event=>openInfra(event.currentTarget));
  $('wifiSampleSite').addEventListener('click',event=>openInfra(event.currentTarget,{sample:true}));
  $('wifiStarterOpen').addEventListener('click',event=>openInfra(event.currentTarget,{starter:true}));
  $('wifiStarterRepeat').addEventListener('click',event=>{if(confirm('Start a new Starter Labs attempt? Your best completion is retained.'))openInfra(event.currentTarget,{starter:true,repeatRevision:Number(event.currentTarget.dataset.revision)});});
  $('infraRefresh').addEventListener('click',()=>show({force:true}));
  $('wifiOpenFile').addEventListener('click',()=>$('wifiProjectFile').click());
  $('wifiProjectFile').addEventListener('change',event=>{const file=event.target.files[0];event.target.value='';if(file)openInfra($('wifiOpenFile'),{file});});
  $('wifiLabsClass').addEventListener('change',event=>{state.infraLabClassId=event.target.value;renderInfraLabCatalog(bootstrap);});
  $('networkLibrary').addEventListener('click',event=>{
    const b=event.target.closest('button');if(!b)return;
    if(b.dataset.openSite)openInfra(b,{siteId:b.dataset.openSite});
    if(b.dataset.openScenario)openInfra(b,{scenarioId:b.dataset.openScenario});
    if(b.dataset.deleteSite)deleteInfra(b.dataset.deleteSite);
    if(b.dataset.wifiLab)openInfra(b,{guidedLab:{id:b.dataset.wifiLab,classId:b.dataset.classId,title:b.dataset.title}});
  });
  window.addEventListener('eagle-context-updated',()=>{if(bootstrapKey!==currentAuthKey()){view++;libraryAction++;bootstrap=null;pending=null;$('networkHubTools').hidden=true;$('networkLoading').textContent='';}});
  window.EagleInfra={show, suspend:()=>{view++;libraryAction++;window.WifiSite?.suspend();},
    async preview(lab){await window.EagleLab.show({tab:'infra'});if(window.WifiSite?.canResume()){if(!await window.WifiSite.leave())return;$('networkLibrary').hidden=false;}return openInfra($('networkWifiBtn'),{guidedLab:lab});}};
})();
