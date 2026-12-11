const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function setup(platform='iPad',touchPoints=platform==='iPad'?5:0,preferences=new Map()) {
  const events={},timers=new Map(),requests=[],intervals=[];let clock=0,entries=0,exits=0;
  const element=()=>({classList:{add(){},toggle(){},remove(){}},style:{setProperty(){}},remove(){},focus(){},addEventListener(){},setAttribute(){},querySelector(){return element();},querySelectorAll:()=>[]});
  const document={body:{...element(),append(){}},hasFocus:()=>true,visibilityState:'visible',hidden:false,createElement:element,addEventListener:(type,fn)=>events[type]=fn,fullscreenEnabled:platform==='Win32',fullscreenElement:null};
  document.documentElement={requestFullscreen:async()=>{entries++;document.fullscreenElement=document.documentElement;events.fullscreenchange();}};
  document.exitFullscreen=async()=>{exits++;document.fullscreenElement=null;events.fullscreenchange();};
  const context={USER_TOKEN:'student'};
  const window={EagleIDE:{getContext:()=>context},addEventListener:(type,fn)=>events[type]=fn,innerWidth:820,orientation:0,visualViewport:{width:820,height:1180,addEventListener(){}}};
  window.dispatchEvent=event=>events[event.type]?.(event);window.removeEventListener=(type)=>{delete events[type];};
  const screen={width:820,height:1180,orientation:{angle:0,type:'portrait-primary'}};
  const sandbox={
    Event,window,document,screen,navigator:{platform,userAgent:platform,maxTouchPoints:touchPoints},Uint8Array,Map,Math,Date,AbortSignal,CustomEvent:class{constructor(type){this.type=type;}},localStorage:{getItem:key=>preferences.get(key),setItem:(key,value)=>preferences.set(key,value)},
    requestAnimationFrame:fn=>{fn();return 1;},cancelAnimationFrame(){},clearInterval(){},setInterval(fn){intervals.push(fn);},setTimeout(fn){timers.set(++clock,fn);return clock;},clearTimeout(id){timers.delete(id);},
    fetch:async(path,options)=>{const data=options.body&&JSON.parse(options.body);requests.push({path,data});return{ok:true,json:async()=>({ok:true,ready:true,coding:false,checks:[],attempt:{status:'active'}})};}
  };vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/lab-exams.js'),'utf8'),sandbox);
  timers.clear(); // The account-restoration poll is outside these interaction tests.
  const fire=event=>{let prevented=false;events[event.type]({...event,preventDefault(){prevented=true;}});return prevented;};
  return{api:window.LabExams,window,document,screen,events,requests,fire,sandbox,intervals,mount:()=>{const root={...element(),isConnected:true,contains:target=>!!target?.owned};return{root,dispose:window.LabExams.mount(root,()=>({responses:[],revision:0}))};},entries:()=>entries,exits:()=>exits,flushTimers:()=>{const fns=[...timers.values()];timers.clear();fns.forEach(fn=>fn());}};
}
const assignment={id:'exam',name:'Test'};

test('brief blur and owned native spelling menus do not pause, but hidden and sustained blur do',async()=>{
  const s=setup();await s.api.begin(assignment);s.mount();
  s.events.blur();s.flushTimers();assert.equal(s.api.isPaused(),false);
  s.document.hasFocus=()=>false;
  s.fire({type:'contextmenu',target:{owned:true,closest:()=>true}});s.events.blur();s.flushTimers();assert.equal(s.api.isPaused(),false);
  s.document.hidden=true;s.events.visibilitychange();assert.equal(s.api.isPaused(),true,'Hidden pages never inherit the native-menu exemption');
  const other=setup();await other.api.begin(assignment);other.mount();other.document.hasFocus=()=>false;other.events.blur();other.flushTimers();assert.equal(other.api.isPaused(),true);
});

