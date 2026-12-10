/* Bounded account-scoped recovery. Contains own drafts, never server answer keys
   from an attempt. No origin-wide storage deletion or automatic late submission. */
(function(){
  'use strict';
  const prefix='eagle-exam-recovery-v1:';
  const context=()=>window.EagleIDE?.getContext?.()||{};
  function account(){const c=context();return(c.currentTeacher&&!c.currentTeacher.is_coteacher?'teacher:':'student:')+(c.currentTeacher?.email||c.currentUser?.email||'').toLowerCase();}
  const key=(kind,id)=>prefix+account()+':'+kind+':'+id;
  function read(kind,id){try{const raw=localStorage.getItem(key(kind,id));if(!raw||raw.length>3200000)return null;const value=JSON.parse(raw);return value?.account===account()?value:null;}catch{return null;}}
  function write(kind,id,value){
    try{
      if(!account().split(':')[1])return false;
      const row={...value,account:account(),updatedAt:Date.now()},encoded=JSON.stringify(row);
      if(new TextEncoder().encode(encoded).length>3*1024*1024)throw Error('Device recovery limit reached');
      const storageKey=key(kind,id);if(!localStorage.getItem(storageKey)){const own=prefix+account()+':';let count=0;for(let i=0;i<localStorage.length;i++)if(localStorage.key(i)?.startsWith(own))count++;if(count>=24)throw Error('Device recovery has too many retained drafts');}
      localStorage.setItem(storageKey,encoded);return true;
    }catch{return false;}
  }
  function remove(kind,id){try{localStorage.removeItem(key(kind,id));}catch{}}
  const bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;
  function equal(a,b){return JSON.stringify(a)===JSON.stringify(b);}
  function receipt(value){
    if(!value)return;
    write('receipt',value.attemptId,{receipt:value});
    const root=document.createElement('dialog');root.className='exam-receipt-dialog';root.setAttribute('aria-label','Exam submission confirmed');
    root.innerHTML='<form method="dialog"><h2>Exam submitted</h2><p data-receipt-summary></p><p data-receipt-time></p><small data-receipt-id></small><button class="btn run">Continue</button></form>';
    root.querySelector('[data-receipt-summary]').textContent=`Attempt ${value.attemptNumber||''} · ${value.answeredCount??''}${value.questionCount!=null?' / '+value.questionCount+' responses saved':''}`;
    root.querySelector('[data-receipt-time]').textContent=new Date(value.submittedAt*1000).toLocaleString();root.querySelector('[data-receipt-id]').textContent='Receipt '+value.attemptId;
    root.addEventListener('close',()=>root.remove(),{once:true});document.body.append(root);root.showModal();
  }
  function mount(root,{assignmentId,attemptId,responses,revision,save,status}){
    const original=account();let disposed=false,frame=0;
    const capacity=document.createElement('small');capacity.className='exam-answer-capacity';capacity.setAttribute('role','status');(root.querySelector('.exam-sidebar-status')||root.querySelector('.lab-report-actions')||root).append(capacity);
    const recovery=document.createElement('section');recovery.className='exam-recovery-notice';recovery.hidden=true;recovery.setAttribute('role','status');
    recovery.innerHTML='<p>Device recovery contains different answers. They have not replaced your server-saved work.</p><button type="button" class="btn secondary" data-request-recovery>Send recovery to teacher</button><button type="button" class="btn secondary" data-dismiss-recovery>Keep server answers</button>';
    (root.querySelector('.exam-student-sidebar')||root).append(recovery);
    let previous=read('pending-answers',attemptId)||read('answers',attemptId);if(previous&&previous.assignmentId===assignmentId&&!equal(previous.responses,responses()))write('pending-answers',attemptId,previous);
    if(previous&&previous.assignmentId===assignmentId&&!equal(previous.responses,responses())){
      recovery.hidden=false;
      recovery.querySelector('[data-request-recovery]').onclick=async event=>{
        event.target.disabled=true;
        try{
          const response=await fetch(`/api/lab-exams/${assignmentId}/recovery`,{method:'POST',headers:{...window.LabReportContent.headers(true),'Content-Type':'application/json'},body:JSON.stringify({attemptId,responses:previous.responses}),cache:'no-store',signal:AbortSignal.timeout(15000)});
          const data=await response.json();if(!response.ok||!data.ok)throw Error(data.error||'Could not send recovery');if(original!==account()||disposed)return;recovery.querySelector('p').textContent='Recovery sent. Your teacher can inspect it and approve restoration. Current server answers remain in place.';
        }catch(error){if(!disposed)recovery.querySelector('p').textContent=error.message+' Pause the attempt before requesting recovery.';}
        finally{if(!disposed)event.target.disabled=false;}
      };
      recovery.querySelector('[data-dismiss-recovery]').onclick=()=>{remove('pending-answers',attemptId);remove('answers',attemptId);recovery.hidden=true;journal();};
    }
    function journal(){
      if(disposed||original!==account())return;
      const value=responses(),size=bytes(value),percent=Math.ceil(size/512000*100);
      capacity.textContent=`Answer storage: ${percent}% of 512 KB`;
      capacity.classList.toggle('is-warning',percent>=80);capacity.classList.toggle('is-error',percent>=100);
      const okay=write('answers',attemptId,{assignmentId,attemptId,responses:value,revision:revision()});
      if(!okay)status('Device recovery is unavailable. Keep this page open until all answers are saved.');
      if(percent>=100)status('Answers exceed the 512 KB limit. Shorten a response before saving or submitting.');
    }
    function changed(){cancelAnimationFrame(frame);frame=requestAnimationFrame(journal);}
    root.addEventListener('input',changed);root.addEventListener('change',changed);
    function hidden(){if(document.hidden){journal();save();}}
    function pagehide(){journal();}
    document.addEventListener('visibilitychange',hidden);window.addEventListener('pagehide',pagehide);
    // Do not overwrite a different pending recovery until it has been inspected.
    if(!previous||recovery.hidden)journal();
    return {journal,confirmed(){remove('answers',attemptId);remove('pending-answers',attemptId);},dispose(){disposed=true;cancelAnimationFrame(frame);root.removeEventListener('input',changed);root.removeEventListener('change',changed);document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',pagehide);}};
  }
  function retained(assignmentId){
    const found=new Map();try{const own=prefix+account()+':';for(let i=0;i<localStorage.length;i++){const storageKey=localStorage.key(i);if(!storageKey?.startsWith(own)||!storageKey.includes(':answers:')&&!storageKey.includes(':pending-answers:'))continue;const row=JSON.parse(localStorage.getItem(storageKey));if(row?.account===account()&&row.assignmentId===assignmentId&&Array.isArray(row.responses))found.set(row.attemptId,row);}}catch{}return [...found.values()];
  }
  document.addEventListener('click',async event=>{
    const button=event.target.closest?.('[data-exam-recovery]');if(!button)return;const assignmentId=button.dataset.examRecovery,rows=retained(assignmentId),original=account();if(!rows.length)return;
    const dialog=document.createElement('dialog');dialog.className='exam-policy-dialog';dialog.innerHTML='<h2>Recover device answers</h2><p>Send retained answers to your teacher for review and approval. They will not automatically replace submitted or timed-out work.</p><select aria-label="Retained attempt"></select><pre></pre><p role="status"></p><button type="button" class="btn secondary" data-send>Send to teacher</button><button type="button" class="btn secondary" data-close>Close</button>';const picker=dialog.querySelector('select');rows.forEach((row,i)=>{const option=document.createElement('option');option.value=i;option.textContent=new Date(row.updatedAt).toLocaleString()+' · '+row.attemptId.slice(0,12);picker.append(option);});const draw=()=>dialog.querySelector('pre').textContent=JSON.stringify(rows[Number(picker.value)].responses,null,2);picker.onchange=draw;draw();document.body.append(dialog);dialog.showModal();dialog.onclose=()=>dialog.remove();dialog.querySelector('[data-close]').onclick=()=>dialog.close();
    dialog.querySelector('[data-send]').onclick=async event=>{event.target.disabled=true;try{const row=rows[Number(picker.value)];const response=await fetch(`/api/lab-exams/${assignmentId}/recovery`,{method:'POST',headers:{...window.LabReportContent.headers(true),'Content-Type':'application/json'},body:JSON.stringify({attemptId:row.attemptId,responses:row.responses}),cache:'no-store',signal:AbortSignal.timeout(15000)});const result=await response.json();if(original!==account()){dialog.close();return;}if(!response.ok||!result.ok)throw Error(result.error||'Recovery failed');dialog.querySelector('[role=status]').textContent='Recovery sent. Your teacher can inspect and approve it.';}catch(error){if(dialog.isConnected)dialog.querySelector('[role=status]').textContent=error.message;}finally{if(dialog.isConnected)event.target.disabled=false;}};
  });
  window.ExamRecovery={account,read,write,remove,bytes,equal,receipt,mount,has:id=>retained(id).length>0};
})();
