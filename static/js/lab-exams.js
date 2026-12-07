/* Exam focus monitoring and teacher attempt review. Server checks are authoritative. */
(function () {
  'use strict';
  const context = () => window.EagleIDE?.getContext?.() || {};
  const bytes = new Uint8Array(16);
  if(window.crypto?.getRandomValues)window.crypto.getRandomValues(bytes);
  else for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
  const clientId = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join(''); // tab marker, never an authentication credential
  let active = null, gate = null, checking = false, mounted = null, snapshot = null, identity = '', lastPoll = 0;
  const surfaces = new Map();
  const studentToken = () => context().currentTeacher?.is_coteacher ? context().TEACHER_TOKEN : context().USER_TOKEN;
  const student = () => !!studentToken() && (!context().TEACHER_TOKEN || context().currentTeacher?.is_coteacher);
  const headers = () => ({'Content-Type':'application/json', 'X-User-Token':studentToken() || '', 'X-Exam-Client':clientId});
  async function api(path, data, teacher=false) {
    const auth = teacher ? window.LabReportContent.headers() : headers();
    const response = await fetch(path, {method:data?'POST':'GET', headers:{...auth,'Content-Type':'application/json'}, ...(data?{body:JSON.stringify(data)}:{}), cache:'no-store', signal:AbortSignal.timeout(12000), keepalive:!!data && JSON.stringify(data).length < 60000});
    const result = await response.json();
    if (!response.ok || !result.ok) {const error=Error(result.error || 'Exam request failed');error.status=response.status;throw error;}
    return result;
  }
  function draw() {
    document.body.classList.toggle('lab-exam-active', !!active);
    if (!active) {gate?.remove();gate=null;mounted?.classList.remove('lab-exam-paused');return;}
    fit();
    if (!gate) {
      gate=document.createElement('section');gate.className='lab-exam-gate';gate.setAttribute('role','alertdialog');gate.setAttribute('aria-label','Exam access');
      gate.innerHTML='<div><span class="lab-report-eyebrow">EXAM MODE</span><h2></h2><p role="status"></p><button class="btn run" type="button">Return to exam / check teacher approval</button><small>Keep this tab focused. Changing tabs, leaving this page, or losing connection pauses your attempt. Your teacher must approve resuming.</small></div>';
      gate.querySelector('button').onclick=async()=>{
        try {await window.EagleFeatures.load('eagleLab');await window.EagleLab.openReportById(active.assignmentId,{id:active.assignmentId,name:active.name,examMode:true});}
        catch(e){gate.querySelector('p').textContent=e.message;}
      };
      document.body.append(gate);
    }
    gate.querySelector('h2').textContent=active.name || 'Exam in progress';
    gate.querySelector('p').textContent=active.status==='starting'?'Opening your exam…':active.status==='paused' ? 'Paused · '+(active.reason || 'Ask your teacher to allow you to resume.') : 'Your exam must be completed before using other resources.';
    gate.querySelector('button').disabled=active.status==='starting';
    gate.hidden=!!mounted?.isConnected && active.status==='active';
    mounted?.classList.toggle('lab-exam-paused', active.status!=='active');
    for(const [root] of surfaces){root.inert=active.status!=='active';root.classList.toggle('lab-exam-paused',active.status!=='active');}
  }
  function fit(){const v=window.visualViewport;if(v)for(const [key,value] of Object.entries({top:v.offsetTop,left:v.offsetLeft,width:v.width,height:v.height}))document.body.style.setProperty('--exam-view-'+key,value+'px');}
  async function begin(assignment) {
    const token=studentToken();
    const previous=active;active={assignmentId:assignment.id,name:assignment.name,status:'starting'};draw();
    let result;
    try{result=await api(`/api/lab-exams/${assignment.id}/session`,{action:'start',clientId});}
    catch(error){if(token===studentToken()){active=previous;draw();}throw error;}
    if(token!==studentToken())return false;
    active={assignmentId:assignment.id,name:assignment.name,...result.attempt};
    draw();return active.status==='active';
  }
  async function pause(reason) {
    if(!active || active.status!=='active')return;
    for(const [root,config] of surfaces)if(root.isConnected)config.beforePause?.();
    active.status='paused';active.reason={hidden:'Browser tab hidden or app switched',blur:'Browser lost focus',leave:'Student left the exam',pagehide:'Page closed or navigated',offline:'Connection lost'}[reason];
    context().stopLabReportRun?.();
    draw();
    try {await api(`/api/lab-exams/${active.assignmentId}/session`,{action:'pause',reason,clientId,...snapshot?.()});}
    catch { /* Local view stays paused; the server lease also expires. */ }
  }
  async function poll() {
    if(checking || !student() || active?.status==='starting')return;
    checking=true;const token=studentToken();
    try {
      if(active?.status==='active' && mounted?.isConnected && document.visibilityState==='visible' && document.hasFocus()) {
        const result=await api(`/api/lab-exams/${active.assignmentId}/session`,{action:'heartbeat',clientId});
        if(token!==studentToken())return;
        active={...active,...result.attempt};
      } else {
        const result=await api('/api/lab-exams/session');
        if(token!==studentToken())return;
        if(!result.exam){const previous=active;active=null;mounted=null;snapshot=null;if(previous){const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous.assignmentId){state.report.cancel();state.report=null;}restoreStudyAccess();}}
        // A teacher resume must be explicitly claimed with start; never unlock
        // a paused editor merely because another tab owns an active lease.
        else if(!active || active.assignmentId!==result.exam.assignmentId)active=result.exam;
        else if(result.exam.status==='paused')active={...active,...result.exam};
      }
      lastPoll=Date.now();draw();
    } catch(error) {
      if(token!==studentToken())return;
      if(error.status===403||error.status===409){
        try{const result=await api('/api/lab-exams/session');if(token!==studentToken())return;
          if(!result.exam){const previous=active;finished();const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous?.assignmentId){state.report.cancel();state.report=null;}restoreStudyAccess();}
          else if(result.exam.status==='paused')active={...active,...result.exam};draw();
        }catch{if(active)pause('offline');}
      }else if(active && Date.now()-lastPoll>20000)pause('offline');
    }
    finally{checking=false;}
  }
  function mount(root, getSnapshot) {
    mounted=root;snapshot=getSnapshot;root.classList.add('lab-exam-document');draw();
    root.querySelectorAll('[data-report-print],[data-report-nav-toggle],[data-float-minimize],[data-float-restore],.lab-report-navigation').forEach(b=>b.remove());
    root.querySelectorAll('[data-report-close] span').forEach(label=>label.textContent='Pause and exit');
    return()=>{if(mounted===root){mounted=null;snapshot=null;draw();}};
  }
  function restoreStudyAccess(){if(window.EagleLab?.refreshAfterExam)window.EagleLab.refreshAfterExam();else window.EagleLabAccess?.refresh?.(null,true);}
  function finished() {active=null;mounted=null;snapshot=null;surfaces.clear();draw();}
  function registerSurface(root,config){
    if(!active||active.status!=='active'||config.assignmentId!==active.assignmentId||!mounted?.isConnected)throw Error('Reopen this diagram from the active exam question.');
    root.classList.add('lab-exam-surface');surfaces.set(root,config);
    return()=>{surfaces.delete(root);root.classList.remove('lab-exam-surface');};
  }
  function blockInput(event) {
    if(!active)return;
    if(['paste','drop','copy','cut','selectstart'].includes(event.type)) {
      if(['copy','cut','selectstart'].includes(event.type) && event.target.closest?.('.lab-coding,.diagram-source-editor'))return;
      event.preventDefault();
    } else if(event.type==='beforeinput' && /insertFrom(Paste|Drop)|insertReplacementText/.test(event.inputType || ''))event.preventDefault();
  }
  ['paste','drop','copy','cut','selectstart','beforeinput'].forEach(type=>document.addEventListener(type,blockInput,true));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause('hidden');});
  window.addEventListener('blur',()=>pause('blur'));
  window.addEventListener('pagehide',()=>pause('pagehide'));
  window.addEventListener('offline',()=>pause('offline'));
  window.visualViewport?.addEventListener('resize',fit);window.visualViewport?.addEventListener('scroll',fit);
  document.addEventListener('click',event=>{
    if(!active || !mounted?.isConnected || active.status!=='active')return;
    const control=event.target.closest?.('button,a,select,[role=tab]');
    if(control && !mounted.contains(control) && ![...surfaces.keys()].some(root=>root.isConnected&&root.contains(control)) && !control.closest('.eagle-completion-popup')){event.preventDefault();event.stopImmediatePropagation();pause('leave');}
  },true);
  window.addEventListener('eagle-context-updated',()=>{
    const next=studentToken()||'';
    if(next!==identity){identity=next;finished();if(next)poll();}
  });
  setInterval(poll,8000);
  setTimeout(poll,0);

  const teacherReview = assignment => window.EagleFeatures.openExamDashboard(assignment);
  window.LabExams={begin,pause,mount,finished,registerSurface,teacherReview,headers:()=>active?{'X-Exam-Client':clientId}:{},clientId:()=>clientId,isActive:()=>!!active,isPaused:()=>!!active&&active.status!=='active'};
})();
