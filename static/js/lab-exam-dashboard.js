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
    root.setAttribute('role','main'); root.setAttribute('aria-labelledby','examMonitorTitle');
    root.innerHTML = `<header class="exam-monitor-header"><span class="exam-monitor-eyebrow">TEACHER WORKSPACE / EXAM MONITOR</span><button type="button" class="exam-monitor-button" data-close aria-label="Close exam dashboard">← Back to assignments</button></header>
      <div class="exam-monitor-scroll"><section class="exam-monitor-heading"><div><h1 id="examMonitorTitle"></h1><p>Live progress and access for your class</p></div><div class="exam-monitor-session"><span data-class-state class="exam-monitor-badge">Loading</span><div class="exam-monitor-session-actions"><button type="button" class="exam-monitor-button is-primary" data-exam-action="open">Open class exam</button><button type="button" class="exam-monitor-button is-danger" data-exam-action="close">Close class exam</button><button type="button" class="exam-monitor-button" data-exam-action="release_scores">Release graded scores</button></div></div></section>
      <p class="exam-monitor-message" data-status role="status" aria-live="polite"></p>
      <div class="exam-monitor-metrics" data-metrics></div>
      <div class="exam-monitor-distribution" data-distribution role="img" aria-label="Student attempt statuses"></div>
      <nav class="exam-monitor-tabs" aria-label="Exam dashboard views"><button type="button" class="is-selected" data-view="students">Students</button><button type="button" data-view="review" disabled>Attempt review</button></nav>
      <section data-students><div class="exam-monitor-toolbar"><label class="exam-monitor-search"><span class="sr-only">Search students</span><input type="search" placeholder="Search students" data-search autocomplete="off"></label><label><span class="sr-only">Filter student status</span><select data-filter><option value="all">All students</option><option value="active">In progress</option><option value="paused">Paused</option><option value="submitted">Submitted</option><option value="closed">Closed</option><option value="not_started">Not started</option></select></label><label><span class="sr-only">Sort students</span><select data-sort><option value="attention">Needs attention first</option><option value="name">Name A–Z</option></select></label><span class="exam-monitor-updated" data-updated></span><button type="button" class="exam-monitor-button" data-refresh>Refresh</button></div>
      <div class="exam-monitor-student-grid" data-roster role="list" aria-label="Students"></div><p class="exam-monitor-empty" data-empty hidden>No students match this view.</p><p class="exam-monitor-footnote">Open access for a first attempt; grant a retest for another. Closing an exam ends pending attempts and preserves saved work.</p></section>
      <section class="exam-monitor-review" data-review-panel hidden><button type="button" class="exam-monitor-button" data-back>← Back to students</button><div data-review-content></div></section></div>`;
    root.querySelector('h1').textContent = assignment.name || 'Lab report exam';
    const shell=document.querySelector('.app-shell');
    (shell || document.body).append(root);
    const shellWasInert=!!shell?.inert;
    if(shell)shell.inert=false;
    const navigation=[...document.querySelectorAll('#topbarPrimary .site-primary-nav button')].map(button=>({button,value:button.getAttribute('aria-current')}));
    navigation.forEach(({button})=>button.setAttribute('aria-current',button.id==='eagleLabViewBtn'?'page':'false'));
    const auth = () => JSON.stringify(window.LabReportContent.headers());
    const original = auth(), abort = new AbortController();
    // Keep the real site header live; suspend only the page and dialogs underneath.
    const backgrounds = [...new Set([...shell?.children||[],...document.querySelectorAll('.modal,.lab-report-overlay')])].filter(el=>el!==root&&el.id!=='topbarPrimary'&&el.id!=='connectionWarning').map(el=>({el,inert:el.inert}));
    backgrounds.forEach(({el})=>{el.inert=true;el.classList.add('exam-monitor-background');});
    document.body.classList.add('exam-monitor-mode');
    let closed=false, timer, loading=false, mutation=false, data=null, selected=null, reviewMount=null, selectionTicket=0, gradeChain=Promise.resolve(), pendingGrades=0, requestVersion=0;
    const isCurrent = () => !closed && root.isConnected && auth()===original;
    const $ = selector => root.querySelector(selector);
    const message = (text,error=false) => { if(!isCurrent())return; $('[data-status]').textContent=text; $('[data-status]').classList.toggle('is-error',error); };
    function close(force=false,restore=true) {
      if(!force&&pendingGrades){message('Wait for scores to finish saving before closing.');return false;}
      if(closed)return;
      closed=true;clearTimeout(timer);abort.abort();reviewMount?.();root.remove();
      backgrounds.forEach(({el,inert})=>{if(el.isConnected){el.inert=inert;el.classList.remove('exam-monitor-background');}});
      if(shell)shell.inert=shellWasInert&&backgrounds.some(({el})=>el.isConnected&&el.matches('.lab-report-overlay'));
      navigation.forEach(({button,value})=>{if(value==null)button.removeAttribute('aria-current');else button.setAttribute('aria-current',value);});
      document.body.classList.remove('exam-monitor-mode');
      document.removeEventListener('click',navigate,true);window.removeEventListener('popstate',historyChanged);
      window.removeEventListener('eagle-context-updated',accountChanged);
      if(current?.root===root)current=null;
      if(restore&&previous?.isConnected)previous.focus({preventScroll:true});
    }
    async function navigate(event){
      const button=event.target.closest?.('#topbarPrimary .site-primary-nav button,#teacherDashboardBtn,#adminUsersBtn,#adminWikiBtn,#adminSettingsBtn,#studentDashboardBtn');
      if(!button)return;
      event.preventDefault();event.stopImmediatePropagation();
      if(pendingGrades){message('Wait for scores to finish saving before leaving.');return;}
      const report=window.EagleLab?.getState?.().report;
      if(report&&await report.close()===false)return;
      if(close(false,false)===false)return;
      // Site navigation leaves the teacher modal instead of revealing it again.
      backgrounds.forEach(({el})=>{if(el.matches('.modal,.lab-report-overlay'))el.style.display='none';});
      button.click();
    }
    function historyChanged(){close(false,false);}
    document.addEventListener('click',navigate,true);window.addEventListener('popstate',historyChanged);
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
      const focused=document.activeElement,focusedStudent=focused?.closest?.('[data-email]')?.dataset.email;
      const focusControl=focused?.matches?.('[data-student-review]')?'[data-student-review]':focused?.dataset?.studentAction?`[data-student-action="${focused.dataset.studentAction}"]`:focused?.matches?.('summary')?'summary':null;
      const students=data.students, count=key=>students.filter(s=>status(s)===key).length;
      const metrics=[['Students',students.length,'all'],['In progress',count('active'),'active'],['Paused',count('paused'),'paused'],['Submitted',count('submitted'),'submitted'],['Not started',count('not_started'),'not_started']];
      $('[data-metrics]').innerHTML=metrics.map(([label,value,key])=>`<button type="button" data-status-filter="${key}" class="exam-monitor-metric is-${key}" aria-pressed="${$('[data-filter]').value===key}"><span>${label}</span><strong>${value}</strong></button>`).join('');
      $('[data-class-state]').textContent=data.open?'Open to class':'Closed to class'; $('[data-class-state]').className='exam-monitor-badge '+(data.open?'is-active':'is-closed');
      $('[data-exam-action=open]').disabled=mutation||data.open; $('[data-exam-action=close]').disabled=mutation||(!data.open&&!students.some(s=>['active','paused'].includes(status(s))||s.access==='unlocked'));
      const keys=['submitted','closed','active','paused','not_started'];
      $('[data-distribution]').innerHTML=keys.filter(k=>count(k)).map(k=>`<span class="is-${k}" style="flex:${count(k)}" title="${statusLabel[k]}: ${count(k)}"></span>`).join('');
      $('[data-distribution]').setAttribute('aria-label',keys.map(k=>`${count(k)} ${statusLabel[k].toLowerCase()}`).join(', '));
      const query=$('[data-search]').value.trim().toLocaleLowerCase(), filter=$('[data-filter]').value;
      const visible=students.filter(s=>(filter==='all'||status(s)===filter)&&`${s.name} ${s.email}`.toLocaleLowerCase().includes(query));
      const priority=s=>status(s)==='paused'&&!latest(s)?.resumeAllowed?0:status(s)==='active'?1:2;
      visible.sort((a,b)=>($('[data-sort]').value==='attention'?priority(a)-priority(b):0)||a.name.localeCompare(b.name));
      $('[data-roster]').innerHTML=visible.map(s=>{
        const a=latest(s), attempts=s.attempts||[], best=Math.max(...attempts.filter(a=>a.score!=null).map(a=>a.score)), initials=s.name.split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase();
        const percent=a?.questionCount?Math.round(a.answeredCount*100/a.questionCount):0;
        const access=s.access==='unlocked'?'Individually unlocked':s.access==='locked'?'Individually locked':'Class access';
        const resume=a?.status==='paused'&&!a.resumeAllowed&&s.enrolled;
        return `<article role="listitem" class="exam-monitor-student-card is-${status(s)}" data-email="${esc(s.email)}"><header><span class="exam-monitor-avatar" aria-hidden="true">${esc(initials)}</span><strong title="${esc(s.name)} · ${esc(s.email)}">${esc(s.name)}</strong><details class="exam-monitor-actions"><summary aria-label="Access controls for ${esc(s.name)}">⋯</summary><div><small>${esc(s.email)}<br>${esc(access)}${!s.enrolled?' · Previous class member':''}</small>${[['unlock','Unlock access',!s.enrolled],['lock','Lock access',false],['retest','Grant retest',!s.enrolled||['active','paused'].includes(status(s))],['unsubmit','Unsubmit · return for changes',!s.enrolled||!['submitted','closed'].includes(status(s))],['close_student','End current attempt',!['active','paused'].includes(status(s))]].map(([action,label,disabled])=>`<button type="button" data-student-action="${action}" ${disabled?'disabled':''}>${label}</button>`).join('')}</div></details></header><div class="exam-monitor-card-status"><span class="exam-monitor-badge is-${status(s)}">${a?.resumeAllowed?'Resume approved':statusLabel[status(s)]}</span>${['locked','unlocked'].includes(s.access)?`<span class="exam-monitor-access" title="${esc(access)}">${s.access==='locked'?'Locked':'Unlocked'}</span>`:''}<span>${a?duration(a.durationSeconds):'—'}</span></div><div class="exam-monitor-question-progress" role="progressbar" aria-label="Answers complete" aria-valuenow="${a?.answeredCount||0}" aria-valuemin="0" aria-valuemax="${a?.questionCount||data.questionCount||0}"><span style="width:${percent}%"></span></div><div class="exam-monitor-card-stats"><span>${a?.answeredCount||0}/${a?.questionCount||data.questionCount||0} answered</span><span title="${attempts.length} attempts; highest score">${attempts.length} attempts · Best ${Number.isFinite(best)?best:'—'}</span></div><footer>${resume?'<button type="button" class="exam-monitor-button is-warning" data-student-action="resume">Allow resume</button>':`<small class="exam-monitor-pause-reason" title="${esc(a?.reason||'')}">${esc(a?.resumeAllowed?'Waiting for student':a?.reason || (s.reopenFrom?'Returned for changes':a?.scoresReleasedAt?'Scores released':a?.gradingPending?'Needs grading':!s.enrolled?'Previous member':''))}</small>`}<button type="button" class="exam-monitor-button" data-student-review ${!attempts.length?'disabled':''}>Review</button></footer>${resume&&a.reason?`<small class="exam-monitor-pause-reason" title="${esc(a.reason)}">${esc(a.reason)}</small>`:''}</article>`;
      }).join('');
      if(focusedStudent&&focusControl)[...$('[data-roster]').children].find(el=>el.dataset.email===focusedStudent)?.querySelector(focusControl)?.focus({preventScroll:true});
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
    async function action(action,email,attemptId) {
      if(pendingGrades){message('Wait for scores to finish saving.');return;}
      if(mutation||!isCurrent())return;
      if(action==='close'&&!confirm('Close the class exam and end all active or paused attempts? Saved work will be kept.'))return;
      if(action==='close_student'&&!confirm('End this student’s current attempt? Saved work will be kept.'))return;
      requestVersion++;mutation=true;root.querySelectorAll('[data-exam-action],[data-student-action]').forEach(b=>b.disabled=true);message('Saving exam access…');
      try {data=await api(endpoint+'/teacher?summary=1',{action,...(email?{email}:{}),...(attemptId?{attemptId}:{})});render();if(selected&&(!attemptId||attemptId===selected.attempt.id)){selected.attempt.scoresReleasedAt=data.students.find(s=>s.email===selected.email)?.attempts.find(a=>a.id===selected.attempt.id)?.scoresReleasedAt;syncReleaseButton();}message({open:'The class exam is open.',close:'The class exam is closed. Saved attempts are retained.',resume:'Resume approved. The student can return when ready.',retest:'Retest granted. The next attempt starts with blank answers.',unlock:'Student access unlocked.',lock:'Student access locked.',close_student:'Student attempt ended. Saved work is retained.',unsubmit:'Returned for changes. The student can reopen with their previous answers; the original attempt is preserved.',release_scores:'Fully graded scores are released. Students can review their answers and per-question scores.',hide_scores:'Scores and student result access are hidden.'}[action]);}
      catch(e){message(e.message,true);}
      finally{mutation=false;if(isCurrent()){render();syncReleaseButton();}schedule();}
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
        box.innerHTML=`<header class="exam-monitor-review-heading"><div><span class="exam-monitor-eyebrow">STUDENT ATTEMPTS</span><h2>${esc(student.name)}</h2><p>${esc(student.email)}</p></div><label>Attempt<select data-attempt-select>${student.attempts.map((item,index)=>`<option value="${esc(item.id)}" ${item.id===a.id?'selected':''}>Attempt ${index+1} · ${statusLabel[item.status]}</option>`).join('')}</select></label></header><div class="exam-monitor-review-summary"><span class="exam-monitor-badge is-${a.status}">${statusLabel[a.status]}</span><span>${duration(a.durationSeconds)} active</span><span>${duration(a.elapsedSeconds)} elapsed</span><strong data-attempt-total>${a.score??'—'} points${a.gradingPending?' · Needs manual grading':''}</strong>${complete?'<button type="button" class="exam-monitor-button" data-release-attempt></button>':''}</div>
          <details class="exam-monitor-events"><summary>Activity and pause history (${a.events?.length||0})</summary><ol>${(a.events||[]).map(e=>`<li><time>${esc(new Date(e.at*1000).toLocaleString())}</time><span>${esc(e.reason)}</span></li>`).join('')||'<li>No pauses recorded.</li>'}</ol></details>${complete?'':'<p class="exam-monitor-notice">This is saved work from an ongoing attempt. End or submit the attempt before grading.</p>'}<div class="lab-report-document exam-monitor-responses">${window.LabReportContent.sections(a.quiz.questions,{answers:Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r.answer])),readOnly:true,scores:complete?responses:null,previewId:'exam-review'})}</div>`;
        reviewMount=window.LabReportContent.mount(box,{assignmentId:assignment.id,classId:assignment.targetClassId,studentEmail:email});
        box.querySelector('[data-attempt-select]').onchange=event=>review(email,event.target.value);
        box.querySelectorAll('.quiz-manual-score').forEach(input=>input.onchange=()=>saveScore(input,selected));
        $('[data-view=review]').disabled=false;show('review');syncReleaseButton();message('');
        box.querySelector('h2').tabIndex=-1;box.querySelector('h2').focus({preventScroll:true});
      }catch(e){message(e.message,true);}
    }
    function syncReleaseButton(){
      const button=$('[data-release-attempt]'),a=selected?.attempt;if(!button||!a)return;
      button.textContent=a.scoresReleasedAt?'Hide released scores':'Release this attempt’s scores';
      button.disabled=!!a.gradingPending||pendingGrades>0||mutation;
    }
    function saveScore(input, selection) {
      const value=input.value, questionId=input.dataset.questionId;
      if(value===''){message('Enter a score from zero to the question maximum.',true);return;}
      input.disabled=true;pendingGrades++;syncReleaseButton();
      gradeChain=gradeChain.then(async()=>{
        if(!isCurrent()||selected!==selection)return;
        const a=selection.attempt, saved=await api(endpoint+'/grade',{email:selection.email,attemptId:a.id,questionId,score:Number(value),revision:a.gradingRevision||0});
        a.gradingRevision=saved.revision;delete a.scoresReleasedAt;
        const response=a.responses.find(r=>r.questionId===questionId);response.manualScore=Number(value);response.pointsEarned=Number(value);
        a.score=a.responses.reduce((sum,r)=>sum+(r.pointsEarned||0),0);
        a.gradingPending=a.quiz.questions.some(q=>['written','written_code','coding_response','image_upload','diagram_response'].includes(q.type)&&!a.responses.some(r=>r.questionId===q.id&&r.manualScore!=null));
        $('[data-attempt-total]').textContent=a.score+' points'+(a.gradingPending?' · Needs manual grading':'');
        const label=input.closest('.lab-report-score')?.querySelector('.quiz-score-save-status');if(label)label.textContent='Saved';
      }).catch(e=>message(e.message+' Reopen the attempt before retrying.',true)).finally(()=>{pendingGrades--;if(input.isConnected)input.disabled=false;syncReleaseButton();});
    }
    root.addEventListener('click',event=>{
      const button=event.target.closest('button');if(!button||button.disabled)return;
      if(button.hasAttribute('data-close'))return close();
      if(button.hasAttribute('data-back'))return show('students');
      if(button.dataset.view)return show(button.dataset.view);
      if(button.hasAttribute('data-refresh'))return load();
      if(button.hasAttribute('data-release-attempt'))return action(selected.attempt.scoresReleasedAt?'hide_scores':'release_scores',selected.email,selected.attempt.id);
      if(button.dataset.statusFilter){$('[data-filter]').value=button.dataset.statusFilter;return render();}
      if(button.dataset.examAction)return action(button.dataset.examAction);
      const row=button.closest('[data-email]'),email=row?.dataset.email;
      if(button.dataset.studentAction)return action(button.dataset.studentAction,email);
      if(button.hasAttribute('data-student-review'))return review(email,latest(data.students.find(s=>s.email===email)).id);
    });
    $('[data-search]').oninput=render;$('[data-filter]').onchange=render;$('[data-sort]').onchange=render;
    root.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close();}
    });
    $('[data-close]').focus();await load();
    return current;
  }
  window.LabExamDashboard={open,closeForClassChange:()=>current?.close()};
})();
