/* Shared score, study and makeup cards. Wiki material never enters AI requests. */
(function(){
  'use strict';
  const ctx=()=>window.EagleIDE?.getContext?.()||{};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let treePromise,previewBusy=false;
  async function tree(){
    if(!treePromise)treePromise=fetch('/api/wiki/tree',{cache:'no-cache',headers:window.LabReportContent?.headers()||{},signal:AbortSignal.timeout(15000)}).then(async r=>{const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not load study pages');return data.tree;}).catch(e=>{treePromise=null;throw e;});
    return treePromise;
  }
  function score(summary={}){
    const latest=summary.latestScore;
    if(summary.recordedScore!=null)return `Recorded (${summary.attemptPolicy||'highest'}): ${Number(summary.recordedScore).toFixed(1)}%${latest!=null?' · Latest '+Number(latest).toFixed(1)+'%'+(summary.latestGradingPending?' provisional':''):''}${summary.bestScore!=null?' · Best '+Number(summary.bestScore).toFixed(1)+'%':''}`;
    if(latest!=null)return `${Number(latest).toFixed(1)}% · ${summary.latestGradingPending?'Pending teacher grading':'Final'}${summary.bestScore!=null&&summary.bestScore!==latest?' · Best '+Number(summary.bestScore).toFixed(1)+'%':''}`;
    if(summary.bestScore!=null)return `${Number(summary.bestScore).toFixed(1)}${summary.totalPoints===100?'%':' / '+summary.totalPoints} · Final`;
    if(summary.scorePolicy==='manual'&&['submitted','closed'].includes(summary.status))return summary.gradingPending?'Pending teacher grading':'Awaiting teacher score release';
    return summary.gradingPending?'Pending teacher grading':summary.status==='paused'?'Paused · teacher approval required':summary.status==='active'?'In progress':'Not taken';
  }
  function study(assignment){return assignment.examStudyMaterials?.length?`<details class="exam-study" data-exam-study="${esc(assignment.id)}" data-study-ids="${esc(JSON.stringify(assignment.examStudyMaterials))}"><summary>What to study</summary><div data-study-pages></div></details>`:'';}
  function actions(a,{agenda=false}={}){const s=a.exam||{},request=s.makeupRequest;return `${s.reportAvailable?`<button class="btn secondary" type="button" data-exam-performance="${esc(a.id)}">View performance report</button>`:''}${!s.classPaused&&(['active','paused'].includes(s.status)||s.open&&s.mayAttempt)?`<button class="btn run" type="button" data-student-exam="${esc(a.id)}">${['active','paused'].includes(s.status)?'Return to exam':'Start exam'}</button>`:''}${s.reviewAvailable?`<button class="btn secondary" type="button" data-exam-review="${esc(a.id)}">Review released test</button>`:''}${!agenda||s.attemptCount>0?`<button class="btn secondary" type="button" data-exam-makeup="${esc(a.id)}" ${['active','paused'].includes(s.status)||request?.status==='pending'||request?.status==='approved'&&s.mayAttempt?'disabled':''}>${request?.status==='pending'?'Makeup / retest requested':request?.status==='approved'&&s.mayAttempt?'Makeup / retest approved':'Request makeup / retest'}</button>`:''}${request?.status==='denied'?'<span role="status">Request declined</span>':''}`;}
  function state(a) {
    const s=a.exam||{};
    return s.classPaused?'Class paused':['active','paused'].includes(s.status)?(s.status==='paused'?'Paused · approval required':'In progress'):s.attemptCount>0?'Completed':s.open&&s.mayAttempt?'Ready to start':'Scheduled';
  }
  function card(a) {
    const s=a.exam||{},remaining=Math.max(0,(s.attemptLimit||1)-(s.attemptCount||0));
    const date=/^\d{4}-\d{2}-\d{2}$/.test(a.examDate||'')?new Date(a.examDate+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):a.examDate||'Date to be announced';
    return `<article class="assignment-card student-exam-card" data-exam-card-id="${esc(a.id)}"><header><div><span>EXAM · ${esc(date)}</span><h3>${esc(a.name)}</h3></div><span class="student-exam-state">${esc(state(a))}</span></header><p class="exam-student-score">${esc(score(s))}</p><dl class="student-exam-facts"><div><dt>Attempts used</dt><dd>${s.attemptCount||0}</dd></div><div><dt>Remaining</dt><dd>${remaining}</dd></div><div><dt>Time limit</dt><dd>${s.timeLimitSeconds?Math.round(s.timeLimitSeconds/60)+' min':'Untimed'}</dd></div></dl>${s.classPaused?'<p class="student-exam-note">Your teacher paused the class exam. Timers are protected until the class resumes.</p>':s.status==='paused'?'<p class="student-exam-note">Keep your work here. Ask your teacher to approve resuming.</p>':''}${study(a)}${window.ExamRecovery?.has(a.id)?`<button type="button" class="btn secondary" data-exam-recovery="${esc(a.id)}">Recover device answers</button>`:''}<div class="assignment-actions">${actions(a)}</div><p data-makeup-status role="status"></p></article>`;
  }
  document.addEventListener('toggle',async event=>{
    const details=event.target;if(!details.matches?.('[data-exam-study]')||!details.open||details.dataset.loaded)return;
    details.dataset.loaded='true';const host=details.querySelector('[data-study-pages]');host.textContent='Loading study pages…';
    try{const ids=new Set(JSON.parse(details.dataset.studyIds)),pages=[];function visit(nodes,covered=false){for(const node of nodes){const selected=covered||ids.has(node.id);if(selected&&node.kind==='page')pages.push(node);visit(node.children||[],selected);}}visit(await tree());if(!details.isConnected)return;host.replaceChildren();for(const node of pages){const link=document.createElement('a');link.href='/wiki/'+encodeURIComponent(node.slug||node.id);link.textContent=node.title;host.append(link);}if(!pages.length)host.textContent='These study pages are currently unavailable.';}
    catch(e){host.textContent=e.message;delete details.dataset.loaded;}
  },true);
  document.addEventListener('click',async event=>{
    const reportButton=event.target.closest?.('[data-exam-performance]');
    if(reportButton){
      reportButton.disabled=true;
      try{await window.EagleFeatures.load('studentExamReport');await window.StudentExamReport.open(reportButton.dataset.examPerformance);}
      catch(error){alert(error.message);}
      finally{if(reportButton.isConnected)reportButton.disabled=false;}
      return;
    }
    const button=event.target.closest?.('[data-exam-makeup],[data-student-exam],[data-exam-review]');if(!button)return;
    const id=button.dataset.examMakeup||button.dataset.studentExam||button.dataset.examReview;
    if(!button.hasAttribute('data-exam-makeup'))return window.EagleFeatures.openLabReport(id,{id,examMode:true},button.hasAttribute('data-exam-review')?{review:true}:undefined);
    const token=ctx().USER_TOKEN||ctx().TEACHER_TOKEN;button.disabled=true;const status=button.closest('article').querySelector('[data-makeup-status]');
    try{const r=await fetch(`/api/lab-exams/${encodeURIComponent(id)}/makeup`,{method:'POST',headers:{'X-User-Token':token},cache:'no-store',signal:AbortSignal.timeout(15000)});const d=await r.json();if(token!==(ctx().USER_TOKEN||ctx().TEACHER_TOKEN)||!button.isConnected)return;if(!r.ok||!d.ok)throw Error(d.error||'Request failed');button.textContent='Makeup / retest requested';if(status)status.textContent='Your teacher can approve the request when you are signed in and ready.';}
    catch(e){button.disabled=false;if(status)status.textContent=e.message;else alert(e.message);}
  });
  async function preview(data){
    if(previewBusy)return;previewBusy=true;const token=ctx().TEACHER_TOKEN;let identity;
    try{
      await window.LabExams.prepareDisplay();
      await window.EagleFeatures.load('eagleLab');
      if(token!==ctx().TEACHER_TOKEN)return;
      const response=await fetch('/api/exams/preview',{method:'POST',headers:{'Content-Type':'application/json','X-Teacher-Token':token},body:JSON.stringify({...data,clientId:window.LabExams.clientId()}),cache:'no-store',signal:AbortSignal.timeout(20000)});
      const result=await response.json();if(token!==ctx().TEACHER_TOKEN)return;
      if(!response.ok||!result.ok)throw Error(result.error||'Could not start preview');
      identity=result.assignment.id;
      const previous=[...document.querySelectorAll('.exam-builder,.lab-exam-dashboard')].map(el=>[el,el.hidden]);previous.forEach(([el])=>el.hidden=true);
      window.LabExams.onPreviewClosed=()=>{previous.forEach(([el,hidden])=>el.hidden=hidden);window.LabExams.onPreviewClosed=null;};
      await window.EagleLab.openReportById(identity,{...result.assignment,preview:true});
    }finally{
      previewBusy=false;
      if(!window.LabExams.isActive()){
        window.LabExams.releaseDisplay();window.LabExams.onPreviewClosed?.();
        if(identity&&token===ctx().TEACHER_TOKEN)await fetch('/api/exams/preview/'+identity,{method:'DELETE',headers:{'X-Teacher-Token':token},cache:'no-store'}).catch(()=>{});
      }
    }
  }
  window.addEventListener('eagle-context-updated',()=>{treePromise=null;});
  window.ExamUI={score,study,actions,card,tree,preview};
})();
