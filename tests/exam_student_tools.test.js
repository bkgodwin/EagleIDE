const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const window={};
vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/exam-student-tools.js'),'utf8'),{window});
const calculate=window.ExamStudentTools.calculate;
test('calculator handles precedence, brackets, percent, square roots and unary signs',()=>{
  for(const [source,expected] of [['2+3×4',14],['(2+3)*4',20],['200*15%',30],['√(81)+-2',7],['1÷4',.25],['.1+.2',.3],['-(-3)',3]])assert.equal(calculate(source),expected,source);
});
test('calculator rejects scripts, nonfinite results, excessive nesting, trailing input and zero division',()=>{
  for(const source of ['1/0','√(-1)','globalThis','2;alert(1)','2abc','(2+3','2 3','('.repeat(20)+'1'+')'.repeat(20),'2'.repeat(101)])assert.throws(()=>calculate(source),undefined,source);
});
