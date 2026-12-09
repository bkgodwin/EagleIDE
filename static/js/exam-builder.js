/* Dedicated teacher exam authoring. Keys stay in authenticated authoring APIs. */
(function () {
  'use strict';
  const ctx=()=>window.EagleIDE?.getContext?.()||{};
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const newId=()=>{const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);return 'q'+Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');};
  const display=q=>['text_box','image','video','diagram'].includes(q.type);
  const formats=[['multiple_choice','Multiple choice','One or several correct options'],['written','Written response','Short answer or extended analysis'],['coding_response','Coding response','Editable code with an isolated Shell'],['fill_blank','Fill in the blank','Automatically matched accepted answers'],['procedure','Checklist','A sequence of required steps'],['diagram_response','Diagram response','Create or complete a diagram'],['image_upload','Image response','Upload a photograph or illustration'],['text_box','Instructions','A shared block of text'],['diagram','Reference diagram','A diagram students can inspect'],['image','Image','An uploaded image'],['video','Video','An uploaded demonstration']];
  let mounted=null;
  async function api(path,data){
    const token=ctx().TEACHER_TOKEN;
    const response=await fetch(path,{method:data?'POST':'GET',headers:{'X-Teacher-Token':token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{}),cache:'no-store',signal:AbortSignal.timeout(20000)});
    const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'Request failed');
    if(token!==ctx().TEACHER_TOKEN)throw Error('Your account changed. Reopen the exam builder.');return result;
  }
  async function open(existing=null,{classId='',onSaved=()=>{}}={}){
    await window.EagleFeatures.load('eagleLab');
    if(mounted)return;
    const original=ctx().TEACHER_TOKEN;
    if(!original)return;
    const state=structuredClone(existing||{name:'',task:'',targetClassId:classId,examDate:'',examQuestionCount:0,examTimeLimitMinutes:0,quiz:{questions:[]}});
    const questions=state.quiz.questions, counter={value:1},batchId=newId().slice(1);
    const selectedClasses=new Set([state.targetClassId||classId||(ctx().teacherClasses||[])[0]?.id].filter(Boolean));
    let dirty=false,busy=false,archiveSequence=0,archiveTimer,archiveSaveTimer,archivePending=Promise.resolve();
    const page=document.createElement('section');page.className='exam-builder';page.setAttribute('aria-label','Exam builder');mounted=page;
    const previousFocus=document.activeElement;
    page.innerHTML=`<header class="exam-builder-header"><div><span class="exam-eyebrow">ASSESSMENT STUDIO</span><h1>${existing?'Edit exam':'Create an exam'}</h1></div><div><span data-save-state role="status">Private draft</span><button class="btn secondary" data-close type="button">Back to assignments</button><button class="btn secondary" data-preview type="button">Preview / test exam</button><button class="btn run" data-save type="button">Save exam</button></div></header>
      <div class="exam-builder-layout"><aside class="exam-builder-sidebar"><h2>Exam settings</h2><label>Exam name<input data-name maxlength="180" value="${esc(state.name)}" placeholder="e.g. Python foundations"></label><label>Exam topics<textarea data-topics rows="4" maxlength="4000" required placeholder="e.g. Python, or Python encapsulation">${esc(state.examTopics||'')}</textarea></label><small>One topic per line or separated by commas. Broad subjects and specific skills both work. Required before adding questions.</small><label>Default question points<input data-default-points type="number" min="1" max="10000" step="1" value="${esc(state.examDefaultPoints||1)}"></label><fieldset class="exam-class-picker"><legend>Assign to classes</legend>${(ctx().teacherClasses||[]).map(c=>`<label><input type="checkbox" data-exam-class="${esc(c.id)}" ${selectedClasses.has(c.id)?'checked':''} ${existing&&c.id===state.targetClassId?'disabled':''}> ${esc(c.name)}</label>`).join('')}</fieldset><small>Each selected class gets its own exam, schedule card and dashboard. Edit each copy separately after saving.</small><label>Question authoring class<select data-class></select></label><label>Exam Date<input data-date type="date" value="${esc(state.examDate)}" required></label><label>Questions per attempt<input data-count type="number" min="0" max="200" step="1" value="${esc(state.examQuestionCount||0)}"></label><small>0 gives every response question. Starred questions always count toward this number. Instructions are included for everyone.</small><label>Time limit · minutes<input data-time type="number" min="0" max="480" step="1" value="${esc(state.examTimeLimitMinutes||0)}"></label><small>0 is untimed. Roster time multipliers apply automatically. The timer runs continuously after Start, including pauses.</small><details class="exam-study-picker"><summary>Study materials · wiki pages</summary><p>Choose pages or entire folders. Students see these as study links. These materials are not sent to AI.</p><div data-study-picker>Loading wiki pages…</div></details><label class="exam-security-toggle"><input type="checkbox" data-pause-on-violation ${state.examPauseOnViolation!==false?'checked':''}> Pause on security violations</label><small>Keep enabled for assessed exams. Disable for practice: focus changes will not pause, while account, access, tab, timer and clipboard checks remain enforced.</small><div class="exam-security-note"><strong>Teacher-controlled access</strong><p>Saving schedules the exam. Open it from the Exam dashboard when students may start. Questions and options are shuffled on every attempt.</p></div></aside>
      <main class="exam-builder-main"><label>Student instructions<textarea data-task rows="3" maxlength="20000" placeholder="What should students know before beginning?">${esc(state.task)}</textarea></label><div class="exam-pool-heading"><div><span class="exam-eyebrow">QUESTION POOL</span><h2 data-pool-summary></h2></div><span>Points set the weight · grades use percentages</span></div><div data-pool></div></main>
      <aside class="exam-builder-add"><div class="exam-add-tabs"><button type="button" data-tab="formats" aria-pressed="true">Add question</button><button type="button" data-tab="archive" aria-pressed="false">Question archive</button></div><div data-formats><button type="button" class="btn run exam-bulk-launch" data-bulk-open>Build questions in bulk with AI</button>${formats.map(([type,title,help])=>`<button type="button" class="exam-format" data-format="${type}"><strong>${title}<span aria-hidden="true">＋</span></strong><small>${help}</small></button>`).join('')}</div><div data-archive hidden><label>Search your questions<input type="search" data-search placeholder="Search wording, code, or format"></label><label>Filter by class<select data-archive-class><option value="">All classes</option><option value="unclassified">Class not recorded</option></select></label><p class="exam-archive-note">Saved questions are reusable across your exams. Each exam keeps its own copy.</p><div data-archive-results></div></div></aside></div>`;
    document.body.append(page);
    const background=[...document.body.children].filter(el=>el!==page&&!['SCRIPT','STYLE','LINK'].includes(el.tagName)).map(el=>[el,el.inert]);
    background.forEach(([el])=>el.inert=true);
    const status=page.querySelector('[data-save-state]');
    const materials=new Set(state.examStudyMaterials||[]);
    const authoring=()=>({name:page.querySelector('[data-name]').value.trim(),examTopics:page.querySelector('[data-topics]').value.trim(),examDefaultPoints:Number(page.querySelector('[data-default-points]').value)});
    function syncClasses(){const select=page.querySelector('[data-class]'),value=select.value;select.innerHTML=(ctx().teacherClasses||[]).filter(c=>selectedClasses.has(c.id)).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');if(selectedClasses.has(value))select.value=value;}
    syncClasses();
    page.querySelectorAll('[data-exam-class]').forEach(input=>input.onchange=()=>{if(input.checked)selectedClasses.add(input.dataset.examClass);else selectedClasses.delete(input.dataset.examClass);syncClasses();changed();});
    function ready(){if(!selectedClasses.size){status.textContent='Select at least one class.';return false;}const data=authoring();if(!data.name||!data.examTopics){status.textContent='Enter an exam name and topics before creating questions.';page.querySelector(!data.name?'[data-name]':'[data-topics]').focus();return false;}if(!Number.isInteger(data.examDefaultPoints)||data.examDefaultPoints<1||data.examDefaultPoints>10000){status.textContent='Default points must be 1–10,000.';return false;}return true;}
    window.ExamUI.tree().then(tree=>{if(!page.isConnected)return;const host=page.querySelector('[data-study-picker]');function nodes(items,covered=false){return items.filter(n=>['page','folder'].includes(n.kind)).map(n=>`<div class="exam-study-node"><label><input type="checkbox" data-study-id="${esc(n.id)}" data-study-kind="${n.kind}" ${covered||materials.has(n.id)?'checked':''}> ${esc(n.title)}</label>${n.kind==='folder'?`<details><summary>Pages in folder</summary>${nodes(n.children||[],covered||materials.has(n.id))}</details>`:''}</div>`).join('');}host.innerHTML=nodes(tree)||'No published wiki pages.';host.onchange=e=>{const id=e.target.dataset.studyId;if(!id)return;if(e.target.dataset.studyKind==='folder')e.target.closest('.exam-study-node').querySelectorAll('input').forEach(input=>input.checked=e.target.checked);
      function selection(node){const input=node.querySelector(':scope>label>input');if(input.dataset.studyKind==='page')return {all:input.checked,any:input.checked,ids:input.checked?[input.dataset.studyId]:[]};const children=[...node.querySelectorAll(':scope>details>.exam-study-node')].map(selection),all=children.length>0&&children.every(c=>c.all),any=children.some(c=>c.any);input.checked=all;input.indeterminate=any&&!all;return {all,any,ids:all?[input.dataset.studyId]:children.flatMap(c=>c.ids)};}
      materials.clear();[...host.querySelectorAll(':scope>.exam-study-node')].flatMap(node=>selection(node).ids).forEach(id=>materials.add(id));changed();};}).catch(e=>{if(page.isConnected)page.querySelector('[data-study-picker]').textContent=e.message;});
    function persistArchive(){clearTimeout(archiveSaveTimer);archiveSaveTimer=null;const payload={...authoring(),classId:page.querySelector('[data-class]').value,quiz:{questions:structuredClone(questions)}};archivePending=archivePending.catch(()=>{}).then(()=>api('/api/exams/questions',payload));archivePending.catch(e=>{if(page.isConnected)status.textContent='Archive: '+e.message+' Your draft is retained.';});return archivePending;}
    function changed(){dirty=true;status.textContent='Unsaved changes';clearTimeout(archiveSaveTimer);if(questions.some(q=>!display(q)))archiveSaveTimer=setTimeout(persistArchive,500);}
    function close(force=false){if(!force&&dirty&&!confirm('Discard unsaved exam changes?'))return;clearTimeout(archiveTimer);clearTimeout(archiveSaveTimer);page.remove();mounted=null;background.forEach(([el,inert])=>el.inert=inert);window.removeEventListener('eagle-context-updated',contextChanged);window.removeEventListener('beforeunload',unload);previousFocus?.focus();}
    function contextChanged(){if(original!==ctx().TEACHER_TOKEN)close(true);}
    function unload(event){if(dirty){event.preventDefault();event.returnValue='';}}
    window.addEventListener('eagle-context-updated',contextChanged);window.addEventListener('beforeunload',unload);
    page.querySelector('[data-close]').onclick=()=>close();
    page.addEventListener('input',event=>{if(!event.target.matches('[data-search],[data-archive-class]'))changed();});
    page.querySelectorAll('[data-count],[data-time]').forEach(el=>el.disabled=Object.values(existing?.examStudents||{}).some(s=>s.attempts?.length));
    // Attempt evidence is immutable; copying starts a fresh editable exam.
    const frozen=Object.values(existing?.examStudents||{}).some(s=>s.attempts?.length);
    if(frozen)status.textContent='Attempts have started. Copy this exam to change its questions or timing.';
    function edit(index,version=-1){
      if(frozen||!ready())return;
      const question=questions[index];
      const draft=[structuredClone(version<0?question:question.versions[version])];
      delete draft[0].versions;
      window.LabReportEditor.open({questions:draft,index:0,counter,classId:page.querySelector('[data-class]').value,assignmentId:existing?.id||'',exam:true,examContext:authoring(),onChange:()=>{
        if(!page.isConnected)return;
        if(version<0)questions[index]={...draft[0],id:question.id,versions:question.versions||[],required:question.required||false};
        else question.versions[version]=draft[0];
        changed();render();
      }});
    }
    function render(){
      const count=questions.filter(q=>!display(q)).length,starred=questions.filter(q=>q.required&&!display(q)).length;
      page.querySelector('[data-pool-summary]').textContent=`${count} questions · ${starred} mandatory`;
      page.querySelector('[data-pool]').innerHTML=questions.length?questions.map((q,i)=>`<article class="exam-pool-card"><header><span class="exam-question-number">${i+1}</span><div><span class="exam-eyebrow">${esc(formats.find(f=>f[0]===q.type)?.[1]||q.type)}</span><h3>${esc(q.question||'Untitled item')}</h3></div>${!display(q)?`<button type="button" data-star="${i}" aria-pressed="${!!q.required}" aria-label="Mandatory question ${i+1}" title="Always include this question">${q.required?'★':'☆'}</button>`:''}</header>${q.codeSnippet?window.LabReportContent.codeBlock(q.codeSnippet,q.codeLanguage):''}<footer><span>${display(q)?'Shown to everyone':`${q.points} weight · ${(q.versions?.length||0)+1} version${q.versions?.length?'s':''}`}</span><div><button type="button" data-edit="${i}">Edit</button>${!display(q)?`<button type="button" data-version="${i}">+ Version</button>${window.ExamQuestionAI?.supported(q.type)?`<button type="button" data-remix="${i}">Remix with AI</button>`:''}`:''}<button type="button" data-remove="${i}" aria-label="Remove question ${i+1}">Remove</button></div></footer>${q.versions?.length?`<div class="exam-version-list">${q.versions.map((v,n)=>`<div><button type="button" data-edit-version="${i}:${n}">Version ${n+2} · ${esc(v.question.slice(0,90))}</button><button type="button" data-remove-version="${i}:${n}" aria-label="Remove version ${n+2}">×</button></div>`).join('')}<small>Students receive one version at random for each selected question.</small></div>`:''}</article>`).join(''):'<div class="exam-pool-empty"><span aria-hidden="true">▤</span><h3>Build your question pool</h3><p>Choose a format to write your first question, or reuse a question from your archive.</p></div>';
      page.querySelectorAll('[data-star]').forEach(b=>b.onclick=()=>{questions[b.dataset.star].required=!questions[b.dataset.star].required;changed();render();});
      page.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>edit(Number(b.dataset.edit)));
      page.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{if(confirm('Remove this question and its versions from this exam?')){questions.splice(Number(b.dataset.remove),1);changed();render();}});
      page.querySelectorAll('[data-version]').forEach(b=>b.onclick=()=>{if(!ready())return;const i=Number(b.dataset.version),q=questions[i];if((q.versions?.length||0)>=11){status.textContent='Use at most 12 versions.';return;}const draft=[structuredClone(q)];delete draft[0].versions;window.LabReportEditor.open({questions:draft,index:0,counter,classId:page.querySelector('[data-class]').value,exam:true,examContext:authoring(),onChange:()=>{if(page.isConnected){(q.versions||=[]).push(draft[0]);changed();render();}}});});
      page.querySelectorAll('[data-remix]').forEach(b=>b.onclick=()=>{if(!ready())return;const q=questions[Number(b.dataset.remix)];if((q.versions?.length||0)>=11){status.textContent='Use at most 12 versions.';return;}window.ExamQuestionAI.open({...authoring(),type:q.type,classId:page.querySelector('[data-class]').value,source:q,onAccept:proposal=>{if(page.isConnected){(q.versions||=[]).push({...proposal,id:q.id});changed();render();}}});});
      page.querySelectorAll('[data-edit-version]').forEach(b=>b.onclick=()=>edit(...b.dataset.editVersion.split(':').map(Number)));
      page.querySelectorAll('[data-remove-version]').forEach(b=>b.onclick=()=>{const [i,n]=b.dataset.removeVersion.split(':').map(Number);questions[i].versions.splice(n,1);changed();render();});
      if(frozen)page.querySelectorAll('[data-pool] button,[data-format],[data-bulk-open]').forEach(b=>b.disabled=true);
    }
    page.querySelectorAll('[data-format]').forEach(b=>b.onclick=()=>{
      if(!ready())return;
      if(questions.length>=200){status.textContent='Use at most 200 pool items.';return;}
      const draft=[{id:newId(),type:b.dataset.format,question:'',points:authoring().examDefaultPoints}];
      window.LabReportEditor.open({questions:draft,index:0,counter,classId:page.querySelector('[data-class]').value,exam:true,examContext:authoring(),onChange:()=>{if(page.isConnected){questions.push(draft[0]);changed();render();}}});
    });
    page.querySelector('[data-bulk-open]').onclick=()=>{if(frozen||!ready())return;if(questions.length>=200){status.textContent='Use at most 200 pool items.';return;}window.ExamBulkBuilder.open({...authoring(),classId:page.querySelector('[data-class]').value,remaining:200-questions.length,avoidQuestions:questions.filter(q=>!display(q)).slice(-50).map(q=>q.question.slice(0,400)),onAccept:proposal=>{if(!page.isConnected||frozen||questions.length>=200)return false;questions.push({...proposal,id:newId(),required:false});changed();render();return true;}});};
    async function searchArchive(){
      const seq=++archiveSequence,results=page.querySelector('[data-archive-results]'),filter=page.querySelector('[data-archive-class]');results.textContent='Loading questions…';
      try{if(archiveSaveTimer)await persistArchive();else await archivePending;const selected=filter.value,result=await api('/api/exams/questions?q='+encodeURIComponent(page.querySelector('[data-search]').value)+'&classId='+encodeURIComponent(selected));if(!page.isConnected||seq!==archiveSequence)return;
        filter.innerHTML='<option value="">All classes</option><option value="unclassified">Class not recorded</option>'+(result.classes||[]).map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');filter.value=selected;
        results.innerHTML=result.questions.length?result.questions.map((q,i)=>`<button type="button" class="exam-format" data-reuse="${i}"><strong>${esc(q.question.slice(0,160))}</strong><small>${esc(q.type.replaceAll('_',' '))} · ${(q.versions?.length||0)+1} versions · Add to pool</small><small>Made for: ${esc(q.archiveClasses?.map(c=>c.name).join(', ')||'Class not recorded')}</small></button>`).join(''):'<p>No matching questions.</p>';
        results.querySelectorAll('[data-reuse]').forEach(b=>{b.disabled=frozen;b.onclick=()=>{if(!ready()||questions.length>=200)return;const copy=structuredClone(result.questions[b.dataset.reuse]);delete copy.archiveClasses;delete copy.archiveId;questions.push({...copy,id:newId(),required:false});changed();render();};});
      }catch(e){if(page.isConnected&&seq===archiveSequence)results.textContent=e.message;}
    }
    page.querySelector('[data-archive-class]').onchange=searchArchive;
    page.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{page.querySelectorAll('[data-tab]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));page.querySelector('[data-formats]').hidden=b.dataset.tab!=='formats';page.querySelector('[data-archive]').hidden=b.dataset.tab!=='archive';if(b.dataset.tab==='archive')searchArchive();});
    page.querySelector('[data-search]').oninput=()=>{clearTimeout(archiveTimer);archiveTimer=setTimeout(searchArchive,250);};
    function payload(){return {assignmentType:'exam',examMode:true,...authoring(),task:page.querySelector('[data-task]').value,classId:page.querySelector('[data-class]').value,classIds:[...selectedClasses],batchId,examDate:page.querySelector('[data-date]').value,examQuestionCount:Number(page.querySelector('[data-count]').value),examTimeLimitMinutes:Number(page.querySelector('[data-time]').value),examPauseOnViolation:page.querySelector('[data-pause-on-violation]').checked,examStudyMaterials:[...materials],quiz:{questions},allowFileSubmission:false,maxScore:0,...(existing?{assignmentId:existing.id}:{active:true})};}
    page.querySelector('[data-preview]').onclick=async()=>{if(busy||!ready())return;try{await window.LabExams.prepareDisplay();if(archiveSaveTimer)await persistArchive().catch(()=>{});else await archivePending.catch(()=>{});await window.ExamUI.preview({...payload(),assignmentId:undefined});status.textContent=dirty?'Unsaved changes':'Private draft';}catch(e){window.LabExams.releaseDisplay();status.textContent=e.message;}};
    page.querySelector('[data-save]').onclick=async()=>{
      if(busy||!ready())return;busy=true;page.querySelector('[data-save]').disabled=true;status.textContent='Saving…';
      const data=payload();
      try{await api('/api/exams/save',data);if(!page.isConnected)return;dirty=false;await onSaved();close(true);}catch(e){status.textContent=e.message;}finally{busy=false;if(page.isConnected)page.querySelector('[data-save]').disabled=false;}
    };
    render();page.querySelector('[data-name]').focus();
  }
  window.ExamBuilder={open};
})();
