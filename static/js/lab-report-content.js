/* Shared escaped report content, private illustrations and floating panels. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ctx = () => window.EagleIDE?.getContext?.() || {};
  const identity = () => ctx().ADMIN_TOKEN || ctx().TEACHER_TOKEN || ctx().USER_TOKEN || '';
  const imageCache=new Map();let cacheSession='';
  let copiedText = null, clipboardSession = '';
  async function writeClipboard(text) {
    copiedText = String(text).slice(0, 1000000);
    clipboardSession = identity();
    try { await navigator.clipboard.writeText(copiedText); }
    catch { return false; }
    return true;
  }
  async function readClipboard() {
    try { return await navigator.clipboard.readText(); }
    catch (error) {
      if (clipboardSession === identity() && copiedText !== null) return copiedText;
      throw error;
    }
  }
  function headers(student=false) { const c=ctx(); return {...(c.ADMIN_TOKEN?{'X-Admin-Token':c.ADMIN_TOKEN}:c.TEACHER_TOKEN?{[student&&c.currentTeacher?.is_coteacher?'X-User-Token':'X-Teacher-Token']:c.TEACHER_TOKEN}:{'X-User-Token':c.USER_TOKEN||''}),...window.LabExams?.headers()}; }
  const imagePattern = /!\[([^\]\n]{0,200})\]\(lab-image:([a-f0-9]{32})\)/g;
  const contentPattern = new RegExp(imagePattern.source + '|' + /\{([^{}]{1,20000})\}/.source, 'g');

  function imageMarkup([, alt, id]) {
    return `<figure class="lab-report-image" data-report-image="${id}"><span role="status">Image loading…</span><img alt="${esc(alt || 'Lab illustration')}" hidden decoding="async"></figure>`;
  }

  function codeHtml(text, language='python') {
    const source=String(text||''),lang=language==='js'?'javascript':language==='py'?'python':language||'python';
    try{if(source.length<=20000&&window.hljs?.getLanguage(lang)){const result=window.hljs.highlight(source,{language:lang,ignoreIllegals:true});if(typeof result.value==='string')return result.value;}}catch{}
    return esc(source);
  }
  function codeBlock(text, language='python') {
    return `<pre class="lab-code-block"><code class="hljs">${codeHtml(text,language)}</code></pre>`;
  }
  function copyMarkup(text, language) {
    const attribute = value => esc(value).replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');
    const button = (value, label) => `<button type="button" class="lab-copy-text${/[\r\n]/.test(value)?' lab-copy-block':''}" data-lab-copy="${attribute(value)}" title="Copy to clipboard">${label}<span aria-hidden="true">⧉</span></button>`;
    const images = [...text.matchAll(imagePattern)];
    if (!images.length) return button(text, `<code>${/[\r\n]/.test(text)?codeHtml(text,language):esc(text)}</code>`);
    const code = value => value ? `<code>${esc(value)}</code>` : '';
    let html = '', offset = 0;
    for (const image of images) {
      html += code(text.slice(offset, image.index)) + imageMarkup(image);
      offset = image.index + image[0].length;
    }
    html += code(text.slice(offset));
    const copyText = text.replace(imagePattern, '');
    return `<div class="lab-copy-with-images">${copyText.trim() ? button(copyText, 'Copy text') : ''}<div>${html}</div></div>`;
  }

  function prose(text, language) {
    let html = '', offset = 0;
    for (const match of text.matchAll(contentPattern)) {
      html += esc(text.slice(offset, match.index));
      html += match[2] ? imageMarkup(match) : copyMarkup(match[3],language);
      offset = match.index + match[0].length;
    }
    return html + esc(text.slice(offset));
  }
  function render(value, language='python') {
    const text=String(value||''),fences=/```([a-zA-Z0-9_+-]*)[ \t]*\r?\n([\s\S]*?)```/g;
    let html='',offset=0;
    for(const match of text.matchAll(fences)){
      html+=prose(text.slice(offset,match.index),language)+codeBlock(match[2],match[1]||language);
      offset=match.index+match[0].length;
    }
    return `<div class="lab-report-prose">${html+prose(text.slice(offset),language)}</div>`;
  }
  const displayOnly = question => ['text_box','image','video','diagram'].includes(question.type);
  const blankDiagram=()=>({version:1,nodes:[],wires:[]});
  function diagramMarkup(document,{questionId='',response=false,readOnly=true,preview=false,starter=blankDiagram()}={}){
    const value=document||starter||blankDiagram();
    return `<div class="lab-diagram-response" data-report-diagram data-diagram-document="${esc(JSON.stringify(value))}" data-diagram-starter="${esc(JSON.stringify(starter))}" data-diagram-readonly="${readOnly}">${response?`<input type="hidden" data-report-question="${esc(questionId)}" value="${document?esc(JSON.stringify(document)):''}" ${readOnly||preview?'disabled':''}>`:''}<div class="lab-diagram-preview" data-diagram-json="${esc(JSON.stringify(value))}"></div><button class="btn secondary" type="button" data-enter-diagram ${preview?'disabled':''}>${readOnly?'View diagram':'Enter Simulator'}</button><p class="lab-diagram-instructions" data-diagram-status role="status">${readOnly?'Diagram reference':'Autosaves with your report. Use Done to return to your lab.'}</p></div>`;
  }
  function responseImage(id) {
    return /^[a-f0-9]{32}$/.test(id || '') ? `<figure class="lab-report-image" data-response-image="${id}"><span role="status">Image loading…</span><img alt="Student uploaded image" hidden decoding="async"></figure>` : '';
  }
  function sections(questions, {answers={}, preview=false, previewId="preview", readOnly=false, scores=null, studentReview=false, showSolutions=false}={}) {
    const labels = {written:'Written response', fill_blank:'Short answer', procedure:'Checklist', image_upload:'Image response',diagram_response:'Diagram response',coding_response:'Coding response · manually graded',multiple_choice:'Multiple choice'};
    return questions.map((question, index) => {
      if (question.type === 'text_box') {
        return `<section class="lab-report-question lab-report-text-box">${render(question.question,question.codeLanguage)}</section>`;
      }
      if(question.type==='diagram')return `<section class="lab-report-question lab-report-diagram">${render(question.question)}${diagramMarkup(question.diagram,{preview})}</section>`;
      if (question.type === 'image' || question.type === 'video') {
        const media = /^[a-f0-9]{32}$/.test(question.mediaId || '') ? question.type === 'image'
          ? imageMarkup(['', question.mediaAlt || 'Lab illustration', question.mediaId])
          : `<figure class="lab-report-video" data-report-video="${question.mediaId}"><span role="status">Video loading…</span><video controls preload="metadata" playsinline aria-label="${esc(question.mediaAlt || 'Lab video')}" hidden></video><figcaption>${esc(question.mediaAlt || 'Video demonstration')}</figcaption></figure>` : '';
        return `<section class="lab-report-question lab-report-media-item">${render(question.question)}${media}</section>`;
      }
      const label = `report-label-${preview ? previewId + "-" : ""}${index}`;
      const field = `data-report-question="${esc(question.id)}" ${preview || readOnly ? 'disabled' : ''}`;
      const answer = answers[question.id];
      let control;
      if(question.type==='coding_response'){
        const source=typeof answer==='string'?answer:readOnly?'':(question.starterCode||'');
        control=readOnly?`<section class="exam-readonly-response"><h4>${studentReview?'Your original answer':'Submitted response'}</h4>${source?codeBlock(source,question.codeLanguage):'<p>No response submitted.</p>'}</section>`:`<div class="lab-coding" data-language="${question.codeLanguage==='javascript'?'javascript':'python'}" data-preview="${preview}"><header><strong>${question.codeLanguage==='javascript'?'JavaScript':'Python'}</strong>${!preview&&!readOnly?'<label class="exam-autocomplete-toggle" data-code-completion-control hidden title="Show code suggestions while typing. Saved for your account on this device."><input type="checkbox" data-exam-autocomplete> Autocomplete</label>':''}${question.starterCode&&!preview&&!readOnly?`<button class="btn secondary" type="button" data-code-reset data-code-starter="${esc(question.starterCode).replace(/\r/g,'&#13;').replace(/\n/g,'&#10;')}">Reset code</button>`:''}<button class="btn run" type="button" data-code-run ${preview||readOnly?'disabled':''}>Run</button><button class="btn secondary" type="button" data-code-stop disabled>Stop</button></header><textarea aria-labelledby="${label}" maxlength="20000" spellcheck="false" ${field}>\n${esc(source)}</textarea><section class="lab-coding-shell" aria-label="Program shell"><header><strong>Shell</strong><button type="button" data-code-clear>Clear</button></header><pre aria-live="polite" aria-label="Program output" tabindex="0"></pre><form><input aria-label="Program input" maxlength="8000" autocomplete="off" disabled><button type="submit" data-code-send disabled>Send</button></form></section></div>`;
      } else if(question.type==='multiple_choice'){
        const selected=question.multiSelect?(Array.isArray(answer)?answer:[]):[answer];
        control=`<fieldset class="lab-report-options"><legend>${studentReview?'Answer options':question.multiSelect?'Select all correct answers':'Select one answer'}</legend>${(question.options||[]).map((option,i)=>`<label${studentReview&&question.reviewCorrectOptions?.includes(i)?' class="exam-review-correct"':''}><input type="${question.multiSelect?'checkbox':'radio'}" name="report-${esc(question.id)}" value="${i}" ${field} ${selected.includes(i)?'checked':''}><span>${render(option,question.codeLanguage)}${studentReview?`<small class="exam-review-answer-label">${[selected.includes(i)?'Your response':'',question.reviewCorrectOptions?.includes(i)?'Correct answer':''].filter(Boolean).join(' · ')}</small>`:''}</span></label>`).join('')}</fieldset>`;
      } else if(question.type==='diagram_response'){
        control=diagramMarkup(answer,{questionId:question.id,response:true,readOnly,preview,starter:question.diagram||blankDiagram()});
      } else if (question.type === 'procedure') {
        control = '<p class="lab-report-check-hint">Select every checkbox in this checklist to receive credit for this section.</p>';
        control += (question.steps || []).map((step, i) =>
          `<div class="lab-report-check-row"><input type="checkbox" aria-label="Section ${index+1}, step ${i+1}" ${field} data-step="${i}" ${Array.isArray(answer) && answer[i] ? 'checked' : ''}>${render(step)}</div>`
        ).join('');
      } else if (question.type === 'image_upload') {
        control = `<div class="lab-response-upload" data-image-response="${esc(question.id)}"><input type="hidden" ${field} value="${esc(answer || '')}"><div data-response-preview>${responseImage(answer)}</div>${readOnly ? (!answer ? '<p>No image submitted.</p>' : '') : `<div class="lab-upload-drop" tabindex="0" role="group" aria-label="Upload image response"><p>Drop an image here</p><button type="button" class="btn secondary" data-upload-image ${preview ? 'disabled' : ''}>${answer ? 'Replace image' : 'Upload image'}</button><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" data-upload-file hidden ${preview ? 'disabled' : ''}><small>Images only · JPEG, PNG, WebP, static GIF · up to 5 MB</small></div><p data-upload-status role="status"></p>`}</div>`;
      } else if (question.type === 'fill_blank') {
        control = `<input type="text" aria-labelledby="${label}" placeholder="Your answer" maxlength="20000" ${field} value="${esc(answer)}" autocomplete="off">`;
      } else {
        control = `<textarea aria-labelledby="${label}" rows="${question.responseLength==='short'?2:6}" maxlength="20000" placeholder="Your response…" ${field}>\n${esc(answer)}</textarea>`;
      }
      if(question.codeSnippet){
        const reference=question.shellEnabled&&!readOnly?`<div class="lab-coding lab-reference-code" data-language="${question.codeLanguage==='javascript'?'javascript':'python'}" data-preview="${preview||readOnly}"><header><strong>Reference code · read only</strong><button class="btn run" type="button" data-code-run ${preview||readOnly?'disabled':''}>Run</button><button class="btn secondary" type="button" data-code-stop disabled>Stop</button></header><textarea data-reference-question="${esc(question.id)}" aria-label="Reference code" readonly spellcheck="false">\n${esc(question.codeSnippet)}</textarea><section class="lab-coding-shell" aria-label="Reference code Shell"><header><strong>Shell</strong><button type="button" data-code-clear>Clear</button></header><pre aria-live="polite" tabindex="0"></pre><form><input aria-label="Program input" maxlength="8000" autocomplete="off" disabled><button type="submit" data-code-send disabled>Send</button></form></section></div>`:`<div class="exam-reference"><small>Reference code · read only</small>${codeBlock(question.codeSnippet,question.codeLanguage)}</div>`;
        control=reference+control;
      }
      if(readOnly&&studentReview&&question.type!=='coding_response') {
        let original='';
        if(question.type==='multiple_choice') {
          const selected=question.multiSelect?(Array.isArray(answer)?answer:[]):(Number.isInteger(answer)?[answer]:[]);
          original=selected.length?selected.map(index=>render(question.options?.[index]??'',question.codeLanguage)).join(''):'<p>No answer submitted.</p>';
          control=original+control;
        } else if(['written','written_code','fill_blank'].includes(question.type)) {
          control=typeof answer==='string'&&answer.trim()?`<div class="exam-original-text">${esc(answer)}</div>`:'<p>No answer submitted.</p>';
        }
        control='<section class="exam-original-answer"><h4>Your original answer</h4>'+control+'</section>';
      }
      const solutionVisible=readOnly&&(studentReview||showSolutions);
      let solution='';
      if(solutionVisible&&question.solutionExplanation){
        const text=question.solutionExplanation;
        solution=`<section class="exam-review-solution"><h4>Solution/explanation</h4>${question.type==='coding_response'&&!text.includes('```')?codeBlock(text,question.codeLanguage):render(text,question.codeLanguage)}</section>`;
      }
      if(solutionVisible&&question.reviewAcceptedAnswers?.length)solution+=`<section class="exam-review-solution"><h4>Accepted answers</h4>${question.reviewAcceptedAnswers.map(value=>`<p>${esc(value)}</p>`).join('')}</section>`;
      if(solutionVisible&&studentReview&&question.type==='multiple_choice'&&question.reviewCorrectOptions?.length)solution+=`<section class="exam-review-solution"><h4>Correct answer${question.multiSelect?'s':''}</h4>${question.reviewCorrectOptions.map(index=>render(question.options?.[index]??'',question.codeLanguage)).join('')}</section>`;
      if(solutionVisible&&showSolutions&&question.type==='multiple_choice')solution+=`<section class="exam-review-solution"><h4>Correct answer${question.multiSelect?'s':''}</h4>${(question.multiSelect?question.correctAnswers||[]:[question.correctAnswer]).map(i=>render(question.options?.[i],question.codeLanguage)).join('')}</section>`;
      if(solutionVisible&&showSolutions&&question.type==='fill_blank')solution+=`<section class="exam-review-solution"><h4>Accepted answers</h4>${(question.acceptedAnswers||[]).map(value=>`<p>${esc(value)}</p>`).join('')}</section>`;
      if(question.voided)solution+='<p class="exam-voided-notice">This question is excluded from the recorded grade.</p>';
      const comment=scores?.[question.id]?.teacherComment;
      if(readOnly&&comment)solution+=`<section class="exam-question-feedback"><h4>Teacher feedback</h4>${render(comment,question.codeLanguage)}</section>`;
      if(readOnly&&studentReview) {
        control=`<div class="exam-review-comparison${solution?'':' is-responses-only'}"><div class="exam-review-answer">${control}</div>${solution?'<div class="exam-review-guidance">'+solution+'</div>':''}</div>`;
        solution='';
      }
      const score = scores && Object.hasOwn(scores, question.id) ? scores[question.id] : null;
      const grading = scores && studentReview ? `<div class="lab-report-score lab-report-released-score" data-question-score="${esc(question.id)}">Score: <strong>${score?.gradingPending?'Pending teacher grading':esc(score?.pointsEarned ?? 0)+' / '+(Number(question.points)||0)}</strong></div>` : scores ? `<div class="lab-report-score"><label>Score for section ${index+1}<input type="number" class="quiz-manual-score" data-question-id="${esc(question.id)}" data-max="${Number(question.points)||0}" value="${esc(['written','written_code','coding_response','image_upload','diagram_response'].includes(question.type)&&score?.manualScore===null?'':score?.manualScore ?? score?.pointsEarned ?? '')}" min="0" max="${Number(question.points)||0}" step="any"></label><span> / ${Number(question.points)||0} points</span><span class="quiz-score-save-status" data-question-id="${esc(question.id)}" role="status"></span></div>` : '';
      return `<section class="lab-report-question" data-report-section="${esc(question.id)}">
        <div class="lab-report-question-meta"><span>Section ${index+1} · ${labels[question.type] || labels.written}</span><span>${Number(question.points) || 0} points</span></div>
        <div class="lab-report-prompt" id="${label}">${render(question.question,question.codeLanguage)}</div>${control}${solution}${grading}
      </section>`;
    }).join('');
  }

  function mount(root, {assignmentId='',classId='',student=false,livePreview=false,teacherPreview=false,studentEmail='',uploads=false,eager=false}={}) {
    const disposeCoding=window.LabReportCoding?.mount(root,{assignmentId,teacherPreview});
    const original=identity(), abort=new AbortController(), urls=new Map(), figures=new Set(), queue=[];
    const requested = new WeakSet();
    let active=0,closed=false,uploadCount=0,readyResolve;
    const ready = new Promise(resolve => { readyResolve=resolve; });
    const observer=!eager&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
      for(const entry of entries) if(entry.isIntersecting && figures.has(entry.target) && !requested.has(entry.target)) {
        requested.add(entry.target);
        observer.unobserve(entry.target);
        queue.push(entry.target);
      }
      drain();
    },{rootMargin:'120px'}):null;
    async function load(figure) {
      try {
        if(cacheSession!==original){imageCache.clear();cacheSession=original;}
        const query=new URLSearchParams({assignment_id:assignmentId,class_id:classId});
        if(teacherPreview)query.set('preview','1');
        if(studentEmail)query.set('student_email',studentEmail);
        const video=figure.dataset.reportVideo,responseImageId=figure.dataset.responseImage;
        const mediaId=video||responseImageId||figure.dataset.reportImage;
        const key=(video?'video:':responseImageId?'response:':'')+mediaId+'?'+query,cached=imageCache.get(key);
        let blob=cached&&Date.now()-cached.at<30000?cached.blob:null;
        if(!blob){
          const url=responseImageId?`/api/lab-reports/${encodeURIComponent(assignmentId)}/responses/images/${mediaId}`:`/api/lab-reports/${video?'videos':'images'}/${mediaId}`;
          const response=await fetch(`${url}?${query}`,{headers:headers(student),cache:'no-store',signal:AbortSignal.any?AbortSignal.any([abort.signal,AbortSignal.timeout(video?60000:15000)]):abort.signal});
          if(!response.ok)throw Error('Media unavailable. Reopen the report to retry.');
          blob=await response.blob();
        }
        if(closed||original!==identity()||!root.contains(figure))return;
        if(!video){imageCache.delete(key);imageCache.set(key,{blob,at:Date.now()});}
        let bytes=[...imageCache.values()].reduce((sum,item)=>sum+item.blob.size,0);
        for(const [old,item] of imageCache){if(imageCache.size<=12&&bytes<=12*1024*1024)break;bytes-=item.blob.size;imageCache.delete(old);}
        const url=URL.createObjectURL(blob);urls.set(figure,url);
        const image=figure.querySelector('img,video');image.src=url;image.hidden=false;figure.querySelector('span').hidden=true;
        if(!video)await image.decode?.().catch(()=>{});
      } catch(error) {if(!closed)figure.querySelector('span').textContent=error.message;}
    }
    function drain(){while(!closed&&active<2&&queue.length){const figure=queue.shift();if(!figures.has(figure))continue;active++;load(figure).finally(()=>{active--;drain();});}if(!active&&!queue.length)readyResolve();}
    function syncImages() {
      const current = new Set(root.querySelectorAll('[data-report-image],[data-report-video],[data-response-image]'));
      for (const figure of figures) {
        if (current.has(figure)) continue;
        observer?.unobserve(figure);
        if (urls.has(figure)) URL.revokeObjectURL(urls.get(figure));
        urls.delete(figure);
        figures.delete(figure);
      }
      for (const figure of current) {
        if (figures.has(figure)) continue;
        figures.add(figure);
        if (observer) observer.observe(figure);
        else queue.push(figure);
      }
      drain();
    }
    const renderedDiagrams=new WeakMap();
    const observedDiagrams=new WeakSet();
    let diagramEditor=null;
    async function drawDiagram(figure){
      try{if(!window.LabDiagramModel)await window.EagleFeatures.load('labDiagramPreview');await window.LabDiagramModel.ready();if(closed||original!==identity()||!root.contains(figure))return;const json=figure.dataset.diagramJson;if(renderedDiagrams.get(figure)===json)return;const value=JSON.parse(json),failed=await window.LabDiagramModel.prepare(value);if(closed||original!==identity()||!root.contains(figure)||figure.dataset.diagramJson!==json)return;figure.innerHTML=window.LabDiagramModel.svg(value);if(failed){figure.dataset.diagramError='true';}else{renderedDiagrams.set(figure,json);delete figure.dataset.diagramError;}}
      catch(e){if(!closed){figure.textContent=e.message;figure.dataset.diagramError='true';}}
    }
    const diagramObserver=!eager&&!livePreview&&typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){diagramObserver.unobserve(entry.target);drawDiagram(entry.target);}},{rootMargin:'120px'}):null;
    async function syncDiagrams(){
      const jobs=[];for(const figure of root.querySelectorAll('[data-diagram-json]')){if(!diagramObserver||renderedDiagrams.has(figure))jobs.push(drawDiagram(figure));else if(!observedDiagrams.has(figure)){observedDiagrams.add(figure);diagramObserver.observe(figure);}}await Promise.all(jobs);
    }
    const diagramsReady=syncDiagrams();
    async function enterDiagram(event){const button=event.target.closest?.('[data-enter-diagram]');if(!button||!root.contains(button)||button.disabled)return;const box=button.closest('[data-report-diagram]'),field=box.querySelector('[data-report-question]'),status=box.querySelector('[data-diagram-status]');button.disabled=true;
      try{await window.EagleFeatures.load('labDiagrams');if(closed||original!==identity())return;const readOnly=field?field.disabled:box.dataset.diagramReadonly==='true';
        diagramEditor=await window.LabDiagram.open({classId,reviewLayer:!!root.closest?.('.lab-exam-dashboard'),examContext:student&&window.LabExams?.isActive()?{assignmentId,questionId:field?.dataset.reportQuestion||'',clientId:window.LabExams.clientId()}:null,isCurrent:()=>!closed&&root.isConnected&&original===identity(),keepLocalOnDone:true,title:readOnly?'Diagram reference':'Lab diagram response',document:JSON.parse(field?.value||box.dataset.diagramDocument),starter:readOnly?undefined:JSON.parse(box.dataset.diagramStarter),readOnly,
          onChange:document=>{if(closed||original!==identity()||!field)return;field.value=JSON.stringify(document);box.dataset.diagramDocument=field.value;box.querySelector('[data-diagram-json]').dataset.diagramJson=field.value;syncDiagrams();field.dispatchEvent(new Event('input',{bubbles:true}));},
          save:async()=>{const report=window.EagleLab?.getState?.().report;return report?.root===root?report.save():true;},
          onDone:(_doc,saved)=>{if(!saved&&root.isConnected)status.textContent='Diagram retained in this report. Saving needs a retry; keep this tab open or submit the answers shown.';},
          onDispose:()=>{diagramEditor=null;button.disabled=false;}
        });
      }catch(e){status.textContent=e.message;}finally{if(!diagramEditor)button.disabled=false;}
    }
    root.addEventListener('click',enterDiagram);
    syncImages();
    const previewObserver = livePreview ? new MutationObserver(()=>{syncImages();syncDiagrams();}) : null;
    previewObserver?.observe(root, {childList:true});
    async function copy(event) {
      if(window.LabExams?.isActive())return;
      const button=event.target.closest?.('[data-lab-copy]');if(!button||!root.contains(button))return;
      event.preventDefault(); // A copy command inside a checklist must not toggle its checkbox.
      const status=root.querySelector('[data-copy-status]');
      try{const system=await writeClipboard(button.dataset.labCopy);if(status)status.textContent=system?'Copied to clipboard':'Copied for The Lab';button.classList.add('is-copied');button.title='Copied for The Lab';}
      catch{if(status)status.textContent='Clipboard unavailable. Select the highlighted text and copy it.';button.title='Select this text and copy it manually';}
    }
    root.addEventListener('click',copy);
    const uploadCleanups=[];
    if(uploads)root.querySelectorAll('[data-image-response]').forEach(box=>{
      const input=box.querySelector('[data-upload-file]'),button=box.querySelector('[data-upload-image]'),drop=box.querySelector('.lab-upload-drop');
      if(!input||!button||button.disabled)return;
      const status=box.querySelector('[data-upload-status]'),field=box.querySelector('[data-report-question]');
      let busy=false;
      async function upload(file){
        if(!file||busy||field.disabled)return;
        if(!/^image\/(jpeg|png|webp|gif)$/.test(file.type)||file.size>5*1024*1024){status.textContent='Choose an image file of at most 5 MB (JPEG, PNG, WebP or static GIF).';return;}
        busy=true;uploadCount++;button.disabled=true;status.textContent='Uploading image…';
        root.dispatchEvent(new CustomEvent('report-upload-state'));
        try{
          const data=new FormData();data.append('image',file);
          const response=await fetch(`/api/lab-reports/${encodeURIComponent(assignmentId)}/responses/${encodeURIComponent(box.dataset.imageResponse)}/image${teacherPreview?'?preview=1':''}`,{method:'POST',headers:headers(student),body:data,signal:AbortSignal.any([abort.signal,AbortSignal.timeout(30000)])});
          const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'Image upload failed');
          if(closed||original!==identity())return;
          field.value=result.data.id;
          box.querySelector('[data-response-preview]').innerHTML=responseImage(result.data.id);
          syncImages();button.textContent='Replace image';status.textContent='Image uploaded. Saving response…';
          field.dispatchEvent(new Event('input',{bubbles:true}));
        }catch(error){if(!closed)status.textContent=error.message;}
        finally{busy=false;uploadCount--;button.disabled=field.disabled;input.value='';root.dispatchEvent(new CustomEvent('report-upload-state'));}
      }
      button.onclick=()=>input.click();input.onchange=()=>upload(input.files[0]);
      const drag=event=>{event.preventDefault();event.stopPropagation();drop.classList.add('is-dragging');};
      const leave=()=>drop.classList.remove('is-dragging');
      const dropped=event=>{drag(event);leave();if(event.dataTransfer.files.length!==1){status.textContent='Drop one image at a time.';return;}upload(event.dataTransfer.files[0]);};
      const key=event=>{if(event.target===drop&&['Enter',' '].includes(event.key)){event.preventDefault();input.click();}};
      drop.addEventListener('dragover',drag);drop.addEventListener('dragleave',leave);drop.addEventListener('drop',dropped);drop.addEventListener('keydown',key);
      uploadCleanups.push(()=>{drop.removeEventListener('dragover',drag);drop.removeEventListener('dragleave',leave);drop.removeEventListener('drop',dropped);drop.removeEventListener('keydown',key);});
    });
    const dispose=()=>{closed=true;disposeCoding?.();diagramEditor?.dispose();diagramObserver?.disconnect();queue.length=0;abort.abort();observer?.disconnect();previewObserver?.disconnect();urls.forEach(url=>URL.revokeObjectURL(url));urls.clear();uploadCleanups.forEach(fn=>fn());root.removeEventListener('click',copy);root.removeEventListener('click',enterDiagram);readyResolve();};
    dispose.ready=Promise.all([ready,diagramsReady]);dispose.pendingUploads=()=>uploadCount;
    return dispose;
  }
  function floating(root, {topRightOffset = () => 0} = {}) {
    const panel = root.querySelector('.lab-report-window');
    const resize = root.querySelector('[data-float-resize]');
    const minimize = root.querySelector('[data-float-minimize]');
    const tile = root.querySelector('[data-float-restore]');
    const viewport = window.visualViewport;
    const margin = 8, tileSize = 48;
    const page = root.querySelector('.lab-report-page');
    let minimized = false, expanded, drag, moved = false, touchScroll;

    function bounds() {
      return {
        left: (viewport?.offsetLeft || 0) + margin,
        top: (viewport?.offsetTop || 0) + margin,
        width: (viewport?.width || innerWidth) - margin * 2,
        height: (viewport?.height || innerHeight) - margin * 2,
      };
    }

    function place({left, top, width, height}, topRight = false) {
      const area = bounds();
      if (minimized && tile) width = height = Math.min(tileSize, area.width, area.height);
      else {
        width = Math.min(Math.max(280, width), area.width);
        height = Math.min(Math.max(minimized ? 64 : 200, height), area.height);
      }
      const anchor = topRight ? Math.max(area.top, topRightOffset()) : area.top;
      if (topRight) height = Math.min(height, Math.max(Math.min(200,area.height), area.height + area.top - anchor));
      const right = area.left + area.width - width;
      const bottom = area.top + area.height - height;
      Object.assign(panel.style, {
        width: width + 'px',
        height: height + 'px',
        left: (topRight ? right : Math.max(area.left, Math.min(left, right))) + 'px',
        top: (topRight ? Math.min(bottom, anchor) : Math.max(area.top, Math.min(top, bottom))) + 'px',
      });
    }

    function clamp() { place(panel.getBoundingClientRect()); }

    function restore(topRight = false) {
      const {left, top, width, height} = panel.getBoundingClientRect();
      const focusButton = minimized || topRight;
      const size = minimized ? expanded : {width, height};
      minimized = false;
      panel.classList.remove('is-minimized');
      minimize.setAttribute('aria-expanded', 'true');
      place({left, top, width: size.width, height: size.height}, topRight);
      if (focusButton) minimize.focus({preventScroll: true});
    }

    function dragControl(target) {
      const control = target.closest('button, input, textarea, select, a, label, [contenteditable]');
      const grip = !!resize && control === resize;
      const restoreTile = !!tile && control === tile;
      return !control || grip || restoreTile ? {resize:grip, restoreTile} : null;
    }

    function start(event) {
      if (drag || event.pointerType === 'touch' || event.button !== 0 || event.isPrimary === false) return;
      moved = false;
      const grip = dragControl(event.target);
      if (!grip) return;
      if (!grip.restoreTile) event.preventDefault();
      drag = {
        id:event.pointerId, x:event.clientX, y:event.clientY,
        rect:panel.getBoundingClientRect(), resize:grip.resize,
      };
    }

    function adjust(rect, dx, dy, resizing) {
      const {left, top, width, height} = rect;
      place(resizing ? {left, top, width: width + dx, height: height + dy}
        : {left: left + dx, top: top + dy, width, height});
    }

    function move(event) {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (!moved) {
        if (Math.hypot(dx, dy) < 5) return;
        moved = true;
        panel.setPointerCapture(event.pointerId);
        panel.classList.add('is-dragging');
      }
      adjust(drag.rect, dx, dy, drag.resize);
    }

    function end(event) {
      if (drag?.id !== event.pointerId) return;
      drag = null;
      panel.classList.remove('is-dragging');
    }

    panel.addEventListener('pointerdown', start);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    panel.addEventListener('lostpointercapture', end);
    let touchButton, touchButtonPoint, touchActivatedAt = -1000;
    panel.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse') touchActivatedAt = -1000;
      touchButton = event.pointerType === 'touch' ? event.target.closest('button') : null;
      touchButtonPoint = {x:event.clientX,y:event.clientY};
    });
    panel.addEventListener('pointerup', event => {
      if (!touchButton || moved || event.pointerType !== 'touch' ||
          Math.hypot(event.clientX-touchButtonPoint.x,event.clientY-touchButtonPoint.y)>5) return;
      const button = touchButton;
      touchButton = null;
      if (button.disabled) return;
      event.preventDefault();
      touchActivatedAt = performance.now();
      button.click();
    });
    panel.addEventListener('click', event => {
      // A touch tap may deliver its compatibility click after a window changes size.
      if (event.isTrusted && event.detail > 0 &&
          performance.now()-touchActivatedAt<600) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },true);
    for (const control of [panel, resize, tile].filter(Boolean)) {
      control.addEventListener('keydown', event => {
        if (event.target !== control) return;
        const delta = {ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16]}[event.key];
        if (!delta) return;
        event.preventDefault();
        adjust(panel.getBoundingClientRect(), ...delta, control === resize);
      });
    }
    // WebKit can cancel touch pointers as it takes over a scroll gesture. Handle
    // these drags in the touch stream and cancel the native pan on the first move.
    let touchDrag;
    function startTouch(event) {
      if (event.touches.length === 2 && event.target.closest('.lab-report-page')) {
        touchDrag = null;
        panel.classList.remove('is-dragging');
        touchScroll = {y:touchCenter(event), top:page.scrollTop};
        return;
      }
      if (event.touches.length !== 1) return;
      moved = false;
      const grip = dragControl(event.target);
      if (!grip) return;
      const touch = event.changedTouches[0];
      touchDrag = {
        id:touch.identifier, x:touch.clientX, y:touch.clientY,
        rect:panel.getBoundingClientRect(), resize:grip.resize,
      };
    }
    function touchCenter(event) {
      return (event.touches[0].clientY + event.touches[1].clientY) / 2;
    }
    function moveTouch(event) {
      if (touchScroll && event.touches.length === 2) {
        event.preventDefault();
        page.scrollTop = touchScroll.top + touchScroll.y - touchCenter(event);
        return;
      }
      if (!touchDrag || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (touch.identifier !== touchDrag.id) return;
      event.preventDefault();
      const dx = touch.clientX - touchDrag.x, dy = touch.clientY - touchDrag.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      panel.classList.add('is-dragging');
      adjust(touchDrag.rect, dx, dy, touchDrag.resize);
    }
    function endTouch(event) {
      if (touchDrag && Array.from(event.changedTouches).some(touch => touch.identifier === touchDrag.id)) {
        if (moved && event.cancelable) event.preventDefault();
        touchDrag = null;
        panel.classList.remove('is-dragging');
      }
      if (event.touches.length < 2) touchScroll = null;
    }
    panel.addEventListener('touchstart', startTouch, {passive:true});
    panel.addEventListener('touchmove', moveTouch, {passive:false});
    panel.addEventListener('touchend', endTouch, {passive:false});
    panel.addEventListener('touchcancel', endTouch);
    if (tile) tile.onclick = event => { if (!moved || event.detail === 0) restore(); };
    minimize.onclick = () => {
      if (minimized) { restore(); return; }
      const rect = expanded = panel.getBoundingClientRect();
      minimized = true;
      panel.classList.add('is-minimized');
      minimize.setAttribute('aria-expanded', 'false');
      if (tile) {
        place({left: rect.right - tileSize, top: rect.top});
        tile.focus({preventScroll: true});
      } else {
        place({left: rect.left, top: rect.top, width: rect.width, height: Math.max(72, panel.querySelector('header').offsetHeight + 2)});
      }
    };
    clamp();
    window.addEventListener('resize', clamp);
    viewport?.addEventListener('resize', clamp);
    viewport?.addEventListener('scroll', clamp);
    return {restore, dispose() {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('resize', clamp);
      viewport?.removeEventListener('resize', clamp);
      viewport?.removeEventListener('scroll', clamp);
    }};
  }
  const documentBackgrounds=new WeakMap();
  function documentView(root) {
    const background=document.querySelector?.('.app-shell'),previousFocus=document.activeElement;
    const viewport=window.visualViewport;
    if(background){const state=documentBackgrounds.get(background)||{count:0,inert:background.inert};state.count++;documentBackgrounds.set(background,state);background.inert=true;}
    let disposed=false;
    const fit=()=>{
      if(!viewport)return;
      Object.assign(root.style,{top:viewport.offsetTop+'px',left:viewport.offsetLeft+'px',width:viewport.width+'px',height:viewport.height+'px'});
    };
    viewport?.addEventListener('resize',fit);
    viewport?.addEventListener('scroll',fit);
    fit();root.querySelector('.lab-report-window')?.focus?.({preventScroll:true});
    return ()=>{
      if(disposed)return;disposed=true;
      viewport?.removeEventListener('resize',fit);
      viewport?.removeEventListener('scroll',fit);
      if(background){const state=documentBackgrounds.get(background);if(--state.count===0){background.inert=state.inert;documentBackgrounds.delete(background);}}
      if(previousFocus?.isConnected)previousFocus.focus?.({preventScroll:true});
    };
  }

  async function printReport({assignment, questions, answers={}, blank=false, studentName='', studentEmail='', teacherPreview=false, student=false}) {
    if(document.querySelector('.lab-print-sheet'))throw Error('A report is already being prepared for printing.');
    const sheet=document.createElement('article');sheet.className='lab-print-sheet';
    sheet.innerHTML=`<header class="lab-print-heading"><span>THE LAB · ${blank?'LABORATORY WORKSHEET':'COMPLETED LAB REPORT'}</span><h1>${esc(assignment.name)}</h1><div>${blank?'Name: ____________________________________':`Student: ${esc(studentName)}`}<span>Date: __________________</span></div></header>${render(assignment.task)}${sections(questions,{answers:blank?{}:answers,readOnly:true,previewId:'print'})}<footer class="lab-print-footer">The Lab · ${esc(assignment.name)}</footer>`;
    sheet.querySelectorAll('textarea,input[type=text]').forEach(field=>{
      const output=document.createElement('div');output.className=blank?'lab-print-lines':'lab-print-answer';
      if(blank)output.innerHTML='<div class="lab-print-writing-line"></div>'.repeat(field.tagName==='TEXTAREA'?5:1);
      else output.textContent=field.value||'No response';field.replaceWith(output);
    });
    sheet.querySelectorAll('input[type=checkbox]').forEach(field=>{
      const mark=document.createElement('span');mark.className='lab-print-checkbox';mark.textContent=blank||!field.checked?'☐':'☑';field.replaceWith(mark);
    });
    sheet.querySelectorAll('[data-image-response]').forEach(box=>{
      if(blank)box.innerHTML='<div class="lab-print-image-space">Draw or attach your image here.</div>';
    });
    sheet.querySelectorAll('[data-report-video]').forEach(figure=>{figure.outerHTML='<p class="lab-print-video-note">Video demonstration: refer to the digital report.</p>';});
    document.body.append(sheet);
    const dispose=mount(sheet,{assignmentId:assignment.id,classId:assignment.targetClassId,student,studentEmail,teacherPreview,eager:true});
    let timeout;
    const remove=()=>{clearTimeout(timeout);dispose();sheet.remove();window.removeEventListener('afterprint',remove);};
    try{
      await dispose.ready;
      if(sheet.querySelector('[data-diagram-error]'))throw Error('A diagram could not render. Reopen the report and retry printing.');
      if([...sheet.querySelectorAll('figure img')].some(img=>img.hidden||!img.complete||!img.naturalWidth))throw Error('Some report images could not load. Reopen the report and try printing again.');
      window.addEventListener('afterprint',remove,{once:true});
      timeout=setTimeout(remove,120000);
      window.print();
    }catch(error){remove();throw error;}
  }
  window.LabReportContent={render,sections,codeBlock,displayOnly,diagramMarkup,imagePattern,mount,floating,documentView,headers,writeClipboard,readClipboard,printReport};
  window.addEventListener('eagle-context-updated',()=>{
    if(clipboardSession!==identity()){copiedText=null;clipboardSession='';}
  });
  window.addEventListener('eagle-context-updated',()=>{if(cacheSession!==identity()){imageCache.clear();cacheSession=identity();}});
})();
