const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=name=>fs.readFileSync(path.join(__dirname,'../static/js',name),'utf8');

test('full-page reports follow the visible keyboard viewport and release focus and listeners on close',()=>{
  const events={},background={inert:false},previous={isConnected:true,focus(){this.restored=true;}};
  const viewport={offsetLeft:0,offsetTop:0,width:390,height:844,
    addEventListener:(name,fn)=>events[name]=fn,removeEventListener:(name,fn)=>{assert.equal(events[name],fn);delete events[name];}};
  const panel={focus(){this.focused=true;}},root={style:{},querySelector:()=>panel};
  const sandbox={window:{visualViewport:viewport,addEventListener(){}},document:{querySelector:()=>background,activeElement:previous}};
  vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const dispose=sandbox.window.LabReportContent.documentView(root);
  assert.equal(background.inert,true);assert.equal(panel.focused,true);
  viewport.height=420;viewport.offsetTop=20;events.resize();
  assert.equal(root.style.height,'420px');assert.equal(root.style.top,'20px');
  dispose();assert.equal(background.inert,false);assert.equal(previous.restored,true);assert.deepEqual(events,{});
});

test('nested diagram views can close after their report without leaving account controls inert',()=>{
  const background={inert:false},root={querySelector:()=>null};
  const sandbox={window:{addEventListener(){}},document:{querySelector:()=>background}};
  vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const view=sandbox.window.LabReportContent.documentView;
  const report=view(root),diagram=view(root),library=view(root);
  report();assert.equal(background.inert,true);diagram();diagram();assert.equal(background.inert,true);
  library();assert.equal(background.inert,false);
});

test('report copy commands preserve exact text and never turn HTML or remote images into markup',()=>{
  const sandbox={window:{addEventListener(){}}};vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const html=sandbox.window.LabReportContent.render('Use {printf "<script>"} then <img onerror="alert(1)">. ![remote](https://tracker.test/a)');
  assert.match(html,/data-lab-copy="printf &quot;&lt;script&gt;&quot;"/);
  assert.doesNotMatch(html,/<script>|<img/);
  assert.match(html,/&lt;img onerror/);
  const image=sandbox.window.LabReportContent.render('![<unsafe>](lab-image:'+'a'.repeat(32)+')');
  assert.match(image,/data-report-image="a{32}"/);
  assert.match(image,/alt="&lt;unsafe&gt;"/);
});

test('question references and fenced blocks highlight escaped source with a plain-code fallback',()=>{
  const calls=[],sandbox={window:{addEventListener(){},hljs:{getLanguage:lang=>['python','javascript'].includes(lang),highlight(text,options){calls.push({text,...options});return {value:'<span class="hljs-keyword">return</span> &lt;unsafe&gt;'};}}}};
  vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const content=sandbox.window.LabReportContent;
  const html=content.sections([{id:'snippet',type:'written',question:'Read this code.',codeSnippet:'return "<unsafe>"',codeLanguage:'javascript',points:1}]);
  assert.match(html,/class="lab-code-block".*hljs-keyword/);assert.match(html,/&lt;unsafe&gt;/);assert.equal(calls[0].language,'javascript');
  const fenced=content.render('Example:\n```python\nreturn {"value": "<unsafe>"}\n```\nDone.');
  assert.match(fenced,/Example:.*lab-code-block.*Done\./s);assert.doesNotMatch(fenced,/data-lab-copy/);
  sandbox.window.hljs=null;
  assert.match(content.codeBlock('<img src=x onerror=alert(1)>'),/&lt;img/);
  assert.doesNotMatch(content.codeBlock('<img src=x onerror=alert(1)>'),/<img/);
});

test('a text box displays multiline commands and interleaves private images without collecting answers',()=>{
  const sandbox={window:{addEventListener(){}}};
  vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const id='a'.repeat(32);
  const html=sandbox.window.LabReportContent.sections([{id:'intro', type:'text_box', points:0,
    question:'Before ![Diagram](lab-image:'+id+') between {\nfirst line\n\nsecond line\n} after'}]);
  assert.match(html,/Before .*data-report-image="a{32}".* between .*data-lab-copy="&#10;first line&#10;&#10;second line&#10;".* after/s);
  assert.doesNotMatch(html,/data-report-question|<textarea|<input|points/);
  const embedded = sandbox.window.LabReportContent.render('{one\n![Diagram](lab-image:'+id+')two}');
  assert.match(embedded,/data-lab-copy="one&#10;two".*<code>one\n<\/code>.*data-report-image="a{32}".*<code>two<\/code>/s);
});

test('instruction clipboard survives denied browser permission and clears on account changes',async()=>{
  const events={},ctx={USER_TOKEN:'first'};
  const sandbox={
    window:{EagleIDE:{getContext:()=>ctx},addEventListener:(name,callback)=>(events[name] ||= []).push(callback)},
    navigator:{clipboard:{writeText:async()=>{throw Error('Denied');},readText:async()=>{throw Error('Denied');}}},
  };
  vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const clipboard=sandbox.window.LabReportContent;
  assert.equal(await clipboard.writeClipboard('printf "hello"\n'),false);
  assert.equal(await clipboard.readClipboard(),'printf "hello"\n');
  ctx.USER_TOKEN='second';
  events['eagle-context-updated'].forEach(callback=>callback());
  await assert.rejects(clipboard.readClipboard(),/Denied/);
});

