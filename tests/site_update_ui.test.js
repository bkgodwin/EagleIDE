const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function harness() {
  let reloads=0;
  const state={safe:true,exam:false,dirty:false,dialog:false};
  const document={hidden:false,body:{classList:{contains:()=>true}},
    querySelector:()=>({content:'old'}),querySelectorAll:()=>state.dialog?[{getClientRects:()=>[{}]}]:[]};
  const location={pathname:'/',reload(){reloads++;}};
  const window={EagleIDE:{canRefreshForUpdate:()=>state.safe},LabExams:{isActive:()=>state.exam},
    LessonPlans:{hasUnsavedChanges:()=>state.dirty}};
  vm.runInNewContext(fs.readFileSync('static/js/site-update.js','utf8'),{document,location,window});
  return {state,document,location,window,ide:window.EagleIDE,reloads:()=>reloads};
}
test('release changes refresh a clean Home visit exactly once and version optional assets',()=>{
  const h=harness();
  // app-core replaces the namespace while retaining feature APIs.
  h.ide.canRefreshForUpdate=()=>false;
  h.window.EagleIDE={...h.ide,canRefreshForUpdate:()=>h.state.safe};
  assert.equal(h.ide.assetUrl('/static/js/exam.js?v=1'),'/static/js/exam.js?v=1&release=old');
  assert.equal(h.ide.assetUrl('https://example.test/file.js'),'https://example.test/file.js');
  h.ide.siteUpdate.observe(null);h.ide.siteUpdate.observe('old');assert.equal(h.reloads(),0);
  h.ide.siteUpdate.observe('new');h.ide.siteUpdate.observe('new');assert.equal(h.reloads(),1);
});
test('updates defer during exams, unsaved work, dialogs, hidden pages and other routes',()=>{
  for(const key of ['safe','exam','dirty','dialog']) {
    const h=harness();h.state[key]=key!=='safe';h.ide.siteUpdate.observe('new');assert.equal(h.reloads(),0,key);
  }
  const h=harness();h.document.hidden=true;h.ide.siteUpdate.observe('new');assert.equal(h.reloads(),0);
  h.document.hidden=false;h.location.pathname='/lab';h.ide.siteUpdate.observe('new');assert.equal(h.reloads(),0);
  h.location.pathname='/';h.ide.siteUpdate.observe('new');assert.equal(h.reloads(),1);
});
