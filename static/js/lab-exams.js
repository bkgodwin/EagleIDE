/* Exam focus monitoring and teacher attempt review. Server checks are authoritative. */
(function () {
  'use strict';
  const context = () => window.EagleIDE?.getContext?.() || {};
  const clientId = crypto.randomUUID().replaceAll('-', ''); // deliberately new after reload
  let active = null, gate = null, checking = false, mounted = null, snapshot = null, identity = '', lastPoll = 0;
  const studentToken = () => context().currentTeacher?.is_coteacher ? context().TEACHER_TOKEN : context().USER_TOKEN;
  const student = () => !!studentToken() && (!context().TEACHER_TOKEN || context().currentTeacher?.is_coteacher);
  const headers = () => ({'Content-Type':'application/json', 'X-User-Token':studentToken() || '', 'X-Exam-Client':clientId});
  async function api(path, data, teacher=false) {
    const auth = teacher ? window.LabReportContent.headers() : headers();
    const response = await fetch(path, {method:data?'POST':'GET', headers:{...auth,'Content-Type':'application/json'}, ...(data?{body:JSON.stringify(data)}:{}), cache:'no-store', keepalive:!!data && JSON.stringify(data).length < 60000});
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error || 'Exam request failed');
    return result;
  }
  function draw() {
    document.body.classList.toggle('lab-exam-active', !!active);
    if (!active) {gate?.remove();gate=null;mounted?.classList.remove('lab-exam-paused');return;}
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
    gate.querySelector('p').textContent=active.status==='paused' ? 'Paused · '+(active.reason || 'Ask your teacher to allow you to resume.') : 'Your exam must be completed before using other resources.';
    gate.hidden=!!mounted?.isConnected && active.status==='active';
    mounted?.classList.toggle('lab-exam-paused', active.status!=='active');
  }
  async function begin(assignment) {
    const token=studentToken();
    const result=await api(`/api/lab-exams/${assignment.id}/session`,{action:'start',clientId});
    if(token!==studentToken())return false;
    active={assignmentId:assignment.id,name:assignment.name,...result.attempt};
    draw();return active.status==='active';
  }
  async function pause(reason) {
    if(!active || active.status!=='active')return;
    active.status='paused';active.reason={hidden:'Browser tab hidden or app switched',blur:'Browser lost focus',leave:'Student left the exam',pagehide:'Page closed or navigated',offline:'Connection lost'}[reason];
    context().stopLabReportRun?.();
    draw();
    try {await api(`/api/lab-exams/${active.assignmentId}/session`,{action:'pause',reason,clientId,...snapshot?.()});}
    catch { /* Local view stays paused; the server lease also expires. */ }
  }
  async function poll() {
    if(checking || !student())return;
    checking=true;const token=studentToken();
    try {
      if(active?.status==='active' && mounted?.isConnected && document.visibilityState==='visible' && document.hasFocus()) {
        const result=await api(`/api/lab-exams/${active.assignmentId}/session`,{action:'heartbeat',clientId});
        if(token!==studentToken())return;
        active={...active,...result.attempt};
      } else {
        const result=await api('/api/lab-exams/session');
        if(token!==studentToken())return;
        if(!result.exam){const previous=active;active=null;mounted=null;snapshot=null;if(previous){const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous.assignmentId){state.report.cancel();state.report=null;}window.EagleLab?.loadReports?.();}}
        // A teacher resume must be explicitly claimed with start; never unlock
        // a paused editor merely because another tab owns an active lease.
        else if(!active || active.assignmentId!==result.exam.assignmentId)active=result.exam;
        else if(result.exam.status==='paused')active={...active,...result.exam};
      }
      lastPoll=Date.now();draw();
    } catch {if(active && Date.now()-lastPoll>20000)pause('offline');}
    finally{checking=false;}
  }
  function mount(root, getSnapshot) {
    mounted=root;snapshot=getSnapshot;root.classList.add('lab-exam-document');draw();
    root.querySelectorAll('[data-report-print],[data-report-nav-toggle],[data-float-minimize],[data-float-restore]').forEach(b=>b.remove());
    root.querySelectorAll('[data-report-close] span').forEach(label=>label.textContent='Pause exam');
    return()=>{if(mounted===root){mounted=null;snapshot=null;draw();}};
  }
  function finished() {active=null;mounted=null;snapshot=null;draw();}
  function blockInput(event) {
    if(!active)return;
    if(['paste','drop','copy','cut','selectstart'].includes(event.type)) {
      if(['copy','cut','selectstart'].includes(event.type) && event.target.closest?.('.lab-coding'))return;
      event.preventDefault();
    } else if(event.type==='beforeinput' && /insertFrom(Paste|Drop)|insertReplacementText/.test(event.inputType || ''))event.preventDefault();
  }
  ['paste','drop','copy','cut','selectstart','beforeinput'].forEach(type=>document.addEventListener(type,blockInput,true));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause('hidden');});
  window.addEventListener('blur',()=>pause('blur'));
  window.addEventListener('pagehide',()=>pause('pagehide'));
  window.addEventListener('offline',()=>pause('offline'));
  document.addEventListener('click',event=>{
    if(!active || !mounted?.isConnected || active.status!=='active')return;
    const control=event.target.closest?.('button,a,select,[role=tab]');
    if(control && !mounted.contains(control) && !control.closest('.eagle-completion-popup,.lab-diagram-editor')){event.preventDefault();event.stopImmediatePropagation();pause('leave');}
  },true);
  window.addEventListener('eagle-context-updated',()=>{
    const next=studentToken()||'';
    if(next!==identity){identity=next;finished();if(next)poll();}
  });
  setInterval(poll,8000);
  setTimeout(poll,0);

  async function teacherReview(assignment) {
    const modal=document.createElement('div');modal.className='modal-overlay lab-exam-review';
    modal.innerHTML='<section class="modal-content" role="dialog" aria-modal="true" aria-label="Exam dashboard"><header><h2></h2><button class="btn secondary" data-close>Close</button></header><p>Open or close access manually. Closing preserves work and ends the attempt. Unlock permits early or make-up testing; grant a retest for another attempt.</p><div data-controls></div><p data-status role="status"></p><div data-roster></div><div data-attempt></div></section>';
    modal.querySelector('h2').textContent=assignment.name+' · Exam dashboard';document.body.append(modal);
    const original=JSON.stringify(window.LabReportContent.headers()),isCurrent=()=>modal.isConnected&&original===JSON.stringify(window.LabReportContent.headers());
    let data, timer, attemptMount;
    const esc=window.LabReportContent.escape || (value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
    const close=()=>{clearInterval(timer);attemptMount?.();modal.remove();window.removeEventListener('eagle-context-updated',accountChanged);};
    const accountChanged=()=>{if(!isCurrent())close();};window.addEventListener('eagle-context-updated',accountChanged);
    modal.querySelector('[data-close]').onclick=close;
    async function load(action) {
      try {
        data=await api(`/api/lab-exams/${assignment.id}/teacher`,action,true);if(!isCurrent())return;
        modal.querySelector('[data-controls]').innerHTML=`<strong>${data.open?'Open to class':'Closed to class'}</strong> <button class="btn run" data-exam-action="open">Open class exam</button> <button class="btn secondary" data-exam-action="close">Close class exam</button> <button class="btn secondary" data-refresh>Refresh</button>`;
        modal.querySelector('[data-roster]').innerHTML=data.students.map((s,i)=>`<article class="lab-exam-roster"><strong>${esc(s.name)} · ${esc(s.email)}</strong><p>${esc(s.access||'Class access')} · ${esc(s.attempts?.at(-1)?.status||'Not started')} ${esc(s.attempts?.at(-1)?.reason||'')}</p><div>${['unlock','lock','resume','retest','close_student'].map(action=>`<button class="btn secondary" data-exam-action="${action}" data-student="${i}">${{unlock:'Unlock',lock:'Lock',resume:'Allow resume',retest:'Grant retest',close_student:'Close attempt'}[action]}</button>`).join('')}</div><div>${(s.attempts||[]).map((a,j)=>`<button class="btn secondary" data-review="${i}:${j}">Attempt ${j+1} · ${esc(a.status)} · ${Math.round(a.durationSeconds||0)}s active${a.elapsedSeconds!=null?' / '+Math.round(a.elapsedSeconds)+'s elapsed':''}${a.score!=null?' · '+a.score+' points':''}${a.gradingPending?' · In progress (grading)':''}</button>`).join('')}</div></article>`).join('');
        modal.querySelector('[data-status]').textContent='';
      }catch(e){if(isCurrent())modal.querySelector('[data-status]').textContent=e.message;}
    }
    modal.addEventListener('click',async event=>{
      const control=event.target.closest('[data-exam-action],[data-refresh],[data-review]');if(!control)return;
      if(control.hasAttribute('data-refresh'))return load();
      if(control.dataset.examAction)return load({action:control.dataset.examAction,...(control.dataset.student!=null?{email:data.students[Number(control.dataset.student)].email}:{})});
      const [i,j]=control.dataset.review.split(':').map(Number),s=data.students[i],a=s.attempts[j],box=modal.querySelector('[data-attempt]');
      attemptMount?.();
      box.innerHTML=`<h3>${esc(s.name)} · Attempt ${j+1}</h3><p>${(a.events||[]).map(e=>esc(new Date(e.at*1000).toLocaleString())+' · '+esc(e.reason)).join('<br>')||'No recorded pauses'}</p>`;
      if(!['submitted','closed'].includes(a.status)){box.insertAdjacentHTML('beforeend','<p>Answers become available after submission or closing the attempt.</p>');return;}
      const responses=Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r]));
      box.insertAdjacentHTML('beforeend',window.LabReportContent.sections(a.quiz.questions,{answers:Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r.answer])),readOnly:true,scores:responses}));
      attemptMount=window.LabReportContent.mount(box,{assignmentId:assignment.id,studentEmail:s.email});
      box.querySelectorAll('.quiz-manual-score').forEach(input=>input.onchange=async()=>{
        input.disabled=true;try{const result=await api(`/api/lab-exams/${assignment.id}/grade`,{email:s.email,attemptId:a.id,questionId:input.dataset.questionId,score:input.value===''?null:Number(input.value),revision:a.gradingRevision||0},true);a.gradingRevision=result.revision;box.querySelector(`[data-question-id="${CSS.escape(input.dataset.questionId)}"].quiz-score-save-status`).textContent='Saved';}catch(e){modal.querySelector('[data-status]').textContent=e.message;}finally{input.disabled=false;}
      });
    });
    await load();timer=setInterval(()=>{if(isCurrent())load();else close();},10000);
  }
  window.LabExams={begin,pause,mount,finished,teacherReview,headers:()=>active?{'X-Exam-Client':clientId}:{},clientId:()=>clientId,isActive:()=>!!active,isPaused:()=>!!active&&active.status!=='active'};
})();
