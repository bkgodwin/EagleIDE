/* Teacher proposals require explicit acceptance before changing an authoring form. */
(function(){
  'use strict';
  const ctx=()=>window.EagleIDE?.getContext?.()||{};
  const supported=type=>['written','multiple_choice','coding_response','fill_blank','procedure','text_box'].includes(type);
  let mounted=null;
  function open({type,classId,source=null,onAccept}){
    if(mounted||!supported(type))return;
    const identity=ctx().TEACHER_TOKEN;if(!identity)return;
    const remix=!!source,root=document.createElement('div');root.className='modal glass-modal exam-ai-dialog';root.style.display='flex';mounted=root;
    let proposal=null,busy=false,sequence=0,controller;
    root.innerHTML=`<section class="modal-content" role="dialog" aria-modal="true" aria-label="${remix?'Remix question':'Build question with AI'}"><header class="workspace-modal-header"><div><span class="exam-eyebrow">AI QUESTION STUDIO</span><h3>${remix?'Create an alternate version':'Build a question with AI'}</h3></div><button class="btn secondary" type="button" data-ai-close>Close</button></header><div class="exam-ai-body"><div class="exam-ai-request"><p>${remix?'Remix the selected question with the same format, point weight and primary skill.':'Describe your question, then review the proposal before adding it to your form.'} AI uses the provider selected by your administrator.</p><label>${remix?'Optional requests for the alternate version':'What should the question assess?'}<textarea data-ai-description rows="4" maxlength="4000" placeholder="${remix?'e.g. Use a different example while testing the same concept.':'e.g. A Python loop question that checks whether students can trace the final value.'}"></textarea></label><div data-ai-options ${remix?'hidden':''}><label class="exam-ai-check"><input type="checkbox" data-ai-code> Include a code ${type==='coding_response'?'starter':'snippet'}</label><label>Difficulty / rigor <output data-ai-rigor-label>5 / 10</output><input type="range" data-ai-rigor min="1" max="10" step="1" value="5"></label><fieldset class="exam-ai-focus"><legend>Question focus · optional</legend>${['Concept','Vocabulary','explain','create','synthesize','troubleshoot','analyze'].map(f=>`<button type="button" data-ai-focus="${f}" aria-pressed="false">${f}</button>`).join('')}</fieldset></div><button class="btn run" type="button" data-ai-build>${remix?'Build alternate version':'Build question'}</button><p role="status" aria-live="polite" data-ai-status></p></div><section data-ai-proposal hidden><h4>Proposed question · teacher review</h4><div data-ai-preview></div><div class="exam-ai-key" data-ai-key></div><label>Feedback for another revision<textarea data-ai-feedback rows="2" maxlength="2000" placeholder="What should change?"></textarea></label><div class="exam-ai-actions"><button class="btn run" type="button" data-ai-accept>${remix?'Accept as a new version':'Accept into question form'}</button><button class="btn secondary" type="button" data-ai-revise>Send back with feedback</button><button class="btn secondary" type="button" data-ai-decline>Decline proposal</button></div></section></div></section>`;
    document.body.append(root);const previous=document.activeElement;
    const status=root.querySelector('[data-ai-status]');
    function close(){sequence++;controller?.abort();root.remove();mounted=null;window.removeEventListener('eagle-context-updated',changed);document.removeEventListener('keydown',key,true);previous?.focus();}
    function changed(){if(identity!==ctx().TEACHER_TOKEN)close();}
    function key(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close();}if(event.key==='Tab'){const controls=[...root.querySelectorAll('button,input,textarea')].filter(el=>!el.disabled&&el.getClientRects().length);if(event.shiftKey&&document.activeElement===controls[0]){event.preventDefault();controls.at(-1).focus();}else if(!event.shiftKey&&document.activeElement===controls.at(-1)){event.preventDefault();controls[0].focus();}}}
    window.addEventListener('eagle-context-updated',changed);document.addEventListener('keydown',key,true);
    root.querySelector('[data-ai-close]').onclick=close;
    root.querySelector('[data-ai-rigor]').oninput=event=>root.querySelector('[data-ai-rigor-label]').textContent=event.target.value+' / 10';
    let focus='';root.querySelectorAll('[data-ai-focus]').forEach(button=>button.onclick=()=>{focus=focus===button.dataset.aiFocus?'':button.dataset.aiFocus;root.querySelectorAll('[data-ai-focus]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.aiFocus===focus)));});
    function controls(){root.querySelectorAll('[data-ai-build],[data-ai-revise],[data-ai-accept]').forEach(b=>b.disabled=busy);}
    async function build(revise=false){
      if(busy)return;busy=true;controls();status.textContent='Building a proposal…';const request=++sequence;
      const data={classId,type,description:root.querySelector('[data-ai-description]').value,includeCode:root.querySelector('[data-ai-code]').checked,rigor:Number(root.querySelector('[data-ai-rigor]').value),focus,...(source?{source}:{}),...(revise&&proposal?{proposal,feedback:root.querySelector('[data-ai-feedback]').value}:{})};
      controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),310000);
      try{const response=await fetch('/api/exams/questions/ai',{method:'POST',headers:{'X-Teacher-Token':identity,'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store',signal:controller.signal});const result=await response.json().catch(()=>({}));if(!root.isConnected||request!==sequence||identity!==ctx().TEACHER_TOKEN)return;if(!response.ok||!result.ok)throw Error(result.error||`AI request failed (${response.status}). No question was saved.`);proposal=result.question;
        root.querySelector('[data-ai-proposal]').hidden=false;const preview=root.querySelector('[data-ai-preview]');preview.innerHTML=window.LabReportContent.sections([proposal],{preview:true,previewId:'ai-proposal'});
        const key=root.querySelector('[data-ai-key]');key.replaceChildren();const heading=document.createElement('strong');heading.textContent='Teacher-only answer guidance';key.append(heading);const text=document.createElement('p');text.textContent=type==='multiple_choice'?'Correct answer'+(proposal.multiSelect?'s':'')+': '+(proposal.multiSelect?proposal.correctAnswers:[proposal.correctAnswer]).map(i=>proposal.options[i]).join(' · '):type==='fill_blank'?'Accepted answers: '+proposal.acceptedAnswers.join(' · '):'This response is manually reviewed or checked using the normal format rules.';key.append(text);status.textContent='Review wording, code and correctness. Accepting fills your form; it does not publish the exam.';
      }catch(error){if(root.isConnected&&request===sequence)status.textContent=error.name==='AbortError'?'AI request timed out or was canceled. No question was saved. Check the form before retrying.':error.message;}
      finally{clearTimeout(timeout);busy=false;if(root.isConnected)controls();}
    }
    root.querySelector('[data-ai-build]').onclick=()=>build();root.querySelector('[data-ai-revise]').onclick=()=>build(true);
    root.querySelector('[data-ai-accept]').onclick=()=>{if(!busy&&proposal){const result=structuredClone(proposal);close();onAccept(result);}};
    root.querySelector('[data-ai-decline]').onclick=()=>{proposal=null;root.querySelector('[data-ai-proposal]').hidden=true;root.querySelector('[data-ai-feedback]').value='';status.textContent='Proposal declined. Describe a new request to build again.';};
    root.querySelector('[data-ai-description]').focus();
  }
  window.ExamQuestionAI={open,supported};
})();
