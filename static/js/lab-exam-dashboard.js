/* Teacher exam monitor: bounded roster polling and independent attempt review. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const duration = seconds => { const n=Math.max(0,Math.round(seconds||0)); return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`; };
  const latest = student => student.attempts?.at(-1);
  const status = student => latest(student)?.status || 'not_started';
  const statusLabel = {active:'In progress',paused:'Paused',submitted:'Submitted',closed:'Closed',not_started:'Not started'};
  let current = null;

  async function open(assignment) {
    if(current?.close()===false)return current;
    const previous = document.activeElement;
    const root = document.createElement('section');
    root.className = 'lab-exam-dashboard';
    root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-labelledby','examMonitorTitle');
    root.innerHTML = `<header class="exam-monitor-header"><div class="exam-monitor-brand"><span aria-hidden="true">▥</span><div><span class="exam-monitor-eyebrow">TEACHER WORKSPACE</span><strong>Exam monitor</strong></div></div><button type="button" class="exam-monitor-button" data-close aria-label="Close exam dashboard">Close dashboard <span aria-hidden="true">×</span></button></header>
      <div class="exam-monitor-scroll"><section class="exam-monitor-heading"><div><span class="exam-monitor-eyebrow">LAB REPORT EXAM</span><h1 id="examMonitorTitle"></h1><p>Manage access, follow student progress, and review every attempt.</p></div><div class="exam-monitor-session"><span data-class-state class="exam-monitor-badge">Loading</span><div class="exam-monitor-session-actions"><button type="button" class="exam-monitor-button is-primary" data-exam-action="open">Open class exam</button><button type="button" class="exam-monitor-button is-danger" data-exam-action="close">Close class exam</button></div><small>Individual access is managed in the student roster.</small></div></section>
      <p class="exam-monitor-message" data-status role="status" aria-live="polite"></p>
      <div class="exam-monitor-metrics" data-metrics></div>
      <section class="exam-monitor-card"><header class="exam-monitor-section-title"><div><h2>Class progress</h2><p>Live view of the latest attempt for each student</p></div><span class="exam-monitor-updated" data-updated></span></header><div class="exam-monitor-distribution" data-distribution role="img" aria-label="Student attempt statuses"></div><div class="exam-monitor-legend" data-legend></div></section>
      <nav class="exam-monitor-tabs" aria-label="Exam dashboard views"><button type="button" class="is-selected" data-view="students">Students</button><button type="button" data-view="review" disabled>Attempt review</button></nav>
      <section data-students><div class="exam-monitor-toolbar"><label class="exam-monitor-search"><span class="sr-only">Search students</span><input type="search" placeholder="Search students by name or email" data-search autocomplete="off"></label><label><span class="sr-only">Filter student status</span><select data-filter><option value="all">All students</option><option value="active">In progress</option><option value="paused">Paused</option><option value="submitted">Submitted</option><option value="closed">Closed</option><option value="not_started">Not started</option></select></label><button type="button" class="exam-monitor-button" data-refresh>Refresh</button></div>
      <div class="exam-monitor-card exam-monitor-table-wrap"><table class="exam-monitor-table"><thead><tr><th>Student</th><th>Progress</th><th>Status</th><th>Attempts</th><th>Best score</th><th>Active time</th><th><span class="sr-only">Student controls</span></th></tr></thead><tbody data-roster></tbody></table><p class="exam-monitor-empty" data-empty hidden>No students match this view.</p></div><p class="exam-monitor-footnote">Opening access permits a first attempt. Grant a retest for another attempt. Closing an exam ends pending attempts and preserves saved work.</p></section>
      <section class="exam-monitor-review" data-review-panel hidden><button type="button" class="exam-monitor-button" data-back>← Back to students</button><div data-review-content></div></section></div>`;
    root.querySelector('h1').textContent = assignment.name || 'Lab report exam';
    document.body.append(root);
    const auth = () => JSON.stringify(window.LabReportContent.headers());
    const original = auth(), abort = new AbortController();
    const backgrounds = [...document.querySelectorAll('.app-shell,.modal,.lab-report-overlay')].filter(el=>el!==root).map(el=>({el,inert:el.inert}));
    backgrounds.forEach(({el})=>el.inert=true);
    const previousOverflow = document.body.style.overflow; document.body.style.overflow='hidden';
    let closed=false, timer, loading=false, mutation=false, data=null, selected=null, reviewMount=null, selectionTicket=0, gradeChain=Promise.resolve(), pendingGrades=0, requestVersion=0;
    const isCurrent = () => !closed && root.isConnected && auth()===original;
    const $ = selector => root.querySelector(selector);
    const message = (text,error=false) => { if(!isCurrent())return; $('[data-status]').textContent=text; $('[data-status]').classList.toggle('is-error',error); };
    function close(force=false) {
      if(!force&&pendingGrades){message('Wait for scores to finish saving before closing.');return false;}
      if(closed)return;
      closed=true;clearTimeout(timer);abort.abort();reviewMount?.();root.remove();
      backgrounds.forEach(({el,inert})=>{if(el.isConnected)el.inert=inert;});
      document.body.style.overflow=previousOverflow;
      window.removeEventListener('eagle-context-updated',accountChanged);
      if(current?.root===root)current=null;
      if(previous?.isConnected)previous.focus({preventScroll:true});
    }
    function accountChanged(){if(!isCurrent())close(true);}
    window.addEventListener('eagle-context-updated',accountChanged);
    current={root,close};
    async function api(path, body) {
      const response=await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:{...JSON.parse(original),'Content-Type':'application/json'},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]),...(body?{body:JSON.stringify(body)}:{})});
      const result=await response.json().catch(()=>({}));
      if(!isCurrent())throw Error('Account changed');
      if(!response.ok||!result.ok)throw Error(result.error||`Exam request failed (${response.status})`);
      return result;
    }
    const endpoint=`/api/lab-exams/${encodeURIComponent(assignment.id)}`;
    function show(view) {
      $('[data-students]').hidden=view!=='students'; $('[data-review-panel]').hidden=view!=='review';
      root.querySelectorAll('[data-view]').forEach(button=>{button.classList.toggle('is-selected',button.dataset.view===view);button.setAttribute('aria-current',button.dataset.view===view?'page':'false');});
    }
    function render() {
      if(!data||!isCurrent())return;
      const students=data.students, count=key=>students.filter(s=>status(s)===key).length;
      const metrics=[['Students',students.length,'all'],['In progress',count('active'),'active'],['Paused',count('paused'),'paused'],['Submitted',count('submitted')+count('closed'),'submitted'],['Not started',count('not_started'),'not_started']];
      $('[data-metrics]').innerHTML=metrics.map(([label,value,key])=>`<div class="exam-monitor-metric is-${key}"><span>${label}</span><strong>${value}</strong></div>`).join('');
      $('[data-class-state]').textContent=data.open?'Open to class':'Closed to class'; $('[data-class-state]').className='exam-monitor-badge '+(data.open?'is-active':'is-closed');
      $('[data-exam-action=open]').disabled=mutation||data.open; $('[data-exam-action=close]').disabled=mutation||(!data.open&&!students.some(s=>['active','paused'].includes(status(s))||s.access==='unlocked'));
      const keys=['submitted','closed','active','paused','not_started'];
      $('[data-distribution]').innerHTML=keys.filter(k=>count(k)).map(k=>`<span class="is-${k}" style="flex:${count(k)}" title="${statusLabel[k]}: ${count(k)}"></span>`).join('');
      $('[data-distribution]').setAttribute('aria-label',keys.map(k=>`${count(k)} ${statusLabel[k].toLowerCase()}`).join(', '));
      $('[data-legend]').innerHTML=keys.map(k=>`<span><i class="is-${k}"></i>${statusLabel[k]} <strong>${count(k)}</strong></span>`).join('');
      const query=$('[data-search]').value.trim().toLocaleLowerCase(), filter=$('[data-filter]').value;
      const visible=students.filter(s=>(filter==='all'||status(s)===filter)&&`${s.name} ${s.email}`.toLocaleLowerCase().includes(query));
      $('[data-roster]').innerHTML=visible.map(s=>{
        const a=latest(s), attempts=s.attempts||[], best=Math.max(...attempts.filter(a=>a.score!=null).map(a=>a.score)), initials=s.name.split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase();
        const percent=a?.questionCount?Math.round(a.answeredCount*100/a.questionCount):0;
        const progress=(a?.progress||Array(data.questionCount||0).fill(false)).map(answer=>`<i class="${answer?'is-answered':''}"></i>`).join('');
        const access=s.access==='unlocked'?'Individually unlocked':s.access==='locked'?'Individually locked':'Class access';
        const resume=a?.status==='paused'&&!a.resumeAllowed&&s.enrolled;
        return `<tr data-email="${esc(s.email)}"><td><div class="exam-monitor-student"><span class="exam-monitor-avatar" aria-hidden="true">${esc(initials)}</span><div><strong>${esc(s.name)}</strong><small>${esc(s.email)}</small><small>${esc(access)}${!s.enrolled?' · Previous class member':''}</small></div></div></td><td><div class="exam-monitor-question-progress" aria-label="${a?.answeredCount||0} of ${a?.questionCount||data.questionCount||0} answers complete">${progress}</div><small>${a?.answeredCount||0} / ${a?.questionCount||data.questionCount||0} complete · ${percent}%</small></td><td><span class="exam-monitor-badge is-${status(s)}">${a?.resumeAllowed?'Resume approved':statusLabel[status(s)]}</span>${a?.reason?`<small class="exam-monitor-pause-reason">${esc(a.reason)}</small>`:''}${a?.gradingPending?'<small>Needs manual grading</small>':''}</td><td>${attempts.length}</td><td>${Number.isFinite(best)?best:'—'}</td><td>${a?duration(a.durationSeconds):'—'}</td><td><div class="exam-monitor-row-actions">${resume?'<button type="button" class="exam-monitor-button is-warning" data-student-action="resume">Allow resume</button>':''}<button type="button" class="exam-monitor-button" data-student-review ${!attempts.length?'disabled':''}>Review</button><details class="exam-monitor-actions"><summary aria-label="Access controls for ${esc(s.name)}">Access <span aria-hidden="true">⌄</span></summary><div>${[['unlock','Unlock access',!s.enrolled],['lock','Lock access',false],['retest','Grant retest',!s.enrolled||['active','paused'].includes(status(s))],['close_student','End current attempt',!['active','paused'].includes(status(s))]].map(([action,label,disabled])=>`<button type="button" data-student-action="${action}" ${disabled?'disabled':''}>${label}</button>`).join('')}</div></details></div></td></tr>`;
      }).join('');
      $('[data-empty]').hidden=visible.length>0;
      $('[data-updated]').textContent='Updated '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
    }
    function schedule(){clearTimeout(timer);if(isCurrent())timer=setTimeout(()=>load(),7000);}
    async function load() {
      if(loading||mutation||!isCurrent())return;
      loading=true;const version=++requestVersion;
      try {
        const result=await api(endpoint+'/teacher?summary=1');
        if(version!==requestVersion||mutation)return;
        data=result;
        // Keep an open access menu usable while live counts update.
        if(!$('[data-roster] details[open]'))render();
      }catch(e){if(isCurrent())message(e.message,true);}
      finally{loading=false;schedule();}
    }
    async function action(action,email) {
      if(mutation||!isCurrent())return;
      if(action==='close'&&!confirm('Close the class exam and end all active or paused attempts? Saved work will be kept.'))return;
      if(action==='close_student'&&!confirm('End this student’s current attempt? Saved work will be kept.'))return;
      requestVersion++;mutation=true;root.querySelectorAll('[data-exam-action],[data-student-action]').forEach(b=>b.disabled=true);message('Saving exam access…');
      try {data=await api(endpoint+'/teacher?summary=1',{action,...(email?{email}:{})});render();message({open:'The class exam is open.',close:'The class exam is closed. Saved attempts are retained.',resume:'Resume approved. The student can return when ready.',retest:'Retest granted. The next attempt starts with blank answers.',unlock:'Student access unlocked.',lock:'Student access locked.',close_student:'Student attempt ended. Saved work is retained.'}[action]);}
      catch(e){message(e.message,true);}
      finally{mutation=false;if(isCurrent())render();schedule();}
    }
    async function review(email,attemptId) {
      if(pendingGrades){message('Wait for scores to finish saving before switching attempts.');return;}
      const student=data.students.find(s=>s.email===email);if(!student)return;
      const ticket=++selectionTicket;message('Loading attempt…');
      try {
        const result=await api(`${endpoint}/attempts/${encodeURIComponent(attemptId)}?student_email=${encodeURIComponent(email)}`);
        if(ticket!==selectionTicket||!isCurrent())return;
        reviewMount?.();selected={email,attempt:result.attempt};
        const a=selected.attempt, complete=['submitted','closed'].includes(a.status), box=$('[data-review-content]'), responses=Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r]));
        box.innerHTML=`<header class="exam-monitor-review-heading"><div><span class="exam-monitor-eyebrow">STUDENT ATTEMPTS</span><h2>${esc(student.name)}</h2><p>${esc(student.email)}</p></div><label>Attempt<select data-attempt-select>${student.attempts.map((item,index)=>`<option value="${esc(item.id)}" ${item.id===a.id?'selected':''}>Attempt ${index+1} · ${statusLabel[item.status]}</option>`).join('')}</select></label></header><div class="exam-monitor-review-summary"><span class="exam-monitor-badge is-${a.status}">${statusLabel[a.status]}</span><span>${duration(a.durationSeconds)} active</span><span>${duration(a.elapsedSeconds)} elapsed</span><strong data-attempt-total>${a.score??'—'} points${a.gradingPending?' · Needs manual grading':''}</strong></div>
          <details class="exam-monitor-events"><summary>Activity and pause history (${a.events?.length||0})</summary><ol>${(a.events||[]).map(e=>`<li><time>${esc(new Date(e.at*1000).toLocaleString())}</time><span>${esc(e.reason)}</span></li>`).join('')||'<li>No pauses recorded.</li>'}</ol></details>${complete?'':'<p class="exam-monitor-notice">This is saved work from an ongoing attempt. End or submit the attempt before grading.</p>'}<div class="lab-report-document exam-monitor-responses">${window.LabReportContent.sections(a.quiz.questions,{answers:Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r.answer])),readOnly:true,scores:complete?responses:null,previewId:'exam-review'})}</div>`;
        reviewMount=window.LabReportContent.mount(box,{assignmentId:assignment.id,classId:assignment.targetClassId,studentEmail:email});
        box.querySelector('[data-attempt-select]').onchange=event=>review(email,event.target.value);
        box.querySelectorAll('.quiz-manual-score').forEach(input=>input.onchange=()=>saveScore(input,selected));
        $('[data-view=review]').disabled=false;show('review');message('');
        box.querySelector('h2').tabIndex=-1;box.querySelector('h2').focus({preventScroll:true});
      }catch(e){message(e.message,true);}
    }
    function saveScore(input, selection) {
      const value=input.value, questionId=input.dataset.questionId;
      if(value===''){message('Enter a score from zero to the question maximum.',true);return;}
      input.disabled=true;pendingGrades++;
      gradeChain=gradeChain.then(async()=>{
        if(!isCurrent()||selected!==selection)return;
        const a=selection.attempt, saved=await api(endpoint+'/grade',{email:selection.email,attemptId:a.id,questionId,score:Number(value),revision:a.gradingRevision||0});
        a.gradingRevision=saved.revision;
        const response=a.responses.find(r=>r.questionId===questionId);response.manualScore=Number(value);response.pointsEarned=Number(value);
        a.score=a.responses.reduce((sum,r)=>sum+(r.pointsEarned||0),0);
        a.gradingPending=a.quiz.questions.some(q=>['written','written_code','coding_response','image_upload','diagram_response'].includes(q.type)&&!a.responses.some(r=>r.questionId===q.id&&r.manualScore!=null));
        $('[data-attempt-total]').textContent=a.score+' points'+(a.gradingPending?' · Needs manual grading':'');
        const label=input.closest('.lab-report-score')?.querySelector('.quiz-score-save-status');if(label)label.textContent='Saved';
      }).catch(e=>message(e.message+' Reopen the attempt before retrying.',true)).finally(()=>{pendingGrades--;if(input.isConnected)input.disabled=false;});
    }
    root.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button||button.disabled)return;
      if(button.hasAttribute('data-close'))return close();
      if(button.hasAttribute('data-back'))return show('students');
      if(button.dataset.view)return show(button.dataset.view);
      if(button.hasAttribute('data-refresh'))return load();
      if(button.dataset.examAction)return action(button.dataset.examAction);
      const row=button.closest('[data-email]'),email=row?.dataset.email;
      if(button.dataset.studentAction)return action(button.dataset.studentAction,email);
      if(button.hasAttribute('data-student-review'))return review(email,latest(data.students.find(s=>s.email===email)).id);
    });
    $('[data-search]').oninput=render;$('[data-filter]').onchange=render;
    root.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close();}
      if(event.key!=='Tab')return;
      const controls=[...root.querySelectorAll('button,input,select,textarea,summary')].filter(el=>!el.disabled&&el.getClientRects().length);
      if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}
      else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}
    });
    $('[data-close]').focus();await load();
    return current;
  }
  window.LabExamDashboard={open};
})();