test('late heartbeat responses cannot unlock a newer security pause',async()=>{
  const s=setup();let time=100000;s.sandbox.Date={now:()=>time};await s.api.begin(assignment);s.mount();time+=8000;
  const original=s.sandbox.fetch;let release;
  s.sandbox.fetch=(path,options)=>JSON.parse(options.body||'{}').action==='heartbeat'?new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({ok:true,ready:true,coding:false,checks:[],attempt:{status:'active'}})});}):original(path,options);
  const pending=s.intervals[0]();assert.equal(typeof release,'function');await s.api.pause('hidden');release();await pending;assert.equal(s.api.isPaused(),true);
});

test('an immediate return waits for its pause request before claiming resume',async()=>{
  const s=setup();await s.api.begin(assignment);s.mount();const original=s.sandbox.fetch;let release;
  s.sandbox.fetch=(path,options)=>JSON.parse(options.body||'{}').action==='pause'?new Promise(resolve=>{release=()=>resolve({ok:true,json:async()=>({ok:true})});}):original(path,options);
  const pausing=s.api.pause('blur'),resuming=s.api.begin(assignment);await Promise.resolve();await Promise.resolve();
  assert.equal(s.requests.filter(r=>r.data?.action==='start').length,1,'No resume before the pause is durable');
  release();await pausing;await resuming;assert.equal(s.requests.filter(r=>r.data?.action==='start').length,2);
});

test('exam autocomplete defaults on, persists per account and leaves other accounts enabled',()=>{
  const preferences=new Map(),s=setup('Linux',0,preferences),context=s.window.EagleIDE.getContext();
  context.currentUser={email:'first@example.test'};context.USER_TOKEN='private-token';
  assert.equal(s.api.autocompleteEnabled(),true);s.api.setAutocompleteEnabled(false);assert.equal(s.api.autocompleteEnabled(),false);
  context.currentUser={email:'second@example.test'};assert.equal(s.api.autocompleteEnabled(),true);
  context.currentUser={email:'first@example.test'};assert.equal(s.api.autocompleteEnabled(),false);
  const reload=setup('Linux',0,preferences);reload.window.EagleIDE.getContext().currentUser={email:'first@example.test'};assert.equal(reload.api.autocompleteEnabled(),false);
  assert.ok([...preferences.keys()].every(key=>!key.includes('private-token')));
});

test('exam accepts autocorrect, composition and short clipboard text without accepting long paste or drops',async()=>{
  const s=setup();await s.api.begin(assignment);
  for(const inputType of ['insertReplacementText','insertCompositionText','insertText'])assert.equal(s.fire({type:'beforeinput',inputType,data:'a corrected word'}),false,inputType);
  for(const text of ['word','a'.repeat(20),'😀'.repeat(20)]){
    assert.equal(s.fire({type:'paste',clipboardData:{getData:()=>text}}),false);
    assert.equal(s.fire({type:'beforeinput',inputType:'insertFromPaste',data:text}),false);
  }
  assert.equal(s.fire({type:'paste',clipboardData:{getData:()=>'a'.repeat(21)}}),true);
  assert.equal(s.fire({type:'beforeinput',inputType:'insertFromPaste',data:'a'.repeat(21)}),true);
  assert.equal(s.fire({type:'beforeinput',inputType:'insertFromPaste',data:null,dataTransfer:{getData:()=>'a'.repeat(21)}}),true);
  assert.equal(s.fire({type:'drop'}),true);
  assert.equal(s.fire({type:'beforeinput',inputType:'insertFromDrop',data:'word'}),true);
  assert.equal(s.fire({type:'selectstart',target:{closest:()=>null}}),true);
  assert.equal(s.fire({type:'selectstart',target:{closest:()=>true}}),true,'Unregistered elements do not bypass selection protection');
  s.api.finished();assert.equal(s.fire({type:'paste',clipboardData:{getData:()=>'a'.repeat(100)}}),false);
});