test('availability rejects a stale account response and deduplicates in-flight reads',async()=>{
  const events={},button={},requests=[];
  let resolveOld;
  const ctx={USER_TOKEN:'old',currentConfig:{eagle_lab_enabled:true}};
  const sandbox={window:{EagleIDE:{getContext:()=>ctx},addEventListener:(name,fn)=>events[name]=fn,dispatchEvent(){}},document:{getElementById:()=>button},AbortSignal,CustomEvent:class{},fetch:async(_url,options)=>{requests.push(options);if(options.headers['X-User-Token']==='old')return new Promise(resolve=>resolveOld=resolve);return {ok:true,json:async()=>({ok:true,data:{available:false,class_ids:[],role:'student'}})};}};
  vm.runInNewContext(source('eagle-lab-access.js'),sandbox);
  const pending=sandbox.window.EagleLabAccess.refresh();assert.equal(requests.length,1);
  ctx.USER_TOKEN='new';await sandbox.window.EagleLabAccess.refresh();
  resolveOld({ok:true,json:async()=>({ok:true,data:{available:true,class_ids:['private-old-class'],role:'student'}})});
  await pending;assert.equal(button.hidden,true);assert.deepEqual(Array.from(sandbox.window.EagleLabAccess.get().class_ids),[]);
  await sandbox.window.EagleLabAccess.refresh();assert.equal(requests.length,2);
});

test('public Lab remains discoverable when private classroom features are disabled',async()=>{
  const ctx={currentConfig:{eagle_lab_enabled:false,infra_sim_enabled:false}},button={};
  const sandbox={window:{EagleIDE:{getContext:()=>ctx},addEventListener(){},dispatchEvent(){}},document:{getElementById:()=>button},AbortSignal,CustomEvent:class{},fetch:async()=>({ok:true,json:async()=>({ok:true,data:{available:true,infra_available:true,server_available:false,class_ids:[]}})})};
  vm.runInNewContext(source('eagle-lab-access.js'),sandbox);
  await sandbox.window.EagleLabAccess.refresh();assert.equal(button.hidden,false);
});

test('CoTeacher report reads use the student token while media authoring retains its scoped teacher header',()=>{
  const ctx={TEACHER_TOKEN:'student-session',currentTeacher:{is_coteacher:true}};
  const sandbox={window:{EagleIDE:{getContext:()=>ctx},addEventListener(){}}};vm.runInNewContext(source('lab-report-content.js'),sandbox);
  assert.deepEqual({...sandbox.window.LabReportContent.headers(true)},{'X-User-Token':'student-session'});
  assert.deepEqual({...sandbox.window.LabReportContent.headers()},{'X-Teacher-Token':'student-session'});
});

test('dedicated media keeps instructions and never creates a response or score field',()=>{
  const sandbox={window:{addEventListener(){}}};vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const renderer=sandbox.window.LabReportContent;
  const html=renderer.sections([{id:'a',type:'image',mediaId:'a'.repeat(32),question:'Compare <script>hardware</script>',mediaAlt:'Router'},
    {id:'v',type:'video',mediaId:'b'.repeat(32),question:'Watch this procedure.'}],{scores:{}});
  assert.match(html,/data-report-image="a{32}"/);assert.match(html,/data-report-video="b{32}"/);
  assert.match(html,/&lt;script&gt;hardware&lt;\/script&gt;/);assert.match(html,/<video controls preload="metadata" playsinline/);
  assert.doesNotMatch(html,/data-report-question|quiz-manual-score|<script>/);
  assert.equal(renderer.displayOnly({type:'video'}),true);
  const invalid=renderer.sections([{type:'image',mediaId:'https://untrusted.test/image.png'}]);
  assert.doesNotMatch(invalid,/<img|https:/);
});

test('coding reset keeps the authored starter separate from the draft and escapes its attribute',()=>{
  const sandbox={window:{addEventListener(){}}};vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const renderer=sandbox.window.LabReportContent,questions=[{id:'code',type:'coding_response',question:'Complete the function.',starterCode:'# "quoted" <tag>\r\npass',points:1}];
  const html=renderer.sections(questions,{answers:{code:'student draft'}});
  assert.match(html,/data-code-starter="# &quot;quoted&quot; &lt;tag&gt;&#13;&#10;pass"/);
  assert.match(html,/>\nstudent draft<\/textarea>/);
  assert.match(html,/<header>.*data-exam-autocomplete.*data-code-reset.*data-code-run/);
  assert.doesNotMatch(renderer.sections(questions,{readOnly:true}),/data-code-reset|data-exam-autocomplete/);
  assert.doesNotMatch(renderer.sections([{...questions[0],starterCode:''}]),/data-code-reset/);
});

test('student image answers show private previews and grading uses the same questions with a score per response',()=>{
  const sandbox={window:{addEventListener(){}}};vm.runInNewContext(source('lab-report-content.js'),sandbox);
  const renderer=sandbox.window.LabReportContent,questions=[{id:'photo',type:'image_upload',question:'Upload evidence.',points:5}];
  const editable=renderer.sections(questions,{answers:{photo:'c'.repeat(32)}});
  assert.match(editable,/data-response-image="c{32}"/);assert.match(editable,/data-upload-image/);assert.match(editable,/type="file" accept="image\/jpeg,image\/png,image\/webp,image\/gif"/);
  const graded=renderer.sections(questions,{answers:{photo:'c'.repeat(32)},readOnly:true,scores:{photo:{pointsEarned:4}}});
  assert.match(graded,/data-response-image="c{32}"/);assert.match(graded,/quiz-manual-score.*value="4"/);
  assert.doesNotMatch(graded,/data-upload-image|type="file"/);
});
