const {test}=require('node:test');
const assert=require('node:assert/strict');
const {decoder}=require('../static/js/lab-report-coding.js');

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