test('iPad split screen is checked on entry and resize, ignoring keyboard and visual zoom',async()=>{
  const s=setup();s.window.innerWidth=500;
  await assert.rejects(s.api.begin(assignment),/Expand Safari/);assert.equal(s.requests.length,0);
  s.window.innerWidth=820;await s.api.begin(assignment);
  s.window.visualViewport.width=400;s.window.visualViewport.height=300;s.events.resize();s.flushTimers();
  assert.equal(s.api.isPaused(),false,'Keyboard and pinch zoom must not pause an exam');
  s.window.innerWidth=540;s.events.resize();s.flushTimers();
  assert.equal(s.api.isPaused(),true);assert.equal(s.requests.at(-1).data.reason,'split_screen');
  s.window.innerWidth=1180;s.window.orientation=90;await s.api.begin(assignment);
  assert.equal(s.api.isPaused(),false,'Full-width landscape is valid');
  s.window.innerWidth=820;s.events.resize();s.flushTimers();assert.equal(s.requests.at(-1).data.reason,'split_screen');
});

test('desktop-mode iPad is monitored but ordinary desktop resizing is permitted',async()=>{
  const ipad=setup('MacIntel',5);ipad.window.innerWidth=500;
  await assert.rejects(ipad.api.begin(assignment),/Expand Safari/);
  const mac=setup('MacIntel');mac.window.innerWidth=500;await mac.api.begin(assignment);assert.equal(mac.api.isPaused(),false);
  const naturalLandscape=setup();delete naturalLandscape.window.orientation;naturalLandscape.screen.orientation.angle=90;await naturalLandscape.api.begin(assignment);assert.equal(naturalLandscape.api.isPaused(),false,'Orientation type takes precedence over a natural-orientation angle');
  const desktop=setup('Linux');desktop.window.innerWidth=400;await desktop.api.begin(assignment);assert.equal(desktop.api.isPaused(),false);
});

test('Windows fullscreen is entered before starting and exits after pause or completion',async()=>{
  const s=setup('Win32');await s.api.begin(assignment);assert.equal(s.entries(),1);assert.equal(s.requests.find(r=>r.path.endsWith('/session')&&r.data?.action==='start').data.action,'start');
  s.document.fullscreenElement=null;s.events.fullscreenchange();assert.equal(s.api.isPaused(),true);assert.equal(s.requests.at(-1).data.reason,'fullscreen');
  await s.api.begin(assignment);assert.equal(s.entries(),2);s.api.finished();assert.equal(s.exits(),1);
  const preexisting=setup('Win32');preexisting.document.fullscreenElement=preexisting.document.documentElement;await preexisting.api.begin(assignment);preexisting.api.finished();assert.equal(preexisting.exits(),1);
  const paused=setup('Win32');await paused.api.begin(assignment);await paused.api.pause('leave');assert.equal(paused.exits(),1);assert.equal(paused.api.isPaused(),true);
  const denied=setup('Win32');denied.document.documentElement.requestFullscreen=async()=>{throw Error('Denied');};
  await assert.rejects(denied.api.begin(assignment),/Fullscreen is required/);assert.equal(denied.requests.length,0,'No attempt starts before fullscreen permission');
  const unsupported=setup('Win32');unsupported.document.fullscreenEnabled=false;await unsupported.api.begin(assignment);assert.equal(unsupported.entries(),0);assert.equal(unsupported.api.isPaused(),false);
});

test('exam clipboard ownership is limited to its mounted report and registered diagram',async()=>{
  const s=setup();await s.api.begin(assignment);
  const field={},other={},diagramField={};
  const report={isConnected:true,classList:{add(){},toggle(){}},querySelector:()=>null,querySelectorAll:()=>[],contains:target=>target===field};
  s.api.mount(report,()=>({}));
  const diagram={isConnected:true,classList:{add(){},remove(){},toggle(){}},contains:target=>target===diagramField};
  const release=s.api.registerSurface(diagram,{assignmentId:'exam'});
  assert.equal(s.api.ownsTarget(field),true);assert.equal(s.api.ownsTarget(diagramField),true);assert.equal(s.api.ownsTarget(other),false);
  release();assert.equal(s.api.ownsTarget(diagramField),false);
  await s.api.pause('blur');assert.equal(s.api.ownsTarget(field),false);
});
