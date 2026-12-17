const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../static/js/eagle-lab.js'),'utf8');
const start=source.indexOf('      const resume=async()=>{');
const end=source.indexOf('      state.report=',start);
function fixture({remoteRevision=4,contentRevision=0,attemptId='own',allowed=true}={}) {
  let saves=0;
  const context={quizData:{examMode:true},readOnly:false,reportSession:'same',sessionKey:()=> 'same',
    saveChain:Promise.resolve(),questions:[],overlay:{},revision:4,conflicted:false,savedOkay:false,
    editVersion:2,savedVersion:1,contentRevision:0,mountedAttemptId:'own',saveState:{textContent:''},
    save:async()=>{saves++;return false;},reportResponses:()=>({responses:[{questionId:'q',answer:'Unsaved local work'}]}),
    window:{LabExams:{begin:async()=>allowed,takeOpening:()=>({attempt:{id:attemptId,contentRevision},draft:{revision:remoteRevision,responses:[{questionId:'q',answer:'Old saved answer'}]}})}},assignment:{}};
  const resume=vm.runInNewContext(source.slice(start,end)+'\nresume',context);
  return {resume,saves:()=>saves,context};
}
test('resume retains unsaved answers when the leased server draft is unchanged, including save failure',async()=>{
  const f=fixture();assert.equal(await f.resume(),true);assert.equal(f.saves(),1);assert.equal(f.context.savedOkay,false);
});
test('approved recovery or changed question/attempt takes precedence over an old local buffer',async()=>{
  for(const change of [{remoteRevision:5},{contentRevision:1},{attemptId:'new'}]) {
    const f=fixture(change);assert.equal(await f.resume(),false);assert.equal(f.saves(),0);
  }
});
test('waiting for teacher approval never writes a paused draft',async()=>{
  const f=fixture({allowed:false});assert.equal(await f.resume(),true);assert.equal(f.saves(),0);
});
