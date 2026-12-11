/* Review-only AI batches. Nothing enters an exam or archive until accepted. */
(function(){
  'use strict';
  const ctx=()=>window.EagleIDE?.getContext?.()||{};
  let mounted=null;
  function open({name,examTopics,examDefaultPoints=1,classId,remaining=200,avoidQuestions=[],onAccept}){
    if(mounted||!ctx().TEACHER_TOKEN||remaining<1)return;
    const token=ctx().TEACHER_TOKEN,previous=document.activeElement,root=document.createElement('div');
    root.className='modal glass-modal exam-ai-dialog exam-bulk-dialog';root.style.display='flex';mounted=root;
    let busy=false,controller,rows=[];const remixes=new Set();
    const remixOptions=[['simplify','Simplify'],['more_depth','More depth'],['less_wordy','Less wordy'],['more_descriptive','More descriptive'],['more_practical','More practical'],['harder','Harder'],['easier','Easier'],['change_code','Change code · keep concept']];
    root.innerHTML=`<section class="modal-content" role="dialog" aria-modal="true" aria-label="Bulk question builder"><header class="workspace-modal-header"><div><span class="exam-eyebrow">AI QUESTION STUDIO</span><h3>Bulk question builder</h3></div><button type="button" class="btn secondary" data-bulk-close>Close</button></header><div class="exam-ai-body"><section class="exam-bulk-settings"><h4>Exam topics</h4><p data-bulk-topics></p><p>Build up to 10 proposals at a time. Review each question and its teacher-only answer guidance before accepting it into the pool.</p><label>Question format<select data-bulk-type><option value="multiple_choice">Multiple choice</option><option value="written">Written response</option><option value="fill_blank">Fill in the blank</option><option value="coding_response">Coding response</option><option value="procedure">Checklist</option></select></label><label>Number of questions<input data-bulk-count type="number" min="1" max="${Math.min(10,remaining)}" step="1" value="${Math.min(5,remaining)}"></label><label>Custom instructions · optional<textarea data-bulk-instructions maxlength="4000" rows="4" placeholder="e.g. Balance the topics and use real-world scenarios."></textarea></label><label>Difficulty / rigor <output data-bulk-rigor-label>5 / 10</output><input data-bulk-rigor type="range" min="1" max="10" step="1" value="5"></label><p class="exam-ai-help" data-bulk-rigor-help></p><label>Question focus · optional<select data-bulk-focus><option value="">No specific focus</option>${['Concept','Vocabulary','explain','create','synthesize','troubleshoot','analyze','apply','compare','predict','trace','evaluate','justify','test','optimize'].map(f=>`<option value="${f}">${f}</option>`).join('')}</select></label><p class="exam-ai-help" data-bulk-focus-help></p><label class="exam-ai-check"><input type="checkbox" data-bulk-code> Include reference code / starter code</label>${window.ExamQuestionAI.lengthControl("bulk")}<label class="exam-ai-check"><input type="checkbox" data-bulk-thinking> Enable thinking</label><button type="button" class="btn run" data-bulk-build>Generate questions</button><p role="status" aria-live="polite" data-bulk-status></p></section><section class="exam-bulk-review" aria-label="Review generated questions"><div data-bulk-summary>No proposals yet.</div><div data-bulk-results></div></section></div></section>`;
    document.body.append(root);root.querySelector('[data-bulk-topics]').textContent=examTopics;
    const $=selector=>root.querySelector(selector),status=$('[data-bulk-status]');
    function close(force=false){if(!force&&rows.some(r=>r.state==='pending')&&!confirm('Discard the proposals you have not reviewed? Accepted questions stay in your exam draft.'))return;controller?.abort();remixes.forEach(c=>c.abort());root.remove();mounted=null;window.removeEventListener('eagle-context-updated',changed);document.removeEventListener('keydown',key,true);previous?.focus();}
    function changed(){if(ctx().TEACHER_TOKEN!==token)close(true);}
    function key(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close();}if(event.key==='Tab'){const controls=[...root.querySelectorAll('button,input,select,textarea,summary')].filter(el=>!el.disabled&&el.getClientRects().length);if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1)?.focus();}else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0]?.focus();}}}
    window.addEventListener('eagle-context-updated',changed);document.addEventListener('keydown',key,true);
    $('[data-bulk-close]').onclick=()=>close();
    function help(){$('[data-bulk-rigor-label]').textContent=$('[data-bulk-rigor]').value+' / 10';$('[data-bulk-rigor-help]').textContent=window.ExamQuestionAI.rigorGuides[Number($('[data-bulk-rigor]').value)];$('[data-bulk-focus-help]').textContent=window.ExamQuestionAI.focusHelp($('[data-bulk-type]').value,$('[data-bulk-focus]').value);}
    root.querySelectorAll('[data-bulk-rigor],[data-bulk-focus],[data-bulk-type]').forEach(el=>el.oninput=help);help();
    $('[data-bulk-length]').oninput=event=>{$('[data-bulk-length-label]').textContent=window.ExamQuestionAI.lengthGuides[Number(event.target.value)];};
    function summary(){$('[data-bulk-summary]').textContent=rows.length?`${rows.filter(r=>r.state==='pending').length} to review · ${rows.filter(r=>r.state==='accepted').length} accepted · ${rows.filter(r=>r.state==='declined').length} declined · ${rows.filter(r=>r.state==='invalid').length} invalid`:'No proposals yet.';}
    function renderCard(row,index){
      const card=document.createElement('article');card.className='exam-bulk-card';card.dataset.bulkRow=String(index);
      card.innerHTML='<header><h4></h4><span data-bulk-decision></span></header><div data-bulk-preview></div><div class="exam-ai-key" data-bulk-key></div><div class="exam-ai-actions"><button type="button" class="btn run" data-bulk-accept>Accept into pool</button><button type="button" class="btn secondary" data-bulk-decline>Decline</button></div>';
      card.querySelector('h4').textContent=`Question ${index+1} · ${examDefaultPoints} point${examDefaultPoints===1?'':'s'}`;
      const decision=card.querySelector('[data-bulk-decision]'),accept=card.querySelector('[data-bulk-accept]'),decline=card.querySelector('[data-bulk-decline]');
      const update=()=>{decision.textContent={pending:'Review needed',accepted:'Accepted',declined:'Declined',invalid:'Needs revision'}[row.state];card.dataset.decision=row.state;accept.disabled=row.state!=='pending';decline.disabled=['accepted','declined'].includes(row.state);summary();};
      if(row.question)window.ExamQuestionAI.previewProposal(card.querySelector('[data-bulk-preview]'),card.querySelector('[data-bulk-key]'),row,row.question.type,'bulk-'+index);
      else{card.querySelector('[data-bulk-preview]').textContent=row.error;card.querySelector('[data-bulk-key]').remove();if(row.diagnostic){const details=document.createElement('details'),title=document.createElement('summary'),raw=document.createElement('pre');title.textContent='Show invalid AI output';raw.textContent=row.diagnostic.rawOutput;details.append(title,raw);card.querySelector('[data-bulk-preview]').append(details);}}
      accept.onclick=()=>{if(row.state!=='pending'||ctx().TEACHER_TOKEN!==token)return;try{if(onAccept(structuredClone(row.question))===false)throw Error('The pool is full or no longer editable.');row.state='accepted';update();card.querySelectorAll('.exam-bulk-remix button,.exam-bulk-remix select').forEach(el=>el.disabled=true);}catch(error){status.textContent=error.message;}};
      decline.onclick=()=>{row.state='declined';update();card.querySelectorAll('.exam-bulk-remix button,.exam-bulk-remix select').forEach(el=>el.disabled=true);};
      if(row.question){
        row.versions||=[{question:structuredClone(row.question),answerGuide:row.answerGuide,lengthWarning:row.lengthWarning,rigor:row.rigor}];row.versionIndex??=0;
        const tools=document.createElement('div');tools.className='exam-bulk-remix';
        tools.innerHTML='<label>Quick remix<select data-quick-remix aria-label="Quick remix instruction"></select></label><button type="button" class="btn secondary" data-quick-remix-run>Remix</button><div class="exam-bulk-history"><button type="button" data-remix-prev aria-label="Previous question version">←</button><span data-remix-position></span><button type="button" data-remix-next aria-label="Next question version">→</button></div>';
        const select=tools.querySelector('select');for(const [value,title] of remixOptions){const option=new Option(title,value);option.disabled=value==='change_code'&&!row.question.codeSnippet&&!row.question.starterCode;select.add(option);}
        const current=row.versions[row.versionIndex];if(current.tag){const tag=document.createElement('p');tag.className='exam-remix-tag';tag.textContent=current.tag;card.querySelector('header').after(tag);card.classList.add('is-remixed');}
        tools.querySelector('[data-remix-position]').textContent=`${row.versionIndex+1} / ${row.versions.length}`;
        const replace=()=>{const scroll=root.querySelector('.modal-content').scrollTop;card.replaceWith(renderCard(row,index));root.querySelector('.modal-content').scrollTop=scroll;summary();};
        for(const [selector,delta] of [['[data-remix-prev]',-1],['[data-remix-next]',1]]){const nav=tools.querySelector(selector);nav.disabled=row.state!=='pending'||row.busy||row.versionIndex+delta<0||row.versionIndex+delta>=row.versions.length;nav.onclick=()=>{row.versionIndex+=delta;Object.assign(row,row.versions[row.versionIndex]);replace();};}
        const run=tools.querySelector('[data-quick-remix-run]');run.disabled=select.disabled=row.state!=='pending'||!!row.busy||row.versions.length>=12;
        run.onclick=async()=>{
          if(row.busy||busy||row.state!=='pending')return;
          const option=select.value,tag=remixOptions.find(v=>v[0]===option)[1],request=new AbortController();remixes.add(request);row.busy=true;card.classList.add('is-remixing');card.setAttribute('aria-busy','true');card.querySelectorAll('button,select').forEach(el=>el.disabled=true);
          const timer=setTimeout(()=>request.abort(),310000);
          try{const response=await fetch('/api/exams/questions/ai',{method:'POST',headers:{'X-Teacher-Token':token,'Content-Type':'application/json'},body:JSON.stringify({name,examTopics,examDefaultPoints,classId,type:row.question.type,description:$('[data-bulk-instructions]').value||'Revise the supplied question within these exam topics.',proposal:row.question,quickRemix:option,includeCode:!!(row.question.codeSnippet||row.question.starterCode),questionLength:Number($('[data-bulk-length]').value),rigor:row.versions[row.versionIndex].rigor??Number($('[data-bulk-rigor]').value),focus:$('[data-bulk-focus]').value,thinking:$('[data-bulk-thinking]').checked}),cache:'no-store',signal:request.signal});const result=await response.json();if(!root.isConnected||ctx().TEACHER_TOKEN!==token||rows[index]!==row)return;
            if(!response.ok||!result.ok)throw Error(result.diagnostic?.reason||result.error||'Could not remix this question.');
            const version={question:result.question,answerGuide:result.answerGuide,lengthWarning:result.lengthWarning,rigor:result.rigor,tag};row.versions.push(version);row.versionIndex=row.versions.length-1;Object.assign(row,version);status.textContent='Remixed: '+tag+'. Review this version before accepting.';
          }catch(error){if(root.isConnected)status.textContent=error.name==='AbortError'?'Remix canceled or timed out. The previous question is retained.':error.message;}
          finally{clearTimeout(timer);remixes.delete(request);row.busy=false;if(root.isConnected&&card.isConnected)replace();}
        };
        card.append(tools);if(row.busy)card.classList.add('is-remixing');
      }
      update();return card;
    }
    function render(){const host=$('[data-bulk-results]');host.replaceChildren(...rows.map(renderCard));summary();}
    $('[data-bulk-build]').onclick=async()=>{
      if(busy)return;if(remixes.size){status.textContent='Wait for question remixes to finish before generating a new batch.';return;}
      const count=Number($('[data-bulk-count]').value);
      if(!Number.isInteger(count)||count<1||count>Math.min(10,remaining)){status.textContent='Choose a whole number of questions within the displayed limit.';return;}
      if(rows.some(r=>r.state==='pending')&&!confirm('Replace the proposals you have not reviewed? Accepted questions stay in your exam draft.'))return;
      const data={questionLength:Number($('[data-bulk-length]').value),name,examTopics,examDefaultPoints,classId,count,type:$('[data-bulk-type]').value,description:$('[data-bulk-instructions]').value,rigor:Number($('[data-bulk-rigor]').value),focus:$('[data-bulk-focus]').value,includeCode:$('[data-bulk-code]').checked,thinking:$('[data-bulk-thinking]').checked,avoidQuestions};
      busy=true;root.querySelectorAll('.exam-bulk-settings input,.exam-bulk-settings select,.exam-bulk-settings textarea,[data-bulk-build],[data-bulk-accept],[data-bulk-decline]').forEach(el=>el.disabled=true);status.textContent='Generating proposals… You can close to cancel; nothing is added automatically.';
      controller=new AbortController();const timer=setTimeout(()=>controller.abort(),310000);
      try{const response=await fetch('/api/exams/questions/ai/bulk',{method:'POST',headers:{'X-Teacher-Token':token,'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',signal:controller.signal});const result=await response.json().catch(()=>({}));if(!root.isConnected||ctx().TEACHER_TOKEN!==token)return;
        if(!response.ok||!result.ok)throw Error(result.diagnostic?.reason||result.error||'Could not build this batch.');
        rows=result.proposals.map(row=>({...row,state:row.question?'pending':'invalid'}));render();status.textContent='Review correctness and coverage before accepting. Accepted questions enter your draft and archive.'+(result.thinkingNote?' '+result.thinkingNote:'');
      }catch(error){if(root.isConnected)status.textContent=error.name==='AbortError'?'Generation timed out or was canceled. Your previous proposals are retained.':error.message;}
      finally{clearTimeout(timer);busy=false;if(root.isConnected){root.querySelectorAll('.exam-bulk-settings input,.exam-bulk-settings select,.exam-bulk-settings textarea,[data-bulk-build]').forEach(el=>el.disabled=false);root.querySelectorAll('[data-bulk-row]').forEach((card,index)=>{card.querySelector('[data-bulk-accept]').disabled=rows[index].state!=='pending';card.querySelector('[data-bulk-decline]').disabled=['accepted','declined'].includes(rows[index].state);});}}
    };
    $('[data-bulk-instructions]').focus();
  }
  window.ExamBulkBuilder={open};
})();
