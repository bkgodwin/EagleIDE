/* Native The Lab section and continuous, autosaving lab reports. */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  function setDataCenterAvailable(available) {
    ['labTabDataCenter','labDataCenterCard'].forEach(id=>{
      const button=$(id);if(!button)return;
      button.hidden=false;button.disabled=!available;
      button.title=available?'':'Data Center requires access from your class.';
    });
  }
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const state = { initialized:false, bootstrap:null, classId:'', search:'', assignments:[], adminServers:[], adminOrdering:false, adminSaving:false, teacherData:null, teacherClassId:'', teacherDrafts:new Map(), teacherVersion:0, teacherSaving:false, labLoad:0, reportOpening:false, report:null, workspace:null, tab:'reports', reportSearch:'', tabGeneration:0, reportFolderOpen:new Set() };

  const clipboardPreference = 'eagle-lab-clipboard-controls';
  let clipboardControls = window.matchMedia?.('(any-pointer: coarse)').matches ?? false;
  try {
    const saved = localStorage.getItem(clipboardPreference);
    if (saved !== null) clipboardControls = saved === 'true';
  } catch {}

  function sendClipboardPreference(workspace, target) {
    target.postMessage({type:'eagle-lab-clipboard-controls', key:workspace.clipboardKey, visible:clipboardControls},
      workspace.clipboardOrigin === 'null' ? '*' : workspace.clipboardOrigin);
  }

  function attachWorkspaceClipboardToggle(workspace) {
    const button = workspace.root.querySelector('[data-workspace-clipboard]');
    button.setAttribute('aria-pressed', String(clipboardControls));
    button.onclick = () => {
      clipboardControls = !clipboardControls;
      button.setAttribute('aria-pressed', String(clipboardControls));
      try { localStorage.setItem(clipboardPreference, String(clipboardControls)); } catch {}
      for (const target of workspace.clipboardWindows) {
        if (target.closed) workspace.clipboardWindows.delete(target);
        else sendClipboardPreference(workspace, target);
      }
    };
  }

  function context() { return window.EagleIDE?.getContext?.() || {}; }
  function sessionKey() { const ctx=context(); return ctx.ADMIN_TOKEN || ctx.WIKI_MANAGER_TOKEN || ctx.TEACHER_TOKEN || ctx.USER_TOKEN || ''; }
  function headers(json = false) {
    const ctx = context(), result = {...window.LabExams?.headers()};
    if (ctx.ADMIN_TOKEN) result['X-Admin-Token'] = ctx.ADMIN_TOKEN;
    else if (ctx.WIKI_MANAGER_TOKEN) result['X-Wiki-Manager-Token'] = ctx.WIKI_MANAGER_TOKEN;
    else if (ctx.TEACHER_TOKEN) result[ctx.currentTeacher?.is_coteacher?'X-User-Token':'X-Teacher-Token'] = ctx.TEACHER_TOKEN;
    else if (ctx.USER_TOKEN) result['X-User-Token'] = ctx.USER_TOKEN;
    if (json) result['Content-Type'] = 'application/json';
    return result;
  }
  async function api(url, options = {}) {
    const requestSession = sessionKey();
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller && setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, { cache:'no-store', signal:controller?.signal, ...options, headers:{...headers(!!options.body), ...(options.headers || {})} });
      const data = await response.json().catch(() => ({}));
      if (requestSession !== sessionKey()) throw new Error('Your session changed. Reopen The Lab.');
      if (!response.ok || !data.ok) {
        const error = new Error(data.error || `Request failed (${response.status})`);
        error.status = response.status;
        error.data = data.data;
        throw error;
      }
      return data.data !== undefined ? data.data : data;
    } catch (error) {
      if (controller?.signal.aborted) throw new Error('The request timed out. Please try again.');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  function classes() {
    const ctx=context();
    if (ctx.TEACHER_TOKEN&&!ctx.currentTeacher?.is_coteacher) return ctx.teacherClasses?.length?ctx.teacherClasses:state.infraClasses||[];
    if (ctx.USER_TOKEN||ctx.currentTeacher?.is_coteacher) {const allowed=window.EagleLabAccess?.get?.();return (ctx.studentClasses?.length?ctx.studentClasses:ctx.teacherClasses||[]).filter(item=>!allowed || allowed.class_ids.includes(item.id));}
    return [];
  }
  function preferredClassId() {
    const ctx=context(), available=classes();
    const wanted=ctx.TEACHER_TOKEN ? ctx.currentTeacherClassId : ctx.currentStudentClassId;
    return available.some(item=>item.id===wanted) ? wanted : (available[0]?.id || '');
  }
  function populateClassSelect(select, selected = '') {
    if (!select) return '';
    const available=classes();
    // Account restoration can publish context before its class list arrives.
    if(!available.length&&select.id==='eagleLabClassSelect'&&state.bootstrap?.class_id&&state.uiSession===sessionKey()){
      const data=state.bootstrap;select.innerHTML=`<option value="${esc(data.class_id)}">${esc(data.class_name||'Class')}</option>`;select.hidden=false;return data.class_id;
    }
    const value=preferredClassId() || (available.some(item=>item.id===selected) ? selected : available[0]?.id || '');
    select.innerHTML=available.map(item=>`<option value="${esc(item.id)}" ${item.id===value?'selected':''}>${esc(item.name || 'Class')}</option>`).join('');
    select.hidden=!available.length;
    return value;
  }

  function showMode({push=true}={}) {
    document.body.classList.remove('wiki-mode','external-tool-mode');
    document.body.classList.add('eagle-lab-mode');
    $('eagleLabViewBtn')?.setAttribute('aria-current','page');
    $('wikiViewBtn')?.setAttribute('aria-current','false');
    $('ideViewBtn')?.setAttribute('aria-current','false');
    if(push && location.pathname!=='/lab') history.pushState({eagleView:'eagle-lab'},'', '/lab');
  }
  async function show({push=true,tab,classId}={}) {
    if(window.ExternalTools?.active?.() && !window.ExternalTools.leave()) return;
    showMode({push});
    state.classId=populateClassSelect($('eagleLabClassSelect'),classId||state.classId||preferredClassId());
    const access=await window.EagleLabAccess?.refresh?.();
    if($('labTabInfra'))$('labTabInfra').hidden=!access?.infra_available;
    const visitor=access?.guest_workspace??context().guestWorkspace;
    if($('labTabReports'))$('labTabReports').firstChild.textContent=visitor?'Overview':'Lab reports';
    ['labTabReports','eagleLabDiagramBtn','eagleLabManualBtn'].forEach(id=>{if($(id))$(id).hidden=false;});
    if(tab==='infra'&&access?.infra_available)state.tab='infra';
    paintTabs();await Promise.all([loadLab(),selectTab(tab||state.tab)]);
  }
  function paintTabs() {
    document.querySelectorAll('[data-lab-tab]').forEach(button => {
      const active=button.dataset.labTab===state.tab;
      button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
      const panel=$(button.getAttribute('aria-controls'));if(panel)panel.hidden=!active;
    });
  }
  async function selectTab(tab,{focus=false}={}) {
    const button=document.querySelector(`[data-lab-tab="${tab}"]`);
    if(!button||button.hidden||button.disabled)return;
    if(state.tab!==tab){state.scrolls??={};state.scrolls[state.tab]=$('labPageScroll')?.scrollTop||0;}
    if(state.tab==='infra'&&tab!=='infra')window.EagleInfra?.suspend();
    state.tab=tab;document.body.classList.toggle('lab-infra-fullscreen',tab==='infra');paintTabs();
    if(location.pathname==='/lab'){
      const url=new URL(location.href);
      if(tab==='infra')url.searchParams.set('tab','infra');else url.searchParams.delete('tab');
      if(url.href!==location.href)history.replaceState(history.state,'',url.pathname+url.search+url.hash);
    }
    window.dispatchEvent(new CustomEvent('lab-tab-changed',{detail:{tab}}));
    if($('labPageScroll'))$('labPageScroll').scrollTop=state.scrolls?.[tab]||0;
    if(focus)button.focus({preventScroll:true});
    state.report?.save?.();
    const generation=++state.tabGeneration,session=sessionKey();
    if(tab==='data-center')refreshServerStatus();
    if(tab==='manual')window.LabManual?.open({fullPage:true,container:$('labManualMount'),onClose:()=>selectTab('reports')});
    if(tab==='infra'){
      try{await window.EagleFeatures.load('infraSim');if(generation===state.tabGeneration&&session===sessionKey())await window.EagleInfra.show();}
      catch(error){if(generation===state.tabGeneration)$('networkLoading').textContent=error.message;}
    }
    if(tab==='simulator'){
      const mount=$('labSimulatorMount');
      try{
        await window.EagleFeatures.load('labDiagrams');
        if(generation!==state.tabGeneration||session!==sessionKey())return;
        await window.LabDiagram.openLibrary({container:mount});
      }catch(error){if(generation===state.tabGeneration&&mount)mount.textContent=error.message;}
    }
    if(focus&&generation===state.tabGeneration)button.focus({preventScroll:true});
  }
  async function loadLab() {
    const load=++state.labLoad, classId=state.classId;
    const reports=classId?loadReports(load):null;
    $('eagleLabRefreshBtn')?.setAttribute('aria-busy','true');
    if($('eagleLabStatus'))$('eagleLabStatus').textContent='Loading server catalog…';
    try {
      const query=new URLSearchParams({status:'deferred'});if(classId)query.set('class_id',classId);
      const access=window.EagleLabAccess?.get?.();
      const serverAccess=access?.server_available!==false && (!classId || access.role!=='student' || access.server_class_ids?.includes(classId));
      const data=serverAccess?await api(`/api/eagle-lab/bootstrap?${query}`):{servers:[],class_id:classId};
      if(!serverAccess&&classId&&(context().USER_TOKEN||context().TEACHER_TOKEN)){
        const policy=await api(`/api/eagle-lab/classes/${encodeURIComponent(classId)}/diagram-settings`);
        data.diagram_code_only=policy.code_only;
      }
      if(load!==state.labLoad||classId!==state.classId)return;
      state.bootstrap=data;state.classId=data.class_id||state.classId;
      if(classes().length)populateClassSelect($('eagleLabClassSelect'),state.classId);
      if(data.class_id&&!classes().length){const select=$('eagleLabClassSelect');select.innerHTML=`<option value="${esc(data.class_id)}">${esc(data.class_name||'Class')}</option>`;select.hidden=false;}
      $('eagleLabPreview').hidden=!data.admin_preview;
      setDataCenterAvailable(!!data.servers?.length);
      if(state.tab==='data-center'&&!data.servers?.length)selectTab('reports');
      renderServers();
      // The authorized catalog paints before the bounded status request begins.
      if(state.tab==='data-center')refreshServerStatus(load,state.classId);
      if(!classId)await loadReports(load);
    } catch(error) {
      if(load!==state.labLoad)return;
      state.bootstrap=null;
      if($('eagleLabStatus'))$('eagleLabStatus').textContent=error.message;
      if($('eagleLabServerGrid'))$('eagleLabServerGrid').innerHTML=`<div class="eagle-lab-empty">${esc(error.message)}</div>`;
      setDataCenterAvailable(false);
      if(state.tab==='data-center')selectTab('reports');
    } finally {await reports;if(load===state.labLoad)$('eagleLabRefreshBtn')?.removeAttribute('aria-busy');}
  }
  async function refreshServerStatus(load=state.labLoad,classId=state.classId) {
    const current=()=>load===state.labLoad&&classId===state.classId;
    if(!state.bootstrap?.servers?.length)return;
    const button=$('eagleLabRefreshBtn');if(button)button.disabled=true;
    try{
      const data=await api(`/api/eagle-lab/bootstrap?class_id=${encodeURIComponent(classId)}`);
      if(!current())return;
      state.bootstrap=data;renderServers();
      setDataCenterAvailable(!!data.servers?.length);
      if(state.tab==='data-center'&&!data.servers?.length)selectTab('reports');
    }catch(error){if(current()&&$('eagleLabStatus'))$('eagleLabStatus').textContent=error.message;}
    finally{if(current()&&button)button.disabled=false;}
  }
  function serverCardBody(server,index) {
    const known=['up','down'].includes(server.status),status=known?server.status:'checking';
    return `<div class="lab-machine-face" aria-hidden="true"><span class="lab-machine-index">${String(index+1).padStart(2,'0')}</span><span class="lab-machine-vents"></span><span class="lab-machine-drive"></span><span class="lab-machine-drive"></span><i class="lab-machine-led ${status}"></i></div><div class="eagle-lab-server-top"><div><span class="lab-kicker">${server.teacher_reserved?'TEACHER SERVER':'CLASS SERVER'}</span><h3>${esc(server.hostname)}</h3></div><span class="eagle-lab-state ${status}"><span aria-hidden="true">●</span> ${status==='up'?'Online':status==='down'?'Offline':'Checking'}</span></div><span class="eagle-lab-address">${esc(server.ip)}:${Number(server.port)||8006}</span><p class="eagle-lab-server-reason">${esc(server.status_reason||'Availability not yet known.')}</p><div class="eagle-lab-card-action"><span>Server details &amp; connect</span><span aria-hidden="true">↗</span></div>`;
  }
  function renderServers() {
    const grid=$('eagleLabServerGrid');if(!grid)return;
    const servers=state.bootstrap?.servers||[],query=state.search.trim().toLowerCase();
    const up=servers.filter(s=>s.status==='up').length,checking=servers.filter(s=>!['up','down'].includes(s.status)).length;
    $('eagleLabStatus').textContent=state.bootstrap?.hours_message||`${servers.length} server${servers.length===1?'':'s'} · ${up} online${checking?` · ${checking} checking`:''}`;
    const old=new Map([...grid.querySelectorAll('[data-lab-server]')].map(el=>[el.dataset.labServer,el]));
    if(!old.size)grid.replaceChildren();
    servers.forEach((server,index)=>{
      let card=old.get(server.id);old.delete(server.id);
      if(!card){card=document.createElement('button');card.type='button';card.dataset.labServer=server.id;grid.append(card);}
      if(grid.children[index]!==card)grid.insertBefore(card,grid.children[index]||null);
      card.className='eagle-lab-server-card is-'+(['up','down'].includes(server.status)?server.status:'checking');
      const html=serverCardBody(server,index);if(card.innerHTML!==html)card.innerHTML=html;
      card.hidden=!`${server.hostname} ${server.ip}`.toLowerCase().includes(query);
    });
    old.forEach(card=>card.remove());
    let empty=grid.querySelector('.eagle-lab-empty');
    const matches=servers.some(s=>`${s.hostname} ${s.ip}`.toLowerCase().includes(query));
    if(!matches&&!empty){empty=document.createElement('div');empty.className='eagle-lab-empty';grid.append(empty);}
    if(empty){empty.hidden=matches;empty.textContent=state.bootstrap?.hours_message||'No matching servers for this class.';}
  }
  async function loadReports(load=state.labLoad) {
    const ctx=context(),classId=state.classId;
    const current=()=>load===state.labLoad&&classId===state.classId;
    if((!ctx.USER_TOKEN&&!ctx.TEACHER_TOKEN) || ctx.ADMIN_TOKEN) {state.assignments=[];renderReports();return;}
    state.reportsError='';
    if($('labReportsStatus'))$('labReportsStatus').textContent='Loading lab reports…';
    try {
      const teacher = ctx.TEACHER_TOKEN && !ctx.currentTeacher?.is_coteacher;
      const [reportResult,folderResult]=await Promise.allSettled([
        api(teacher ? `/api/lab-reports/teacher?class_id=${encodeURIComponent(classId)}` : '/api/assignments'),
        api(teacher?`/api/assignments/folders?classId=${encodeURIComponent(classId)}`:`/api/lab-reports/folders?class_id=${encodeURIComponent(classId)}`),
      ]);
      if(!current())return;
      if(reportResult.status==='rejected')throw reportResult.reason;
      const result=reportResult.value;
      const list=Array.isArray(result.assignments) ? result.assignments : [];
      state.assignments=list.filter(item=>item.assignmentType==='lab_report' && !item.examMode && (!state.classId || item.targetClassId===state.classId));
      state.reportFolders=folderResult.status==='fulfilled'?folderResult.value:null;
    } catch(error) { if(!current())return;state.assignments=[];state.reportFolders=null;state.reportsError=error.message; }
    renderReports();
  }
  function reportLinks(activeId='',shelves=false) {
    const catalog=state.reportFolders||{},groups=catalog.folders||[],membership=catalog.assignments||{};
    const description=item=>String(item.task||'').replace(/!\[[^\]]*\]\(lab-(?:image|video):[^)]+\)/g,'').replace(/[{}]/g,'').replace(/\s+/g,' ').trim().slice(0,180);
    const cards=items=>items.map((item,index)=>`<article class="lab-report-card-entry"><button class="eagle-lab-report-card ${item.examMode?'is-exam':''}" type="button" data-lab-report="${esc(item.id)}" title="${esc(item.name)}" ${item.id===activeId?'aria-current="page"':''}><span class="lab-report-card-top"><span class="lab-report-card-symbol" aria-hidden="true">▧</span><span class="lab-report-card-type">${item.examMode?'EXAM':'LAB REPORT'}</span><span class="lab-report-card-arrow" aria-hidden="true">↗</span></span><strong>${esc(item.name)}</strong><span class="eagle-lab-report-excerpt">${esc(description(item))}</span>${item.examMode?`<span class="lab-exam-card-score">${item.exam?.bestScore!=null?'Highest score: '+item.exam.bestScore+' / '+item.exam.totalPoints:''}${item.exam?.returnedForChanges?' · Returned for changes':item.exam?.awaitingRelease?' · Awaiting score release':item.exam?.gradingPending?' · In progress — awaiting teacher grading':item.exam?.status==='active'?'In progress':item.exam?.status==='paused'?'Paused — teacher approval required':item.exam?.open||item.examOpen?' · Open':' · Closed'}</span>`:''}<span class="lab-report-card-open">${item.id===activeId?"Currently open":"Open report"} <span aria-hidden="true">→</span></span></button>${shelves&&item.examMode&&context().TEACHER_TOKEN&&!context().currentTeacher?.is_coteacher?`<button type="button" class="btn secondary lab-report-menu-action" data-lab-exam-dashboard="${esc(item.id)}">Exam dashboard</button>`:''}${shelves&&item.exam?.reviewAvailable?`<button type="button" class="btn secondary lab-report-menu-action" data-lab-exam-results="${esc(item.id)}">View released results</button>`:''}</article>`).join('');
    const shelf=(items,name,key="unfiled")=>shelves?`<div class="lab-report-shelf-group"><div class="lab-report-shelf" id="lab-shelf-${esc(key)}" data-report-shelf="${esc(key)}" role="region" tabindex="0" aria-label="${esc(name)}">${cards(items)}</div><input class="lab-report-scrollbar" data-shelf-scroll type="range" role="scrollbar" min="0" max="0" value="0" step="1" aria-orientation="horizontal" aria-controls="lab-shelf-${esc(key)}" aria-label="Scroll ${esc(name)}" hidden></div>`:cards(items);
    const folders=groups.map(folder=>{
      const items=state.assignments.filter(a=>membership[a.id]===folder.id);
      const open=!shelves||state.reportFolderOpen.has(folder.id)||!!state.reportSearch.trim();
      return items.length?`<details class="lab-report-folder" data-report-folder="${esc(folder.id)}" ${open?'open':''}><summary>${esc(folder.name)} <span>${items.length}</span></summary>${shelf(items,'Reports in '+folder.name,folder.id)}</details>`:'';
    }).join('');
    const unfiled=state.assignments.filter(a=>!groups.some(f=>f.id===membership[a.id]));
    return folders+(unfiled.length?shelf(unfiled,groups.length?'Other lab reports':'Lab reports'):'')||'<div class="eagle-lab-empty">No lab reports for this class.</div>';
  }
  function renderReports() {
    const workspaceSelect=state.workspace?.root.querySelector('[data-workspace-report]');
    if(workspaceSelect){const previous=workspaceSelect.value;workspaceSelect.innerHTML='<option value="">Choose lab report</option>'+state.assignments.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('');workspaceSelect.value=previous;}
    const list=$('eagleLabReportList');if(!list)return;
    state.shelfResize?.disconnect();
    // Native toggle events can be queued after the next search input event.
    if(!state.reportRenderedSearch)list.querySelectorAll('[data-report-folder]').forEach(folder=>{
      if(folder.open)state.reportFolderOpen.add(folder.dataset.reportFolder);else state.reportFolderOpen.delete(folder.dataset.reportFolder);
    });
    const filtering=!!state.reportSearch.trim();state.reportRenderedSearch=filtering;
    const scrolls=new Map([...list.querySelectorAll('.lab-report-shelf')].map(el=>[el.dataset.reportShelf,el.scrollLeft]));
    list.innerHTML=reportLinks(state.report?.assignmentId||'',true);
    list.querySelectorAll('.lab-report-shelf').forEach(el=>el.scrollLeft=scrolls.get(el.dataset.reportShelf)||0);
    list.querySelectorAll('[data-report-folder]').forEach(folder=>folder.addEventListener('toggle',()=>{
      if(filtering||!list.contains(folder))return;
      if(folder.open)state.reportFolderOpen.add(folder.dataset.reportFolder);else state.reportFolderOpen.delete(folder.dataset.reportFolder);
    }));
    const query=state.reportSearch.trim().toLowerCase();
    list.querySelectorAll('[data-lab-report]').forEach(card=>{card.hidden=!card.textContent.toLowerCase().includes(query);card.closest('.lab-report-card-entry').hidden=card.hidden;});
    list.querySelectorAll('.lab-report-shelf').forEach(shelf=>shelf.hidden=![...shelf.querySelectorAll('[data-lab-report]')].some(card=>!card.hidden));
    list.querySelectorAll('.lab-report-folder').forEach(folder=>folder.hidden=![...folder.querySelectorAll('[data-lab-report]')].some(card=>!card.hidden));
    const shelves=[...list.querySelectorAll('.lab-report-shelf')];
    const updateBars=()=>shelves.forEach(row=>{
      const bar=row.parentElement.querySelector('[data-shelf-scroll]'),max=Math.max(0,row.scrollWidth-row.clientWidth);
      bar.hidden=!row.clientWidth||row.hidden||max<1;bar.max=String(max);bar.value=String(row.scrollLeft);
      if(!bar.hidden)bar.style.setProperty('--lab-scroll-thumb',Math.max(44,bar.clientWidth*row.clientWidth/row.scrollWidth)+'px');
      bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(max));bar.setAttribute('aria-valuenow',String(Math.round(row.scrollLeft)));
    });
    shelves.forEach(row=>{
      const bar=row.parentElement.querySelector('[data-shelf-scroll]');
      bar.oninput=()=>{row.scrollLeft=Number(bar.value);};
      bar.onkeydown=event=>{
        if(!['ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(event.key))return;
        event.preventDefault();const max=Number(bar.max),step=Math.max(48,row.clientWidth-32);
        const position=event.key==='Home'?0:event.key==='End'?max:row.scrollLeft+({ArrowLeft:-48,ArrowRight:48,PageUp:-step,PageDown:step}[event.key]);
        bar.value=String(Math.max(0,Math.min(max,position)));row.scrollLeft=Number(bar.value);
      };
      row.addEventListener('scroll',()=>{bar.value=String(row.scrollLeft);bar.setAttribute('aria-valuenow',String(Math.round(row.scrollLeft)));},{passive:true});
    });
    if(window.ResizeObserver){state.shelfResize=new window.ResizeObserver(updateBars);shelves.forEach(row=>state.shelfResize.observe(row));}
    updateBars();
    if($('labReportCount'))$('labReportCount').textContent=state.assignments.length||'';
    if($('labReportsStatus'))$('labReportsStatus').textContent=state.reportsError||(query&&!list.querySelector('[data-lab-report]:not([hidden])')?'No reports match your search.':'');
  }
  function reportNavigation(activeId='',manual=false) {
    return `<aside class="lab-report-navigation" id="labReportNavigation"><div class="lab-report-navigation-top"><button class="btn secondary" data-report-back type="button">← The Lab</button><button class="btn secondary" data-report-nav-toggle type="button" aria-label="Hide report sidebar" aria-controls="labReportNavigation">✕</button></div><h2>Lab Reports</h2><nav aria-label="Lab reports">${reportLinks(activeId)}</nav><button class="eagle-lab-manual-card" data-report-manual type="button" ${manual?'aria-current="page"':''}><span aria-hidden="true">⌘</span><strong>Lab Manual</strong><span>Commands &amp; reference →</span></button><button class="eagle-lab-manual-card eagle-lab-diagram-card" data-report-diagrams type="button"><strong>Simulator</strong><span>Create &amp; saved diagrams →</span></button></aside>`;
  }
  function attachReportNavigation(root) {
    const sidebar=root.querySelector('.lab-report-navigation');
    if(!sidebar)return;
    const media=window.matchMedia?.('(max-width: 760px)');
    const update=()=>{
      const collapsed=state.reportNavCollapsed??media?.matches??false;
      root.classList.toggle('is-navigation-collapsed',collapsed);
      sidebar.inert=collapsed;
      sidebar.setAttribute('aria-hidden',String(collapsed));
      root.querySelectorAll('[data-report-nav-toggle]').forEach(button=>button.setAttribute('aria-expanded',String(!collapsed)));
    };
    root.querySelectorAll('[data-report-nav-toggle]').forEach(button=>button.onclick=()=>{
      state.reportNavCollapsed=!root.classList.contains('is-navigation-collapsed');update();
      if(state.reportNavCollapsed)root.querySelector('header [data-report-nav-toggle]')?.focus();
    });
    sidebar.addEventListener('click',event=>{
      const report=event.target.closest('[data-lab-report]');
      if(report)openReportById(report.dataset.labReport);
      if(event.target.closest('[data-report-manual]'))openManual();
      if(event.target.closest('[data-report-diagrams]'))openDiagramLibrary();
    });
    root.addEventListener('keydown',event=>{
      if(!event.defaultPrevented&&event.key==='Escape'&&!event.target.closest?.('.CodeMirror')&&!root.classList.contains('is-navigation-collapsed')){
        state.reportNavCollapsed=true;update();root.querySelector('header [data-report-nav-toggle]')?.focus();
      }
    });
    media?.addEventListener('change',update);
    update();
    return ()=>media?.removeEventListener('change',update);
  }
  async function openDiagramLibrary(){if(!state.workspace&&$('labSimulatorMount'))return selectTab('simulator');try{await window.EagleFeatures.load('labDiagrams');await window.LabDiagram.openLibrary();}catch(e){alert(e.message);}}
  async function openManual() {
    if(state.reportOpening)return;
    if(!state.workspace&&$('labManualMount'))return selectTab('manual');
    const fullPage=!state.workspace,original=sessionKey();
    if(fullPage&&state.report?.root.isConnected&&!await state.report.close())return;
    if(original!==sessionKey())return;
    window.LabManual?.open({fullPage,navigation:reportNavigation('',true),attachNavigation:attachReportNavigation,topRightOffset:()=> (state.workspace?.root.querySelector('.eagle-lab-workspace-toolbar')?.getBoundingClientRect().bottom||0)+8});
  }
  async function openServer(serverId) {
    const server=(state.bootstrap?.servers||[]).find(item=>item.id===serverId); if(!server) return;
    const detailSession=sessionKey(),detailClass=state.classId;
    let credentials=null;
    if(state.bootstrap?.show_credentials && (!server.pin_required || state.bootstrap.role !== 'student')) {
      try {credentials=await api(`/api/eagle-lab/servers/${encodeURIComponent(serverId)}/credentials?class_id=${encodeURIComponent(state.classId||'')}`);} catch(error) {credentials={error:error.message};}
    }
    if(detailSession!==sessionKey()||detailClass!==state.classId)return;
    document.querySelectorAll('.eagle-lab-detail').forEach(item=>item.closest('.modal')?.remove());
    const modal=document.createElement('dialog'); modal.className='modal glass-modal eagle-lab-detail-dialog';modal.setAttribute('aria-label',server.hostname);
    modal.innerHTML=`<div class="modal-content eagle-lab-detail">
      <div class="workspace-modal-header"><div><span class="lab-report-eyebrow">PROXMOX VE · SERVER</span><h3>${esc(server.hostname)}</h3></div><button class="btn secondary" data-close type="button">Close</button></div>
      <div class="eagle-lab-detail-grid"><div class="eagle-lab-detail-item"><span>Address</span><code>${esc(server.ip)}:${Number(server.port)||8006}</code></div><div class="eagle-lab-detail-item"><span>Status</span><strong>${esc(server.status||'unknown')}</strong></div>
      ${credentials && !credentials.error ? `<div class="eagle-lab-detail-item"><span>Username</span><div class="eagle-lab-secret-row"><code>${esc(credentials.username)}</code><button class="btn secondary" data-copy="${esc(credentials.username)}" type="button">Copy</button></div></div><div class="eagle-lab-detail-item"><span>Password</span><div class="eagle-lab-secret-row"><code data-secret>••••••••</code><button class="btn secondary" data-reveal="${esc(credentials.password)}" type="button">Reveal</button><button class="btn secondary" data-copy="${esc(credentials.password)}" type="button">Copy</button></div></div>` : ''}</div>
      ${credentials?.error?`<p class="meta">${esc(credentials.error)}</p>`:''}<p>${esc(server.notes||'')}</p>
      ${server.pin_required && state.bootstrap?.role === 'student'?'<label>Server PIN<input data-lab-pin type="password" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="Enter the PIN assigned by your administrator"></label>':''}
      <p data-connect-status role="status"></p>
      <div class="modal-actions"><button class="btn run" data-connect type="button">Connect to PVE</button><button class="btn secondary" data-close type="button">Close</button></div></div>`;
    document.body.append(modal);state.detail={root:modal,session:detailSession};modal.showModal();
    modal.addEventListener('cancel',event=>{event.preventDefault();modal.remove();});
    modal.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>modal.remove());
    modal.onclick=event=>{if(event.target===modal)modal.remove();};
    modal.querySelector('[data-reveal]')?.addEventListener('click',event=>{const code=modal.querySelector('[data-secret]');code.textContent=event.currentTarget.dataset.reveal;event.currentTarget.remove();});
    modal.querySelectorAll('[data-copy]').forEach(button=>button.onclick=async()=>{try{await navigator.clipboard.writeText(button.dataset.copy);button.textContent='Copied';}catch{button.textContent='Select manually';}});
    modal.querySelector('[data-connect]').onclick=async event=>{
      const button=event.currentTarget,status=modal.querySelector('[data-connect-status]');button.disabled=true;status.textContent='Connecting…';
      try{
        await closeWorkspace();
        const launch=await api(`/api/eagle-lab/servers/${encodeURIComponent(serverId)}/launch`,{method:'POST',body:JSON.stringify({class_id:state.classId,pin:modal.querySelector('[data-lab-pin]')?.value||''})});
        if(!modal.isConnected||detailSession!==sessionKey()||detailClass!==state.classId)return;
        await openWorkspace(server,launch);modal.remove();
      }catch(error){status.textContent=error.message;button.disabled=false;}
    };
  }

  function closeWorkspace(revoke=true){
    const workspace=state.workspace;if(!workspace)return;
    workspace.root.remove();state.workspace=null;
    if(revoke&&workspace.session===sessionKey())return api(`/api/eagle-lab/servers/${encodeURIComponent(workspace.serverId)}/disconnect`,{method:'POST',body:'{}'}).catch(()=>{});
  }
  async function openWorkspace(server,launch){
    closeWorkspace(false);
    const originalSession=sessionKey();
    let credentials=null;
    if(state.bootstrap?.show_credentials){
      try{credentials=await api(`/api/eagle-lab/servers/${encodeURIComponent(server.id)}/credentials?class_id=${encodeURIComponent(state.classId||'')}`);}catch{}
    }
    if(originalSession!==sessionKey())return;
    const root=document.createElement('section'),frameName='eagle-pve-'+server.id+'-'+Date.now();
    root.className='eagle-lab-workspace';root.setAttribute('aria-label','PVE management workspace');
    const sandbox='allow-scripts allow-forms allow-downloads allow-modals allow-popups allow-pointer-lock'+(launch.transport==='path'?'':' allow-same-origin');
    root.innerHTML=`<header class="eagle-lab-workspace-toolbar"><button class="btn eagle-lab-exit" data-workspace-exit type="button">← Return to The Lab</button><strong>${esc(server.hostname)}</strong>${credentials?'<button class="btn secondary" data-workspace-credentials type="button">Credentials</button>':''}<button class="btn secondary" data-workspace-clipboard type="button">Clipboard controls</button><div class="eagle-lab-workspace-reports"><button class="btn secondary" data-workspace-manual type="button">Lab Manual</button><select data-workspace-report aria-label="Lab report"><option value="">Choose lab report</option>${state.assignments.map(item=>`<option value="${esc(item.id)}">${esc(item.name)}</option>`).join('')}</select><button class="btn secondary" data-workspace-open-report type="button">Open report</button><button class="btn secondary" data-workspace-exam-dashboard type="button" hidden>Exam dashboard</button></div></header>
      <iframe name="${esc(frameName)}" title="${esc(server.hostname)} management interface" sandbox="${sandbox}" allow="clipboard-read *; clipboard-write *; fullscreen *" allowfullscreen referrerpolicy="no-referrer"></iframe>`;
    document.body.append(root);
    state.workspace={root,serverId:server.id,session:originalSession,transport:launch.transport,clipboardOrigin:launch.transport==='path'?'null':new URL(launch.url).origin,clipboardKey:launch.clipboard_key,clipboardTimes:[],clipboardWindows:new Set()};
    attachWorkspaceClipboardToggle(state.workspace);
    root.querySelector('[data-workspace-manual]').onclick=openManual;
    root.querySelector('[data-workspace-exit]').onclick=async()=>{if(state.report&&!await state.report.close())return;window.LabManual?.close();closeWorkspace();};
    root.querySelector('[data-workspace-credentials]')?.addEventListener('click',()=>{
      const panel=document.createElement('div');panel.className='modal glass-modal';panel.style.display='flex';
      panel.innerHTML=`<section class="modal-content eagle-lab-credentials"><h3>${esc(server.hostname)}</h3><p>Username: <code>${esc(credentials.username)}</code></p><p>Password: <code data-password>••••••••</code></p><button class="btn secondary" data-reveal-password type="button">Reveal password</button><button class="btn secondary" data-copy-password type="button">Copy password</button><button class="btn secondary" data-close-credentials type="button">Close</button></section>`;
      document.body.append(panel);
      panel.querySelector('[data-reveal-password]').onclick=()=>{panel.querySelector('[data-password]').textContent=credentials.password;};
      panel.querySelector('[data-copy-password]').onclick=async event=>{try{await navigator.clipboard.writeText(credentials.password);event.target.textContent='Copied';}catch{panel.querySelector('[data-password]').textContent=credentials.password;}};
      panel.querySelector('[data-close-credentials]').onclick=()=>panel.remove();
    });
    const examDashboard=root.querySelector('[data-workspace-exam-dashboard]');
    root.querySelector('[data-workspace-report]').addEventListener('change',()=>{const assignment=state.assignments.find(a=>a.id===root.querySelector('[data-workspace-report]').value);examDashboard.hidden=!(assignment?.examMode&&context().TEACHER_TOKEN&&!context().currentTeacher?.is_coteacher);});
    examDashboard.onclick=()=>{const assignment=state.assignments.find(a=>a.id===root.querySelector('[data-workspace-report]').value);if(assignment?.examMode)window.EagleFeatures.openExamDashboard(assignment,examDashboard);};
    root.querySelector('[data-workspace-open-report]').onclick=()=>{
      const id=root.querySelector('[data-workspace-report]').value;
      if(id)openReportById(id,state.assignments.find(item=>item.id===id));
    };
    // A one-time POST exchanges the capability for a host-only HttpOnly cookie.
    // EagleIDE auth tokens never enter the frame, its URL, or its storage.
    const form=document.createElement('form');form.method='POST';form.action=launch.url;form.target=frameName;form.hidden=true;
    const ticket=document.createElement('input');ticket.type='hidden';ticket.name='ticket';ticket.value=launch.ticket;form.append(ticket);document.body.append(form);form.submit();form.remove();
  }

  async function loadAdmin() {
    if(!context().ADMIN_TOKEN) return;
    try {const data=await api('/api/eagle-lab/admin/servers');state.adminServers=data.servers||[];renderAdminServers();$('eagleLabAdminStatus').textContent=data.gateway_configured?(data.gateway_transport==='path'?'Automatic relay uses the current EagleIDE address.':`Embedded gateway configured: s-<server-id>.${data.proxy_domain}`):'Embedded PVE gateway is disabled.';}
    catch(error){$('eagleLabAdminStatus').textContent=error.message;}
  }
  function resetAdminForm() {
    $('eagleLabServerForm')?.reset(); $('eagleLabServerId').value=''; $('eagleLabServerPort').value='8006'; $('eagleLabServerUsername').value='root'; $('eagleLabServerSelfSigned').checked=true;
    $('eagleLabServerPassword').required=true;$('eagleLabServerPin').disabled=false;$('eagleLabServerPin').placeholder='Optional 4–12 digits';
    $('eagleLabServerDialogTitle').textContent='Enroll server';$('eagleLabServerDialogHelp').textContent="Add a Proxmox VE server reachable from EagleIDE's local network.";
    $('eagleLabServerPasswordHelp').textContent='Required for enrollment.';$('eagleLabServerPinHelp').textContent='Use 4–12 digits. Students also need class access.';
    $('eagleLabServerClearPinLabel').hidden=true;$('eagleLabServerFormStatus').textContent='';$('eagleLabServerSaveBtn').textContent='Enroll server';
  }
  function closeAdminEditor(){if(state.adminSaving)return;$('eagleLabServerDialog')?.close();resetAdminForm();}
  function openAdminEditor(id='') {
    if(!context().ADMIN_TOKEN||state.adminSaving)return;
    resetAdminForm();
    if(id&&!editAdminServer(id))return;
    state.editorSession=sessionKey();$('eagleLabServerDialog').showModal();$('eagleLabServerHostname').focus();
  }
  function renderAdminServers() {
    $('eagleLabAdminServers').innerHTML=state.adminServers.map((server,index)=>`<article class="eagle-lab-admin-server"><div class="eagle-lab-server-summary"><strong>${esc(server.hostname)}</strong><small>${esc(server.ip)}:${Number(server.port)||8006} · ${esc(server.username)} · ${server.pin_required?'PIN protected':'No PIN'}</small></div><div class="eagle-lab-admin-server-actions"><label class="eagle-lab-position">Position<select data-admin-position="${esc(server.id)}" aria-label="Position for ${esc(server.hostname)}" ${state.adminOrdering?'disabled':''}>${state.adminServers.map((_,position)=>`<option value="${position}" ${position===index?'selected':''}>${position+1}</option>`).join('')}</select></label><button class="btn secondary" type="button" data-admin-move="${esc(server.id)}" data-direction="-1" aria-label="Move ${esc(server.hostname)} up" ${index===0||state.adminOrdering?'disabled':''}>↑</button><button class="btn secondary" type="button" data-admin-move="${esc(server.id)}" data-direction="1" aria-label="Move ${esc(server.hostname)} down" ${index===state.adminServers.length-1||state.adminOrdering?'disabled':''}>↓</button><button class="btn secondary" type="button" data-admin-edit="${esc(server.id)}">Edit</button><button class="btn stop" type="button" data-admin-delete="${esc(server.id)}">Remove</button></div></article>`).join('')||'<p>No PVE servers enrolled. Choose Enroll server to add one.</p>';
  }
  function editAdminServer(id) {
    const server=state.adminServers.find(item=>item.id===id);if(!server)return false;
    $('eagleLabServerPin').value='';$('eagleLabServerPin').placeholder=server.pin_required?'PIN is set — leave blank to keep':'Optional 4–12 digits';$('eagleLabServerClearPin').checked=false;
    $('eagleLabServerId').value=server.id;$('eagleLabServerHostname').value=server.hostname;$('eagleLabServerIp').value=server.ip;$('eagleLabServerPort').value=server.port||8006;$('eagleLabServerUsername').value=server.username||'root';$('eagleLabServerPassword').value='';$('eagleLabServerNotes').value=server.notes||'';$('eagleLabServerSelfSigned').checked=server.allow_self_signed!==false;$('eagleLabServerSaveBtn').textContent='Save changes';
    $('eagleLabServerPassword').required=false;$('eagleLabServerDialogTitle').textContent='Edit server';$('eagleLabServerDialogHelp').textContent=server.hostname;
    $('eagleLabServerPasswordHelp').textContent='Leave blank to keep the saved password.';$('eagleLabServerPinHelp').textContent=server.pin_required?'A PIN is set. Leave blank to keep it, enter a replacement, or choose Remove existing PIN.':'No PIN is set. Enter 4–12 digits to require one.';
    $('eagleLabServerClearPinLabel').hidden=!server.pin_required;return true;
  }
  async function reorderAdminServer(id,position){
    if(state.adminOrdering||!context().ADMIN_TOKEN)return;
    const items=state.adminServers.slice(),index=items.findIndex(item=>item.id===id);
    if(index<0||!Number.isInteger(position)||position<0||position>=items.length||index===position)return;
    items.splice(position,0,items.splice(index,1)[0]);state.adminOrdering=true;renderAdminServers();$('eagleLabAdminStatus').textContent='Saving server order…';
    try{const data=await api('/api/eagle-lab/admin/server-order',{method:'PUT',body:JSON.stringify({server_ids:items.map(item=>item.id)})});state.adminServers=data.servers;$('eagleLabAdminStatus').textContent='Server order saved. Students see this order.';state.bootstrap=null;}
    catch(error){await loadAdmin();$('eagleLabAdminStatus').textContent=error.message;}
    finally{state.adminOrdering=false;renderAdminServers();}
  }
  async function saveAdminServer(event) {
    event.preventDefault();if(state.adminSaving||!context().ADMIN_TOKEN)return;const id=$('eagleLabServerId').value;
    const payload={hostname:$('eagleLabServerHostname').value.trim(),ip:$('eagleLabServerIp').value.trim(),port:Number($('eagleLabServerPort').value||8006),username:$('eagleLabServerUsername').value.trim(),notes:$('eagleLabServerNotes').value,allow_self_signed:$('eagleLabServerSelfSigned').checked};
    if($('eagleLabServerPassword').value)payload.password=$('eagleLabServerPassword').value;
    if($('eagleLabServerClearPin').checked)payload.pin='';
    else if($('eagleLabServerPin').value)payload.pin=$('eagleLabServerPin').value;
    state.adminSaving=true;$('eagleLabServerSaveBtn').disabled=true;$('eagleLabServerFormStatus').textContent='Saving…';const originalSession=sessionKey();
    try{await api(id?`/api/eagle-lab/admin/servers/${encodeURIComponent(id)}`:'/api/eagle-lab/admin/servers',{method:id?'PUT':'POST',body:JSON.stringify(payload)});state.adminSaving=false;closeAdminEditor();await loadAdmin();$('eagleLabAdminStatus').textContent=id?'Server changes saved.':'Server enrolled.';}
    catch(error){if(sessionKey()===originalSession)$('eagleLabServerFormStatus').textContent=error.message;}
    finally{state.adminSaving=false;$('eagleLabServerSaveBtn').disabled=false;}
  }
  async function deleteAdminServer(id){if(!confirm('Remove this PVE server from The Lab and every class rule?'))return;try{await api(`/api/eagle-lab/admin/servers/${encodeURIComponent(id)}`,{method:'DELETE'});await loadAdmin();}catch(error){$('eagleLabAdminStatus').textContent=error.message;}}

  function captureTeacherDraft(){
    if(!state.teacherClassId||!state.teacherData)return;
    if (state.teacherClassId !== $('eagleLabTeacherClassSelect').value) return;
    const schedule = $('eagleLabTeacherHours');
    schedule.hidden = !$('eagleLabTeacherLimitHours').checked;
    const teacherServer = $('eagleLabTeacherReserved').value;
    const serverOptions = [...document.querySelectorAll('[data-teacher-server]')];
    serverOptions.forEach(input => {
      input.disabled = input.dataset.teacherServer === teacherServer;
      input.closest('.eagle-lab-teacher-server').classList.toggle('is-reserved', input.disabled);
    });
    state.teacherDrafts.set(state.teacherClassId, {
      enabled:$('eagleLabTeacherEnabled').checked,
      diagram_code_only:$('eagleLabTeacherCodeOnly').checked,
      show_credentials:$('eagleLabTeacherCredentials').checked,
      server_ids:serverOptions.filter(input => input.checked).map(input => input.dataset.teacherServer),
      teacher_server_id:teacherServer,
      limitHours:!schedule.hidden,
      hours:{
        days:[...schedule.querySelectorAll('input[type="checkbox"]:checked')].map(input => Number(input.value)),
        start:$('eagleLabTeacherStart').value,
        end:$('eagleLabTeacherEnd').value,
        timeZone:$('eagleLabTeacherZone').value.trim(),
      },
      version:++state.teacherVersion,
    });
    $('eagleLabTeacherStatus').textContent='Unsaved changes · refresh keeps your edits';
  }
  async function openTeacherPanel(){
    const classId=populateClassSelect($('eagleLabTeacherClassSelect'),preferredClassId());
    const request=state.teacherLoad=(state.teacherLoad||0)+1, original=sessionKey();
    if (!classId) {
      $('eagleLabTeacherRules').disabled = true;
      $('eagleLabTeacherStatus').textContent = 'Create a class before setting lab rules.';
      window.EagleFeatures.load('labSettings').then(()=>window.LabInfraSettings.open('')).catch(()=>{});
      return;
    }
    state.teacherSession=original;
    window.EagleFeatures.load('labSettings').then(()=>{
      if(request===state.teacherLoad&&original===sessionKey())window.LabInfraSettings.open(classId);
    }).catch(error=>{if(request===state.teacherLoad)$('labInfraStatus').textContent=error.message;});
    if (state.teacherClassId !== classId) $('eagleLabTeacherRules').disabled = true;
    $('eagleLabTeacherStatus').textContent='Loading class settings…';
    try{const data=await api(`/api/eagle-lab/teacher/classes/${encodeURIComponent(classId)}?status=deferred`);if(request!==state.teacherLoad||original!==sessionKey()||$('eagleLabTeacherClassSelect').value!==classId)return;state.teacherData=data;state.teacherClassId=classId;renderTeacher();}catch(error){if(request===state.teacherLoad)$('eagleLabTeacherStatus').textContent=error.message;}
  }
  function renderTeacher(){
    const data=state.teacherData||{},draft=state.teacherDrafts.get(state.teacherClassId),rule=draft||data.rule||{};
    $('eagleLabTeacherCodeOnly').checked=!!rule.diagram_code_only;
    $('eagleLabTeacherEnabled').checked=!!rule.enabled;$('eagleLabTeacherCredentials').checked=!!rule.show_credentials;
    $('eagleLabTeacherServers').innerHTML=(data.servers||[]).map(server=>`<label class="eagle-lab-teacher-server"><input type="checkbox" data-teacher-server="${esc(server.id)}" ${(rule.server_ids||[]).includes(server.id)?'checked':''}><span class="eagle-lab-teacher-server-icon" aria-hidden="true">▤</span><span><strong>${esc(server.hostname)}</strong><small>${esc(server.ip)}:${Number(server.port)||8006}</small></span><span class="eagle-lab-state ${esc(server.status||'checking')}">${esc(server.status==='up'?'Online':server.status==='down'?'Offline':'Configured')}</span></label>`).join('')||'<p>No servers have been enrolled by the administrator.</p>';
    const reserved = $('eagleLabTeacherReserved');
    reserved.innerHTML = '<option value="">None</option>' + (data.servers || []).map(server =>
      `<option value="${esc(server.id)}">${esc(server.hostname)} · ${esc(server.ip)}</option>`).join('');
    reserved.value = rule.teacher_server_id || '';
    for (const input of $('eagleLabTeacherServers').querySelectorAll('[data-teacher-server]')) {
      input.disabled = input.dataset.teacherServer === reserved.value;
      input.closest('.eagle-lab-teacher-server').classList.toggle('is-reserved', input.disabled);
    }
    const hours = draft?.hours || rule.student_hours || {
      days:[0,1,2,3,4], start:'08:00', end:'15:00',
      timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    };
    const schedule = $('eagleLabTeacherHours');
    schedule.hidden = !(draft ? draft.limitHours : rule.student_hours);
    $('eagleLabTeacherLimitHours').checked = !schedule.hidden;
    for (const input of schedule.querySelectorAll('input[type="checkbox"]')) {
      input.checked = hours.days.includes(Number(input.value));
    }
    $('eagleLabTeacherStart').value = hours.start;
    $('eagleLabTeacherEnd').value = hours.end;
    $('eagleLabTeacherZone').value = hours.timeZone;
    $('eagleLabTeacherRules').disabled = false;
    $('eagleLabTeacherStatus').textContent=draft?'Unsaved changes · refresh keeps your edits':data.globally_enabled?'':'Data Center is disabled school-wide. You can still save class settings.';
  }
  async function saveTeacher(){
    if(state.teacherSaving||!state.teacherClassId||state.teacherClassId!==$('eagleLabTeacherClassSelect').value)return;
    captureTeacherDraft();const classId=state.teacherClassId,draft=state.teacherDrafts.get(classId),original=sessionKey();
    const payload = {enabled:draft.enabled, show_credentials:draft.show_credentials, diagram_code_only:draft.diagram_code_only,
      server_ids:draft.server_ids, teacher_server_id:draft.teacher_server_id,
      student_hours:draft.limitHours ? draft.hours : null};
    state.teacherSaving=true;$('eagleLabTeacherSaveBtn').disabled=true;$('eagleLabTeacherStatus').textContent='Saving class access…';
    try{const result=await api(`/api/eagle-lab/teacher/classes/${encodeURIComponent(classId)}`,{method:'PUT',body:JSON.stringify(payload)});if(original!==sessionKey())return;if(state.teacherDrafts.get(classId)?.version===draft.version)state.teacherDrafts.delete(classId);if(state.teacherClassId===classId){state.teacherData.rule=result.rule;renderTeacher();$('eagleLabTeacherStatus').textContent=state.teacherDrafts.has(classId)?'Saved. Newer edits are still unsaved.':'Class access saved.';}window.EagleLabAccess?.refresh?.(null,true);}
    catch(error){if(original===sessionKey() && $('eagleLabTeacherClassSelect').value===classId) $('eagleLabTeacherStatus').textContent=error.message;}
    finally{state.teacherSaving=false;$('eagleLabTeacherSaveBtn').disabled=false;}
  }

  function reportResponses(questions, root, partial=true){const responses=[],missing=[];questions.forEach((question,index)=>{if(['text_box','image','video','diagram'].includes(question.type))return;let answer;if(question.type==='multiple_choice'){const fields=[...root.querySelectorAll(`[data-report-question="${CSS.escape(question.id)}"]:checked`)];answer=question.multiSelect?fields.map(f=>Number(f.value)):(fields.length?Number(fields[0].value):null);if(!partial&&(answer===null||Array.isArray(answer)&&!answer.length))missing.push(index+1);}else if(question.type==='procedure'){answer=(question.steps||[]).map((_,step)=>!!root.querySelector(`[data-report-question="${CSS.escape(question.id)}"][data-step="${step}"]`)?.checked);if(!partial&&!answer.every(Boolean))missing.push(index+1);}else{answer=root.querySelector(`[data-report-question="${CSS.escape(question.id)}"]`)?.value||'';if(question.type==='diagram_response'){try{answer=answer?JSON.parse(answer):null;}catch{answer=null;}if(!partial&&!answer?.nodes?.length&&!answer?.wires?.length)missing.push(index+1);}else if(!partial&&!answer.trim())missing.push(index+1);}responses.push({questionId:question.id,questionType:question.type,answer});});return{responses,missing};}
  function reportButtons(fullPage,teacherPreview,readOnly) {
    const icons={close:'M5 5l14 14M19 5L5 19',print:'M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1',reset:'M4 10a8 8 0 1 1 1 8M4 4v6h6',submit:'M5 12l4 4L19 6'};
    const button=(text,attribute,icon,primary=false)=>`<button class="btn ${primary?'run':'secondary'} lab-report-command" type="button" ${attribute}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true"><path d="${icons[icon]}"/></svg><span>${text}</span></button>`;
    return `<div class="lab-report-command-bar">${button('Close for now','data-report-close','close')}${fullPage?(teacherPreview?button('Print blank report','data-report-print="blank"','print'):'')+button('Print completed report','data-report-print=""','print'):''}${teacherPreview?button('Reset my practice','data-report-reset','reset'):readOnly?'':button('Submit report','data-report-submit','submit',true)}</div>`;
  }
  function confirmIncompleteExam(root,missing){
    if(root.querySelector('[data-incomplete-confirm]'))return Promise.resolve(false);
    return new Promise(resolve=>{
      const previous=document.activeElement,panel=root.querySelector('.lab-report-window'),wasInert=panel.inert;
      const dialog=document.createElement('section');dialog.className='exam-incomplete-confirm';dialog.dataset.incompleteConfirm='';
      dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Submit incomplete exam');
      dialog.innerHTML=`<div><h2>Some answers are incomplete</h2><p>Sections ${missing.join(', ')} have unanswered items or unfinished checklists. Your current answers will be submitted, and unanswered items may receive zero points.</p><p>Submit this exam anyway?</p><button type="button" class="btn secondary" data-keep-working>Keep working</button><button type="button" class="btn run" data-confirm-incomplete>Submit incomplete exam</button></div>`;
      panel.inert=true;root.append(dialog);
      const finish=value=>{panel.inert=wasInert;dialog.remove();previous?.focus?.({preventScroll:true});resolve(value);};
      dialog.querySelector('[data-keep-working]').onclick=()=>finish(false);dialog.querySelector('[data-confirm-incomplete]').onclick=()=>finish(true);
      dialog.cancelIncomplete=()=>finish(false);
      dialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(false);}else if(event.key==='Tab'){event.preventDefault();const controls=[...dialog.querySelectorAll('button')];controls[document.activeElement===controls[0]?1:0].focus();}});
      dialog.querySelector('[data-keep-working]').focus();
    });
  }
  async function openReportById(assignmentId, assignmentHint=null, options={}){
    if(!assignmentHint?.examMode&&!state.workspace&&$('eagleLabReportWorkspace')&&!document.body.classList.contains('eagle-lab-mode'))await show();
    const reportSession=sessionKey();
    const openingWorkspace=state.workspace,openingClass=state.classId;
    const openingTabGeneration=state.tabGeneration;
    if(state.reportOpening)return;
    if(state.report?.assignmentId===assignmentId&&state.report.examReview&&!await state.report.close())return;
    if(state.report?.assignmentId===assignmentId&&window.LabExams?.isPaused()){
      if(await state.report.resume?.())return;
      state.report.cancel();state.report=null;
    }
    if (state.report?.root.isConnected && state.report.assignmentId === assignmentId) {
      if(state.report.root.classList?.contains('lab-report-embedded')){showMode();await selectTab('reports');}
      state.report.restore();
      return;
    }
    state.reportOpening=true;
    const teacherPreview = !!(context().TEACHER_TOKEN && !context().currentTeacher?.is_coteacher);
    const examPreview=!!assignmentHint?.preview;
    const draftUrl = examPreview?`/api/exams/preview/${encodeURIComponent(assignmentId)}`:`/api/lab-reports/${encodeURIComponent(assignmentId)}/${teacherPreview ? 'preview' : 'draft'}`;
    const assignment=assignmentHint||state.assignments.find(item=>item.id===assignmentId)||{id:assignmentId,name:'Lab Report',task:''};
    const fullPage=!state.workspace || (!!assignment.examMode&&(!teacherPreview||examPreview));
    try{
      if (state.report?.root.isConnected && !await state.report.close()) return;
      if (reportSession !== sessionKey()) return;
      if(assignment.examMode&&!teacherPreview){
        const access=await api(`/api/lab-exams/${encodeURIComponent(assignmentId)}/availability`);
        if(reportSession!==sessionKey())return;
        assignment.exam=access.exam;
        assignment.examPauseOnViolation=access.exam.pauseOnViolation;
      }
      const review=!!options.review || (!!assignment.exam?.reviewAvailable && !assignment.exam.mayAttempt && ['submitted','closed'].includes(assignment.exam.status));
      if(assignment.examMode&&(!teacherPreview||examPreview)&&!review){if(!await window.LabExams.begin(assignment))return;}
      const opening=!review&&assignment.examMode&&(!teacherPreview||examPreview)?window.LabExams.takeOpening():null;
      const [quizData,draft] = opening?.quiz ? [opening,opening.draft] : review&&!teacherPreview
        ? await api(`/api/lab-exams/${encodeURIComponent(assignmentId)}/review${options.attemptId?'?attemptId='+encodeURIComponent(options.attemptId):''}`).then(data=>[data,{responses:data.savedResponses,revision:0}])
        : teacherPreview
        ? await api(draftUrl).then(data => { assignment.name=data.name; assignment.task=data.task; return [data,data.draft]; })
        : await Promise.all([api(`/api/lab-reports/${encodeURIComponent(assignmentId)}/report`),api(draftUrl)]);
      // Exams are authorized against their own class on the server. A background
      // Lab/class refresh must not discard a successfully admitted exam document.
      if(reportSession!==sessionKey()||!assignment.examMode&&(openingWorkspace!==state.workspace||openingClass!==state.classId))return;
      if(fullPage&&!assignment.examMode&&$('eagleLabReportWorkspace')&&(openingTabGeneration!==state.tabGeneration||!document.body.classList.contains('eagle-lab-mode')))return;
      assignment.name=quizData.name||assignment.name;assignment.task=quizData.task??assignment.task;
      let readOnly=!!quizData.readOnly;
      if(quizData.examMode&&window.LabExams?.isPaused())return;
      const questions=quizData.quiz?.questions||[], saved=Object.fromEntries((quizData.savedResponses||[]).map(item=>[item.questionId,item.answer])), drafted=Object.fromEntries((draft.responses||[]).map(item=>[item.questionId,item.answer]));
      const embedded=fullPage&&!!$('eagleLabReportWorkspace')&&!quizData.examMode&&!assignment.examMode;
      if(embedded){showMode();await selectTab('reports');}
      assignment.name=quizData.name||assignment.name;assignment.task=quizData.task??assignment.task;
      const answers={...saved,...drafted},overlay=document.createElement('div');overlay.className='lab-report-overlay';
      const content=window.LabReportContent, prose=value=>content?.render(value)||`<div class="lab-report-prose">${esc(value)}</div>`;
      overlay.className='lab-report-overlay'+(quizData.examReview?' exam-review-document':'')+(fullPage?' lab-report-fullscreen':'')+(embedded?' lab-report-embedded':'');
      overlay.innerHTML=`${fullPage&&!embedded&&!quizData.examReview?reportNavigation(assignmentId):''}
        <section class="lab-report-window ${fullPage?'lab-report-document':'has-report-drag'}" role="${fullPage?'region':'dialog'}" tabindex="0" aria-label="${esc(assignment.name)}">
          <header><div><span class="lab-report-eyebrow">${assignment.examMode?'EXAM':'LAB REPORT'} · ${quizData.examReview?'RELEASED EXAM RESULTS':quizData.examMode?'EXAM MODE':teacherPreview?'TEACHER PRACTICE':'AUTOSAVE'}</span><h2>${esc(assignment.name)}</h2><span class="lab-report-save-state" role="status">${esc(readOnly?quizData.readOnlyReason||(quizData.examReview&&quizData.scoreVisible===false?'Scores are hidden until teacher release':quizData.examReview&&quizData.gradingPending?'Pending teacher grading · current score '+Number(quizData.percent||0).toFixed(1)+'%':quizData.examReview&&quizData.percent!=null?quizData.percent.toFixed(1)+'% · '+quizData.letterGrade:quizData.examReview?quizData.score+' / '+quizData.totalPoints+' points':'Submitted report'):draft.updated_at?'Draft restored':'Ready')}</span></div>
          <div class="lab-report-window-tools">${fullPage&&!embedded&&!quizData.examReview?'<button class="btn secondary lab-report-nav-toggle" data-report-nav-toggle type="button" aria-label="Toggle report sidebar" aria-controls="labReportNavigation">☰ <span>Reports</span></button>':''}${fullPage?reportButtons(fullPage,teacherPreview&&!examPreview,readOnly):'<button class="btn secondary" data-report-close type="button" aria-label="Close report">✕</button>'}${fullPage?'':'<button class="btn secondary lab-report-minimize" data-float-minimize type="button" aria-label="Minimize report" title="Minimize report" aria-expanded="true"><span aria-hidden="true">▤</span></button>'}</div></header>
          ${teacherPreview&&assignment.examMode&&!examPreview?'<button class="btn run" type="button" data-exam-dashboard>Exam dashboard · access and attempts</button>':''}${fullPage?'<p class="lab-report-top-status" data-report-status-top aria-hidden="true"></p>':''}
          <div class="lab-report-progress"><span data-report-progress-text></span><progress max="100" value="0" aria-label="Report completion"></progress></div>
          <div class="lab-report-page">${fullPage?'':'<p class="lab-report-hint">Drag to move. On touch screens, use two fingers to scroll.</p>'}<div class="lab-report-description">${prose(assignment.task||'')}</div>${content.sections(questions,{answers,readOnly,scores:quizData.examReview&&quizData.scoreVisible!==false?Object.fromEntries(quizData.savedResponses.map(r=>[r.questionId,r])):null,studentReview:!!quizData.examReview})}</div>
          <div class="lab-report-actions"><p data-report-status role="status"></p><span data-copy-status role="status" aria-live="polite"></span>${reportButtons(fullPage,teacherPreview&&!examPreview,readOnly)}</div>
          ${fullPage?'':`<button type="button" class="lab-report-resize" data-float-resize aria-label="Resize report with arrow keys" title="Drag or use arrow keys to resize">◢</button><button type="button" class="lab-report-restore" data-float-restore aria-label="Restore ${esc(assignment.name)}" title="Restore report"><span aria-hidden="true">▤</span></button>`}
        </section>`;
      overlay.querySelector('[data-exam-dashboard]')?.addEventListener?.('click',()=>window.LabExams.teacherReview(assignment));
      const panel=overlay.querySelector('.lab-report-window'),progress=overlay.querySelector('.lab-report-progress');
      if(fullPage&&!embedded)window.LabManual?.close();
      const disposeNavigation=attachReportNavigation(overlay);
      (embedded?$('eagleLabReportWorkspace'):document.body).append(overlay);if(embedded)$('labReportPlaceholder').hidden=true;let revision=Number(draft.revision||0),timer=null,saveChain=Promise.resolve(),conflicted=false;const saveState=overlay.querySelector('.lab-report-save-state');
      const disposeDocument=fullPage&&!embedded?content.documentView(overlay):null;
      const disposeContent=content?.mount(overlay,{assignmentId,classId:assignment.targetClassId||state.classId,student:!teacherPreview,teacherPreview,uploads:!readOnly}),floating=!fullPage&&content?.floating(overlay,{topRightOffset:()=> (state.workspace?.root.querySelector('.eagle-lab-workspace-toolbar')?.getBoundingClientRect().bottom || 0) + 8});
      let disposeExam,recovery,reviewTimer,refreshingExam=false,submissionReceipt=null;
      const contentRevision=window.LabExams?.attempt()?.contentRevision||0, mountedAttemptId=window.LabExams?.attempt()?.id;
      if(quizData.examReview){
        overlay.querySelectorAll('[data-report-close] span').forEach(el=>el.textContent='Close review');
        overlay.querySelectorAll('[data-report-print]').forEach(el=>el.textContent='Print responses');
        overlay.querySelectorAll('.lab-report-question-meta>span:first-child').forEach(el=>el.textContent=el.textContent.replace(/^Section /,'Question '));
        overlay.querySelector('.lab-report-progress').hidden=true;
        const toolbar=document.createElement('section');toolbar.className='exam-review-overview';
        toolbar.innerHTML=`<div><strong>Your submitted work</strong><p>${quizData.solutionsReleased?'Compare your original answers with the released solutions and teacher feedback.':'Your original answers are shown below. Solutions have not been released.'}</p></div><label>Released attempt<select data-review-attempt>${(quizData.attempts||[]).map((a,i)=>`<option value="${esc(a.id)}" ${a.id===quizData.attemptId?'selected':''}>Attempt ${a.number||i+1}${a.score!=null?' · '+Number(a.score).toFixed(1)+(quizData.totalPoints===100?'%':' points'):''}</option>`).join('')}</select></label>`;
        overlay.querySelector('.lab-report-page').prepend(toolbar);
        toolbar.querySelector('select').onchange=event=>openReportById(assignmentId,assignment,{review:true,attemptId:event.target.value});
      }
      let progressFrame=0;
      const dispose=()=>{if(reviewTimer)clearInterval(reviewTimer);if(!submissionReceipt)recovery?.journal();recovery?.dispose();cancelAnimationFrame(progressFrame);overlay.querySelector('[data-incomplete-confirm]')?.cancelIncomplete?.();clearTimeout(timer);disposeExam?.();disposeContent?.();disposeNavigation?.();disposeDocument?.();floating?.dispose?.();overlay.remove();if(embedded&&$('labReportPlaceholder'))$('labReportPlaceholder').hidden=false;};
      let savedOkay=true,submitting=false,editVersion=0,savedVersion=0;
      const conflictMessage = teacherPreview ? 'Practice changed in another session. Reset my practice starts again.'
        : 'Draft changed in another session. You can submit the answers shown here.';
      const save=()=>{
        if(readOnly)return Promise.resolve(true);
        if(conflicted||submitting||!overlay.isConnected||reportSession!==sessionKey())return Promise.resolve(false);
        clearTimeout(timer);
        if(savedOkay&&savedVersion===editVersion)return saveChain.then(()=>true);
        const responses=reportResponses(questions,overlay,true).responses,version=editVersion;
        saveState.textContent='Saving…';
        saveChain=saveChain.then(async()=>{
          if(conflicted||!overlay.isConnected||reportSession!==sessionKey())return false;
          if(version<=savedVersion)return true;
          let nextRevision;
          try{
            const result=await api(draftUrl,{method:'PUT',body:JSON.stringify({revision,responses})});
            nextRevision = result.revision;
          }catch(error){
            const current = error.status === 409 ? error.data : null;
            const currentAnswers = new Map(current?.responses?.map(item => [item.questionId, item.answer]));
            // A write can succeed even when its response never reaches the browser.
            if (current && currentAnswers.size === responses.length &&
                responses.every(item => (window.LabDiagramModel?.equal?.(currentAnswers.get(item.questionId),item.answer) ?? (JSON.stringify(currentAnswers.get(item.questionId)) === JSON.stringify(item.answer))))) {
              nextRevision = current.revision;
            } else {
              savedOkay = false;
              conflicted = error.status === 409;
              saveState.textContent = conflicted ? conflictMessage : error.message;
              return false;
            }
          }
          revision = nextRevision;
          savedVersion = version;
          savedOkay = version === editVersion;
          saveState.textContent = savedOkay ? 'Saved' : 'Unsaved';
          return true;
        });
        return saveChain;
      };
      const page = overlay.querySelector('.lab-report-page');
      const submitButtons = [...overlay.querySelectorAll('[data-report-submit]')];
      const submitStatus = overlay.querySelector('[data-report-status]');
      const setReportStatus=value=>{submitStatus.textContent=value;const top=overlay.querySelector('[data-report-status-top]');if(top)top.textContent=value;};

      const updateProgress=()=>{
        const result=reportResponses(questions,overlay,false),total=result.responses.length,done=total-result.missing.length,percent=total?Math.round(done*100/total):100;
        progress.querySelector('progress').value=percent;progress.querySelector('[data-report-progress-text]').textContent=`${done} of ${total} responses complete · ${percent}%`;
      };
      updateProgress();
      overlay.querySelectorAll('[data-report-print]').forEach(button=>button.onclick=async()=>{
        if(disposeContent?.pendingUploads?.()){setReportStatus('Wait for your image upload to finish before printing.');return;}
        button.disabled=true;
        try{await content.printReport({assignment,questions,answers:Object.fromEntries(reportResponses(questions,overlay).responses.map(r=>[r.questionId,r.answer])),blank:button.dataset.reportPrint==='blank',studentName:context().currentUser?.name||context().currentStudent?.name||context().currentTeacher?.name||'',student:!teacherPreview,teacherPreview});}
        catch(error){setReportStatus(error.message);}finally{button.disabled=false;}
      });
      function edited(delay) {
        if(readOnly)return;
        cancelAnimationFrame(progressFrame);progressFrame=requestAnimationFrame(updateProgress);
        editVersion++;
        savedOkay = false;
        setReportStatus('');
        clearTimeout(timer);
        saveState.textContent = conflicted ? conflictMessage : 'Unsaved';
        if (!conflicted) timer = setTimeout(save, delay);
      }
      page.addEventListener('input', event => {if(event.target.matches('[data-report-question]'))edited(700);});
      page.addEventListener('change', event => {if(event.target.matches('[data-report-question]'))edited(250);});
      const close=async()=>{if(submitting)return false;if(quizData.examMode&&!readOnly&&!await window.LabExams.confirmAction('pause'))return false;if(examPreview){if(!await save())return false;try{await window.LabExams.finished();}catch(error){setReportStatus(error.message);return false;}dispose();state.report=null;return true;}if(quizData.examMode&&!readOnly){await window.LabExams.pause('leave');dispose();if(state.report?.root===overlay)state.report=null;renderReports();return true;}if(disposeContent?.pendingUploads?.()){setReportStatus('Wait for your image upload to finish.');return false;}if(!await save()||!savedOkay)return false;dispose();if(state.report?.root===overlay)state.report=null;renderReports();return true;};overlay.querySelectorAll('[data-report-close],[data-report-back]').forEach(button=>button.onclick=close);
      const submissionId=quizData.examMode?[...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,'0')).join(''):'';

      submitButtons.forEach(button=>button.onclick = async () => {
        if (submitting || reportSession !== sessionKey()) return;
        if(quizData.examMode&&!await window.LabExams.confirmAction('submit'))return;
        if(disposeContent?.pendingUploads?.()){setReportStatus('Wait for your image upload to finish before submitting.');return;}
        const {responses, missing} = reportResponses(questions, overlay, false);
        if (missing.length) {
          if(!quizData.examMode){setReportStatus(`Complete every response and checklist step in sections ${missing.join(', ')}.`);return;}
          const responseIds=questions.filter(q=>!['text_box','image','video','diagram'].includes(q.type)).map(q=>q.id);
          const numbers=missing.map(number=>responseIds.indexOf(questions[number-1].id)+1);
          if(!await confirmIncompleteExam(overlay,numbers)||window.LabExams.isPaused()||reportSession!==sessionKey())return;
        }
        if (!quizData.examMode && !confirm('Submit the answers shown in this lab report?')) return;
        if(quizData.examMode&&window.ExamRecovery?.bytes(responses)>508000){setReportStatus('Answers are too close to the 512 KB storage limit. Shorten a response before submitting.');return;}
        // Give autosave a chance to preserve the latest edits if final submission fails.
        // A draft conflict or failed draft write must never veto an explicit submission.
        const pendingSave = save();
        submitting = true;
        const fields = overlay.querySelectorAll('textarea,input,[data-report-submit]');
        fields.forEach(field => field.disabled = true);
        setReportStatus('Submitting…');
        try {
          await pendingSave;
          if (!overlay.isConnected || reportSession !== sessionKey()) return;
          if(examPreview){const result=await api(draftUrl,{method:'POST',body:JSON.stringify({action:'submit',clientId:window.LabExams.clientId(),revision,responses})});disposeExam?.();disposeExam=null;dispose();state.report=null;await window.LabExams.finished();alert('Preview submitted · '+Number(result.percent).toFixed(1)+'% · '+(result.gradingPending?'Pending teacher grading':'Final')+'. Preview answers do not create student grades.');return;}
          const submitted=await api('/api/quiz/submit',{method:'POST',body:JSON.stringify({assignmentId,quizResponses:responses,closedByStudent:false,...(quizData.examMode?{submissionId}:{})})});submissionReceipt=submitted.receipt;
        } catch (error) {
          if (!overlay.isConnected || reportSession !== sessionKey()) return;
          if(quizData.examMode){try{const confirmed=await api('/api/lab-exams/'+assignmentId+'/receipt?attemptId='+encodeURIComponent(window.LabExams.attempt()?.id||''));if(confirmed.receipt){submissionReceipt=confirmed.receipt;recovery?.confirmed();dispose();state.report=null;await window.LabExams.finished();await refreshAfterExam();if(reportSession===sessionKey())window.ExamRecovery?.receipt(submissionReceipt);return;}}catch{}}
          submitting = false;
          fields.forEach(field => field.disabled = false);
          setReportStatus(`Could not submit. ${error.message}`);
          if (!savedOkay && !conflicted) timer = setTimeout(save, 700);
          return;
        }
        if(quizData.examMode){recovery?.confirmed();disposeExam?.();disposeExam=null;await window.LabExams.finished();dispose();state.report=null;await refreshAfterExam();if(reportSession===sessionKey())window.ExamRecovery?.receipt(submissionReceipt);return;}
        submitting=false;readOnly=true;savedOkay=true;savedVersion=editVersion;
        overlay.querySelectorAll('textarea,input,[data-upload-image]').forEach(field=>field.disabled=true);
        submitButtons.forEach(button=>button.remove());
        saveState.textContent='Submitted';setReportStatus(fullPage?'Lab report submitted. You can print your completed report below.':'Lab report submitted. Open it from The Lab to print your completed report.');
        await loadReports();
      });
      const resetButtons = [...overlay.querySelectorAll('[data-report-reset]')];
      resetButtons.forEach(button=>button.onclick = async () => {
        if(disposeContent?.pendingUploads?.()){setReportStatus('Wait for your image upload to finish before resetting.');return;}
        if (submitting || !confirm('Reset your practice answers for this report?')) return;
        submitting = true;
        clearTimeout(timer);
        const fields = overlay.querySelectorAll('textarea,input,[data-report-reset]');
        fields.forEach(field => field.disabled = true);
        try {
          await saveChain;
          if (reportSession !== sessionKey() || !overlay.isConnected) return;
          if (conflicted) revision = (await api(draftUrl)).draft.revision;
          const reset = await api(draftUrl, {method:'PUT',body:JSON.stringify({revision,responses:[]})});
          revision = reset.revision;
          overlay.querySelectorAll('[data-report-question]').forEach(field => {
            if (field.type === 'checkbox') field.checked = false;
            else field.value = '';
          });
          overlay.querySelectorAll('[data-response-preview]').forEach(box=>box.replaceChildren());
          updateProgress();
          editVersion++;
          savedVersion = editVersion;
          savedOkay = true;
          conflicted = false;
          saveState.textContent = 'Practice reset';
          setReportStatus('');
        } catch (error) { setReportStatus(error.message); }
        finally { submitting=false; fields.forEach(field => field.disabled=false); }
      });
      if(quizData.examMode&&(!teacherPreview||examPreview))disposeExam=window.LabExams.mount(overlay,()=>({revision,responses:reportResponses(questions,overlay,true).responses}),{save});
      if(quizData.examMode&&!examPreview){const attempt=window.LabExams.attempt();recovery=window.ExamRecovery?.mount(overlay,{assignmentId,attemptId:attempt.id,responses:()=>reportResponses(questions,overlay,true).responses,revision:()=>revision,save,status:setReportStatus});}
      const refreshExam=async metadata=>{
        if(refreshingExam||submitting||!overlay.isConnected||reportSession!==sessionKey()||!quizData.examReview&&(metadata.contentRevision||0)===contentRevision)return;
        refreshingExam=true;
        try{if(!readOnly){if(!await save()||editVersion!==savedVersion||disposeContent?.pendingUploads?.())return;}
          const scroll=overlay.querySelector('.lab-report-page').scrollTop,focus=document.activeElement?.closest('[data-report-section]')?.dataset.reportSection;
          dispose();state.report=null;await openReportById(assignmentId,assignment,quizData.examReview?{review:true,attemptId:quizData.attemptId}:{});
          const next=state.report?.root;if(next){next.querySelector('.lab-report-page').scrollTop=scroll;next.querySelector('[data-report-section="'+CSS.escape(focus||'')+'"] textarea')?.focus({preventScroll:true});}
        }finally{refreshingExam=false;}
      };
      if(quizData.examReview)reviewTimer=setInterval(async()=>{if(refreshingExam||!overlay.isConnected)return;try{const current=await api(`/api/lab-exams/${encodeURIComponent(assignmentId)}/review?metadata=1&attemptId=${encodeURIComponent(quizData.attemptId)}`);if(JSON.stringify(current.reviewRevision)!==JSON.stringify(quizData.reviewRevision))await refreshExam(current);}catch(error){if(error.status===403){dispose();if(state.report?.root===overlay)state.report=null;}}},10000);
      const resume=async()=>{
        if(!quizData.examMode||readOnly||reportSession!==sessionKey())return false;
        await saveChain;
        if(!await window.LabExams.begin(assignment))return true;
        const fresh=window.LabExams.takeOpening();
        const local=reportResponses(questions,overlay,true).responses,remote=new Map((fresh?.draft?.responses||[]).map(r=>[r.questionId,r.answer]));
        if(!fresh?.draft||fresh.attempt?.id!==mountedAttemptId||(fresh.attempt?.contentRevision||0)!==contentRevision)return false;
        const sameAnswers=remote.size===local.length&&local.every(r=>window.LabDiagramModel?.equal?.(remote.get(r.questionId),r.answer)??JSON.stringify(remote.get(r.questionId))===JSON.stringify(r.answer));
        if(!sameAnswers){
          // A teacher pause may beat the last autosave. Keep that leased tab's
          // unsaved work when the server draft has not changed in the meantime.
          // A new server revision can contain approved recovery; never overwrite it.
          if(fresh.draft.revision!==revision||conflicted||editVersion===savedVersion)return false;
          savedOkay=false;await save();return true;
        }
        revision=fresh.draft.revision;conflicted=false;savedOkay=true;savedVersion=editVersion;saveState.textContent='Saved';return true;
      };
      state.report={root:overlay,assignmentId,examReview:!!quizData.examReview,save,close,resume,refreshExam,restore:()=>floating?floating.restore(true):panel.querySelector('h2')?.scrollIntoView({block:'nearest'}),dirty:()=>!savedOkay||!!disposeContent?.pendingUploads?.(),session:reportSession,cancel:dispose};
      if(embedded){renderReports();overlay.scrollIntoView({block:'start'});panel.focus({preventScroll:true});}
      if(state.workspace)state.report.restore();
    }catch(error){alert(error.message||'Could not open the lab report.');}finally{state.reportOpening=false;}
  }

  async function refreshAfterExam(){await window.EagleLabAccess?.refresh?.(null,true);await window.WikiReader?.showHome?.();await window.LessonPlans?.loadHomePlan?.();}
  function applyConfig(config={}){window.EagleLabAccess?.refresh?.(config);}
  async function refreshAvailability(){let config=context().currentConfig;if(!config&&window.EagleIDE?.configReady){await window.EagleIDE.configReady;config=context().currentConfig;}applyConfig(config||{});}
  function attach(){
    document.querySelectorAll('[data-lab-tab]').forEach(button=>button.addEventListener('click',()=>selectTab(button.dataset.labTab)));
    document.querySelector('.lab-tabs')?.addEventListener('keydown',event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
      const tabs=[...document.querySelectorAll('[data-lab-tab]')].filter(button=>!button.hidden&&!button.disabled),index=tabs.indexOf(event.target);
      if(index<0)return;event.preventDefault();
      const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
      selectTab(tabs[next].dataset.labTab,{focus:true});
    });
    document.querySelector('[data-lab-home]')?.addEventListener('click',event=>{event.preventDefault();selectTab('reports');$('labPageScroll').scrollTop=0;});
    document.querySelectorAll('[data-lab-open]').forEach(button=>button.addEventListener('click',()=>selectTab(button.dataset.labOpen)));
    $('labReportSearch')?.addEventListener('input',event=>{state.reportSearch=event.target.value;renderReports();});
    $('labReportsRefresh')?.addEventListener('click',()=>loadReports());
    window.addEventListener('eagle-context-updated',()=>{
      if(state.uiSession===sessionKey())return;
      state.uiSession=sessionKey();state.shelfResize?.disconnect();state.tabGeneration++;state.tab='reports';state.reportSearch='';state.reportFolderOpen.clear();state.scrolls={};paintTabs();setDataCenterAvailable(false);state.labLoad++;state.teacherLoad=(state.teacherLoad||0)+1;
      state.bootstrap=null;state.assignments=[];state.adminServers=[];state.classId='';
      state.teacherData=null;state.teacherDrafts.clear();state.teacherClassId='';
      if ($('eagleLabTeacherRules')) $('eagleLabTeacherRules').disabled = true;
      $('eagleLabTeacherReserved')?.replaceChildren();
      ['eagleLabServerGrid','eagleLabReportList','eagleLabAdminServers','eagleLabTeacherServers'].forEach(id=>$(id)?.replaceChildren());
      ['eagleLabTeacherEnabled','eagleLabTeacherCredentials'].forEach(id=>{if($(id))$(id).checked=false;});
    });
    window.addEventListener('eagle-lab-access-updated',event=>{
      if($('labTabInfra'))$('labTabInfra').hidden=!event.detail.infra_available;
      if(!event.detail.infra_available&&state.tab==='infra'){window.WifiSite?.suspend();selectTab('reports');}
      if(event.detail.available)return;
      closeWorkspace();state.bootstrap=null;state.labLoad++;
      if($('eagleLabServerGrid'))$('eagleLabServerGrid').innerHTML='<div class="eagle-lab-empty">The Lab is not enabled for your current classes.</div>';
      if($('eagleLabStatus'))$('eagleLabStatus').textContent='Class access required';
    });
    window.addEventListener('message',async event=>{
      const data=event.data,workspace=state.workspace;
      if(!workspace||!workspace.root.isConnected||workspace.session!==sessionKey()||event.origin!==workspace.clipboardOrigin||!data||data.key!==workspace.clipboardKey)return;
      if(data.type==='eagle-lab-clipboard-controls-ready' && event.source){
        const consoles=workspace.clipboardWindows ??= new Set();
        for(const target of consoles) if(target.closed) consoles.delete(target);
        if(consoles.size>=16) consoles.delete(consoles.values().next().value);
        consoles.add(event.source);
        sendClipboardPreference(workspace,event.source);
        return;
      }
      if(data.type!=='eagle-lab-clipboard'||typeof data.id!=='string'||data.id.length>100||!['readText','writeText'].includes(data.method))return;
      workspace.clipboardTimes=workspace.clipboardTimes.filter(time=>Date.now()-time<2000);
      if(workspace.clipboardTimes.length>=8)return;workspace.clipboardTimes.push(Date.now());
      const result={type:'eagle-lab-clipboard-result',key:workspace.clipboardKey,id:data.id};
      try{
        if(document.hidden||workspace.session!==sessionKey())throw new Error('Focus the The Lab window to use the clipboard.');
        if(data.method==='writeText'){
          if(typeof data.text!=='string'||data.text.length>1000000)throw new Error('Clipboard text is too large.');
          await window.LabReportContent.writeClipboard(data.text);
        }else {result.text=await window.LabReportContent.readClipboard();if(result.text.length>1000000)throw new Error('Clipboard text is too large.');}
      }catch(error){result.error=error.message||'Clipboard permission is required.';}
      if(state.workspace===workspace&&workspace.session===sessionKey())event.source?.postMessage(result,'*');
    });
    window.addEventListener('eagle-context-updated',()=>{if(state.workspace&&state.workspace.session!==sessionKey())closeWorkspace(false);if(state.detail&&state.detail.session!==sessionKey()){state.detail.root.remove();state.detail=null;}document.querySelectorAll('.eagle-lab-credentials').forEach(item=>item.closest('.modal')?.remove());});
    [$('wikiViewBtn'),$('ideViewBtn'),$('eagleLabViewBtn')].forEach(button=>button?.addEventListener('click',()=>closeWorkspace()));
    window.addEventListener('popstate',()=>{closeWorkspace();state.report?.close?.();window.LabManual?.close();});
    window.addEventListener('beforeunload',event=>{if(state.report?.dirty?.()){event.preventDefault();event.returnValue='';}});
    $('eagleLabManualCard')?.addEventListener('click',openManual);$('eagleLabViewBtn')?.addEventListener('click',()=>show({tab:'reports'}));$('eagleLabClassSelect')?.addEventListener('change',async event=>{const previous=state.classId;if(window.WifiSite?.canResume()){if(!await window.WifiSite.leave()){event.target.value=previous;return;}if($('networkLibrary'))$('networkLibrary').hidden=false;}if(state.report&&!await state.report.close()){event.target.value=previous;return;}await closeWorkspace();state.classId=event.target.value;state.bootstrap=null;state.assignments=[];renderReports();$('eagleLabServerGrid')?.replaceChildren();setDataCenterAvailable(false);loadLab();if(state.tab==='infra')window.EagleInfra?.show({force:true});});$('eagleLabSearch')?.addEventListener('input',event=>{state.search=event.target.value;renderServers();});$('eagleLabRefreshBtn')?.addEventListener('click',()=>refreshServerStatus());$('eagleLabServerGrid')?.addEventListener('click',event=>{const card=event.target.closest('[data-lab-server]');if(card)openServer(card.dataset.labServer);});$('eagleLabReportList')?.addEventListener('click',event=>{
      const dashboard=event.target.closest('[data-lab-exam-dashboard]'),results=event.target.closest('[data-lab-exam-results]'),card=event.target.closest('[data-lab-report]');
      const id=dashboard?.dataset.labExamDashboard||results?.dataset.labExamResults||card?.dataset.labReport;
      const assignment=state.assignments.find(item=>item.id===id);if(!assignment)return;
      if(dashboard)window.EagleFeatures.openExamDashboard(assignment,dashboard);else openReportById(id,assignment,{review:!!results});
    });
    $('eagleLabServerForm')?.addEventListener('submit',saveAdminServer);$('eagleLabServerEnrollBtn')?.addEventListener('click',()=>openAdminEditor());
    $('eagleLabServerCancelBtn')?.addEventListener('click',closeAdminEditor);$('eagleLabServerDialogClose')?.addEventListener('click',closeAdminEditor);
    $('eagleLabServerDialog')?.addEventListener('cancel',event=>{event.preventDefault();closeAdminEditor();});
    $('eagleLabServerClearPin')?.addEventListener('change',()=>{if($('eagleLabServerClearPin').checked)$('eagleLabServerPin').value='';$('eagleLabServerPin').disabled=$('eagleLabServerClearPin').checked;});
    $('eagleLabAdminServers')?.addEventListener('click',event=>{const edit=event.target.closest('[data-admin-edit]'),remove=event.target.closest('[data-admin-delete]'),move=event.target.closest('[data-admin-move]');if(edit)openAdminEditor(edit.dataset.adminEdit);if(remove&&!state.adminOrdering)deleteAdminServer(remove.dataset.adminDelete);if(move)reorderAdminServer(move.dataset.adminMove,state.adminServers.findIndex(item=>item.id===move.dataset.adminMove)+Number(move.dataset.direction));});
    $('eagleLabAdminServers')?.addEventListener('change',event=>{const select=event.target.closest('[data-admin-position]');if(select)reorderAdminServer(select.dataset.adminPosition,Number(select.value));});
    window.addEventListener('eagle-context-updated',()=>{if(state.editorSession!==sessionKey()&&$('eagleLabServerDialog')?.open){$('eagleLabServerDialog').close();resetAdminForm();}});
    $('settingsOpenInfraBtn')?.addEventListener('click',()=>{$('adminSettingsModal').style.display='none';show({tab:'infra'});});
    $('eagleLabTeacherClassSelect')?.addEventListener('change',()=>openTeacherPanel());
    $('eagleLabTeacherRules')?.addEventListener('change',captureTeacherDraft);
    $('eagleLabTeacherHours')?.addEventListener('input',captureTeacherDraft);
    $('eagleLabTeacherRefreshBtn')?.addEventListener('click',openTeacherPanel);
    $('eagleLabTeacherSaveBtn')?.addEventListener('click',saveTeacher);
    window.addEventListener('eagle-context-updated',()=>{if(state.report&&state.report.session!==sessionKey()){state.report.cancel();state.report=null;}if(state.teacherSession!==sessionKey()){state.teacherDrafts.clear();state.teacherData=null;state.teacherClassId='';state.teacherSession=sessionKey();}if(!sessionKey()){state.bootstrap=null;state.assignments=[];state.adminServers=[];state.teacherData=null;document.querySelectorAll('.eagle-lab-detail').forEach(item=>item.closest('.modal')?.remove());}});
    [$('wikiViewBtn'),$('ideViewBtn')].forEach(button=>button?.addEventListener('click',()=>state.report?.save?.()));window.addEventListener('eagle-context-updated',()=>{refreshAvailability();const ctx=context(),scope=JSON.stringify([sessionKey(),ctx.currentStudentClassId,ctx.currentTeacherClassId]);if(state.contextScope!==scope){state.contextScope=scope;state.classId=populateClassSelect($('eagleLabClassSelect'),preferredClassId());state.bootstrap=null;if(document.body.classList.contains('eagle-lab-mode')){loadLab();if(state.tab==='infra')window.EagleInfra?.show({force:true});}if($('dash-eagle-lab')?.classList.contains('active')&&$('teacherDashboardModal')?.style.display==='flex')openTeacherPanel();}});window.addEventListener('pagehide',()=>state.report?.save?.());
  }
  function initialize(){if(state.initialized)return;state.initialized=true;state.uiSession=sessionKey();attach();refreshAvailability();}
  async function prepareClassChange(){
    if(window.WifiSite?.canResume()&&!await window.WifiSite.leave())return false;
    if(state.report&&!await state.report.close())return false;
    await closeWorkspace();state.bootstrap=null;state.assignments=[];state.teacherLoad=(state.teacherLoad||0)+1;
    if($('networkLibrary'))$('networkLibrary').hidden=false;
    return true;
  }
  window.EagleLab={prepareClassChange,api,classId:()=>state.classId,setInfraClasses:list=>{state.infraClasses=list;if(!context().teacherClasses?.length)state.classId=populateClassSelect($('eagleLabClassSelect'),state.classId);},diagramContext:()=>({classId:state.classId,codeOnly:!!state.bootstrap?.diagram_code_only}),show,selectTab,applyConfig,refreshAvailability,refreshAfterExam,openTeacherPanel,openReportById,loadAdmin,getState:()=>state};initialize();
})();
