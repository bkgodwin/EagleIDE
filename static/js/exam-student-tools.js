/* Exam-only reading and scratch tools. Annotations never change graded answers. */
(function () {
  'use strict';
  const fonts={arial:'Arial, Helvetica, sans-serif',verdana:'Verdana, Geneva, sans-serif',times:'"Times New Roman", Times, serif',georgia:'Georgia, serif',trebuchet:'"Trebuchet MS", Arial, sans-serif'};
  const sizes=[16,18,20,22,24,28];
  const sessions=new WeakMap();
  const context=()=>window.EagleIDE?.getContext?.()||{};
  const account=()=>{const c=context();return (c.currentUser?.email||c.currentTeacher?.email||'').toLowerCase();};
  const auth=()=>window.LabReportContent.headers(true);
  function button(text,label){const node=document.createElement('button');node.type='button';node.textContent=text;if(label){node.title=label;node.setAttribute('aria-label',label);}return node;}
  function read(key,fallback){try{const text=localStorage.getItem(key);return text&&text.length<=64000?JSON.parse(text):fallback;}catch{return fallback;}}
  function write(key,value){try{const text=JSON.stringify(value);if(text.length<=64000)localStorage.setItem(key,text);}catch{}}
  function calculate(source){
    if(typeof source!=='string'||source.length>100||/\d\s+\d/.test(source)||!/^[\d.\s+*/()%−×÷√-]+$/.test(source))throw Error('Enter a calculation');
    const text=source.replace(/−/g,'-').replace(/×/g,'*').replace(/÷/g,'/').replace(/\s/g,'');let at=0;
    function factor(depth=0){
      if(depth>16)throw Error('Calculation is too complex');
      let value;
      if(text[at]==='+'){at++;value=factor(depth+1);}else if(text[at]==='-'){at++;value=-factor(depth+1);}
      else if(text[at]==='√'){at++;value=Math.sqrt(factor(depth+1));}
      else if(text[at]==='('){at++;value=sum(depth+1);if(text[at++]!==')')throw Error('Close the parentheses');}
      else{const match=/^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(at));if(!match)throw Error('Check the calculation');at+=match[0].length;value=Number(match[0]);}
      while(text[at]==='%'){at++;value/=100;}return value;
    }
    function product(depth){let value=factor(depth);while(text[at]==='*'||text[at]==='/'){const op=text[at++],right=factor(depth);if(op==='/'&&right===0)throw Error('Cannot divide by zero');value=op==='*'?value*right:value/right;}return value;}
    function sum(depth=0){let value=product(depth);while(text[at]==='+'||text[at]==='-'){const op=text[at++],right=product(depth);value=op==='+'?value+right:value-right;}return value;}
    const value=sum();if(at!==text.length||!Number.isFinite(value))throw Error('Check the calculation');return Number(value.toPrecision(12));
  }
  function confirm(root,message){
    if(!root?.isConnected||window.LabExams.isPaused())return Promise.resolve(false);
    const old=root.querySelector('.exam-tool-confirm');old?.cancel?.();
    return new Promise(resolve=>{
      const box=document.createElement('div');box.className='exam-tool-confirm';box.setAttribute('role','alertdialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Confirm exam action');
      const panel=document.createElement('div'),text=document.createElement('p'),yes=button('Continue'),no=button('Go back');text.textContent=message;panel.append(text,no,yes);box.append(panel);root.append(box);
      const previous=document.activeElement;let done=false;
      const finish=value=>{if(done)return;done=true;box.remove();if(previous?.isConnected)previous.focus({preventScroll:true});resolve(value);};
      box.cancel=()=>finish(false);yes.onclick=()=>finish(!window.LabExams.isPaused());no.onclick=()=>finish(false);
      box.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(false);}if(e.key==='Tab'){e.preventDefault();(document.activeElement===no?yes:no).focus();}};
      no.focus({preventScroll:true});
    });
  }
  function confirmTagged(root,action){const session=sessions.get(root),tagged=session?.tagged()||[];return tagged.length?confirm(root,`Questions tagged for review: ${tagged.join(', ')}. Continue to ${action} the exam?`):Promise.resolve(true);}
  function mount(root,{assignmentId,attemptId,preview=false}){
    const panel=root.querySelector('.lab-report-window'),page=root.querySelector('.lab-report-page');
    const sidebar=document.createElement('aside');sidebar.className='exam-student-sidebar';sidebar.setAttribute('aria-label','Exam tools and navigation');
    sidebar.innerHTML='<div class="exam-sidebar-tools"></div><div class="exam-sidebar-heading"></div><div data-exam-timer-host></div><div class="exam-reading-settings"><label>Reading font<select data-exam-font aria-label="Exam reading font"></select></label><label>Text size<select data-exam-size aria-label="Exam text size"></select></label><label>Response text size<select data-exam-response-size aria-label="Response text size"></select></label><label>Code text size<select data-exam-code-size aria-label="Code text size"></select></label><small data-reading-status role="status"></small></div><div class="exam-scratch-tools"></div><nav class="exam-question-nav" aria-label="Question navigation"></nav><div class="exam-sidebar-status"></div><div class="exam-sidebar-actions"></div>';
    panel.prepend(sidebar);panel.classList.add('exam-student-layout');
    const compact=window.innerWidth<700;panel.classList.toggle('exam-sidebar-collapsed',compact);
    const expand=button('☰','Expand or collapse exam tools');expand.setAttribute('aria-expanded',String(!compact));sidebar.querySelector('.exam-sidebar-tools').append(expand);
    expand.onclick=()=>{const collapsed=panel.classList.toggle('exam-sidebar-collapsed');expand.setAttribute('aria-expanded',String(!collapsed));};
    const narrow=window.matchMedia('(max-width:699px)');
    const resizeSidebar=()=>{panel.classList.toggle('exam-sidebar-collapsed',narrow.matches);expand.setAttribute('aria-expanded',String(!narrow.matches));};
    narrow.addEventListener('change',resizeSidebar);
    const header=panel.querySelector(':scope > header');
    if(header)sidebar.querySelector('.exam-sidebar-heading').append(header);
    const commands=[...root.querySelectorAll('[data-report-submit],[data-report-close]')];const seen=new Set();
    for(const command of commands){const key=command.hasAttribute('data-report-submit')?'submit':'close';if(seen.has(key)){command.remove();continue;}seen.add(key);command.title=key==='submit'?'Submit exam':'Pause and exit';command.setAttribute('aria-label',command.title);sidebar.querySelector('.exam-sidebar-actions').append(command);}
    root.querySelectorAll('.lab-report-window-tools,.lab-report-command-bar,[data-report-status-top]').forEach(node=>node.remove());
    const progress=root.querySelector('.lab-report-progress'),status=root.querySelector('.lab-report-actions');if(progress)sidebar.querySelector('.exam-sidebar-status').append(progress);if(status)sidebar.querySelector('.exam-sidebar-status').append(status);
    const nextUnanswered=button('Next unanswered','Go to the next unanswered question');sidebar.querySelector('.exam-scratch-tools').append(nextUnanswered);
    const key=`eagle-exam-notes:${account()}:${assignmentId}:${attemptId}`,stored=read(key,{}),notes=new Map();
    const sections=[...page.querySelectorAll('[data-report-section]')].filter(section=>section.querySelector('[data-report-question]')),links=new Map();
    sections.forEach((section,index)=>{const saved=stored&&Object.hasOwn(stored,section.dataset.reportSection)?stored[section.dataset.reportSection]:{};notes.set(section.dataset.reportSection,{tagged:saved?.tagged===true,eliminated:Array.isArray(saved?.eliminated)?saved.eliminated.filter(i=>Number.isInteger(i)&&i>=0&&i<20):[],highlights:Array.isArray(saved?.highlights)?saved.highlights.filter(i=>Number.isInteger(i)&&i>=0&&i<20000).slice(0,2000):[]});const link=button(String(index+1),'Go to question '+(index+1));link.onclick=()=>section.scrollIntoView({block:'start',behavior:'auto'});sidebar.querySelector('.exam-question-nav').append(link);links.set(section,link);});
    let currentSection=sections[0];
    function answered(section){const fields=[...section.querySelectorAll('[data-report-question]')];if(!fields.length)return false;const choices=fields.filter(f=>['radio','checkbox'].includes(f.type));if(section.querySelector('.lab-diagram-response')){try{const diagram=JSON.parse(fields.find(f=>f.value)?.value||'{}');return !!(diagram.nodes?.length||diagram.wires?.length||diagram.equipment?.length);}catch{return false;}}return choices.length?(choices[0].type==='checkbox'&&!section.querySelector('.lab-report-options')?choices.every(f=>f.checked):choices.some(f=>f.checked)):fields.some(f=>f.value?.trim());}
    function updateNav(section){const link=links.get(section),note=notes.get(section.dataset.reportSection);link.classList.toggle('is-answered',answered(section));link.classList.toggle('is-unanswered',!answered(section));link.setAttribute('aria-label',`Question ${sections.indexOf(section)+1}, ${answered(section)?'answered':'unanswered'}${note.tagged?', flagged':''}`);if(section===currentSection)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}
    const updateCurrent=section=>{currentSection=section;sections.forEach(updateNav);};
    sections.forEach(section=>{updateNav(section);links.get(section).addEventListener('click',()=>updateCurrent(section));});
    const progressEvent=event=>{const section=event.target.closest('[data-report-section]');if(section&&links.has(section))updateNav(section);};page.addEventListener('input',progressEvent);page.addEventListener('change',progressEvent);
    const navigationObserver=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{const visible=entries.filter(e=>e.isIntersecting).sort((a,b)=>a.boundingClientRect.top-b.boundingClientRect.top);if(visible[0])updateCurrent(visible[0].target);},{root:page,rootMargin:'-5% 0px -65% 0px'}):null;sections.forEach(section=>navigationObserver?.observe(section));
    nextUnanswered.onclick=()=>{const start=sections.indexOf(currentSection),section=[...sections.slice(start+1),...sections.slice(0,start+1)].find(s=>!answered(s));if(section){updateCurrent(section);section.scrollIntoView({block:'start'});section.querySelector('input:not([type=hidden]),textarea,button')?.focus({preventScroll:true});}else nextUnanswered.textContent='All questions answered';};
    const save=()=>{write(key,Object.fromEntries(notes));sections.forEach(updateNav);};
    const session={tagged:()=>sections.flatMap((section,index)=>notes.get(section.dataset.reportSection).tagged?[index+1]:[])};sessions.set(root,session);
    let highlightMode=false,drag=null;
    const highlight=button('Highlight','Toggle question highlighting');highlight.dataset.examHighlight='';highlight.setAttribute('aria-pressed','false');
    const scratch=sidebar.querySelector('.exam-scratch-tools');scratch.append(highlight);
    highlight.onclick=()=>{highlightMode=!highlightMode;if(highlightMode&&currentSection)tokenize(currentSection);highlight.setAttribute('aria-pressed',String(highlightMode));root.classList.toggle('exam-highlighting',highlightMode);};
    function tokenize(section){
      const prompt=section.querySelector('.lab-report-prompt');if(!prompt||prompt.dataset.tokenized)return;prompt.dataset.tokenized='true';
      const walker=document.createTreeWalker(prompt,NodeFilter.SHOW_TEXT,{acceptNode:node=>node.parentElement.closest('pre,code,button,svg')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}),nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
      let index=0;const note=notes.get(section.dataset.reportSection),marked=new Set(note.highlights);
      for(const text of nodes){const fragment=document.createDocumentFragment();for(const word of text.textContent.split(/(\s+)/)){if(!word)continue;if(/^\s+$/.test(word))fragment.append(document.createTextNode(word));else{const span=document.createElement('span');span.className='exam-highlight-word';span.dataset.examWord=String(index);span.textContent=word;span.tabIndex=index===0?0:-1;span.setAttribute('role','button');span.setAttribute('aria-pressed',String(marked.has(index)));span.setAttribute('aria-label','Highlight word: '+word);if(marked.has(index))span.classList.add('is-highlighted');fragment.append(span);index++;}}text.replaceWith(fragment);}
    }
    for(const [index,section] of sections.entries()){
      const note=notes.get(section.dataset.reportSection),meta=section.querySelector('.lab-report-question-meta'),tools=document.createElement('div');tools.className='exam-question-tools';
      if(meta?.firstElementChild)meta.firstElementChild.textContent=meta.firstElementChild.textContent.replace(/^(?:Question|Section) \d+/,`Question ${index+1}`);
      const tag=button('⚑','Tag question '+(index+1)+' for review');tag.dataset.examTag='';tag.setAttribute('aria-pressed',String(note.tagged));
      const sync=()=>{section.classList.toggle('exam-question-tagged',note.tagged);links.get(section).classList.toggle('is-tagged',note.tagged);tag.setAttribute('aria-pressed',String(note.tagged));};tag.onclick=()=>{note.tagged=!note.tagged;sync();save();};sync();
      const clear=button('Clear highlights','Clear highlights for question '+(index+1));clear.dataset.examClearHighlights='';clear.onclick=()=>{note.highlights=[];section.querySelectorAll('.is-highlighted').forEach(word=>{word.classList.remove('is-highlighted');word.setAttribute('aria-pressed','false');});save();};tools.append(clear,tag);meta?.append(tools);
      if(note.highlights.length)tokenize(section);
      section.querySelectorAll('.lab-report-options label').forEach((label,i)=>{
        const row=document.createElement('div');row.className='exam-student-choice-row';label.before(row);row.append(label);
        const eliminate=button('','Cross out answer option '+(i+1));eliminate.className='exam-eliminate';eliminate.dataset.examEliminate=String(i);eliminate.innerHTML='<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 10h14M6 4h8M6 16h8M4 17 17 4"/></svg>';
        const syncChoice=()=>{const value=note.eliminated.includes(i);row.classList.toggle('is-eliminated',value);eliminate.setAttribute('aria-pressed',String(value));};syncChoice();
        eliminate.onclick=()=>{note.eliminated=note.eliminated.includes(i)?note.eliminated.filter(n=>n!==i):[...note.eliminated,i];syncChoice();save();};row.append(eliminate);
      });
    }
    function paint(end){if(!drag)return;const words=drag.section.querySelectorAll('[data-exam-word]'),note=notes.get(drag.section.dataset.reportSection),low=Math.min(drag.start,end),high=Math.max(drag.start,end),values=new Set(drag.original);for(let i=low;i<=high;i++)drag.erase?values.delete(i):values.add(i);note.highlights=[...values].sort((a,b)=>a-b).slice(0,2000);const marked=new Set(note.highlights);words.forEach(word=>{const highlighted=marked.has(Number(word.dataset.examWord));word.classList.toggle('is-highlighted',highlighted);word.setAttribute('aria-pressed',String(highlighted));});}
    function down(event){if(!highlightMode||window.LabExams.isPaused()||event.button>0)return;const section=event.target.closest('[data-report-section]');if(!section||!event.target.closest('.lab-report-prompt')||event.target.closest('pre,code,button'))return;tokenize(section);const word=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-exam-word]');if(!word)return;event.preventDefault();drag={id:event.pointerId,section,start:Number(word.dataset.examWord),original:[...notes.get(section.dataset.reportSection).highlights],erase:word.classList.contains('is-highlighted')};section.setPointerCapture(event.pointerId);paint(drag.start);}
    function move(event){if(!drag||drag.id!==event.pointerId)return;event.preventDefault();const word=document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-exam-word]');if(word&&drag.section.contains(word))paint(Number(word.dataset.examWord));}
    function up(event){if(drag?.id!==event.pointerId)return;drag=null;save();}
    function keyboardHighlight(event){const word=event.target.closest('[data-exam-word]');if(!highlightMode||!word||window.LabExams.isPaused())return;const section=word.closest('[data-report-section]'),words=[...section.querySelectorAll('[data-exam-word]')],index=words.indexOf(word),note=notes.get(section.dataset.reportSection);if(['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();const next=words[Math.max(0,Math.min(words.length-1,index+(event.key==='ArrowLeft'?-1:1)))];word.tabIndex=-1;next.tabIndex=0;next.focus();}else if([' ','Enter'].includes(event.key)){event.preventDefault();const value=Number(word.dataset.examWord);note.highlights=note.highlights.includes(value)?note.highlights.filter(i=>i!==value):[...note.highlights,value].slice(0,2000);word.classList.toggle('is-highlighted',note.highlights.includes(value));word.setAttribute('aria-pressed',String(note.highlights.includes(value)));save();}}
    page.addEventListener('keydown',keyboardHighlight);
    page.addEventListener('pointerdown',down);page.addEventListener('pointermove',move);page.addEventListener('pointerup',up);page.addEventListener('pointercancel',up);
    const calcToggle=button('Calculator','Open or close calculator');calcToggle.dataset.examCalculator='';calcToggle.setAttribute('aria-expanded','false');scratch.append(calcToggle);
    const calc=document.createElement('section');calc.className='exam-calculator';calc.hidden=true;calc.setAttribute('aria-label','Calculator');
    const display=document.createElement('input');display.readOnly=true;display.setAttribute('aria-label','Calculator display');const result=document.createElement('output');result.setAttribute('aria-live','polite');const keys=document.createElement('div');keys.className='exam-calculator-keys';calc.append(display,result,keys);panel.append(calc);
    const minimize=button('Minimize calculator','Minimize calculator');minimize.dataset.calculatorMinimize='';calc.prepend(minimize);minimize.onclick=()=>{calc.hidden=true;calcToggle.setAttribute('aria-expanded','false');calcToggle.focus();};
    let expression='';
    function press(value){if(window.LabExams.isPaused())return;if(value==='C'){expression='';result.textContent='';}else if(value==='⌫')expression=expression.slice(0,-1);else if(value==='='){try{expression=String(calculate(expression));result.textContent=expression;}catch(error){result.textContent=error.message;}}else if(expression.length<80)expression+=value;display.value=expression;}
    for(const value of ['C','⌫','(',')','7','8','9','÷','4','5','6','×','1','2','3','−','0','.','%','+','√','=']){const key=button(value);key.onclick=()=>press(value);keys.append(key);}
    display.onkeydown=event=>{const value=event.key==='Enter'?'=':event.key==='Backspace'?'⌫':event.key==='Escape'?'C':event.key;if(/^[\d.()+*/%=-]$/.test(value)||['C','⌫','='].includes(value)){event.preventDefault();press(value);}};
    calcToggle.onclick=()=>{calc.hidden=!calc.hidden;calcToggle.setAttribute('aria-expanded',String(!calc.hidden));if(!calc.hidden){panel.classList.remove('exam-sidebar-collapsed');expand.setAttribute('aria-expanded','true');}};
    const responseSize=sidebar.querySelector('[data-exam-response-size]'),codeSize=sidebar.querySelector('[data-exam-code-size]');for(const n of sizes)responseSize.add(new Option(n+' px',String(n)));for(const n of [12,14,...sizes])codeSize.add(new Option(n+' px',String(n)));
    const font=sidebar.querySelector('[data-exam-font]'),size=sidebar.querySelector('[data-exam-size]'),readingStatus=sidebar.querySelector('[data-reading-status]');
    for(const name of Object.keys(fonts)){const option=new Option(name==='times'?'Times New Roman':name==='trebuchet'?'Trebuchet MS':name[0].toUpperCase()+name.slice(1),name);font.add(option);}for(const number of sizes)size.add(new Option(number+' px',String(number)));
    const prefKey='eagle-exam-reading:'+account(),originalAccount=account();let preferences=read(prefKey,{font:'arial',size:18}),changed=0,closed=false,saveTimer,preferenceChain=Promise.resolve();
    function apply(value){preferences={font:value?.font==='tahoma'?'verdana':Object.hasOwn(fonts,value?.font)?value.font:'arial',size:sizes.includes(value?.size)?value.size:18,responseSize:sizes.includes(value?.responseSize)?value.responseSize:16,codeSize:[12,14,...sizes].includes(value?.codeSize)?value.codeSize:14};root.style.setProperty('--exam-reading-font',fonts[preferences.font]);root.style.setProperty('--exam-reading-size',preferences.size+'px');font.value=preferences.font;size.value=String(preferences.size);responseSize.value=String(preferences.responseSize);codeSize.value=String(preferences.codeSize);root.style.setProperty('--exam-response-size',preferences.responseSize+'px');root.style.setProperty('--exam-code-size',preferences.codeSize+'px');window.dispatchEvent(new Event('eagle-exam-reading-changed'));write(prefKey,preferences);}
    apply(preferences);
    fetch('/api/lab-exams/preferences',{headers:auth(),cache:'no-store',signal:AbortSignal.timeout(10000)}).then(r=>r.json()).then(data=>{if(!closed&&account()===originalAccount&&!changed&&data.ok)apply(data.preferences);}).catch(()=>{});
    function remember(){changed++;apply({font:font.value,size:Number(size.value),responseSize:Number(responseSize.value),codeSize:Number(codeSize.value)});readingStatus.textContent='Saving reading settings…';clearTimeout(saveTimer);saveTimer=setTimeout(()=>{const value={...preferences};preferenceChain=preferenceChain.then(async()=>{try{if(account()!==originalAccount)return;const response=await fetch('/api/lab-exams/preferences',{method:'POST',headers:{...auth(),'Content-Type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error();if(!closed)readingStatus.textContent='Reading settings saved';}catch{if(!closed)readingStatus.textContent='Saved on this device; account sync unavailable.';}});},250);}
    font.onchange=remember;size.onchange=remember;responseSize.onchange=remember;codeSize.onchange=remember;
    return()=>{closed=true;navigationObserver?.disconnect();page.removeEventListener('input',progressEvent);page.removeEventListener('change',progressEvent);page.removeEventListener('keydown',keyboardHighlight);narrow.removeEventListener('change',resizeSidebar);root.querySelector('.exam-tool-confirm')?.cancel?.();page.removeEventListener('pointerdown',down);page.removeEventListener('pointermove',move);page.removeEventListener('pointerup',up);page.removeEventListener('pointercancel',up);sessions.delete(root);};
  }
  window.ExamStudentTools={mount,confirm,confirmTagged,calculate};
})();
