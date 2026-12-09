const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decoder}=require('../static/js/lab-report-coding.js');
const vm=require('node:vm');
const fs=require('node:fs');

test('student exam preference updates code suggestions immediately and pause disables them',()=>{
  const events={},field={disabled:false,dataset:{},value:'print(1)'},elements=new Map(),completion={enabled:null,setEnabled(value){this.enabled=value;},hide(){}},cm={on(){},setOption(){},toTextArea(){},refresh(){}};
  const box={dataset:{language:'python'},querySelector(selector){if(selector==='[data-report-question],[data-reference-question]')return field;if(!elements.has(selector))elements.set(selector,{});return elements.get(selector);}};
  let exam=true,paused=false,choice=false;
  const window={EagleIDE:{getContext:()=>({})},LabReportContent:{headers:()=>({})},LabExams:{isActive:()=>exam,isPaused:()=>paused,autocompleteEnabled:()=>choice},CodeMirror:{fromTextArea:()=>cm},EagleAutocomplete:{createEngine:()=>completion},addEventListener:(type,fn)=>events[type]=fn,removeEventListener:(type,fn)=>{assert.equal(events[type],fn);delete events[type];}};
  const sandbox={window,requestAnimationFrame(){},cancelAnimationFrame(){},MutationObserver:class{observe(){}disconnect(){}},ResizeObserver:class{observe(){}disconnect(){}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/lab-report-coding.js'),'utf8'),sandbox);
  const dispose=window.LabReportCoding.mount({querySelectorAll:()=>[box]});assert.equal(completion.enabled,false);
  choice=true;events['eagle-exam-autocomplete-changed']();assert.equal(completion.enabled,true);
  paused=true;events['eagle-run-state-change']();assert.equal(completion.enabled,false);
  paused=false;events['eagle-run-state-change']();assert.equal(completion.enabled,true);
  exam=false;choice=false;events['eagle-run-state-change']();assert.equal(completion.enabled,true,'Ordinary reports retain autocomplete');
  dispose();assert.equal(completion.enabled,false);assert.deepEqual(events,{});
});

test('report shell preserves errors and decodes stdin across every stream split',()=>{
  const source='Name: [[_IDE_INPUT_]]\r\nJamie\nTraceback: example\n';
  for(let split=0;split<=source.length;split++){
    let output='',inputs=0;
    const stream=decoder(text=>output+=text,()=>inputs++);
    stream.push(source.slice(0,split));stream.push(source.slice(split));stream.finish();
    assert.equal(output,'Name: Jamie\nTraceback: example\n',`split ${split}`);
    assert.equal(inputs,1);
  }
});

test('starter reset confirms, restores authored source, and respects exam pause and account changes',async()=>{
  const events={},handlers={},field={disabled:false,dataset:{reportQuestion:'code'},value:'student draft',dispatchEvent(){this.inputs=(this.inputs||0)+1;},focus(){}};
  const reset={dataset:{codeStarter:'# original\n'}},toggle={},toggleLabel={},starter={value:'# original\n'},elements=new Map([['[data-report-question],[data-reference-question]',field],['[data-code-reset]',reset],['[data-exam-autocomplete]',toggle],['[data-code-completion-control]',toggleLabel],['[data-code-starter]',starter]]);
  const box={dataset:{language:'python'},querySelector(selector){if(!elements.has(selector))elements.set(selector,{});return elements.get(selector);}};
  let allowed=false,paused=false,token='first',confirms=0,choice=true,value=field.value;
  const cm={on:(name,fn)=>handlers[name]=fn,getValue:()=>value,setValue(next){value=next;handlers.change();},setOption(){},refresh(){},focus(){},toTextArea(){}};
  const window={EagleIDE:{getContext:()=>({})},LabReportContent:{headers:()=>({token})},LabExams:{confirm:async()=>{confirms++;return allowed;},isActive:()=>true,isPaused:()=>paused,autocompleteEnabled:()=>choice,setAutocompleteEnabled(next){choice=next;events['eagle-exam-autocomplete-changed']();}},CodeMirror:{fromTextArea:()=>cm},confirm(){confirms++;return allowed;},addEventListener:(type,fn)=>events[type]=fn,removeEventListener(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/lab-report-coding.js'),'utf8'),{window,Event:class{},requestAnimationFrame(){},cancelAnimationFrame(){},MutationObserver:class{observe(){}disconnect(){}},ResizeObserver:class{observe(){}disconnect(){}}});
  window.LabReportCoding.mount({querySelectorAll:()=>[box]});
  assert.equal(toggleLabel.hidden,false);toggle.checked=false;toggle.onchange();assert.equal(choice,false);
  await reset.onclick();assert.equal(value,'student draft');assert.equal(field.inputs,undefined);
  allowed=true;await reset.onclick();assert.equal(value,'# original\n');assert.equal(field.value,starter.value);assert.equal(field.inputs,1);
  paused=true;await reset.onclick();assert.equal(confirms,2);assert.equal(field.inputs,1);
  paused=false;token='other';await reset.onclick();assert.equal(confirms,2);
});

test('report shell handles repeated inputs and an incomplete marker at exit',()=>{
  let output='',inputs=0;
  const stream=decoder(text=>output+=text,()=>inputs++);
  for(const chunk of ['First [[_IDE_','INPUT_]]','\r','\n1\nSecond [[_IDE_INPUT_]]\n2\n[[_IDE_'])stream.push(chunk);
  stream.finish();assert.equal(output,'First 1\nSecond 2\n[[_IDE_');assert.equal(inputs,2);
});
