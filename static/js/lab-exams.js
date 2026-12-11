/* Exam focus monitoring and teacher attempt review. Server checks are authoritative. */
(function () {
  'use strict';
  const context = () => window.EagleIDE?.getContext?.() || {};
  const bytes = new Uint8Array(16);
  if(window.crypto?.getRandomValues)window.crypto.getRandomValues(bytes);
  else for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
  const clientId = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join(''); // tab marker, never an authentication credential
  let active = null, gate = null, checking = false, mounted = null, snapshot = null, identity = '', lastPoll = 0, ownsFullscreen = false, viewportTimer, timerInterval, serverOffset=0;
  const surfaces = new Map();
  const monotonic=()=>window.performance?.now?.()??Date.now();
  let clock={server:Date.now()/1000,local:monotonic()};
  const serverTime=()=>clock.server+(monotonic()-clock.local)/1000;
  const syncClock=result=>{if(Number.isFinite(result.serverNow))clock={server:result.serverNow,local:monotonic()};};
  let opening=null,focusTimer,nativeUntil=0,sessionEpoch=0,pauseRecord=null,recoveredPreviewToken='';
  const pausesEnabled=()=>active?.pauseOnViolation!==false;
  const studentToken = () => context().currentTeacher?.is_coteacher ? context().TEACHER_TOKEN : context().USER_TOKEN;
  const student = () => !!studentToken() && (!context().TEACHER_TOKEN || context().currentTeacher?.is_coteacher);
  const headers = () => ({'Content-Type':'application/json', [active?.preview?'X-Teacher-Token':'X-User-Token']:active?.preview?context().TEACHER_TOKEN:studentToken() || '', 'X-Exam-Client':clientId});
  const sessionPath=()=>active?.preview?`/api/exams/preview/${active.assignmentId}`:`/api/lab-exams/${active.assignmentId}/session`;
  const shortPaste = text => typeof text==='string' && [...text].length<=20;
  let completionKey='',completionChoice=true;
  function autocompleteEnabled(){
    const c=context(),teacher=!!c.TEACHER_TOKEN&&!c.currentTeacher?.is_coteacher,email=(teacher?c.currentTeacher:c.currentUser)?.email;
    const key=email?'eagle-exam-autocomplete:'+(teacher?'teacher:':'student:')+email.toLowerCase():'';
    if(key!==completionKey){completionKey=key;completionChoice=true;try{if(key)completionChoice=localStorage.getItem(key)!=='off';}catch{}}
    return completionChoice;
  }
  function setAutocompleteEnabled(value){
    autocompleteEnabled();completionChoice=!!value;
    try{if(completionKey)localStorage.setItem(completionKey,completionChoice?'on':'off');}catch{}
    window.dispatchEvent(new CustomEvent('eagle-exam-autocomplete-changed'));
  }
  const isIPad = () => /iPad/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const fullscreenRequired = () => !isIPad() && /Win/i.test(navigator.userAgentData?.platform || navigator.platform || '') && document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
  // iPad exposes no multitasking API. Compare the layout viewport with the screen,
  // not visualViewport (which shrinks for the keyboard and pinch zoom).
  function splitScreen() {
    if(!isIPad())return false;
    // Standard angles are relative to the device's natural orientation, which
    // need not be portrait. Safari's legacy angle is explicitly portrait-based.
    const landscape=typeof window.orientation==='number' ? Math.abs(window.orientation)%180===90 : screen.orientation?.type?.startsWith('landscape');
    const width=landscape ? Math.max(screen.width,screen.height) : screen.orientation?.type?.startsWith('portrait') ? Math.min(screen.width,screen.height) : screen.width;
    return width>0 && window.innerWidth>0 && window.innerWidth<width*.9;
  }
  async function prepareDisplay(enforce=true) {
    if(!enforce)return;
    if(splitScreen())throw Error('Expand Safari to the full screen before starting or resuming this exam.');
    if(fullscreenRequired() && !document.fullscreenElement){
      try {await document.documentElement.requestFullscreen();ownsFullscreen=true;}
      catch {throw Error('Open the exam again or click Return to exam to enter fullscreen. Fullscreen is required when supported on Windows.');}
    }
  }
  function releaseDisplay(force=false){if(ownsFullscreen || (force && /Win/i.test(navigator.userAgentData?.platform || navigator.platform || ''))){ownsFullscreen=false;if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});}}
  async function api(path, data, teacher=false) {
    const auth = teacher ? window.LabReportContent.headers() : headers();
    const response = await fetch(path, {method:data?'POST':'GET', headers:{...auth,'Content-Type':'application/json'}, ...(data?{body:JSON.stringify(data)}:{}), cache:'no-store', signal:AbortSignal.timeout(12000), keepalive:!!data && JSON.stringify(data).length < 60000});
    const result = await response.json();syncClock(result);
    if (!response.ok || !result.ok) {const error=Error(result.error || 'Exam request failed');error.status=response.status;throw error;}
    return result;
  }
  function draw() {
    document.body.classList.toggle('lab-exam-active', !!active);
    if (!active) {gate?.remove();gate=null;mounted?.classList.remove('lab-exam-paused');return;}
    fit();
    if (!gate) {
      gate=document.createElement('section');gate.className='lab-exam-gate';gate.setAttribute('role','alertdialog');gate.setAttribute('aria-label','Exam access');gate.setAttribute('aria-modal','true');gate.tabIndex=-1;gate.hidden=true;
      gate.innerHTML='<div><span class="lab-report-eyebrow">EXAM MODE</span><h2></h2><p role="status"></p><button class="btn run" type="button">Return to exam / check teacher approval</button><small>Keep this tab focused. Changing tabs, leaving this page, or losing connection pauses your attempt. Your teacher must approve resuming.</small></div>';
      gate.querySelector('button').onclick=async()=>{
        try {await window.EagleFeatures.load('eagleLab');await window.EagleLab.openReportById(active.assignmentId,{id:active.assignmentId,name:active.name,examMode:true,preview:active.preview,examPauseOnViolation:active.pauseOnViolation});}
        catch(e){gate.querySelector('p').textContent=e.message;}
      };
      gate.addEventListener('keydown',event=>{if(event.key==='Tab'){const buttons=[...gate.querySelectorAll('button')].filter(b=>!b.disabled&&!b.hidden);if(!buttons.length)return;const index=buttons.indexOf(document.activeElement),next=(index+(event.shiftKey?-1:1)+buttons.length)%buttons.length;event.preventDefault();buttons[next].focus();}});document.body.append(gate);
    }
    const gateWasHidden=gate.hidden;
    gate.querySelector('h2').textContent=active.name || 'Exam in progress';
    gate.querySelector('p').textContent=active.status==='starting'?'Opening your exam…':active.status==='paused' ? active.resumeAllowed?'Your teacher approved resuming. Return when ready.':'Paused · '+(active.reason || 'Ask your teacher to allow you to resume.') : 'Your exam must be completed before using other resources.';
    gate.querySelector('button').disabled=['starting','ending'].includes(active.status);
    gate.querySelector('button').textContent=active.preview?'Resume preview / test security':active.resumeAllowed?'Resume exam · teacher approved':'Return to exam / check teacher approval';
    gate.querySelector('small').textContent=active.preview?'Security triggered in this teacher preview. Resume to continue testing. Student attempts require teacher approval.':'Keep this tab focused. Changing tabs, leaving this page, or losing connection pauses your attempt. Your teacher must approve resuming.';
    let exit=gate.querySelector('[data-end-preview]');if(active.preview&&!exit){exit=document.createElement('button');exit.type='button';exit.dataset.endPreview='';exit.className='btn secondary';exit.textContent='End preview';exit.onclick=async()=>{try{await finished();const state=window.EagleLab?.getState();state?.report?.cancel();if(state)state.report=null;}catch(error){gate.querySelector('p').textContent=error.message;}};gate.firstElementChild.append(exit);}else if(!active.preview)exit?.remove();
    if(exit)exit.disabled=active.status==='ending';
    gate.hidden=!!mounted?.isConnected && active.status==='active';
    if(!gate.hidden&&gateWasHidden)requestAnimationFrame(()=>gate?.querySelector('button:not(:disabled)')?.focus());
    mounted?.classList.toggle('lab-exam-paused', active.status!=='active');
    window.dispatchEvent(new Event('eagle-exam-state-changed'));
    for(const [root] of surfaces){root.inert=active.status!=='active';root.classList.toggle('lab-exam-paused',active.status!=='active');}
  }
  function fit(){const v=window.visualViewport;if(v)for(const [key,value] of Object.entries({top:v.offsetTop,left:v.offsetLeft,width:v.width,height:v.height}))document.body.style.setProperty('--exam-view-'+key,value+'px');}
  async function begin(assignment) {
    const epoch=++sessionEpoch;
    const token=assignment.preview?context().TEACHER_TOKEN:studentToken();
    const previous=active;active={assignmentId:assignment.id,name:assignment.name,status:'starting',preview:!!assignment.preview};draw();
    const path=sessionPath(),pendingPause=pauseRecord?.assignmentId===assignment.id?pauseRecord:null;
    let result,ticket,cancel,cancelled=false;
    try{await prepareDisplay(assignment.examPauseOnViolation!==false);
      if(!assignment.preview&&!previous){
        cancel=document.createElement('button');cancel.type='button';cancel.className='btn secondary';cancel.textContent='Cancel waiting';cancel.onclick=()=>{cancelled=true;};gate?.firstElementChild?.append(cancel);
        let admission=await api('/api/lab-exams/'+assignment.id+'/admission',{action:'join',clientId});
        while(!admission.ready){if(cancelled||epoch!==sessionEpoch||token!==studentToken())throw Error('Exam start cancelled. No attempt was used.');gate.querySelector('p').textContent=`Waiting to start · queue position ${admission.position}. Your exam timer has not started.`;await new Promise(resolve=>setTimeout(resolve,admission.pollAfterMs||1500));admission=await api('/api/lab-exams/'+assignment.id+'/admission',{action:'poll',clientId,ticket:admission.ticket});}
        if(cancelled)throw Error('Exam start cancelled. No attempt was used.');ticket=admission.ticket;cancel.disabled=true;gate.querySelector('p').textContent='Opening your exam…';
        await prepareDisplay(assignment.examPauseOnViolation!==false);
        const ready=await api('/api/lab-exams/'+assignment.id+'/preflight');if(!ready.ready)throw Error(ready.checks.filter(c=>!c.ok).map(c=>c.name+' unavailable').join('; '));if(ready.coding&&!window.CodeMirror)throw Error('The code editor did not load. Refresh before starting; no attempt has been used.');
      }
      if(pendingPause&&!await pendingPause.promise)await api(path,pendingPause.payload);if(epoch!==sessionEpoch||token!==(assignment.preview?context().TEACHER_TOKEN:studentToken()))return false;result=await api(path,{action:'start',clientId,admissionTicket:ticket});
      if(result.queued)throw Error('Your start place expired. Open the exam again to join the queue.');}
    catch(error){if(epoch===sessionEpoch&&token===(assignment.preview?context().TEACHER_TOKEN:studentToken())){active=previous;draw();if(!active)releaseDisplay();}if(cancelled)return false;throw error;}
    finally{cancel?.remove();if(cancel&&!assignment.preview&&token===studentToken())api('/api/lab-exams/'+assignment.id+'/admission',{action:'cancel',clientId}).catch(()=>{});}
    if(epoch!==sessionEpoch||token!==(assignment.preview?context().TEACHER_TOKEN:studentToken()))return false;
    identity=token;active={assignmentId:assignment.id,name:assignment.name,preview:!!assignment.preview,...result.attempt};
    opening=result;
    if(active.status==='active')pauseRecord=null;
    serverOffset=result.serverNow*1000-Date.now();
    lastPoll=Date.now();
    draw();checkDisplay();return active.status==='active';
  }
  async function pause(reason) {
    if(!active || active.status!=='active')return;
    if(!pausesEnabled()&&reason!=='leave'&&!(active.preview&&reason==='pagehide'))return;
    sessionEpoch++;
    window.speechSynthesis?.cancel();
    for(const [root,config] of surfaces)if(root.isConnected)config.beforePause?.();
    active.status='paused';active.reason={hidden:'Browser tab hidden or app switched',blur:'Browser lost focus',leave:'Student left the exam',pagehide:'Page closed or navigated',offline:'Connection lost',split_screen:'Safari window no longer fills the screen (possible split screen)',fullscreen:'Student exited fullscreen',clipboard:'Clipboard restriction triggered'}[reason];
    context().stopLabReportRun?.();
    draw();
    releaseDisplay(true);
    const record={assignmentId:active.assignmentId,payload:{action:'pause',reason,clientId,...snapshot?.()}};
    record.promise=api(sessionPath(),record.payload).then(()=>true,()=>false);pauseRecord=record;
    await record.promise; // An immediate resume waits until the pause is durable.
  }
  async function recoverPreview() {
    const token=context().TEACHER_TOKEN;
    if(!token||context().currentTeacher?.is_coteacher||active||recoveredPreviewToken===token)return;
    const epoch=sessionEpoch;
    const response=await fetch('/api/exams/preview/session',{headers:{'X-Teacher-Token':token,'X-Exam-Client':clientId},cache:'no-store',signal:AbortSignal.timeout(12000)});
    const result=await response.json();
    if(!response.ok||!result.ok)throw Error(result.error||'Could not restore preview');
    if(epoch!==sessionEpoch||token!==context().TEACHER_TOKEN||active)return;
    recoveredPreviewToken=token;
    if(!result.exam)return;
    identity=token;active=result.exam;lastPoll=Date.now();draw();
  }
  async function poll() {
    if(checking || active?.status==='starting')return;
    if((!active||active.status==='active')&&Date.now()-lastPoll<7500)return;
    const epoch=sessionEpoch;
    if(active?.preview){checking=true;try{const result=await api(sessionPath(),{action:'heartbeat',clientId});if(epoch!==sessionEpoch||!active?.preview)return;lastPoll=Date.now();Object.assign(active,result.attempt);if(!['active','paused'].includes(active.status)){const state=window.EagleLab?.getState();state?.report?.cancel();if(state)state.report=null;finished();alert('Preview time ended. Score: '+Number(result.percent||0).toFixed(1)+'%'+(result.gradingPending?' · pending teacher grading':''));}else draw();}catch{if(epoch===sessionEpoch&&active?.status==='active')pause('offline');}finally{checking=false;}return;}
    if(!student()){if(context().TEACHER_TOKEN&&!active){checking=true;try{await recoverPreview();lastPoll=Date.now();}catch{}finally{checking=false;}}return;}
    checking=true;const token=studentToken();
    try {
      if(active?.status==='active' && mounted?.isConnected && (!pausesEnabled() || document.visibilityState==='visible' && (document.hasFocus()||Date.now()<nativeUntil))) {
        const result=await api(`/api/lab-exams/${active.assignmentId}/session`,{action:'heartbeat',clientId});
        if(epoch!==sessionEpoch||token!==studentToken())return;
        active={...active,...result.attempt};
        if(active.status==='active')await window.EagleLab?.getState?.().report?.refreshExam?.(active);
        if(!['active','paused'].includes(active.status)){const previous=active;finished();const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous.assignmentId){state.report.cancel();state.report=null;}restoreStudyAccess();return;}
      } else {
        const result=await api('/api/lab-exams/session');
        if(epoch!==sessionEpoch||token!==studentToken())return;
        if(!result.exam){const previous=active;finished();if(previous){const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous.assignmentId){state.report.cancel();state.report=null;}restoreStudyAccess();}}
        // A teacher resume must be explicitly claimed with start; never unlock
        // a paused editor merely because another tab owns an active lease.
        else if(!active || active.assignmentId!==result.exam.assignmentId)active=result.exam;
        else if(result.exam.status==='paused')active={...active,...result.exam};
      }
      lastPoll=Date.now();draw();
    } catch(error) {
      if(epoch!==sessionEpoch||token!==studentToken())return;
      if(error.status===403||error.status===409){
        try{const result=await api('/api/lab-exams/session');if(epoch!==sessionEpoch||token!==studentToken())return;
          if(!result.exam){const previous=active;finished();const state=window.EagleLab?.getState();if(state?.report?.assignmentId===previous?.assignmentId){state.report.cancel();state.report=null;}restoreStudyAccess();}
          else if(result.exam.status==='paused')active={...active,...result.exam};draw();
        }catch{if(active)pause('offline');}
      }else if(active && Date.now()-lastPoll>20000)pause('offline');
    }
    finally{checking=false;}
  }
  window.addEventListener('eagle-exam-content-updated',event=>{if(active?.assignmentId===event.detail?.assignmentId){lastPoll=0;poll();}});
  function mount(root,getSnapshot,{save=()=>Promise.resolve(true)}={}) {
    mounted=root;snapshot=getSnapshot;root.classList.add('lab-exam-document');draw();
    root.querySelectorAll('[data-report-print],[data-report-nav-toggle],[data-float-minimize],[data-float-restore],.lab-report-navigation').forEach(b=>b.remove());
    root.querySelectorAll('[data-report-close] span').forEach(label=>label.textContent='Pause and exit');
    root.querySelectorAll('[data-report-submit] span').forEach(label=>label.textContent='Submit exam');
    root.querySelectorAll('.lab-report-question-meta>span:first-child').forEach(label=>label.textContent=label.textContent.replace(/^Section /,'Question '));
    const disposeTools=window.ExamStudentTools?.mount(root,{assignmentId:active.assignmentId,attemptId:active.id,preview:active.preview});
    if(active?.deadlineAt){
      const timer=document.createElement('div');timer.className='exam-timer';timer.setAttribute('role','timer');timer.setAttribute('aria-label','Time remaining');
      (root.querySelector('[data-exam-timer-host]')||root.querySelector('.lab-report-page')).prepend(timer);
      let locked=false;const flushed=new Set(),announced=new Set();
      const warning=document.createElement('span');warning.className='sr-only';warning.setAttribute('role','status');timer.after(warning);
      const tick=()=>{
        if(!active||!root.isConnected)return;
        const now=active.incidentSince||serverTime(),left=Math.max(0,Math.ceil(active.deadlineAt-now));
        timer.textContent=active.incidentSince?'Classroom incident pause · time protected':`Time remaining · ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}${active.timeMultiplier>1?' · time ×'+active.timeMultiplier:''}`;
        timer.classList.toggle('is-low',left<=60&&!active.incidentSince);
        for(const threshold of [300,60,10])if(left<=threshold&&!announced.has(threshold)){announced.add(threshold);warning.textContent=left>=60?Math.ceil(left/60)+' minutes remaining':left+' seconds remaining';}
        for(const threshold of [10,5,2])if(left<=threshold&&left>0&&!flushed.has(threshold)&&active.status==='active'){flushed.add(threshold);save();}
        if(!active.incidentSince&&left===0){locked=true;root.querySelectorAll('[data-report-question]').forEach(el=>el.disabled=true);poll();}
        else if(locked&&active.status==='active'){locked=false;root.querySelectorAll('[data-report-question]').forEach(el=>el.disabled=false);window.dispatchEvent(new Event('eagle-exam-state-changed'));}
      };
      clearInterval(timerInterval);timerInterval=setInterval(tick,1000);tick();
    }
    function syncSpeech(){
      if(!active?.readAloud){root.querySelectorAll('.exam-speak,[data-speech-note]').forEach(el=>el.remove());window.speechSynthesis?.cancel();return;}
      if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){if(root.querySelector('[data-speech-note]'))return;const note=document.createElement('p');note.dataset.speechNote='';note.textContent='Read aloud is unavailable in this browser. Ask your teacher for assistance.';root.querySelector('.lab-report-page').prepend(note);}
      else root.querySelectorAll('.lab-report-prompt,.lab-report-options label>span').forEach(target=>{
        if(target.querySelector('.exam-speak'))return;const button=document.createElement('button');button.type='button';button.className='exam-speak';button.title='Read aloud';button.setAttribute('aria-label','Read '+(target.matches('.lab-report-prompt')?'question':'answer option')+' aloud');
        button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 5 6 9H3v6h3l5 4zM15 8c3 2 3 6 0 8m3-11c5 4 5 10 0 14"/></svg>';
        const text=target.textContent;
        button.onclick=event=>{event.preventDefault();event.stopPropagation();if(active?.status!=='active')return;window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.lang=document.documentElement.lang||'en-US';const voices=speechSynthesis.getVoices();utterance.voice=voices.find(v=>v.localService&&v.lang.startsWith(utterance.lang.split('-')[0]))||null;utterance.onerror=e=>{if(!['interrupted','canceled'].includes(e.error)){button.title='Read aloud unavailable. Check device speech settings.';button.setAttribute('aria-label',button.title);}};speechSynthesis.speak(utterance);};
        target.append(button);
      });
    }
    window.addEventListener('eagle-exam-state-changed',syncSpeech);syncSpeech();
    return()=>{window.removeEventListener('eagle-exam-state-changed',syncSpeech);disposeTools?.();clearInterval(timerInterval);window.speechSynthesis?.cancel();if(mounted===root){mounted=null;snapshot=null;draw();}};
  }
  async function restoreStudyAccess(){await context().refreshClassSelection?.();if(window.EagleLab?.refreshAfterExam)window.EagleLab.refreshAfterExam();else window.EagleLabAccess?.refresh?.(null,true);}
  async function finished({abandon=false}={}) {
    sessionEpoch++;
    if(active?.preview&&!abandon){
      const id=active.assignmentId,previous=active.status;active.status='ending';draw();
      try{const response=await fetch(`/api/exams/preview/${id}`,{method:'DELETE',headers:headers(),cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok&&![403,404].includes(response.status))throw Error('Could not end the preview. Keep this page open and try End preview again.');}
      catch(error){if(active?.assignmentId===id){active.status=previous;draw();}throw error;}
      window.LabExams.onPreviewClosed?.();
    }
    clearTimeout(focusTimer);opening=null;pauseRecord=null;clearInterval(timerInterval);window.speechSynthesis?.cancel();const wasExam=!!active;active=null;mounted=null;snapshot=null;surfaces.clear();draw();releaseDisplay(wasExam);
  }
  function registerSurface(root,config){
    if(!active||active.status!=='active'||config.assignmentId!==active.assignmentId||!mounted?.isConnected)throw Error('Reopen this diagram from the active exam question.');
    root.classList.add('lab-exam-surface');surfaces.set(root,config);
    return()=>{surfaces.delete(root);root.classList.remove('lab-exam-surface');};
  }
  function ownsTarget(target){return active?.status==='active' && !!mounted?.isConnected && (mounted.contains(target) || [...surfaces.keys()].some(root=>root.isConnected&&root.contains(target)));}
  function blockInput(event) {
    if(!active)return;
    if(['paste','drop','copy','cut','selectstart'].includes(event.type)) {
      if(ownsTarget(event.target)&&((event.type==='selectstart'&&event.target.closest?.('input,textarea,[contenteditable]'))||['copy','cut','selectstart'].includes(event.type)&&event.target.closest?.('.lab-coding,.diagram-source-editor')))return;
      if(event.type==='paste' && shortPaste(event.clipboardData?.getData('text/plain')))return;
      event.preventDefault();
      if(active.preview&&['paste','drop'].includes(event.type))pause('clipboard');
    } else if(event.type==='beforeinput') {
      // Replacement text is autocorrect, spellcheck or a keyboard suggestion,
      // not clipboard input. Cancelling it can erase the original iPad word.
      const type=event.inputType || '';
      if(/insertFromDrop/.test(type) || (/insertFromPaste/.test(type) && !shortPaste(event.dataTransfer?.getData('text/plain') ?? event.data) && (event.dataTransfer || event.data!=null))){event.preventDefault();if(active.preview)pause('clipboard');}
    }
  }
  function checkDisplay(){if(active?.status==='active'&&pausesEnabled()){if(splitScreen())pause('split_screen');else if(fullscreenRequired()&&!document.fullscreenElement)pause('fullscreen');}}
  function focusLost(){
    clearTimeout(focusTimer);
    focusTimer=setTimeout(()=>{
      if(!active||active.status!=='active'||document.hasFocus())return;
      if(document.hidden)return pause('hidden');
      if(Date.now()<nativeUntil){focusLost();return;}
      pause('blur');
    },800);
  }
  document.addEventListener('pointerdown',event=>{if(ownsTarget(event.target)&&event.target.closest?.('select,input[type=file],[data-upload-image]'))nativeUntil=Date.now()+10000;},true);
  document.addEventListener('keydown',event=>{if(ownsTarget(event.target)&&event.target.closest?.('select')&&[' ','Enter','ArrowDown','ArrowUp'].includes(event.key))nativeUntil=Date.now()+10000;},true);
  document.addEventListener('contextmenu',event=>{if(ownsTarget(event.target)&&event.target.closest?.('textarea,input:not([type=checkbox]):not([type=radio]),.CodeMirror'))nativeUntil=Date.now()+10000;else if(active)event.preventDefault();},true);
  ['paste','drop','copy','cut','selectstart','beforeinput'].forEach(type=>document.addEventListener(type,blockInput,true));
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause('hidden');});
  window.addEventListener('blur',focusLost);
  window.addEventListener('focus',()=>{clearTimeout(focusTimer);nativeUntil=0;if(active?.status==='paused')poll();});
  window.addEventListener('pagehide',()=>pause('pagehide'));
  window.addEventListener('offline',()=>{setTimeout(()=>{if(navigator.onLine===false)pause('offline');},4000);});
  window.addEventListener('resize',()=>{clearTimeout(viewportTimer);viewportTimer=setTimeout(checkDisplay,400);});
  window.addEventListener('orientationchange',()=>{clearTimeout(viewportTimer);viewportTimer=setTimeout(checkDisplay,600);});
  document.addEventListener('fullscreenchange',checkDisplay);
  window.visualViewport?.addEventListener('resize',fit);window.visualViewport?.addEventListener('scroll',fit);
  document.addEventListener('click',event=>{
    if(!active || !mounted?.isConnected || active.status!=='active')return;
    const control=event.target.closest?.('button,a,select,[role=tab]');
    if(control && !ownsTarget(control) && !(control.closest('.eagle-completion-popup')&&ownsTarget(document.activeElement))){event.preventDefault();event.stopImmediatePropagation();pause('navigation');}
  },true);
  window.addEventListener('eagle-context-updated',()=>{
    const next=(active?.preview?context().TEACHER_TOKEN:studentToken())||'';
    if(next!==identity){identity=next;finished({abandon:true});if(next)poll();}
  });
  setInterval(poll,2000);
  setTimeout(poll,0);

  const teacherReview = assignment => window.EagleFeatures.openExamDashboard(assignment);
  window.LabExams={attempt:()=>active?{id:active.id,assignmentId:active.assignmentId,status:active.status,deadlineAt:active.deadlineAt,contentRevision:active.contentRevision||0}:null,recoverPreview,autocompleteEnabled,setAutocompleteEnabled,prepareDisplay,releaseDisplay,begin,pause,mount,finished,registerSurface,teacherReview,shortPaste,ownsTarget,takeOpening:()=>{const value=opening;opening=null;return value;},confirm:message=>window.ExamStudentTools.confirm(mounted,message),confirmAction:action=>window.ExamStudentTools.confirmTagged(mounted,action),headers:()=>active?{'X-Exam-Client':clientId}:{},clientId:()=>clientId,isActive:()=>!!active,isPaused:()=>!!active&&active.status!=='active'};
})();
