const test=require('node:test');
const assert=require('node:assert/strict');
const chart=require('../static/js/lab-exam-chart.js');
test('chart provides labeled statistics, escaped student hover details and duration',()=>{
  const svg=chart.svg({statistics:{count:1,mean:50,median:50,stddev:0,axisMin:0,axisMax:100,yMax:2},bins:[0,0,0,0,0,1,0,0,0,0],curve:[],cohort:[{name:'Jamie <img>',percent:50,activeSeconds:65,elapsedSeconds:90,plotY:.5}]});
  assert.match(svg,/Jamie &lt;img&gt;/);assert.doesNotMatch(svg,/<img>/);assert.match(svg,/Active 1:05/);assert.match(svg,/Elapsed 1:30/);assert.match(svg,/-1 SD/);assert.match(svg,/Median/);
});
test('presentation ordering agrees with the server FNV algorithm and is seed-dependent',()=>{
  assert.equal(chart.rank('a'.repeat(32),'learner-0@example.test'),784847041);
  assert.notEqual(chart.rank('a'.repeat(32),'learner-0@example.test'),chart.rank('b'.repeat(32),'learner-0@example.test'));
});
test('student chart highlights their score and never uses peer names or timing',()=>{
  const svg=chart.svg({studentView:true,statistics:{count:2,mean:75,median:75,stddev:25,axisMin:0,axisMax:100,yMax:2},bins:[],curve:[],cohort:[
    {name:'Private student name',percent:50,isOwn:true,plotY:.5},
    {name:'Another private student',percent:100,plotY:.5,activeSeconds:100}
  ]});
  assert.match(svg,/Your score · 50.0%/);assert.match(svg,/Classmate · 100.0%/);
  assert.match(svg,/fill="#e18722"/);assert.match(svg,/r="8"/);
  assert.doesNotMatch(svg,/Private student name|Another private student|Active|Elapsed/);
});
