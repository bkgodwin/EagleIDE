/* Authoring policies, sections and portable packages. Plain global scripts. */
(function(){
  'use strict';
  const context=()=>window.EagleIDE?.getContext?.()||{};
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const id=()=>[...crypto.getRandomValues(new Uint8Array(12))].map(v=>v.toString(16).padStart(2,'0')).join('');
  async function api(path,data,method){
    const token=context().TEACHER_TOKEN;
    const response=await fetch(path,{method:method||(data?'POST':'GET'),headers:{'X-Teacher-Token':token,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{}),cache:'no-store',signal:AbortSignal.timeout(120000)});
    const result=await response.json();if(token!==context().TEACHER_TOKEN)throw Error('Account changed');if(!response.ok||!result.ok)throw Error(result.error||'Exam request failed');return result;
  }
  function download(value,name,mime='application/json'){
    const url=URL.createObjectURL(new Blob([typeof value==='string'?value:JSON.stringify(value)],{type:mime})),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function localDate(value){if(!value)return'';const date=new Date(value);return Number.isNaN(date.getTime())?'':new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);}
  function iso(value){if(!value)return'';const date=new Date(value);if(Number.isNaN(date.getTime()))throw Error('Choose a valid opening/closing time');return date.toISOString();}
  function builder(page,{state,questions,payload,changed,status,frozen}){
    const settings={scorePolicy:'automatic',attemptPolicy:'highest',opensAt:'',closesAt:'',avoidRepeats:false,...state.examSettings};
    const sections=structuredClone(state.examSections||[]),host=document.createElement('details');host.className='exam-policy-editor';
    host.innerHTML=`<summary>Availability, scoring &amp; sections</summary><p>The Exam Date is a calendar card. These availability times govern actual access after the teacher opens the exam.</p><label>Open no earlier than<input data-policy-open type="datetime-local" value="${esc(localDate(settings.opensAt))}"></label><label>No new starts after<input data-policy-close type="datetime-local" value="${esc(localDate(settings.closesAt))}"></label><label>Score visibility<select data-policy-score><option value="automatic">Show final/provisional scores automatically</option><option value="manual">Hide scores until teacher release</option></select></label><label>Recorded retake grade<select data-policy-attempt><option value="highest">Highest graded attempt</option><option value="latest">Latest graded attempt</option><option value="average">Average of graded attempts</option></select></label><label class="exam-ai-check"><input type="checkbox" data-policy-repeat ${settings.avoidRepeats?'checked':''}> Prefer unused questions and variants on retakes</label><small>Mandatory questions remain included. Repeats are possible once a pool is exhausted.</small><h3>Sections &amp; balanced draws</h3><p>Group shared passages, diagrams and dependent questions. Use a zero draw to include the whole section. Assign each question in its editor; questions outside sections form their own pool.</p><div data-section-rows></div><button class="btn secondary" type="button" data-add-section>Add section</button><small>Use separate sections for topic/difficulty quotas. Keep dependent questions in an all-question section.</small>`;
    page.querySelector('.exam-builder-sidebar').append(host);host.querySelector('[data-policy-score]').value=settings.scorePolicy;host.querySelector('[data-policy-attempt]').value=settings.attemptPolicy;
    host.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',changed));
    function renderSections(){
      const rows=host.querySelector('[data-section-rows]');rows.innerHTML=sections.map((s,i)=>`<div class="exam-section-row"><label>Section title<input data-section-title="${i}" maxlength="180" value="${esc(s.title)}"></label><label>Questions to draw<input data-section-draw="${i}" type="number" min="0" max="200" value="${s.draw||0}"></label><label class="exam-ai-check"><input data-section-shuffle="${i}" type="checkbox" ${s.shuffle!==false?'checked':''}> Shuffle within section</label><button type="button" class="btn secondary" data-section-up="${i}" ${i===0?'disabled':''}>Move up</button><button type="button" class="btn secondary" data-section-remove="${i}">Remove</button></div>`).join('');
      rows.querySelectorAll('[data-section-title]').forEach(el=>el.oninput=()=>{sections[Number(el.dataset.sectionTitle)].title=el.value;changed();});
      rows.querySelectorAll('[data-section-draw]').forEach(el=>el.oninput=()=>{sections[Number(el.dataset.sectionDraw)].draw=Number(el.value);changed();});
      rows.querySelectorAll('[data-section-shuffle]').forEach(el=>el.onchange=()=>{sections[Number(el.dataset.sectionShuffle)].shuffle=el.checked;changed();});
      rows.querySelectorAll('[data-section-up]').forEach(el=>el.onclick=()=>{const i=Number(el.dataset.sectionUp);[sections[i-1],sections[i]]=[sections[i],sections[i-1]];changed();renderSections();});
      rows.querySelectorAll('[data-section-remove]').forEach(el=>el.onclick=()=>{const index=Number(el.dataset.sectionRemove),section=sections[index];if(!confirm('Remove this section? Its questions return to the unassigned pool.'))return;questions.forEach(q=>{if(q.sectionId===section.id)delete q.sectionId;});sections.splice(index,1);changed();renderSections();});
      if(frozen)rows.querySelectorAll('input,button').forEach(el=>el.disabled=true);
    }
    host.querySelector('[data-add-section]').disabled=!!frozen;host.querySelector('[data-add-section]').onclick=()=>{if(sections.length>=30){status.textContent='Use at most 30 sections.';return;}sections.push({id:id(),title:'New section',draw:0,shuffle:true});changed();renderSections();};renderSections();
    const tools=document.createElement('div');tools.className='exam-package-tools';tools.innerHTML='<button class="btn secondary" type="button" data-package-export>Export exam package</button><button class="btn secondary" type="button" data-package-import>Import package · replace draft</button><input type="file" accept="application/json,.json" data-package-file hidden>';
    page.querySelector('.exam-builder-header').append(tools);
    tools.querySelector('[data-package-export]').onclick=async event=>{event.target.disabled=true;try{const result=await api('/api/exams/package',{...payload()});download(result.package,'exam-package.json');status.textContent='Portable exam and referenced media exported. No student records are included.';}catch(error){status.textContent=error.message;}finally{event.target.disabled=false;}};
    tools.querySelector('[data-package-import]').disabled=!!frozen;tools.querySelector('[data-package-import]').onclick=()=>tools.querySelector('[data-package-file]').click();
    tools.querySelector('[data-package-file]').onchange=async event=>{
      const file=event.target.files[0];if(!file)return;
      try{if(file.size>96*1024*1024)throw Error('Choose a package smaller than 96 MB');const packageData=JSON.parse(await file.text()),classId=page.querySelector('[data-class]').value;
        if(!confirm('Replace this draft with the imported exam, including its questions, instructions and policy settings? The selected class is kept.'))return;
        const result=await api('/api/exams/import',{package:packageData,classId});if(!page.isConnected)return;
        const draft=result.draft;questions.splice(0,questions.length,...draft.quiz.questions.map(q=>({...q,id:'q'+id()})));sections.splice(0,sections.length,...(draft.examSections||[]));
        for(const [selector,key] of [['[data-name]','name'],['[data-topics]','examTopics'],['[data-task]','task'],['[data-date]','examDate'],['[data-count]','examQuestionCount'],['[data-time]','examTimeLimitMinutes'],['[data-default-points]','examDefaultPoints']]){if(draft[key]!=null)page.querySelector(selector).value=draft[key];}
        page.querySelector('[data-pause-on-violation]').checked=draft.examPauseOnViolation!==false;
        const imported=draft.examSettings||{};host.querySelector('[data-policy-open]').value=localDate(imported.opensAt);host.querySelector('[data-policy-close]').value=localDate(imported.closesAt);host.querySelector('[data-policy-score]').value=imported.scorePolicy||'automatic';host.querySelector('[data-policy-attempt]').value=imported.attemptPolicy||'highest';host.querySelector('[data-policy-repeat]').checked=!!imported.avoidRepeats;
        changed();renderSections();page.dispatchEvent(new Event('exam-pool-changed'));status.textContent='Imported exam and media restored into the draft. Review and save when ready.';
      }catch(error){status.textContent=error.message;}finally{event.target.value='';}
    };
    return {sections,settings:()=>({scorePolicy:host.querySelector('[data-policy-score]').value,attemptPolicy:host.querySelector('[data-policy-attempt]').value,opensAt:iso(host.querySelector('[data-policy-open]').value),closesAt:iso(host.querySelector('[data-policy-close]').value),avoidRepeats:host.querySelector('[data-policy-repeat]').checked})};
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest?.('[data-open-grading-exams]');if(!button)return;
    button.disabled=true;try{const result=await api('/api/exams/grading');const dialog=document.createElement('dialog');dialog.className='exam-policy-dialog';dialog.innerHTML='<form method="dialog"><h2>Exams I can grade</h2><div data-exams></div><button class="btn secondary">Close</button></form>';const list=dialog.querySelector('[data-exams]');for(const exam of result.exams){const control=document.createElement('button');control.type='button';control.className='btn secondary';control.textContent=exam.name;control.onclick=()=>{dialog.close();window.EagleFeatures.openExamDashboard(exam);};list.append(control);}if(!result.exams.length)list.textContent='No owned or staff-assigned exams.';dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);dialog.showModal();}catch(error){alert(error.message);}finally{button.disabled=false;}
  });
  window.ExamStudio={builder,api,download,esc};
})();
