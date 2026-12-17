/* Teacher exam monitor: bounded roster polling and independent attempt review. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const duration = seconds => { const n=Math.max(0,Math.round(seconds||0)); return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`; };
  const scored = attempt => !!attempt?.fullyScored;
  const attemptPercent = attempt => attempt?.percent??(attempt?.score!=null&&attempt.totalPoints>0?attempt.score/attempt.totalPoints*100:null);
  const latest = student => student.attempts?.at(-1);
  const status = student => latest(student)?.status || 'not_started';
  const statusLabel = {active:'In progress',paused:'Paused',submitted:'Submitted',closed:'Closed',not_started:'Not started',removed:'Removed from exam'};
  const completed = attempt => ['submitted','closed'].includes(attempt?.status);
  const manualTypes=new Set(['written','written_code','coding_response','image_upload','diagram_response']);
  let current = null;

  async function open(assignment) {
    if(current?.close()===false)return current;
    const previous = document.activeElement;
    const root = document.createElement('section');
    root.className = 'lab-exam-dashboard';
    root.setAttribute('role','main'); root.setAttribute('aria-labelledby','examMonitorTitle');
    root.innerHTML = `<header class="exam-monitor-header"><span class="exam-monitor-eyebrow">TEACHER WORKSPACE / EXAM MONITOR</span><button type="button" class="exam-monitor-button" data-close aria-label="Close exam dashboard">← Back to assignments</button><div class="exam-monitor-display-tools"><button type="button" class="exam-monitor-button" data-present aria-pressed="false">Present anonymously</button><button type="button" class="exam-monitor-button" data-export="csv">CSV</button><button type="button" class="exam-monitor-button" data-export="pdf">Class PDF</button><button type="button" class="exam-monitor-button" data-export-zip>Student PDFs ZIP</button></div></header>
      <div class="exam-monitor-scroll"><section class="exam-monitor-heading"><div class="exam-monitor-title"><span class="exam-monitor-eyebrow">CLASS EXAM</span><h1 id="examMonitorTitle"></h1><p>Monitor participation, manage access, and review results.</p><span data-class-state class="exam-monitor-badge">Loading</span></div><div class="exam-monitor-session"><div class="exam-session-primary"><button type="button" class="exam-monitor-button is-primary" data-exam-action="open">Open class exam</button><button type="button" class="exam-monitor-button" data-exam-action="pause_all" title="Pause all attempts, freeze timers, and prevent new starts">Pause all</button><button type="button" class="exam-monitor-button is-primary" data-exam-action="resume_all" title="End the class pause and approve paused students to return">Resume all</button><button type="button" class="exam-monitor-button is-danger" data-exam-action="close">End class exam</button></div><p class="exam-session-help" data-session-help>Pausing protects timers. Ending the exam closes pending attempts and keeps saved work.</p><div class="exam-monitor-session-actions"><details class="exam-control-group"><summary>Publish results</summary><p>Scores, test solutions, and performance reports have separate releases.</p><button type="button" class="exam-monitor-button" data-exam-action="release_scores">Release graded scores</button><button type="button" class="exam-monitor-button" data-exam-action="release_test">Release test for review</button><button type="button" class="exam-monitor-button" data-exam-action="hide_test">Hide test review</button></details><details class="exam-control-group"><summary>Attempts &amp; preview</summary><button type="button" class="exam-monitor-button" data-preview-exam>Preview / test exam</button><div class="exam-monitor-attempt-limit"><label>Total attempts per student<input type="number" data-class-attempts min="1" max="100" step="1" value="1"></label><button type="button" class="exam-monitor-button" data-exam-action="set_attempts">Apply to whole class</button><small>Includes attempts already used. Individual retests grant one extra attempt.</small></div></details></div></div></section>
      <p class="exam-monitor-message" data-status role="status" aria-live="polite"></p>
      <div class="exam-monitor-metrics" data-metrics></div>
      <div class="exam-monitor-distribution" data-distribution role="img" aria-label="Student attempt statuses"></div>
      <nav class="exam-monitor-tabs" aria-label="Exam dashboard views"><button type="button" class="is-selected" data-view="students">Students</button><button type="button" data-view="review" disabled>Attempt review</button><button type="button" data-view="insights">Score insights</button><button type="button" data-view="analytics">Exam analytics</button></nav>
      <div class="exam-monitor-toolbar" data-group-toolbar><label class="exam-monitor-search"><span class="sr-only">Search students</span><input type="search" placeholder="Search students" data-search autocomplete="off"></label><label><span class="sr-only">Latest student status</span><select data-filter><option value="all">Assigned students</option><option value="removed">Removed from exam</option><option value="active">In progress</option><option value="paused">Paused</option><option value="submitted">Submitted</option><option value="closed">Closed</option><option value="not_started">Not started</option></select></label><label><span class="sr-only">Sort students</span><select data-sort><option value="attention">Needs attention first</option><option value="name">Last name A–Z</option><option value="high">Highest score</option><option value="low">Lowest score</option></select></label><span class="exam-monitor-updated" data-updated></span><button type="button" class="exam-monitor-button" data-refresh>Refresh</button></div>
      <section data-students><div class="exam-monitor-student-grid" data-roster role="list" aria-label="Students"></div><p class="exam-monitor-empty" data-empty hidden>No students match this view.</p><p class="exam-monitor-footnote">Set class attempts above, or grant an individual retest for an extra attempt. Closing an exam ends pending attempts and preserves saved work.</p></section>
      <section class="exam-monitor-insights" data-insights hidden><div class="exam-insight-summary" data-insight-summary></div><div data-score-plot></div><p class="exam-monitor-footnote" data-cohort-note></p><label class="exam-export-history"><input type="checkbox" data-export-history> Include all attempt history for this student group in exports</label></section>
      <section class="exam-deep-analytics" data-deep-analytics hidden>
        <div class="exam-analysis-header"><div class="exam-analysis-intro"><h2>Exam analytics</h2><p>Understand what this exam measures and where your class may need support.</p></div><div class="exam-analysis-actions"><label class="exam-analysis-thinking"><input type="checkbox" data-analysis-thinking> Enable AI thinking</label><small>Applies to coverage and class reports. Support varies by model; some models always reason.</small><span class="exam-analysis-thinking-result" data-thinking-result role="status" aria-live="polite"></span><div><button type="button" class="exam-monitor-button" data-prepare-coverage>Prepare coverage report</button> <button type="button" class="exam-monitor-button is-primary" data-prepare-report>Generate class report</button></div></div></div>
        <p class="exam-monitor-notice" data-analysis-status role="status"></p><div data-analysis-content aria-busy="true"></div>
      </section>
      <section class="exam-monitor-review" data-review-panel hidden><div class="exam-grading-toolbar"><button type="button" class="exam-monitor-button" data-back>← Back to students</button><div class="exam-grading-navigation"><button type="button" class="exam-monitor-button" data-grade-prev aria-label="Previous student's exam">← Previous</button><span data-grade-position></span><button type="button" class="exam-monitor-button" data-grade-next aria-label="Next student's exam">Next →</button></div><label><input type="checkbox" data-manual-only checked> Only manually graded items</label></div><div data-review-content></div></section></div>`;
    root.querySelector('h1').textContent = assignment.name || 'Lab report exam';
    root.querySelector('.exam-monitor-heading>div>p').textContent = (assignment.targetClassName || window.EagleIDE?.getContext?.().teacherClasses?.find(c=>c.id===assignment.targetClassId)?.name || 'Your class')+' · Independent exam dashboard';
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
    let closed=false, timer, loading=false, mutation=false, data=null, selected=null, reviewMount=null, selectionTicket=0, gradeChain=Promise.resolve(), pendingGrades=0, requestVersion=0, presentationSeed='', manualOnly=true, chartSignature='', presentationNameSearch='', analyticsKey='', analyticsTimer, filteredAnalytics=null, detailSignature='';
    let releaseDialog=null,attemptLimitDirty=false,view='students',extras=null;
    const attemptSelection = new Map();
    const openProfiles = new Set();
    let coverageOrder = 'alpha', studentOrder = 'alpha', questionTopic = '', questionOrder = 'exam', exportingStudent = false, generatingAnalysis = false;
    const isCurrent = () => !closed && root.isConnected && auth()===original;
    const $ = selector => root.querySelector(selector);
    const message = (text,error=false) => { if(!isCurrent())return; $('[data-status]').textContent=text; $('[data-status]').classList.toggle('is-error',error); };
    function close(force=false,restore=true) {
      if(!force&&(pendingGrades||selected?.unsaved.size)){message('Wait for scores to finish saving before closing.');return false;}
      if(closed)return;
      releaseDialog?.close('cancel');closed=true;clearTimeout(timer);clearTimeout(analyticsTimer);extras?.dispose();document.removeEventListener('visibilitychange',visibilityChanged);abort.abort();reviewMount?.();root.remove();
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
    async function api(path, body, timeout=15000) {
      const response=await fetch(path,{method:body?'POST':'GET',cache:'no-store',headers:{...JSON.parse(original),'Content-Type':'application/json'},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(timeout)]),...(body?{body:JSON.stringify(body)}:{})});
      const result=await response.json().catch(()=>({}));
      if(!isCurrent())throw Error('Account changed');
      if(!response.ok||!result.ok){const error=Error(result.error||`Exam request failed (${response.status})`);error.thinkingNote=result.thinkingNote||'';throw error;}
      return result;
    }
    const endpoint=`/api/lab-exams/${encodeURIComponent(assignment.id)}`;
    const summaryEndpoint=()=>endpoint+'/teacher?summary=1';
    const nameSort=(a,b)=>(a.last_name||'').localeCompare(b.last_name||'')||(a.first_name||a.name).localeCompare(b.first_name||b.name)||a.email.localeCompare(b.email);
    const orderedStudents=()=>presentationSeed?[...data.students].sort((a,b)=>window.LabExamChart.rank(presentationSeed,a.email)-window.LabExamChart.rank(presentationSeed,b.email)||(a.email<b.email?-1:a.email>b.email?1:0)):data.students;
    const labelFor=student=>presentationSeed?'Student '+String(orderedStudents().findIndex(s=>s.email===student.email)+1).padStart(2,'0'):student.name;
    const keyFor=student=>'participant-'+(orderedStudents().findIndex(s=>s.email===student.email)+1);

    function show(nextView) {
      view=nextView;if(view==='insights'||view==='analytics'){analyticsKey='';refreshAnalytics();renderInsights();}
      $('[data-group-toolbar]').hidden=view==='review';$('[data-students]').hidden=view!=='students'; $('[data-review-panel]').hidden=view!=='review';$('[data-insights]').hidden=view!=='insights';$('[data-deep-analytics]').hidden=view!=='analytics';
      root.querySelectorAll('[data-view]').forEach(button=>{button.classList.toggle('is-selected',button.dataset.view===view);button.setAttribute('aria-current',button.dataset.view===view?'page':'false');});
    }
    function chosenAttempt(student){
      const attempts=student.attempts||[],reference=attemptSelection.get(student.email);
      if(reference&&attempts.some(a=>a.id===reference))return attempts.find(a=>a.id===reference);
      const candidates=attempts.filter(a=>completed(a)&&!a.gradingExcluded&&!a.gradingPending&&a.score!=null&&a.totalPoints>0&&a.score>=0&&a.score<=a.totalPoints);
      if(['latest','average'].includes(data.attemptPolicy))return candidates.at(-1)||latest(student);
      return candidates.reduce((best,a)=>!best||attemptPercent(a)>=attemptPercent(best)?a:best,null)||latest(student);
    }
    function filteredStudents(){
      const query=$('[data-search]').value.trim().toLocaleLowerCase(),filter=$('[data-filter]').value;
      return data.students.filter(s=>(filter==='removed'?s.removed:!s.removed&&(filter==='all'||status(s)===filter))&&(!presentationSeed||`${s.name} ${s.email}`.toLocaleLowerCase().includes(presentationNameSearch))&&(presentationSeed?labelFor(s):`${s.name} ${s.email}`).toLocaleLowerCase().includes(query));
    }
    function reportOptions(){
      const filter=$('[data-filter]').value,search=$('[data-search]').value.trim();
      return {studentEmails:filteredStudents().map(s=>s.email),attemptSelection:Object.fromEntries(attemptSelection),presentation_seed:presentationSeed,includeHistory:$('[data-export-history]').checked,
        scopeLabel:(presentationSeed?'Presentation group':'Student group')+' / '+(filter==='all'?'All statuses':statusLabel[filter])+(search?' / '+search:'')};
    }
    function refreshAnalytics(){
      if(document.hidden||!data)return;
      const options=reportOptions(),key=JSON.stringify([view,options,data.analysisRevision,data.attemptPolicy,data.curveRevision,data.students.map(s=>[s.email,s.attempts.map(a=>[a.id,a.status,a.score,a.gradingRevision,a.gradingPending,a.totalPoints,a.gradingExcluded,a.reportReleasedAt])])]);
      if(key===analyticsKey&&(filteredAnalytics||!['insights','analytics'].includes(view))){renderInsights();return;}
      analyticsKey=key;filteredAnalytics=null;clearTimeout(analyticsTimer);
      if(view!=='analytics'&&options.studentEmails.length===data.students.length&&!options.includeHistory&&!presentationSeed&&!Object.keys(options.attemptSelection).length&&data.analytics){filteredAnalytics=data.analytics;renderInsights();return;}
      renderInsights();
      analyticsTimer=setTimeout(async()=>{
        try{const result=await api(endpoint+'/analytics',{...options,summaryOnly:view!=='analytics'});if(!isCurrent()||key!==analyticsKey)return;filteredAnalytics=result.analytics;renderInsights();}
        catch(e){if(isCurrent()&&key===analyticsKey){$('[data-cohort-note]').textContent=e.message;$('[data-score-plot]').textContent='Statistics unavailable. Refresh to retry.';if(view==='analytics'){
          $('[data-analysis-status]').textContent=e.message;
          $('[data-analysis-content]').setAttribute('aria-busy','false');
        }
        analyticsKey='';}}
      },150);
    }
    function render() {
      if(!data||!isCurrent())return;
      const focused=document.activeElement,focusedStudent=focused?.closest?.('[data-email]')?.dataset.email;
      const focusControl=focused?.matches?.('[data-card-attempt]')?'[data-card-attempt]':focused?.matches?.('[data-student-review]')?'[data-student-review]':focused?.dataset?.studentAction?`[data-student-action="${focused.dataset.studentAction}"]`:focused?.matches?.('summary')?'summary':null;
      const students=data.students.filter(s=>!s.removed), count=key=>students.filter(s=>status(s)===key).length;
      const metrics=[['Students',students.length,'all'],['In progress',count('active'),'active'],['Paused',count('paused'),'paused'],['Submitted',count('submitted'),'submitted'],['Not started',count('not_started'),'not_started']];
      $('[data-metrics]').innerHTML=metrics.map(([label,value,key])=>`<button type="button" data-status-filter="${key}" class="exam-monitor-metric is-${key}" aria-pressed="${$('[data-filter]').value===key}"><span>${label}</span><strong>${value}</strong></button>`).join('')+`<button type="button" class="exam-monitor-metric" data-open-insights><span>Filtered average</span><strong data-filtered-average>${window.LabExamChart.percent(filteredAnalytics?.statistics.mean)}</strong></button>`;
      const attemptInput=$('[data-class-attempts]');if(!attemptLimitDirty&&document.activeElement!==attemptInput)attemptInput.value=String(data.attemptLimit||1);attemptInput.disabled=mutation;
      $('[data-exam-action=set_attempts]').disabled=mutation;
      $('[data-class-state]').textContent=data.paused?'Class paused · timers protected':data.open?'Open to class':'Closed to class'; $('[data-class-state]').className='exam-monitor-badge '+(data.paused?'is-paused':data.open?'is-active':'is-closed');
      $('[data-exam-action=pause_all]').disabled=mutation||data.paused||!data.open&&!students.some(s=>['active','paused'].includes(status(s))); $('[data-exam-action=resume_all]').disabled=mutation||!data.paused&&!students.some(s=>status(s)==='paused');
      $('[data-exam-action=open]').disabled=mutation||data.open||data.paused; $('[data-exam-action=close]').disabled=mutation||(!data.open&&!students.some(s=>['active','paused'].includes(status(s))||s.access==='unlocked'));
      root.querySelectorAll('[data-exam-action="release_scores"],[data-exam-action="release_test"],[data-exam-action="hide_test"]').forEach(button=>button.disabled=mutation||pendingGrades>0||(button.dataset.examAction==='release_test'&&data.open));
      root.querySelectorAll('[data-exam-action=release_test],[data-exam-action=hide_test]').forEach(button=>button.hidden=assignment.assignmentType!=='exam');
      const keys=['submitted','closed','active','paused','not_started'];
      $('[data-distribution]').innerHTML=keys.filter(k=>count(k)).map(k=>`<span class="is-${k}" style="flex:${count(k)}" title="${statusLabel[k]}: ${count(k)}"></span>`).join('');
      $('[data-distribution]').setAttribute('aria-label',keys.map(k=>`${count(k)} ${statusLabel[k].toLowerCase()}`).join(', '));
      const visible=filteredStudents();
      const priority=s=>s.makeupRequest?.status==='pending'?-1:status(s)==='paused'&&!latest(s)?.resumeAllowed?0:status(s)==='active'?1:2;
      const scoreOrder=(a,b)=>{const av=chosenAttempt(a),bv=chosenAttempt(b),aa=scored(av)?attemptPercent(av):null,bb=scored(bv)?attemptPercent(bv):null;return (aa==null)-(bb==null)||($('[data-sort]').value==='low'?1:-1)*(aa-bb);};
      visible.sort((a,b)=>presentationSeed?orderedStudents().indexOf(a)-orderedStudents().indexOf(b):($('[data-sort]').value==='attention'?priority(a)-priority(b):['high','low'].includes($('[data-sort]').value)?scoreOrder(a,b):0)||nameSort(a,b));
      $('[data-roster]').innerHTML=visible.map(s=>{
        const a=latest(s),chosen=chosenAttempt(s),attempts=s.attempts||[],name=labelFor(s);
        const policyLabel = {latest:'Latest graded attempt',average:'Latest graded attempt (average policy)'}[data.attemptPolicy] || 'Highest graded attempt';
        const attemptOptions='<option value="highest">'+policyLabel+'</option>'+attempts.map((item,i)=>`<option value="${esc(item.id)}" ${attemptSelection.get(s.email)===item.id?'selected':''}>Attempt ${i+1} / ${item.gradingPending?'Needs grading':item.score!=null?window.LabExamChart.percent(attemptPercent(item)):statusLabel[item.status]}</option>`).join('');
        const initials=presentationSeed?'•':s.name.split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase();
        const count=attempts.reduce((n,a)=>n+(a.pauseCount||0),0),percent=a?.questionCount?Math.round(a.answeredCount*100/a.questionCount):0;
        const access=s.removed?'Removed from this exam':s.access==='unlocked'?'Individually unlocked':s.access==='locked'?'Individually locked':'Class access';
        const resume=a?.status==='paused'&&!a.resumeAllowed&&s.enrolled&&!data.paused;
        const menu=presentationSeed?'':`<details class="exam-monitor-actions"><summary aria-label="Access controls for ${esc(name)}">⋯</summary><div><small>${esc(s.email)}<br>${esc(access)}${!s.enrolled&&!s.removed?' · Previous class member':''}</small>${(s.removed?[['restore_student','Restore to exam',false]]:[['remove_student','Remove from this exam',!s.enrolled],['unlock','Unlock access',!s.enrolled],['lock','Lock access',false],['retest','Grant retest',!s.enrolled||['active','paused'].includes(status(s))],['unsubmit','Unsubmit · return for changes',!s.enrolled||!['submitted','closed'].includes(status(s))],['close_student','End current attempt',!['active','paused'].includes(status(s))]]).map(([action,label,disabled])=>`<button type="button" data-student-action="${action}" ${disabled?'disabled':''}>${label}</button>`).join('')}</div></details>`;
        return `<article role="listitem" class="exam-monitor-student-card is-${status(s)}${scored(a)?' is-scored':''}" ${presentationSeed?`data-student-key="${keyFor(s)}"`:`data-email="${esc(s.email)}"`}><header><span class="exam-monitor-avatar" aria-hidden="true">${esc(initials)}</span><strong title="${esc(name)}${presentationSeed?'':' · '+esc(s.email)}">${esc(name)}</strong>${menu}</header><div class="exam-monitor-card-status"><span class="exam-monitor-badge is-${status(s)}" title="Latest attempt status">${s.removed?'Removed from exam':a?.resumeAllowed?'Resume approved':statusLabel[status(s)]}</span>${scored(a)?'<span class="exam-monitor-badge is-scored">Scored</span>':''}<span>${a?duration(a.durationSeconds):'—'}</span></div><div class="exam-monitor-question-progress" role="progressbar" aria-label="Answers complete" aria-valuenow="${a?.answeredCount||0}" aria-valuemin="0" aria-valuemax="${a?.questionCount||data.questionCount||0}"><span style="width:${percent}%"></span></div><div class="exam-monitor-card-stats"><span>${a?.answeredCount||0}/${a?.questionCount||data.questionCount||0} answered</span><span>${attempts.length} used · ${Math.max(0,(s.attemptLimit||data.attemptLimit||1)-attempts.length)} remaining</span></div><label class="exam-card-attempt"><span class="sr-only">Score attempt for ${esc(name)}</span><select data-card-attempt ${!attempts.length?'disabled':''}>${attemptOptions}</select><strong title="Selected attempt score">${chosen?.gradingPending?'Needs grading':window.LabExamChart.percent(attemptPercent(chosen))}</strong></label><footer><button type="button" class="exam-pause-count" data-pause-log aria-label="${count} pauses - open pause history">Pauses: ${count}</button>${!presentationSeed?`<button type="button" class="exam-monitor-button" data-student-review ${!attempts.length?'disabled':''}>Review</button>`:''}${resume&&!presentationSeed?'<button type="button" class="exam-monitor-button is-warning exam-resume-inline" data-student-action="resume">Resume</button>':''}</footer>${s.makeupRequest?.status==='pending'&&!presentationSeed?`<div class="exam-makeup-request"><strong>Makeup / retest requested</strong><p>Approve when the student is signed in and ready.</p><button type="button" class="exam-monitor-button" data-student-action="approve_makeup">Approve</button><button type="button" class="exam-monitor-button" data-student-action="deny_makeup">Decline</button></div>`:''}${a?.reason?`<small class="exam-monitor-pause-reason" title="${esc(a.reason)}">${esc(a.reason)}</small>`:''}</article>`;
      }).join('');
      refreshAnalytics();syncGradingNavigation();extras?.update();
      if(focusedStudent&&focusControl)[...$('[data-roster]').children].find(el=>el.dataset.email===focusedStudent)?.querySelector(focusControl)?.focus({preventScroll:true});
      $('[data-empty]').hidden=visible.length>0;
      $('[data-updated]').textContent='Updated '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
    }
    function renderInsights(){
      const analytics=filteredAnalytics;
      if(view==='analytics')renderDetailed(analytics);
      $('[data-filtered-average]').textContent=window.LabExamChart.percent(analytics?.statistics.mean);
      if(!analytics){$('[data-insight-summary]').textContent='Updating filtered statistics...';$('[data-score-plot]').replaceChildren();$('[data-cohort-note]').textContent='';chartSignature='';return;}
      const stats=analytics.statistics,format=window.LabExamChart.percent;
      $('[data-insight-summary]').innerHTML=[['Filtered average',format(stats.mean)],['Median',format(stats.median)],['Population SD',stats.stddev==null?'—':stats.stddev.toFixed(1)+' pp'],['Graded students',stats.count+' / '+stats.filteredCount]].map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join('');
      $('[data-cohort-note]').textContent=analytics.scopeLabel+'. '+analytics.cohortNote+' '+stats.pendingCount+' students have an attempt awaiting manual grading.';
      const report=analytics;
      const signature=JSON.stringify([presentationSeed,report.statistics,report.cohort]);
      if(view==='insights'&&signature!==chartSignature){$('[data-score-plot]').innerHTML=window.LabExamChart.svg(report);window.LabExamChart.bind($('[data-score-plot]'));chartSignature=signature;}
    }
    function syncAnalysisControls(details) {
      const managesReports = data?.owner && !presentationSeed;
      $('[data-prepare-coverage]').disabled = generatingAnalysis || !managesReports || assignment.assignmentType !== 'exam';
      $('[data-prepare-report]').disabled = generatingAnalysis || !managesReports || !details?.prepared || details.stale;
      $('[data-analysis-thinking]').disabled = generatingAnalysis || !managesReports;
      $('[data-prepare-coverage]').textContent = details?.prepared ? 'Refresh coverage' : 'Prepare coverage report';
      $('[data-prepare-report]').textContent = details?.narrative ? 'Regenerate class report' : 'Generate class report';
    }

    function renderDetailed(analytics) {
      const status = $('[data-analysis-status]');
      const box = $('[data-analysis-content]');
      const details = analytics?.details;
      syncAnalysisControls(details);
      box.setAttribute('aria-busy', String(!details));
      status.classList.toggle('is-stale', !!details?.stale);
      if (!details) {
        status.textContent = 'Loading analysis…';
        // A change in scope, including presentation mode, invalidates private content.
        box.replaceChildren();
        detailSignature = '';
        return;
      }
      const signature = JSON.stringify([details, analytics.statistics.mean]);
      if (signature === detailSignature) return;
      detailSignature = signature;

      status.textContent = details.stale
        ? 'The exam changed. Refresh coverage before generating a class report.'
        : details.prepared
          ? ''
          : 'Prepare coverage to see performance by skill or topic. Saved question results are available below.';

      const pct = value => value == null ? '—' : Number(value).toFixed(1) + '%';
      const table = (headers, rows, empty) => {
        const headings = headers.map(label => `<th scope="col">${esc(label)}</th>`).join('');
        const body = rows.map(cells => `<tr>${cells.map((value, i) => `<td data-label="${esc(headers[i])}">${esc(value)}</td>`).join('')}</tr>`).join('');
        return rows.length
          ? `<div class="exam-analysis-table-wrap"><table><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table></div>`
          : `<p class="exam-analysis-empty">${esc(empty)}</p>`;
      };
      function sorted(items, order, value, label) {
        return [...items].sort((a,b) => {
          if (order === 'alpha') return label(a).localeCompare(label(b));
          return (value(a) == null) - (value(b) == null) ||
            (order === 'low' ? 1 : -1) * (value(a) - value(b)) || label(a).localeCompare(label(b));
        });
      }
      const coverage = table(
        ['Skill or topic', 'Coverage', 'Class result', 'Students scored'],
        sorted(details.breakdown,coverageOrder,item=>item.meanPercent,item=>item.name).map(item => [item.name, `${pct(item.coveragePercent)} · ${item.questions} versions`, pct(item.meanPercent), item.students]),
        'Coverage has not been prepared.'
      );
      const topicOptions = details.breakdown.map(item => `<option value="${esc(item.name)}">${esc(item.name)}</option>`).join('');
      if (!details.breakdown.some(item => item.name === questionTopic)) questionTopic = '';
      const studentName = student => {
        const account = !presentationSeed && data.students.find(s => s.email === student.studentKey);
        return account ? [account.last_name || '', account.first_name || account.name].join(' ') : student.name;
      };
      const studentProfiles = sorted(details.students,studentOrder,s=>s.percent,studentName);
      const evidence = studentProfiles.filter(s => s.enrolled && !s.gradingExcluded && completed(s) && s.coverage.some(item => item.status === 'scored')).length;
      const metrics = [
        ['Coverage items', details.prepared ? details.breakdown.length : '—', 'Skills or topics identified'],
        ['Question versions', details.questions.length, 'In the exam pool'],
        ['Students with evidence', details.prepared ? evidence : '—', 'At least one scored coverage item'],
        ['Final exam average', pct(analytics.statistics.mean), 'Fully graded recorded scores']
      ];
      const metricsHtml = metrics.map(([label,value,caption]) => `<div class="exam-analysis-metric"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(caption)}</small></div>`).join('');
      const narrative = details.narrative;
      const reportHtml = narrative
        ? `<p class="exam-analysis-report-meta">${esc(new Date(narrative.generatedAt*1000).toLocaleString())} · ${esc(narrative.scope)}</p>
           ${narrative.stale ? '<p class="exam-analysis-report-warning">Results or the selected group changed since this report was generated.</p>' : ''}
           <div class="exam-analysis-narrative" data-analysis-narrative></div>`
        : `<p class="exam-analysis-empty">${presentationSeed ? 'Class reports are hidden in anonymous presentation.' : 'Generate a class report to see instructional priorities and suggestions here.'}</p>`;
      box.innerHTML = `
        <div class="exam-analysis-overview" aria-label="Analysis overview">${metricsHtml}</div>
        <details class="exam-analysis-method"><summary>How coverage and results are calculated</summary><p>${esc(details.method)}</p></details>
        <div class="exam-analysis-sections">
          <section class="exam-analysis-panel"><header><h3>Coverage &amp; class performance</h3><label class="exam-sort-control">Display order<select data-coverage-order><option value="alpha">Alphabetical</option><option value="high">Highest result</option><option value="low">Lowest result</option></select></label></header>${coverage}</section>
          <section class="exam-analysis-panel"><header><h3>Question performance</h3>
            <div class="exam-analysis-filters">
              <label>Coverage<select data-question-topic ${topicOptions ? '' : 'disabled'}><option value="">All coverage items</option>${topicOptions}</select></label>
              <label>Sort by<select data-question-order><option value="exam">Exam order</option><option value="alpha">Alphabetical</option><option value="low">Lowest average</option><option value="high">Highest average</option></select></label>
            </div></header><div data-question-performance></div>
          </section>
          <section class="exam-analysis-panel"><header><h3>Student profiles</h3><label class="exam-sort-control">Display order<select data-student-order><option value="alpha">Last name A–Z</option><option value="high">Highest score</option><option value="low">Lowest score</option></select></label><div class="exam-report-release-actions"><button type="button" class="exam-monitor-button" data-release-group>Release group reports</button><button type="button" class="exam-monitor-button" data-hide-group>Hide group reports</button></div></header><div data-analysis-students></div></section>
          <section class="exam-analysis-panel"><header><h3>AI class report</h3></header>${reportHtml}</section>
        </div>`;

      for (const [selector,value,save] of [
        ['[data-coverage-order]',coverageOrder,next=>coverageOrder=next],
        ['[data-student-order]',studentOrder,next=>studentOrder=next]
      ]) {
        const control = $(selector);
        control.value = value;
        control.onchange = () => {save(control.value);detailSignature='';renderDetailed(analytics);};
      }
      $('[data-export-zip]').disabled = !!presentationSeed;
      $('[data-release-group]').disabled = $('[data-hide-group]').disabled = !data.owner || !!presentationSeed;
      $('[data-release-group]').onclick = () => releaseReports(true);
      $('[data-hide-group]').onclick = () => releaseReports(false);
      const topic = $('[data-question-topic]'), order = $('[data-question-order]');
      topic.value = questionTopic;
      order.value = questionOrder;
      const updateQuestions = () => {
        questionTopic = topic.value;
        questionOrder = order.value;
        const rows = details.questions.filter(item => !questionTopic || item.coverage.includes(questionTopic));
        if (questionOrder === 'alpha') rows.sort((a,b)=>a.question.localeCompare(b.question));
        else if (questionOrder !== 'exam') {
          const direction = questionOrder === 'low' ? 1 : -1;
          rows.sort((a,b) => (a.meanPercent == null) - (b.meanPercent == null) || direction * (a.meanPercent - b.meanPercent));
        }
        $('[data-question-performance]').innerHTML = table(
          ['Question / version', 'Coverage', 'Scored / tested', 'Average'],
          rows.map(item => [`Q${item.number}${item.version > 1 ? '.'+item.version : ''} · ${item.question}`, item.coverage.join(', ') || '—', `${item.graded} / ${item.tested}`, pct(item.meanPercent)]),
          'No questions match this coverage item.'
        );
      };
      topic.onchange = order.onchange = updateQuestions;
      updateQuestions();

      const list = $('[data-analysis-students]');
      const visibleKeys = new Set(studentProfiles.map(student => student.studentKey));
      for (const key of openProfiles) if (!visibleKeys.has(key)) openProfiles.delete(key);
      if (!studentProfiles.length) list.innerHTML = '<p class="exam-analysis-empty">No students in this group.</p>';
      for (const student of studentProfiles) {
        const profile = document.createElement('details');
        profile.className = 'exam-analysis-student';
        profile.open = openProfiles.has(student.studentKey);
        const attempt = student.attempt ? `Attempt ${student.attempt}` : statusLabel.not_started;
        const score = student.gradingPending ? 'Grading pending' : pct(student.percent);
        profile.innerHTML = `<summary><span>${esc(student.name)}</span><small>${esc(attempt)} · ${esc(score)}</small></summary>`;
        const renderProfile = () => {
          if (!profile.open || profile.childElementCount > 1) return;
          const rows = student.coverage.map(item => [
            item.name,
            item.status === 'scored' ? pct(item.percent) : {pending:'Awaiting score', unknown:'Coverage unknown', untested:'Not tested'}[item.status],
            item.scored
          ]);
          if (student.gradingExcluded) profile.insertAdjacentHTML('beforeend', '<p class="exam-analysis-report-warning">This attempt is excluded from class grading.</p>');
          if (!presentationSeed && completed(student)) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'exam-monitor-button exam-analysis-student-pdf';
            button.textContent = 'Download student PDF';
            button.onclick = () => downloadStudent(button, student.studentKey, student.attemptId);
            profile.append(button);
            if(data.owner){
              const release = document.createElement('button');
              release.type='button';
              release.dataset.releaseProfile='';
              release.className='exam-monitor-button';
              release.textContent=student.reportReleasedAt?'Hide student report':'Release to student';
              release.onclick=()=>releaseReports(!student.reportReleasedAt,student.studentKey,student.attemptId);
              profile.append(release);
            }
          }
          profile.insertAdjacentHTML('beforeend', table(['Skill or topic', 'Result', 'Scored questions'], rows, 'Coverage is unavailable for this exam.'));
        };
        profile.ontoggle = () => {
          if (profile.open) openProfiles.add(student.studentKey);
          else openProfiles.delete(student.studentKey);
          renderProfile();
        };
        list.append(profile);
        renderProfile();
      }
      const target = box.querySelector('[data-analysis-narrative]');
      if (target) renderMarkdownTo(target, narrative.text, 'python', {
        sanitize: {FORBID_TAGS: ['img', 'form', 'input', 'button', 'style'], FORBID_ATTR: ['style']},
        maxCodeBlocks: 5
      });
    }

    async function runAnalysis(kind) {
      if (generatingAnalysis) return;
      const thinking = $('[data-analysis-thinking]').checked;
      generatingAnalysis = true;
      syncAnalysisControls(filteredAnalytics?.details);
      $('[data-thinking-result]').textContent = '';
      message(kind === 'coverage' ? 'Preparing question coverage. This may take several minutes.' : 'Generating class report…');
      try {
        const result = await api(endpoint + '/' + (kind === 'coverage' ? 'coverage' : 'analysis-report'),
          kind === 'coverage' ? {thinking} : {...reportOptions(), thinking}, 600000);
        $('[data-thinking-result]').textContent = result.thinkingNote || '';
        analyticsKey = '';
        refreshAnalytics();
        message(kind === 'coverage' ? 'Coverage saved.'+(result.formatCorrections?' '+result.formatCorrections+' question formats corrected.':'') : 'Class report saved.');
      } catch (error) {
        if (isCurrent()) $('[data-thinking-result]').textContent = error.thinkingNote || '';
        message(error.message, true);
      } finally {
        generatingAnalysis = false;
        if (isCurrent()) syncAnalysisControls(filteredAnalytics?.details);
      }
    }
    function gradingStudents(){return(data?filteredStudents():[]).filter(s=>s.enrolled&&s.attempts?.some(a=>['submitted','closed'].includes(a.status))).sort(nameSort);}
    function syncGradingNavigation(){
      const students=gradingStudents(),index=students.findIndex(s=>s.email===selected?.email);
      $('[data-grade-prev]').disabled=presentationSeed||index<=0;
      $('[data-grade-next]').disabled=presentationSeed||!students.length||index>=students.length-1;
      $('[data-grade-position]').textContent=index>=0?`${index+1} of ${students.length} submitted students`:students.length+' submitted students';
    }
    async function nextStudent(direction){
      const selection=selected;await gradeChain;if(!isCurrent()||selected!==selection)return;
      if(pendingGrades||selection?.unsaved.size){message('Save or correct the unsaved scores before moving to another student.',true);return;}
      const students=gradingStudents(),index=students.findIndex(s=>s.email===selection?.email),student=students[index+direction];
      if(student){const preferred=chosenAttempt(student),attempt=['submitted','closed'].includes(preferred?.status)?preferred:student.attempts.findLast(a=>['submitted','closed'].includes(a.status));await review(student.email,attempt.id);}
    }
    function applyManualFilter(){
      const manual=new Set(selected?.attempt.quiz.questions.filter(q=>manualTypes.has(q.type)).map(q=>q.id)||[]);
      $('[data-review-content]').querySelectorAll('.lab-report-question').forEach(section=>section.hidden=manualOnly&&!manual.has(section.dataset.reportSection));
      let empty=$('[data-manual-empty]');if(!empty){empty=document.createElement('p');empty.dataset.manualEmpty='';empty.className='exam-monitor-notice';$('[data-review-content]').append(empty);}
      empty.textContent='This attempt has no manually graded questions.';empty.hidden=!manualOnly||manual.size>0;extras?.filter();
    }
    function togglePresentation(){
      if(!data||pendingGrades){message('Wait for scores to finish saving before presenting.');return;}
      if(selected?.unsaved.size){message('Save or correct unsaved scores before presenting.',true);return;}
      if(!presentationSeed)presentationNameSearch=$('[data-search]').value.trim().toLocaleLowerCase();
      openProfiles.clear();
      presentationSeed=presentationSeed?'':[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
      root.classList.toggle('is-presenting',!!presentationSeed);
      root.querySelector('.exam-pause-log')?.remove();reviewMount?.();reviewMount=null;selected=null;$('[data-review-content]').replaceChildren();$('[data-view=review]').disabled=true;
      $('[data-search]').value=presentationSeed?'':presentationNameSearch;$('[data-search]').placeholder=presentationSeed?'Search anonymous students':'Search students';
      const sort=$('[data-sort]');sort.querySelector('[value=presentation]')?.remove();
      if(presentationSeed)sort.insertAdjacentHTML('beforeend','<option value="presentation">Shuffled presentation order</option>');sort.value=presentationSeed?'presentation':'attention';sort.disabled=!!presentationSeed;
      $('[data-present]').textContent=presentationSeed?'Exit presentation':'Present anonymously';$('[data-present]').setAttribute('aria-pressed',String(!!presentationSeed));
      $('[data-export-zip]').disabled=!!presentationSeed;
      message('');render();show(presentationSeed?'insights':'students');
    }
    async function pauseLog(button){
      const card=button.closest('[data-email],[data-student-key]'),student=data.students.find(s=>presentationSeed?keyFor(s)===card.dataset.studentKey:s.email===card.dataset.email);
      if(!student)return;
      const dialog=document.createElement('dialog');dialog.className='exam-pause-log';dialog.setAttribute('aria-label','Pause history for '+labelFor(student));
      dialog.innerHTML=`<header><h2>${esc(labelFor(student))} · Pause history</h2><button type="button" class="exam-monitor-button" data-log-close>Close</button></header><p data-log-status role="status">Loading pause history…</p><ol data-log-events></ol>`;
      root.append(dialog);dialog.showModal();dialog.querySelector('[data-log-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.onkeydown=event=>event.stopPropagation();
      try{const result=await api(endpoint+'/pause-log?student_email='+encodeURIComponent(student.email));if(!dialog.isConnected)return;
        dialog.querySelector('[data-log-status]').textContent=result.total+' pauses across all attempts.'+(result.truncated?' Showing the latest 2,000.':'');
        dialog.querySelector('ol').innerHTML=result.events.map(e=>`<li><time>${esc(new Date(e.at*1000).toLocaleString())}</time><strong>Attempt ${e.attempt}</strong><span>${esc(e.reason)}</span></li>`).join('')||'<li>No pauses recorded.</li>';
      }catch(e){if(dialog.isConnected)dialog.querySelector('[data-log-status]').textContent=e.message;}
    }
    async function download(format,button){
      const seed=presentationSeed,options=reportOptions(),scope=JSON.stringify(options);button.disabled=true;message('Preparing '+format.toUpperCase()+' report…');
      try{const response=await fetch(endpoint+'/export.'+format,{method:'POST',body:JSON.stringify(options),headers:{...JSON.parse(original),'Content-Type':'application/json'},cache:'no-store',signal:AbortSignal.any([abort.signal,AbortSignal.timeout(60000)])});
        if(!response.ok){const result=await response.json();throw Error(result.error||'Export failed');}
        const blob=await response.blob();if(!isCurrent()||scope!==JSON.stringify(reportOptions()))return;
        saveDownload(blob,'exam-'+assignment.id.slice(0,12)+(seed?'-anonymous':'')+'.'+format);
        message((seed?'Anonymous ':'')+format.toUpperCase()+' report downloaded.');
      }catch(e){if(isCurrent())message(e.message,true);}finally{if(button.isConnected)button.disabled=false;}
    }
    async function releaseReports(release, email, attemptId) {
      if (presentationSeed || releaseReports.busy) return;
      releaseReports.busy=true;
      root.querySelectorAll('[data-release-group],[data-hide-group],[data-release-profile],[data-release-report]').forEach(button=>button.disabled=true);
      try {
        const options = email ? {studentEmails:[email],attemptSelection:{[email]:attemptId}} : reportOptions();
        const result = await api(endpoint+'/release-reports',{...options,release});
        analyticsKey='';
        await load();
        refreshAnalytics();
        message(result.count+' student reports '+(release?'released.':'hidden.'));
      } catch(error) {if(isCurrent())message(error.message,true);}
      finally {
        releaseReports.busy=false;
        if(isCurrent()){
          detailSignature='';renderInsights();
          if(selected) {
            selected.attempt.reportReleasedAt=data.students.find(s=>s.email===selected.email)?.attempts.find(a=>a.id===selected.attempt.id)?.reportReleasedAt;
            syncReleaseButton();
          }
        }
      }
    }

    async function downloadZip(button) {
      if (presentationSeed) return;
      const options=reportOptions(), scope=JSON.stringify(options);
      button.disabled=true;
      message('Preparing separate student PDFs…');
      try {
        const response=await fetch(endpoint+'/student-reports.zip',{
          method:'POST',cache:'no-store',headers:{...JSON.parse(original),'Content-Type':'application/json'},
          body:JSON.stringify(options),signal:AbortSignal.any([abort.signal,AbortSignal.timeout(180000)])
        });
        if(!response.ok)throw Error((await response.json()).error||'ZIP export failed.');
        const blob=await response.blob();
        if(!isCurrent()||presentationSeed||scope!==JSON.stringify(reportOptions()))return;
        saveDownload(blob,'exam-'+assignment.id.slice(0,12)+'-student-reports.zip');
        message('Student reports ZIP downloaded.');
      } catch(error){message(error.message,true);}
      finally{if(button.isConnected)button.disabled=!!presentationSeed;}
    }

    function saveDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }

    async function downloadStudent(button, email, attemptId) {
      if (exportingStudent || presentationSeed || !email || !attemptId) return;
      if (pendingGrades || selected?.unsaved.size) {
        message('Save your grading changes before downloading a report.', true);
        return;
      }
      const originalView = view;
      const reviewTicket = selectionTicket;
      exportingStudent = true;
      button.disabled = true;
      message('Preparing student PDF…');
      try {
        const response = await fetch(endpoint + '/student-report.pdf', {
          method: 'POST', cache: 'no-store',
          headers: {...JSON.parse(original), 'Content-Type': 'application/json'},
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(60000)]),
          body: JSON.stringify({studentEmail: email, attemptId})
        });
        if (!response.ok) throw Error((await response.json()).error || 'Could not export the student PDF.');
        const blob = await response.blob();
        if (!isCurrent() || presentationSeed || originalView !== view || reviewTicket !== selectionTicket) return;
        const attachment = response.headers.get('Content-Disposition') || '';
        const filename = /filename="([a-zA-Z0-9.-]+)"/.exec(attachment)?.[1] || 'student-exam-report.pdf';
        saveDownload(blob, filename);
        message('Student PDF downloaded.');
      } catch (error) {
        if (isCurrent() && !presentationSeed) message(error.message, true);
      } finally {
        exportingStudent = false;
        if (button.isConnected) button.disabled = false;
      }
    }
    function schedule(){clearTimeout(timer);if(isCurrent()&&!document.hidden)timer=setTimeout(()=>load(),7000);}
    async function load() {
      if(loading||mutation||!isCurrent())return;
      loading=true;const version=++requestVersion;
      try {
        const result=await api(summaryEndpoint());
        if(version!==requestVersion||mutation)return;
        data=result;
        // Keep an open access menu usable while live counts update.
        if(!$('[data-roster] details[open]'))render();
      }catch(e){if(isCurrent())message(e.message,true);}
      finally{loading=false;schedule();}
    }
    function visibilityChanged(){clearTimeout(timer);clearTimeout(analyticsTimer);if(!document.hidden&&isCurrent())load();}
    document.addEventListener('visibilitychange',visibilityChanged);
    function chooseReviewRelease(){
      if(releaseDialog)return Promise.resolve(null);
      const dialog=document.createElement('dialog');releaseDialog=dialog;dialog.className='exam-review-release-dialog';dialog.setAttribute('aria-label','Release exam for review');
      dialog.innerHTML='<form method="dialog"><h2>Release exam for review</h2><p>Choose what students can see alongside their original responses.</p><button class="exam-monitor-button" value="questions">Release questions and responses</button><button class="exam-monitor-button is-primary" value="solutions">Release questions, responses, and solutions</button><button class="exam-monitor-button" value="cancel">Cancel</button></form>';
      if(data.students.some(s=>s.enrolled&&((s.attempts?.length||0)<(s.attemptLimit||data.attemptLimit||1)||['active','paused'].includes(status(s))))){const warning=document.createElement('p');warning.className='exam-monitor-notice';warning.textContent='Some students have remaining or ongoing attempts. Releasing solutions exposes answer keys they could use on a retake. Hide review before a retest when appropriate.';dialog.querySelector('p').after(warning);}
      dialog.addEventListener('keydown',event=>event.stopPropagation());root.append(dialog);return new Promise(resolve=>{dialog.addEventListener('close',()=>{const choice=dialog.returnValue;dialog.remove();releaseDialog=null;resolve(choice==='solutions'?true:choice==='questions'?false:null);},{once:true});dialog.showModal();});
    }
    $('[data-class-attempts]').oninput=()=>{attemptLimitDirty=true;};
    async function action(action,email,attemptId) {
      if(pendingGrades){message('Wait for scores to finish saving.');return;}
      if(mutation||!isCurrent())return;
      const extra={};
      if(action==='release_test'){const choice=await chooseReviewRelease();if(choice===null||!isCurrent()||mutation)return;extra.includeSolutions=choice;}
      if(action==='set_attempts'){extra.attemptLimit=Number($('[data-class-attempts]').value);if(!Number.isInteger(extra.attemptLimit)||extra.attemptLimit<1||extra.attemptLimit>100){message('Choose a whole number of attempts from 1 to 100.',true);return;}}
      if(action==='close'&&!confirm('End the class exam and close all active or paused attempts? Saved work will be kept.'))return;
      if(action==='remove_student'&&!confirm('Remove this student from this exam? Their current attempt will end and saved work will be retained. They stay in the class. You can restore them later.'))return;
      if(action==='close_student'&&!confirm('End this student’s current attempt? Saved work will be kept.'))return;
      requestVersion++;mutation=true;root.querySelectorAll('[data-exam-action],[data-student-action]').forEach(b=>b.disabled=true);message('Saving exam access…');
      try {data=await api(summaryEndpoint(),{action,...extra,...(email?{email}:{}),...(['approve_makeup','deny_makeup'].includes(action)?{requestId:data.students.find(s=>s.email===email)?.makeupRequest?.id}:{}),...(attemptId?{attemptId}:{})});if(action==='set_attempts')attemptLimitDirty=false;render();if(selected&&(!attemptId||attemptId===selected.attempt.id)){const metadata=data.students.find(s=>s.email===selected.email)?.attempts.find(a=>a.id===selected.attempt.id);if(metadata)Object.assign(selected.attempt,{scoresReleasedAt:metadata.scoresReleasedAt,testReleasedAt:metadata.testReleasedAt});syncReleaseButton();}message({set_attempts:'Class attempt limit updated. Saved attempts are retained.',pause_all:'Class paused. Timers are protected and new starts are blocked.',resume_all:'Class pause ended. Paused students may return when ready.',remove_student:'Student removed from this exam. Saved work and class membership are retained.',restore_student:'Student restored to the exam. Prior attempts are retained.',open:'The class exam is open.',close:'The class exam is closed. Saved attempts are retained.',resume:'Resume approved. The student can return when ready.',retest:'Retest granted. The next attempt starts with blank answers.',unlock:'Student access unlocked.',lock:'Student access locked.',close_student:'Student attempt ended. Saved work is retained.',unsubmit:'Returned for changes. The student can reopen with their previous answers; the original attempt is preserved.',release_scores:'Fully graded scores are released. Test review has a separate release control.',hide_scores:'Score release removed.',release_test:'Closed exams are available for student review. Pending grades update automatically.',hide_test:'Test review is hidden.',approve_makeup:'Makeup approved. The student can start one attempt with normal security and time limits.',deny_makeup:'Makeup request declined.'}[action]);}
      catch(e){message(e.message,true);}
      finally{mutation=false;if(isCurrent()){render();syncReleaseButton();}schedule();}
    }
    async function review(email,attemptId) {
      if(pendingGrades||selected?.unsaved.size){message('Save or correct scores and feedback before switching attempts.');return;}
      const student=data.students.find(s=>s.email===email);if(!student)return;
      const ticket=++selectionTicket;message('Loading attempt…');
      try {
        const result=await api(`${endpoint}/attempts/${encodeURIComponent(attemptId)}?student_email=${encodeURIComponent(email)}`);
        if(ticket!==selectionTicket||!isCurrent())return;
        reviewMount?.();selected={email,attempt:result.attempt,unsaved:new Set()};
        const a=selected.attempt, complete=['submitted','closed'].includes(a.status), box=$('[data-review-content]'), responses=Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r]));
        box.innerHTML=`<header class="exam-monitor-review-heading"><div><span class="exam-monitor-eyebrow">STUDENT ATTEMPTS</span><h2>${esc(student.name)}</h2><p>${esc(student.email)}</p></div><label>Attempt<select data-attempt-select>${student.attempts.map((item,index)=>`<option value="${esc(item.id)}" ${item.id===a.id?'selected':''}>Attempt ${index+1} · ${statusLabel[item.status]}</option>`).join('')}</select></label></header><div class="exam-monitor-review-summary"><span class="exam-monitor-badge is-${a.status}">${statusLabel[a.status]}</span><span>${duration(a.durationSeconds)} active</span><span>${duration(a.elapsedSeconds)} elapsed</span><strong data-attempt-total>${a.score??'—'} points${a.percent!=null?' · '+window.LabExamChart.percent(a.percent):''}${a.gradingPending?' · Needs manual grading':''}</strong>${complete?'<button type="button" class="exam-monitor-button" data-review-pdf>Download student PDF</button><button type="button" class="exam-monitor-button" data-release-report></button><button type="button" class="exam-monitor-button" data-release-attempt></button>':''}${complete&&assignment.assignmentType==='exam'?'<button type="button" class="exam-monitor-button" data-release-test-attempt></button>':''}</div>
          <details class="exam-monitor-events"><summary>Activity and pause history (${a.events?.length||0})</summary><ol>${(a.events||[]).map(e=>`<li><time>${esc(new Date(e.at*1000).toLocaleString())}</time><span>${esc(e.reason)}</span></li>`).join('')||'<li>No pauses recorded.</li>'}</ol></details>${complete?'':'<p class="exam-monitor-notice">This is saved work from an ongoing attempt. End or submit the attempt before grading.</p>'}<div class="lab-report-document exam-monitor-responses">${window.LabReportContent.sections(a.quiz.questions,{answers:Object.fromEntries((a.responses||[]).map(r=>[r.questionId,r.answer])),readOnly:true,showSolutions:true,scores:complete?responses:null,previewId:'exam-review'})}</div>`;
        reviewMount=window.LabReportContent.mount(box,{assignmentId:assignment.id,classId:assignment.targetClassId,studentEmail:email});
        box.querySelector('[data-attempt-select]').onchange=event=>review(email,event.target.value);
        box.querySelectorAll('.quiz-manual-score').forEach(input=>input.onchange=()=>saveScore(input,selected));extras?.enrichReview();
        $('[data-view=review]').disabled=false;show('review');syncReleaseButton();applyManualFilter();syncGradingNavigation();message('');
        box.querySelector('h2').tabIndex=-1;box.querySelector('h2').focus({preventScroll:true});
      }catch(e){message(e.message,true);}
    }
    function syncReleaseButton(){
      const button=$('[data-release-attempt]'),a=selected?.attempt;if(!button||!a)return;
      button.textContent=a.scoresReleasedAt?'Hide released scores':'Release this attempt’s scores';
      button.disabled=!!a.gradingPending||pendingGrades>0||mutation;const test=$('[data-release-test-attempt]');if(test){test.textContent=a.testReleasedAt?'Hide this test review':'Release this test for review';test.disabled=pendingGrades>0||mutation||data.open;}
      const report=$('[data-release-report]');
      if(report){report.textContent=a.reportReleasedAt?'Hide performance report':'Release performance report';report.disabled=!data.owner||pendingGrades>0||mutation||!!releaseReports.busy;}
    }
    function saveScore(input, selection) {
      const value=input.value, questionId=input.dataset.questionId,fields=extras?.gradeFields(input)||{};selection.unsaved.add(questionId);
      if(value===''){message('Enter a score from zero to the question maximum.',true);return;}
      input.disabled=true;pendingGrades++;syncReleaseButton();
      gradeChain=gradeChain.then(async()=>{
        if(!isCurrent()||selected!==selection)return;
        const a=selection.attempt, saved=await api(endpoint+'/grade',{email:selection.email,attemptId:a.id,questionId,score:Number(value),...fields,revision:a.gradingRevision||0});
        a.gradingRevision=saved.revision;delete a.scoresReleasedAt;delete a.testReleasedAt;selection.unsaved.delete(questionId);
        const response=a.responses.find(r=>r.questionId===questionId);response.manualScore=Number(value);response.pointsEarned=Number(value);Object.assign(response,{teacherComment:fields.comment,rubricScores:fields.rubricScores});
        a.score=a.responses.reduce((sum,r)=>sum+(r.pointsEarned||0),0);
        a.gradingPending=a.quiz.questions.some(q=>['written','written_code','coding_response','image_upload','diagram_response'].includes(q.type)&&!q.voided&&!a.responses.some(r=>r.questionId===q.id&&r.manualScore!=null));
        const metadata=data.students.find(s=>s.email===selection.email)?.attempts.find(item=>item.id===a.id);if(metadata)Object.assign(metadata,{score:a.score,gradingPending:a.gradingPending,gradingRevision:a.gradingRevision,scoresReleasedAt:null,testReleasedAt:null});refreshAnalytics();await load();
        $('[data-attempt-total]').textContent=a.score+' points'+(a.gradingPending?' · Needs manual grading':'');
        const label=input.closest('.lab-report-score')?.querySelector('.quiz-score-save-status');if(label)label.textContent='Saved';
      }).catch(e=>message(e.message+' Reopen the attempt before retrying.',true)).finally(()=>{pendingGrades--;if(input.isConnected)input.disabled=false;syncReleaseButton();syncGradingNavigation();});
    }
    root.addEventListener('click',async event=>{
      const button=event.target.closest('button');if(!button||button.disabled)return;
      if(button.hasAttribute('data-close'))return close();
      if(button.hasAttribute('data-present'))return togglePresentation();
      if(button.hasAttribute('data-export-zip'))return downloadZip(button);
      if(button.dataset.export)return download(button.dataset.export,button);
      if(button.hasAttribute('data-open-insights'))return show('insights');
      if(button.hasAttribute('data-prepare-coverage'))return runAnalysis('coverage');
      if(button.hasAttribute('data-prepare-report'))return runAnalysis('report');
      if(button.hasAttribute('data-review-pdf') && selected)return downloadStudent(button,selected.email,selected.attempt.id);
      if(button.hasAttribute('data-release-report') && selected)return releaseReports(!selected.attempt.reportReleasedAt,selected.email,selected.attempt.id);
      if(button.hasAttribute('data-grade-prev'))return nextStudent(-1);
      if(button.hasAttribute('data-grade-next'))return nextStudent(1);
      if(button.hasAttribute('data-pause-log'))return pauseLog(button);
      if(button.hasAttribute('data-back'))return show('students');
      if(button.dataset.view)return show(button.dataset.view);
      if(button.hasAttribute('data-preview-exam')){try{await window.ExamUI.preview({assignmentId:assignment.id});}catch(e){message(e.message,true);}return;}
      if(button.hasAttribute('data-refresh'))return load();
      if(button.hasAttribute('data-release-test-attempt'))return action(selected.attempt.testReleasedAt?'hide_test':'release_test',selected.email,selected.attempt.id);
      if(button.hasAttribute('data-release-attempt'))return action(selected.attempt.scoresReleasedAt?'hide_scores':'release_scores',selected.email,selected.attempt.id);
      if(button.dataset.statusFilter){$('[data-filter]').value=button.dataset.statusFilter;return render();}
      if(button.dataset.examAction)return action(button.dataset.examAction);
      const row=button.closest('[data-email]'),email=row?.dataset.email;
      if(button.dataset.studentAction)return action(button.dataset.studentAction,email);
      if(button.hasAttribute('data-student-review'))return review(email,chosenAttempt(data.students.find(s=>s.email===email)).id);
    });
    root.addEventListener('change',event=>{
      if(!event.target.matches('[data-card-attempt]'))return;
      const card=event.target.closest('[data-email],[data-student-key]'),student=data.students.find(s=>presentationSeed?keyFor(s)===card.dataset.studentKey:s.email===card.dataset.email);
      if(student){if(event.target.value==='highest')attemptSelection.delete(student.email);else attemptSelection.set(student.email,event.target.value);render();}
    });
    $('[data-manual-only]').onchange=event=>{manualOnly=event.target.checked;applyManualFilter();};
    $('[data-search]').oninput=render;$('[data-filter]').onchange=render;$('[data-sort]').onchange=render;
    root.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();close();}
    });
    extras=window.ExamMonitorTools?.mount(root,{api,endpoint,reload:load,message,selection:()=>selected,review,filterReview:applyManualFilter,gradeChanged:syncReleaseButton,data:()=>data,pending:()=>pendingGrades>0});
    $('[data-close]').focus();await load();
    return current;
  }
  window.LabExamDashboard={open,closeForClassChange:()=>current?.close()};
})();
