const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve,remember}=require('../static/js/active-class.js');
const classes=[{id:'one'},{id:'two'}];
function storage(){const data=new Map();return{getItem:key=>data.get(key)||null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};}
test('active class persists per account and role across a new session',()=>{
  const saved=storage();remember('student','ONE@example.test','two',saved);
  assert.equal(resolve('student','one@example.test',classes,null,saved),'two');
  assert.equal(resolve('student','other@example.test',classes,null,saved),'one');
  assert.equal(resolve('teacher','one@example.test',classes,null,saved),'one');
  remember('teacher','one@example.test','two',saved);
  assert.equal(resolve('teacher','one@example.test',classes,null,saved),'two');
});
test('current choices survive roster refresh; removed classes and unavailable storage fall back safely',()=>{
  const saved=storage();remember('student','one@example.test','two',saved);
  assert.equal(resolve('student','one@example.test',classes,'one',saved),'one');
  assert.equal(resolve('student','one@example.test',[{id:'one'}],null,saved),'one');
  assert.equal(resolve('student','one@example.test',[],null,saved),null);
  const denied={getItem(){throw Error('Unavailable');},setItem(){throw Error('Unavailable');},removeItem(){throw Error('Unavailable');}};
  assert.doesNotThrow(()=>remember('teacher','one@example.test','two',denied));
  assert.equal(resolve('teacher','one@example.test',classes,null,denied),'one');
});
