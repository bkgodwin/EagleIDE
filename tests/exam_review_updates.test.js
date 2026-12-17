const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function content(){
  const highlighted=[],window={addEventListener(){},hljs:{getLanguage:()=>true,highlight(source,{language}){highlighted.push({source,language});return {value:'<span class="hljs-keyword">safe highlighted code</span>'};}}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../static/js/lab-report-content.js'),'utf8'),{window});
  return {sections:window.LabReportContent.sections,highlighted};
}
test('solutions are excluded from answering and authoring previews and highlighted during authorized review',()=>{
  const {sections,highlighted}=content(),questions=[{id:'code',type:'coding_response',question:'Print two.',points:1,solutionExplanation:'print(2)',codeLanguage:'python'}];
  for(const options of [{},{preview:true},{readOnly:true},{showSolutions:true}])assert.doesNotMatch(sections(questions,options),/exam-review-solution|print\(2\)/);
  const html=sections(questions,{readOnly:true,showSolutions:true});
  assert.match(html,/Solution\/explanation/);assert.match(html,/lab-code-block/);assert.match(html,/hljs-keyword/);
  assert.deepEqual(highlighted,[{source:'print(2)',language:'python'}]);
  assert.match(sections(questions,{readOnly:true,studentReview:true}),/Solution\/explanation/);
});
test('written solutions and fill answers are escaped and original responses remain visible',()=>{
  const {sections}=content(),html=sections([
    {id:'w',type:'written',question:'Explain.',points:1,solutionExplanation:'<script>alert(1)</script>'},
    {id:'b',type:'fill_blank',question:'Fill ___.',points:1,reviewAcceptedAnswers:['<img onerror=bad>']}
  ],{readOnly:true,studentReview:true,answers:{w:'My original response',b:'My original answer'}});
  assert.match(html,/My original response/);assert.match(html,/My original answer/);
  assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img onerror=bad&gt;/);
  assert.doesNotMatch(html,/<script>|<img onerror/);
});
test('shuffled choice review names original and correct answers in separate panels',()=>{
  const {sections}=content(),html=sections([{id:'mc',type:'multiple_choice',question:'Pick two.',points:1,options:['Nine','Two'],reviewCorrectOptions:[1]}],{readOnly:true,studentReview:true,answers:{mc:0}});
  assert.match(html,/Your original answer/);
  assert.match(html,/exam-review-answer[\s\S]*Nine/);
  assert.match(html,/exam-review-guidance[\s\S]*Correct answer[\s\S]*Two/);
  assert.match(html,/value="0"[^>]*checked/);
  assert.doesNotMatch(sections([{id:'empty',type:'coding_response',starterCode:'starter only',points:1}],{readOnly:true,studentReview:true}),/starter only/);
});
