/* Inline report editors use the same CodeMirror, completion engine and runner. */
(function (root) {
  'use strict';
  function decoder(output, input) {
    const marker='[[_IDE_INPUT_]]';let tail='',skip=false;
    return {push(chunk){let text=tail+String(chunk||'');tail='';if(skip&&text){if(text==='\r'){tail=text;return;}text=text.replace(/^\r?\n/,'');skip=false;}const at=text.indexOf(marker);if(at>=0){output(text.slice(0,at));skip=true;input();this.push(text.slice(at+marker.length));return;}for(let n=marker.length-1;n>0;n--)if(text.endsWith(marker.slice(0,n))){tail=text.slice(-n);text=text.slice(0,-n);break;}output(text);},finish(){if(tail)output(tail);tail='';}};
  }
  function mount(container,{assignmentId='',teacherPreview=false}={}) {
    const disposers=[];
    container.querySelectorAll('.lab-coding').forEach(box=>{
      const field=box.querySelector('[data-report-question],[data-reference-question]');if(!field || box.dataset.preview==='true')return;
      const reference=!!field.dataset.referenceQuestion;
      const context=()=>root.EagleIDE?.getContext?.()||{}, original=JSON.stringify(root.LabReportContent.headers(true));
      let cm,completion,ownRun=false,waiting=false,closed=false,text='',frame=0,stream;
      const output=box.querySelector('pre'),stdin=box.querySelector('input'),run=box.querySelector('[data-code-run]'),stop=box.querySelector('[data-code-stop]');
      const current=()=>!closed&&original===JSON.stringify(root.LabReportContent.headers(true));
      function controls(){const c=context(),blocked=field.disabled||root.LabExams?.isPaused();cm?.setOption('readOnly',!!blocked||reference);completion?.setEnabled(!blocked&&(!root.LabExams?.isActive()||root.LabExams.autocompleteEnabled()));run.disabled=blocked||!!c.isProgramRunning;stop.disabled=!ownRun;stdin.disabled=blocked||!ownRun||!waiting;box.querySelector('[data-code-send]').disabled=stdin.disabled;}
      function changed(){if(!current())return;field.value=cm?cm.getValue():field.value;field.dispatchEvent(new Event('input',{bubbles:true}));}
      if(root.CodeMirror){
        cm=root.CodeMirror.fromTextArea(field,{mode:box.dataset.language,theme:'eagle',labReportDark:true,lineNumbers:true,indentUnit:4,tabSize:4,indentWithTabs:true,readOnly:field.disabled,dragDrop:false,viewportMargin:20,electricChars:false,extraKeys:{Tab:editor=>editor.replaceSelection('\t'),Enter:editor=>root.EagleEditorBehavior?.enter(editor),'Ctrl-Enter':()=>run.click(),'Cmd-Enter':()=>run.click()}});
        root.EagleEditorAppearance?.apply(cm);
        completion=reference?null:root.EagleAutocomplete?.createEngine(cm,{enabled:!field.disabled});
        cm.on('change',changed);
        cm.on('beforeChange',(_cm,change)=>{
          const length=cm.getValue().length-(cm.indexFromPos(change.to)-cm.indexFromPos(change.from))+change.text.join('\n').length;
          if(length>20000 || (root.LabExams?.isActive() && (/drop/i.test(change.origin||'') || (/paste/i.test(change.origin||'') && !root.LabExams.shortPaste(change.text.join('\n'))))))change.cancel();
        });
        requestAnimationFrame(()=>{if(current())cm.refresh();});
      }
      const append=value=>{text=(text+value).slice(-128000);if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(current()){output.textContent=text;output.scrollTop=output.scrollHeight;}});};
      run.onclick=()=>{
        if(!current()||field.disabled||root.LabExams?.isPaused()||context().isProgramRunning)return;
        text='';output.textContent='';waiting=false;ownRun=true;
        stream=decoder(append,()=>{waiting=true;controls();if(!stdin.disabled)stdin.focus({preventScroll:true});});
        const ok=context().runLabReportCode?.({code:field.value,language:box.dataset.language,labReport:{assignmentId,questionId:field.dataset.reportQuestion||field.dataset.referenceQuestion,clientId:root.LabExams?.clientId()},onOutput:value=>{if(current())stream.push(value);},onFinished:()=>{if(!current())return;stream.finish();ownRun=false;waiting=false;append('\n[Finished]\n');controls();}});
        if(!ok){ownRun=false;append('Execution is unavailable. Check your connection.\n');}controls();
      };
      stop.onclick=()=>{if(ownRun&&current())context().stopLabReportRun?.();};
      box.querySelector('form').onsubmit=event=>{event.preventDefault();if(!stdin.disabled&&current()&&context().sendLabReportInput?.(stdin.value)){stdin.value='';waiting=false;controls();}};
      box.querySelector('[data-code-clear]').onclick=()=>{text='';output.textContent='';};
      const observer=new MutationObserver(controls);observer.observe(field,{attributes:true,attributeFilter:['disabled']});
      const resize=new ResizeObserver(()=>cm?.refresh());resize.observe(box);
      window.addEventListener('eagle-run-state-change',controls);
      window.addEventListener('eagle-context-updated',controls);
      window.addEventListener('eagle-exam-autocomplete-changed',controls);
      controls();
      disposers.push(()=>{if(ownRun&&current())context().stopLabReportRun?.();closed=true;cancelAnimationFrame(frame);completion?.setEnabled(false);completion?.hide();observer.disconnect();resize.disconnect();window.removeEventListener('eagle-run-state-change',controls);window.removeEventListener('eagle-context-updated',controls);window.removeEventListener('eagle-exam-autocomplete-changed',controls);cm?.toTextArea();});
    });
    return()=>disposers.forEach(fn=>fn());
  }
  root.LabReportCoding={mount,decoder};
  if(typeof module==='object')module.exports={decoder};
})(typeof window!=='undefined'?window:globalThis);
