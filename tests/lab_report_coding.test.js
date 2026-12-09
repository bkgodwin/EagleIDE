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

test('report shell handles repeated inputs and an incomplete marker at exit',()=>{
  let output='',inputs=0;
  const stream=decoder(text=>output+=text,()=>inputs++);
  for(const chunk of ['First [[_IDE_','INPUT_]]','\r','\n1\nSecond [[_IDE_INPUT_]]\n2\n[[_IDE_'])stream.push(chunk);
  stream.finish();assert.equal(output,'First 1\nSecond 2\n[[_IDE_');assert.equal(inputs,2);
});
