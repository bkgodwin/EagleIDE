const test = require('node:test'),
  assert = require('node:assert/strict');
const { inputDecoder } = require('../static/js/diagram-code-workspace.js');
const M = require('../static/js/diagram-model.js'),
  P = require('../static/js/diagram-program.js');
M.setCatalog(require('../static/diagram-catalog.json'));
test('diagram stdin framing handles every marker/CRLF boundary and retains the worker echo', () => {
  const text = 'Name: [[_IDE_INPUT_]]\r\nAda\nHello Ada\n';
  for (let split = 0; split <= text.length; split++) {
    let out = '',
      inputs = 0;
    const d = inputDecoder(
      (s) => (out += s),
      () => inputs++
    );
    d.push(text.slice(0, split));
    d.push(text.slice(split));
    d.finish();
    assert.equal(out, 'Name: Ada\nHello Ada\n');
    assert.equal(inputs, 1);
  }
});
test('a floating block follows the pointer without snapping until release, including nested expressions', () => {
  let d = M.empty();
  const program = M.make('py_program', 100, 100),
    loop = M.make('py_while', 124, 180),
    n = M.make('program', 900, 100);
  loop.program.values.condition = 'True';
  loop.program.parent = program.id;
  loop.program.slot = 'body';
  n.program.values.arg0 = '"hello"';
  d.nodes.push(program, loop, n);
  d = M.normalize(d);
  const a = d.nodes.find((v) => v.id === n.id),
    parent = d.nodes.find((v) => v.id === loop.id),
    g = P.size(parent);
  P.float(d, a, parent.x + 24, parent.y + g.body.y + 12, M.catalog());
  assert.equal(a.program.parent, undefined);
  const target = P.target(d, a, a.x, a.y, M.catalog(), { x: a.x + 60, y: a.y + 15 });
  assert.equal(target.parent.id, loop.id);
  assert.equal(target.slot, 'body');
  P.attach(d, a, target, M.catalog());
  assert.equal(a.program.parent, loop.id);
  const call = M.make('py_input', 1200, 600);
  call.program.values.arg0 = '"Name"';
  d.nodes.push(call);
  P.layout(d, M.catalog());
  const row = P.size(a).rows.find((r) => r.field.key === 'arg0');
  const t = P.target(d, call, a.x + 96, a.y + row.y, M.catalog(), { x: a.x + 125, y: a.y + row.y + 20 });
  assert.equal(t.parent.id, a.id);
  assert.equal(t.slot, 'arg0');
  P.float(d, call, a.x + 96, a.y + row.y, M.catalog());
  P.attach(d, call, t, M.catalog());
  assert.equal(call.program.parent, a.id);
  assert.match(P.compile(d, M.catalog()).source, /print\(input\("Name"\)\)/);
});
test('follow-up Else is inserted as a sibling and Return goes inside the function', () => {
  const d = M.empty(),
    program = M.make('py_program'),
    condition = M.make('py_if');
  condition.program.values.condition = 'True';
  Object.assign(condition.program, { parent: program.id, slot: 'body' });
  d.nodes.push(program, condition);
  P.layout(d, M.catalog());
  const other = P.followUp(d, condition, 'py_else', M.catalog(), M.id());
  assert.equal(other.program.parent, program.id);
  assert.ok(other.program.order > condition.program.order);
  const fn = P.followUp(d, other, 'function', M.catalog(), M.id());
  fn.program.values.name = 'test';
  const ret = P.followUp(d, fn, 'py_return', M.catalog(), M.id());
  assert.equal(ret.program.parent, fn.id);
  assert.equal(ret.program.slot, 'body');
  assert.match(P.compile(d, M.catalog()).source, /if True:\n\tpass\nelse:\n\tpass/);
});
test('rack heights and independently removable supports retain equipment, wiring and source drafts', () => {
  const d = M.empty(),
    rack = M.make('rack', 100, 100),
    server = M.make('server');
  rack.rackUnits = 30;
  rack.rackTop = false;
  rack.rackBottom = true;
  d.nodes.push(rack, server);
  M.move(d, server, 144, 144);
  d.pythonDraft = 'if True:\n';
  const normalized = M.normalize(d),
    svg = M.svg(normalized);
  assert.equal(normalized.pythonDraft, d.pythonDraft);
  assert.equal(normalized.nodes[1].parent, rack.id);
  assert.doesNotMatch(svg, /data-rack-support="top"/);
  assert.match(svg, /data-rack-support="bottom"/);
  rack.rackUnits = 61;
  assert.throws(() => M.normalize(d));
});

test('diagram runs claim shared admission and cannot send input to or stop a notebook run', () => {
  const fs = require('node:fs'),
    vm = require('node:vm'),
    core = fs.readFileSync(require('node:path').join(__dirname, '../static/js/app-core.js'), 'utf8');
  const snippet = core.slice(
    core.indexOf('    function runInlineCode('),
    core.indexOf('    async function startStepTrace(')
  );
  const requests = [],
    context = {
      socket: {
        connected: true,
        emit(type, data) {
          requests.push({ type, data });
        }
      }
    };
  vm.runInNewContext(
    `let isProgramRunning=false,activeRunSource=null,inlineRunHandlers=null,USER_TOKEN='student',TEACHER_TOKEN='',ADMIN_TOKEN='',WIKI_MANAGER_TOKEN='';
 function canExecuteCode(){return true;}function isCoTeacher(){return false;}function getCurrentClassContext(){return {id:'class'};}
 function setRunButtonState(running,source){isProgramRunning=running;activeRunSource=source;}
 ${snippet}
 globalThis.api={runDiagramCode,runNotebookCode,sendDiagramInput,sendNotebookInput,stopDiagramRun,stopNotebookRun,reset(){isProgramRunning=false;activeRunSource=null;}};`,
    context
  );
  assert.equal(context.api.runDiagramCode({ code: 'print(1)' }), true);
  assert.equal(context.api.runNotebookCode({ code: 'print(2)' }), false);
  assert.equal(context.api.sendNotebookInput('wrong'), false);
  assert.equal(context.api.stopNotebookRun(), false);
  assert.equal(context.api.sendDiagramInput('right'), true);
  assert.equal(context.api.stopDiagramRun(), true);
  context.api.reset();
  assert.equal(context.api.runNotebookCode({ code: 'print(3)' }), true);
  assert.equal(context.api.sendDiagramInput('wrong'), false);
  assert.equal(context.api.stopDiagramRun(), false);
  assert.equal(requests.filter((r) => r.type === 'run_code').length, 2);
  assert.deepEqual(
    requests.filter((r) => r.type === 'send_input').map((r) => r.data.data),
    ['right']
  );
});
