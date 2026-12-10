/* Teacher report sections use the same renderer as the student report. */
(function () {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const content = () => window.LabReportContent;
  const imageMarker = index => '⟦Image ' + index + '⟧';
  const markerPattern = /⟦Image (\d+)⟧/g;
  const imageToken = (id, alt) => '![' + alt.replace(/[\]\r\n]/g, ' ') + '](lab-image:' + id + ')';
  const lines = field => field.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);

  function summary(text) {
    return String(text || '').replace(content().imagePattern, '[Image]');
  }

  function createPreview(box, assignmentId) {
    let classId, cleanup, previous;
    return {
      update(name, task, questions, nextClassId) {
        const html = '<span class="lab-report-eyebrow">STUDENT PREVIEW</span><h2>' + esc(name || 'Untitled report')
          + '</h2>' + content().render(task) + content().sections(questions, {preview:true, previewId:box.className});
        if (html === previous && classId === nextClassId) return;
        const sameClass = classId === nextClassId;
        const currentImages = new Map();
        if (sameClass) {
          for (const figure of box.querySelectorAll('[data-report-image]')) {
            const key = figure.dataset.reportImage, matches = currentImages.get(key) || [];
            matches.push(figure);
            currentImages.set(key, matches);
          }
        } else {
          cleanup?.();
          cleanup = null;
        }
        const template = document.createElement('template');
        template.innerHTML = html;
        for (const figure of template.content.querySelectorAll('[data-report-image]')) {
          const existing = currentImages.get(figure.dataset.reportImage)?.shift();
          if (!existing) continue;
          existing.querySelector('img').alt = figure.querySelector('img').alt;
          figure.replaceWith(existing);
        }
        const scrollTop = box.scrollTop;
        box.replaceChildren(template.content);
        box.scrollTop = scrollTop;
        previous = html;
        classId = nextClassId;
        cleanup ||= content().mount(box, {assignmentId, classId, livePreview:true});
      },
      dispose() {
        cleanup?.();
        cleanup = null;
        classId = previous = undefined;
        box.replaceChildren();
      },
    };
  }

  function imageTools(container, textarea, getClassId, onImage) {
    const tools = document.createElement('div');
    tools.className = 'lab-editor-image-tools';
    tools.innerHTML = '<button class="btn secondary" type="button">Add image</button><input type="file" accept="image/jpeg,image/png" hidden><span role="status">JPEG / PNG · up to 5 MB</span>';
    (textarea.closest('label') || textarea).after(tools);
    const button = tools.querySelector('button'), input = tools.querySelector('input'), status = tools.querySelector('[role=status]');
    button.onclick = () => input.click();
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        status.textContent = 'Choose an image smaller than 5 MB.';
        input.value = '';
        return;
      }
      const headers = content().headers(), classId = getClassId();
      status.textContent = 'Uploading image…';
      button.disabled = true;
      try {
        const data = new FormData();
        data.append('image', file);
        const response = await fetch('/api/lab-reports/images?class_id=' + encodeURIComponent(classId), {
          method:'POST', headers, body:data, signal:AbortSignal.timeout(30000),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) throw Error(result.error || 'Image upload failed');
        if (!container.isConnected || JSON.stringify(headers) !== JSON.stringify(content().headers()) || getClassId() !== classId) return;
        const alt = file.name.replace(/\.[^.]+$/, '').replace(/[\]\r\n]/g, ' ').slice(0,200);
        status.textContent = onImage({id:result.data.id, alt});
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
        input.value = '';
      }
    };
    textarea.addEventListener('dragover', event => { event.preventDefault(); });
    textarea.addEventListener('drop', event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      if (event.dataTransfer.files.length !== 1) { status.textContent='Drop one image at a time.'; return; }
      input.files=event.dataTransfer.files;
      input.dispatchEvent(new Event('change'));
    });
  }

  function insertImage(textarea, token) {
    // Insert at the current caret without replacing prose if a range is selected.
    textarea.setRangeText(token, textarea.selectionEnd, textarea.selectionEnd, 'end');
    textarea.dispatchEvent(new Event('input', {bubbles:true}));
  }

  function attachComposer(modal, getQuestions, assignmentId) {
    if (modal.labPreviewRefresh) return;
    const box = document.createElement('aside');
    box.className = 'lab-composer-preview';
    box.setAttribute('aria-label', 'Live lab report preview');
    modal.querySelector('.modal-content').append(box);
    const preview = createPreview(box, assignmentId);
    const classId = () => modal.querySelector('#modalAssignmentClassId')?.value || '';
    const task = modal.querySelector('#modalAssignmentTask');
    const name = modal.querySelector('#modalAssignmentName');
    imageTools(modal, task, classId, ({id, alt}) => {
      insertImage(task, '\n' + imageToken(id, alt) + '\n');
      return 'Image added. You can edit its description between [brackets].';
    });
    let timer;
    const refresh = () => {
      clearTimeout(timer);
      const enabled = modal.querySelector('#modalAssignmentType').value === 'lab_report';
      modal.classList.toggle('is-lab-composer', enabled);
      box.hidden = !enabled;
      print.hidden = !enabled;
      const tab = modal.querySelector('#composer-tab-questions');
      const label = [...(tab?.childNodes || [])].find(node => node.nodeType === 3);
      if (label) label.textContent = enabled ? 'Report sections' : 'Skills & questions';
      const heading = modal.querySelector('#composer-pane-questions h4');
      if (heading) heading.textContent = enabled ? 'Build your report sections' : 'Connect skills and add a quiz';
      const attempts = modal.querySelector('#modalAssignmentMaxQuizSubmissions')?.previousElementSibling;
      if (attempts) attempts.textContent = enabled ? 'Maximum report submissions (0 = unlimited)' : 'Quiz Max Submissions (0 = unlimited)';
      const save = modal.querySelector('.modal-save-btn');
      if (save && !/Save/.test(save.textContent)) save.textContent = enabled ? 'Create report' : 'Create Assignment';
      if (enabled) preview.update(name.value, task.value, getQuestions(), classId());
      else preview.dispose();
    };
    modal.labPreviewRefresh = refresh;
    const print=document.createElement('button');print.type='button';print.className='btn secondary';print.textContent='Print blank report';
    (modal.querySelector('.assignment-composer-footer')||box).prepend(print);
    print.onclick=async()=>{try{await content().printReport({assignment:{id:assignmentId,name:name.value,task:task.value,targetClassId:classId()},questions:getQuestions(),blank:true});}catch(error){alert(error.message);}};
    for (const field of [task, name]) {
      field.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 180); });
    }
    modal.querySelector('#modalAssignmentType').addEventListener('change', refresh);
    modal.querySelector('#modalAssignmentClassId')?.addEventListener('change', refresh);
    const original = JSON.stringify(content().headers());
    const changed = () => { if (original !== JSON.stringify(content().headers())) modal.remove(); };
    window.addEventListener('eagle-context-updated', changed);
    const observer = new MutationObserver(() => {
      if (modal.isConnected) return;
      clearTimeout(timer);
      preview.dispose();
      window.removeEventListener('eagle-context-updated', changed);
      observer.disconnect();
    });
    observer.observe(document.body, {childList:true});
    refresh();
  }

  function open({questions, onChange, counter, index=-1, classId='', assignmentId='', exam=false, examContext={}}) {
    const existing = questions[index] || {type:'written', question:'', points:10, steps:[], acceptedAnswers:[]};
    const images = new Map();
    let nextImage = 1;
    const text = String(existing.question || '').replace(content().imagePattern, (_match, alt, id) => {
      const number = nextImage++;
      images.set(number, {id, alt});
      return imageMarker(number);
    });
    const modal = document.createElement('div');
    modal.className = 'modal glass-modal lab-section-editor';
    modal.style.display = 'flex';
    const action = index < 0 ? 'Add section' : 'Save section';
    modal.innerHTML = SECTION_EDITOR;
    modal.querySelector('[role=dialog]').setAttribute('aria-label', index < 0 ? 'Add report section' : 'Edit report section');
    modal.querySelector('h3').textContent = index < 0 ? 'Add section' : 'Edit section';
    const form = modal.querySelector('form'), {type, question, points, answers, steps} = form.elements;
    let mediaId=existing.mediaId||'', mediaBusy=false,diagram=existing.diagram||{version:1,nodes:[],wires:[]};
    type.value = existing.type;
    question.value = text;
    points.value = existing.points || 10;
    answers.value = (existing.acceptedAnswers || []).join('\n');
    steps.value = (existing.steps || []).join('\n');
    form.elements.starterCode.value=existing.starterCode||'';
    form.elements.codeLanguage.value=existing.codeLanguage||'python';
    form.elements.options.value=(existing.options||[]).join('\n');
    form.elements.multiSelect.checked=!!existing.multiSelect;
    form.elements.correctAnswers.value=(existing.multiSelect?existing.correctAnswers||[]:[existing.correctAnswer??0]).map(i=>i+1).join(', ');
    form.querySelector('button[type=submit]').textContent = action;
    document.body.append(modal);
    if(exam){
      modal.classList.add('exam-question-editor');
      type.closest('label').hidden=true;
      modal.querySelector('h3').textContent='Edit '+(type.selectedOptions[0]?.textContent || 'question');
      form.querySelector('button[type=submit]').textContent='Save question';
      form.querySelector('.lab-editor-help').textContent='Write a clear question. The preview shows exactly what students will see.';
      const reference=document.createElement('div');reference.dataset.reference='';
      reference.innerHTML='<h4>Reference code</h4><p>Students can read this code but cannot change it.</p><label>Language<select name="referenceLanguage"><option value="python">Python</option><option value="javascript">JavaScript</option></select></label><label>Code (optional)<textarea name="codeSnippet" rows="8" maxlength="20000" spellcheck="false"></textarea></label><label><input type="checkbox" name="shellEnabled"> Enable Run and Shell for this code</label>';
      form.querySelector('[data-choice]').after(reference);
      form.elements.codeSnippet.value=existing.codeSnippet||'';
      form.elements.referenceLanguage.value=existing.codeLanguage||'python';
      form.elements.shellEnabled.checked=!!existing.shellEnabled;
      const solution=document.createElement('label');solution.innerHTML='<span>Solution/explanation</span><textarea name="solutionExplanation" rows="7" maxlength="20000" spellcheck="false"></textarea><small>Visible while grading, and to students only when solutions are released for review. For coding, enter solution code; Markdown fences can combine code and explanation.</small>';reference.before(solution);form.elements.solutionExplanation.value=existing.solutionExplanation||'';solution.hidden=!['written','coding_response'].includes(type.value);
      const metadata=document.createElement('section');metadata.className='exam-question-metadata';metadata.innerHTML=`<label>Section<select name="examSectionId"><option value="">Unassigned pool</option>${(examContext.sections||[]).map(s=>`<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('')}</select></label><label>Topic / bank filter<input name="examTopic" maxlength="120"></label><label>Question difficulty<input name="examDifficulty" type="number" min="1" max="10" step="1"></label>${['written','coding_response'].includes(type.value)?'<label>Grading rubric · optional<textarea name="gradingRubric" rows="4" placeholder="Correct behavior | 2\nHandles edge cases | 1"></textarea><small>One criterion per line: label | points. The total must equal the question weight. Teachers can override rubric scores manually.</small></label>':''}`;reference.before(metadata);
      form.elements.examSectionId.value=existing.sectionId||'';form.elements.examTopic.value=existing.topic||'';form.elements.examDifficulty.value=existing.difficulty||5;
      if(form.elements.gradingRubric)form.elements.gradingRubric.value=(existing.gradingRubric||[]).map(r=>r.label+' | '+r.points).join('\n');
      if(type.value==='procedure'){const note=document.createElement('p');note.className='exam-checklist-warning';note.textContent='Completion-only scoring: checking every box earns full credit. This does not verify that a procedure was performed. Use written, coding, image or diagram evidence for teacher-verified work.';metadata.append(note);}
      const length=document.createElement('label');length.innerHTML='<span>Response length</span><select name="responseLength"><option value="long">Long response</option><option value="short">Short response</option></select>';reference.before(length);form.elements.responseLength.value=existing.responseLength||'long';length.hidden=type.value!=='written';
      if(type.value==='multiple_choice'){
        form.elements.options.closest('label').hidden=true;
        form.elements.correctAnswers.closest('label').hidden=true;
        const choices=document.createElement('div');choices.className='exam-choice-editor';
        form.querySelector('[data-choice]').prepend(choices);
        let items=(existing.options?.length?existing.options:['','']).map((text,i)=>({text,correct:existing.multiSelect?(existing.correctAnswers||[]).includes(i):i===(existing.correctAnswer??0)}));
        const codeOption=text=>/^```(python|javascript|py|js)[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/.exec(text);
        modal.examOptions=()=>items.map(item=>item.text);
        function sync(){form.elements.correctAnswers.value=items.flatMap((i,n)=>i.correct?[n+1]:[]).join(', ');form.dispatchEvent(new Event('input',{bubbles:true}));}
        function drawChoices(){
          choices.innerHTML='<strong>Answer options</strong><p>Select the correct answer'+(form.elements.multiSelect.checked?'s':'')+'. Choose a code language for a multi-line snippet. Option order is shuffled for students.</p>'+items.map((item,i)=>{const match=codeOption(item.text),language=match?(match[1]==='js'?'javascript':match[1]==='py'?'python':match[1]):'text';return `<div class="exam-choice-row"><input type="${form.elements.multiSelect.checked?'checkbox':'radio'}" name="examCorrectOption" aria-label="Option ${i+1} is correct" ${item.correct?'checked':''}><div class="exam-choice-body"><select data-choice-format="${i}" aria-label="Option ${i+1} format">${[['text','Text'],['python','Python code'],['javascript','JavaScript code']].map(([value,label])=>`<option value="${value}" ${language===value?'selected':''}>${label}</option>`).join('')}</select><textarea data-choice-text="${i}" aria-label="Answer option ${i+1}" maxlength="7900" rows="${match?5:2}" spellcheck="${!match}" placeholder="Answer option ${i+1}">\n${esc(match?match[2]:item.text)}</textarea></div><button type="button" data-remove-option="${i}" aria-label="Remove option ${i+1}" ${items.length<=2?'disabled':''}>×</button></div>`;}).join('')+'<button type="button" class="btn secondary" data-add-option '+(items.length>=20?'disabled':'')+'>+ Answer option</button>';
          function updateOption(i){const field=choices.querySelector(`[data-choice-text="${i}"]`),language=choices.querySelector(`[data-choice-format="${i}"]`).value;items[i].text=language==='text'?field.value:'```'+language+'\n'+field.value+'\n```';field.rows=language==='text'?2:5;field.spellcheck=language==='text';sync();}
          choices.querySelectorAll('[data-choice-text]').forEach(field=>field.oninput=()=>updateOption(Number(field.dataset.choiceText)));
          choices.querySelectorAll('[data-choice-format]').forEach(field=>field.onchange=()=>updateOption(Number(field.dataset.choiceFormat)));
          choices.querySelectorAll('[name=examCorrectOption]').forEach((field,i)=>field.onchange=()=>{if(!form.elements.multiSelect.checked)items.forEach(item=>item.correct=false);items[i].correct=field.checked;sync();});
          choices.querySelector('[data-add-option]').onclick=()=>{items.push({text:'',correct:false});drawChoices();choices.querySelectorAll('[data-choice-text]').item(items.length-1).focus();sync();};
          choices.querySelectorAll('[data-remove-option]').forEach(b=>b.onclick=()=>{items.splice(Number(b.dataset.removeOption),1);drawChoices();sync();});
        }
        form.elements.multiSelect.onchange=()=>{if(!form.elements.multiSelect.checked){const first=items.findIndex(i=>i.correct);items.forEach((item,i)=>item.correct=i===first);}drawChoices();sync();};
        modal.applyAIChoices=proposal=>{form.elements.multiSelect.checked=!!proposal.multiSelect;items=proposal.options.map((text,i)=>({text,correct:proposal.multiSelect?(proposal.correctAnswers||[]).includes(i):i===proposal.correctAnswer}));drawChoices();sync();};
        drawChoices();
      }
      if(window.ExamQuestionAI?.supported(type.value)){
        const ai=document.createElement('button');ai.type='button';ai.className='btn secondary';ai.dataset.buildWithAi='';ai.textContent='Build with AI';modal.querySelector('.workspace-modal-header').append(ai);
        ai.onclick=()=>window.ExamQuestionAI.open({...examContext,examDefaultPoints:Number(points.value),type:type.value,classId,onAccept:proposal=>{
          if(!modal.isConnected)return;
          question.value=proposal.question;
          form.elements.codeLanguage.value=proposal.codeLanguage||'python';form.elements.referenceLanguage.value=proposal.codeLanguage||'python';
          form.elements.codeSnippet.value=proposal.codeSnippet||'';form.elements.starterCode.value=proposal.starterCode||'';
          form.elements.solutionExplanation.value=proposal.solutionExplanation||'';form.elements.responseLength.value=proposal.responseLength||'long';form.elements.shellEnabled.checked=false;
          answers.value=(proposal.acceptedAnswers||[]).join('\n');steps.value=(proposal.steps||[]).join('\n');
          modal.applyAIChoices?.(proposal);render();
        }});
      }
    }

    const preview = createPreview(modal.querySelector('.lab-section-preview'), assignmentId);
    const status = form.querySelector('[data-status]');
    const gallery = form.querySelector('.lab-editor-attachments');
    let timer, previousMarkers;
    const getQuestion = () => ({
      ...existing, type:type.value,
      starterCode:type.value==='coding_response'?form.elements.starterCode.value:undefined,
      codeLanguage:exam&&type.value!=='coding_response'?form.elements.referenceLanguage.value:form.elements.codeLanguage.value,
      ...(exam?{sectionId:form.elements.examSectionId.value||undefined,topic:form.elements.examTopic.value,difficulty:Number(form.elements.examDifficulty.value),gradingRubric:form.elements.gradingRubric?form.elements.gradingRubric.value.split('\n').filter(v=>v.trim()).map(line=>{const parts=line.split('|');return {label:parts.slice(0,-1).join('|').trim(),points:Number(parts.at(-1))};}):[],...(['written','coding_response'].includes(type.value)?{solutionExplanation:form.elements.solutionExplanation.value}:{}),responseLength:form.elements.responseLength.value,codeSnippet:form.elements.codeSnippet.value,shellEnabled:form.elements.shellEnabled.checked}:{}),
      options:type.value==='multiple_choice'?(modal.examOptions?.()||lines(form.elements.options)):[],
      multiSelect:form.elements.multiSelect.checked,
      correctAnswers:form.elements.correctAnswers.value.split(/[ ,]+/).filter(Boolean).map(v=>Number(v)-1),
      correctAnswer:Number(form.elements.correctAnswers.value.split(/[ ,]+/)[0])-1,
      diagram:['diagram','diagram_response'].includes(type.value)?diagram:undefined,
      mediaId:['image','video'].includes(type.value)?mediaId:undefined,
      mediaAlt:form.elements.mediaAlt.value,
      question:question.value.replace(markerPattern, (marker, number) => {
        const image = images.get(Number(number));
        return image ? imageToken(image.id, image.alt) : marker;
      }),
      points:['text_box','image','video','diagram'].includes(type.value) ? 0 : Number(points.value),
      steps:type.value === 'procedure' ? lines(steps) : [],
      acceptedAnswers:type.value === 'fill_blank' ? lines(answers) : [],
    });
    const visibleImages = () => [...new Set([...question.value.matchAll(markerPattern)].map(match => Number(match[1])))].filter(id => images.has(id));
    function syncAttachments() {
      const markers = visibleImages(), key = markers.join(',');
      if (key === previousMarkers) return;
      previousMarkers = key;
      gallery.innerHTML = markers.map(id => '<div><label>Image ' + id + ' description<input data-image-alt="' + id + '" maxlength="200" value="' + esc(images.get(id).alt)
        + '"></label><button type="button" class="btn secondary" data-image-remove="' + id + '">Remove image</button></div>').join('');
      gallery.querySelectorAll('[data-image-alt]').forEach(input => {
        input.oninput = () => { images.get(Number(input.dataset.imageAlt)).alt = input.value; };
      });
      gallery.querySelectorAll('[data-image-remove]').forEach(button => {
        button.onclick = () => {
          question.value = question.value.split(imageMarker(Number(button.dataset.imageRemove))).join('');
          render();
          question.focus();
        };
      });
    }
    function render() {
      if(exam)form.querySelector('[data-reference]').hidden=!['written','multiple_choice','fill_blank'].includes(type.value);
      const isText = type.value === 'text_box'||type.value==='diagram';
      const isMedia = ['image','video'].includes(type.value);
      form.querySelector('[data-points]').hidden = points.disabled = isText||isMedia;
      form.querySelector('[data-media]').hidden=!isMedia;
      form.querySelector('[data-diagram-author]').hidden=!['diagram','diagram_response'].includes(type.value);
      form.querySelector('[data-diagram-help]').textContent=type.value==='diagram'?'Create the diagram students will view as instructions.':'Create a starting diagram for students, or leave it empty for a blank canvas. Students can reset to this starting point.';
      question.required=!isMedia;
      const mediaFile=form.querySelector('[data-media-file]');
      mediaFile.accept=type.value==='video'?'video/mp4,video/webm':'image/jpeg,image/png';
      form.querySelector('[data-media-help]').textContent=type.value==='video'?'MP4 / WebM · up to 50 MB':'JPEG / PNG · up to 5 MB';
      form.querySelector('[data-media-button]').textContent=mediaId?'Replace '+type.value:'Upload '+type.value;
      form.querySelector('[data-coding]').hidden=type.value!=='coding_response';
      form.querySelector('[data-choice]').hidden=type.value!=='multiple_choice';
      form.querySelector('[data-answers]').hidden = type.value !== 'fill_blank';
      form.querySelector('[data-steps]').hidden = type.value !== 'procedure';
      form.querySelector('[data-question-label]').textContent = isText ? 'Text box content' : 'Instructions';
      syncAttachments();
      preview.update('Section preview', '', [getQuestion()], classId);
    }
    const original = JSON.stringify(content().headers());
    const changed = () => { if (original !== JSON.stringify(content().headers())) close(); };
    window.addEventListener('eagle-context-updated', changed);
    function close() {
      clearTimeout(timer);clearTimeout(questionJournalTimer);window.removeEventListener('pagehide',questionJournal);
      preview.dispose();
      modal.remove();
      document.removeEventListener('keydown', key);
      window.removeEventListener('eagle-context-updated', changed);
    }
    function key(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
      }
      if (event.key !== 'Tab') return;
      const items = [...modal.querySelectorAll('button,input,textarea,select')].filter(el => !el.disabled && el.getClientRects().length);
      const first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', key);
    modal.querySelector('[data-cancel]').onclick = close;
    form.querySelector('[data-diagram-edit]').onclick=async()=>{try{await window.EagleFeatures.load('labDiagrams');if(!modal.isConnected)return;await window.LabDiagram.open({isCurrent:()=>modal.isConnected&&original===JSON.stringify(content().headers()),title:type.value==='diagram'?'Instruction diagram':'Student starting diagram',document:diagram,savedMessage:'Saved to assignment draft',onChange:doc=>{diagram=doc;render();},save:async()=>true});}catch(e){status.textContent=e.message;}};
    imageTools(modal, question, () => classId, image => {
      if (visibleImages().length >= 12) return 'Use at most 12 images per section.';
      const number = nextImage++;
      images.set(number, image);
      insertImage(question, imageMarker(number));
      render();
      return 'Image inserted. Move its marker to place it anywhere in the text.';
    });
    const questionJournalId=classId+':'+(assignmentId||'draft')+':'+(questions[index]?.id||type.value);
    let questionJournalTimer;
    const questionJournal=()=>{if(exam&&modal.isConnected&&original===JSON.stringify(content().headers()))window.ExamRecovery?.write('question',questionJournalId,{question:getQuestion(),assignmentId,type:type.value});};
    const recoveredQuestion=exam?window.ExamRecovery?.read('question',questionJournalId):null;
    if(recoveredQuestion?.question&&recoveredQuestion.assignmentId===assignmentId&&recoveredQuestion.type===type.value){
      const notice=document.createElement('section');notice.className='exam-recovery-notice';notice.innerHTML='<p>An unfinished question draft is available on this device.</p><button type="button" class="btn secondary" data-question-restore>Restore unfinished draft</button><button type="button" class="btn secondary" data-question-discard>Discard recovery</button>';form.prepend(notice);
      notice.querySelector('[data-question-discard]').onclick=()=>{window.ExamRecovery.remove('question',questionJournalId);notice.remove();};
      notice.querySelector('[data-question-restore]').onclick=()=>{const q=recoveredQuestion.question;question.value=q.question||'';points.value=q.points||1;answers.value=(q.acceptedAnswers||[]).join('\n');steps.value=(q.steps||[]).join('\n');form.elements.starterCode.value=q.starterCode||'';form.elements.codeLanguage.value=q.codeLanguage||'python';form.elements.referenceLanguage.value=q.codeLanguage||'python';form.elements.codeSnippet.value=q.codeSnippet||'';form.elements.shellEnabled.checked=!!q.shellEnabled;form.elements.solutionExplanation.value=q.solutionExplanation||'';form.elements.responseLength.value=q.responseLength||'long';form.elements.examSectionId.value=q.sectionId||'';form.elements.examTopic.value=q.topic||'';form.elements.examDifficulty.value=q.difficulty||5;if(form.elements.gradingRubric)form.elements.gradingRubric.value=(q.gradingRubric||[]).map(r=>r.label+' | '+r.points).join('\n');mediaId=q.mediaId||'';diagram=q.diagram||diagram;modal.applyAIChoices?.(q);notice.remove();render();};
    }
    form.addEventListener('input',()=>{clearTimeout(questionJournalTimer);questionJournalTimer=setTimeout(questionJournal,120);});
    window.addEventListener('pagehide',questionJournal,{once:true});
    form.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 180); });
    type.onchange = () => {mediaId=type.value===existing.type?existing.mediaId||'':'';render();};
    form.elements.mediaAlt.value=existing.mediaAlt||'';
    const mediaBox=form.querySelector('[data-media]'),mediaInput=form.querySelector('[data-media-file]'),mediaButton=form.querySelector('[data-media-button]');
    mediaButton.onclick=()=>mediaInput.click();
    async function uploadMedia(file){
      if(!file||mediaBusy)return;
      const kind=type.value,limit=(kind==='video'?50:5)*1024*1024;
      if(file.size>limit||!(kind==='video'?/^video\/(mp4|webm)$/:/^image\/(jpeg|png)$/).test(file.type)){status.textContent='Choose a supported '+kind+' file within the size limit.';return;}
      const auth=JSON.stringify(content().headers());
      mediaBusy=true;mediaButton.disabled=true;type.disabled=true;status.textContent='Uploading '+kind+'…';
      try{
        const data=new FormData();data.append(kind,file);
        const response=await fetch('/api/lab-reports/'+(kind==='video'?'videos':'images')+'?class_id='+encodeURIComponent(classId),{method:'POST',headers:content().headers(),body:data,signal:AbortSignal.timeout(120000)});
        const result=await response.json();if(!response.ok||!result.ok)throw Error(result.error||'Upload failed');
        if(!modal.isConnected||auth!==JSON.stringify(content().headers()))return;
        mediaId=result.data.id;if(!form.elements.mediaAlt.value)form.elements.mediaAlt.value=file.name.replace(/\.[^.]+$/,'').slice(0,200);
        status.textContent='Upload complete.';render();
      }catch(error){status.textContent=error.message;}
      finally{mediaBusy=false;mediaButton.disabled=false;type.disabled=false;mediaInput.value='';}
    }
    mediaInput.onchange=()=>uploadMedia(mediaInput.files[0]);
    mediaBox.ondragover=event=>{event.preventDefault();mediaBox.classList.add('is-dragging');};
    mediaBox.ondragleave=()=>mediaBox.classList.remove('is-dragging');
    mediaBox.ondrop=event=>{event.preventDefault();mediaBox.classList.remove('is-dragging');if(event.dataTransfer.files.length===1)uploadMedia(event.dataTransfer.files[0]);else status.textContent='Drop one file at a time.';};
    form.onsubmit = event => {
      event.preventDefault();
      if(mediaBusy){status.textContent='Wait for the upload to finish.';return;}
      const q = getQuestion();
      if(exam&&(q.gradingRubric.some(r=>!r.label||!Number.isFinite(r.points)||r.points<=0)||q.gradingRubric.length>12||q.gradingRubric.length&&Math.abs(q.gradingRubric.reduce((n,r)=>n+r.points,0)-q.points)>.00001)){status.textContent='Rubric criteria need positive points that total the question weight.';return;}

      if(exam&&type.value==='multiple_choice'&&[...form.querySelectorAll('[data-choice-text]')].some(field=>!field.value.trim())){status.textContent='Fill every answer option or remove the empty option.';return;}
      if (['image','video'].includes(q.type)&&!mediaId){status.textContent='Upload a file for this item.';return;}
      if ((!q.question.trim()&&!['image','video'].includes(q.type)) || q.question.length > 20000) {
        status.textContent = 'Use 1–20,000 characters for this section, including image references.';
        return;
      }
      if(q.type==='multiple_choice' && (q.options.length<2||q.options.length>20||q.options.some(o=>o.length>8000)||!q.correctAnswers.length||(!q.multiSelect&&q.correctAnswers.length!==1)||new Set(q.correctAnswers).size!==q.correctAnswers.length||q.correctAnswers.some(i=>!Number.isInteger(i)||i<0||i>=q.options.length))){status.textContent='Add 2–20 options of at most 8,000 characters and select valid correct option numbers. Single choice needs one correct option.';return;}
      if (q.type === 'procedure' && (!q.steps.length || q.steps.length > 50 || q.steps.some(step => step.length > 500))) {
        status.textContent = 'Add 1–50 steps of at most 500 characters.';
        return;
      }
      if (q.type === 'fill_blank' && (!q.acceptedAnswers.length || q.acceptedAnswers.length > 20 || q.acceptedAnswers.some(answer => answer.length > 500))) {
        status.textContent = 'Add 1–20 accepted answers of at most 500 characters.';
        return;
      }
      if (index < 0) {
        q.id = 'q' + Date.now() + '_' + counter.value++;
        questions.push(q);
      } else questions[index] = q;
      if(exam)window.ExamRecovery?.remove('question',questionJournalId);
      close();
      onChange();
    };
    render();
    question.focus();
  }

  const SECTION_EDITOR = `<section class="modal-content" role="dialog" aria-modal="true">
    <header class="workspace-modal-header"><div><h3></h3></div><button type="button" class="btn secondary" data-cancel>Cancel</button></header>
    <div class="lab-section-editor-grid"><form>
      <label>Section type<select name="type"><option value="written">Written response</option><option value="coding_response">Coding response</option><option value="multiple_choice">Multiple choice</option><option value="fill_blank">Fill in the blank</option><option value="procedure">Procedure checklist</option><option value="diagram">Diagram instruction</option><option value="diagram_response">Student diagram response</option><option value="image_upload">Student image upload</option><option value="image">Image</option><option value="video">Video</option><option value="text_box">Text box</option></select></label>
      <label><span data-question-label>Instructions</span><textarea name="question" rows="6" maxlength="20000" required></textarea></label>
      <p class="lab-editor-help">Wrap commands or multiple lines in {curly braces} to make them click-to-copy. Add an image at the cursor, then move its marker anywhere in the text.</p>
      <div class="lab-editor-attachments"></div>
      <div data-diagram-author hidden><button class="btn secondary" type="button" data-diagram-edit>Enter Simulator</button><p data-diagram-help class="lab-editor-help"></p></div>
      <div data-media class="lab-upload-drop" hidden><p>Drop your file here</p><button type="button" class="btn secondary" data-media-button>Upload file</button><input type="file" data-media-file hidden><small data-media-help></small><label>Image description / video caption<input name="mediaAlt" maxlength="200"></label></div>
      <div data-coding hidden><label>Language<select name="codeLanguage"><option value="python">Python</option><option value="javascript">JavaScript</option></select></label><label>Starter code (optional)<textarea name="starterCode" rows="8" maxlength="20000" spellcheck="false"></textarea></label><small>Leave blank for an empty editor. Coding responses are manually graded.</small></div>
      <div data-choice hidden><label>Answer options · one per line<textarea name="options" rows="5"></textarea></label><label><input type="checkbox" name="multiSelect"> Allow multiple selections</label><label>Correct option numbers (starting at 1, separated by commas)<input name="correctAnswers" placeholder="1, 3"></label><small>Multi-select earns full credit only when the selected set matches exactly.</small></div>
      <label data-points>Points<input name="points" type="number" min="1" max="10000" required></label>
      <label data-answers>Accepted answers · one per line<textarea name="answers" rows="3"></textarea><small>Matched without case or surrounding whitespace.</small></label>
      <label data-steps>Checklist steps · one per line<textarea name="steps" rows="6"></textarea><small>Every checkbox must be selected for credit. Maximum 50 steps, 500 characters per step.</small></label>
      <p role="status" data-status></p>
      <button class="btn run" type="submit"></button>
    </form><aside class="lab-section-preview" aria-label="Live section preview"></aside></div>
  </section>`;
  window.LabReportEditor = {open, attachComposer, summary};
})();
