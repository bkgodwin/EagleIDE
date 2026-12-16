const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
function element(tag = 'div') {
  return {tag, children: [], events: {}, dataset: {}, style: {}, classList: {contains: () => true},
    disabled: false, checked: false, value: '', textContent: '', append(...nodes) {this.children.push(...nodes);},
    replaceChildren(...nodes) {this.children = nodes;}, addEventListener(event, handler) {this.events[event] = handler;}};
}
function setup() {
  let token = 'first-admin'; const nodes = {}, requests = [], timers = new Map(); let timerId = 0;
  const get = id => nodes[id] ||= element();
  const context = {window: {EagleIDE: {getContext: () => ({ADMIN_TOKEN: token})}, BackupStandby: {duration: value => value + ' sec'},
      confirm: () => true, addEventListener() {}}, document: {getElementById: get, createElement: element}, Date, AbortController, URLSearchParams,
    setTimeout(fn) {timers.set(++timerId, fn); return timerId;}, clearTimeout(id) {timers.delete(id);},
    fetch(url, options) {return new Promise(resolve => requests.push({url, options, resolve}));}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/js/admin-backups.js'), 'utf8'), context);
  return {get, requests, timers, api: context.window.AdminBackups, changeToken(value) {token = value; context.window.AdminBackups.onAuthChanged();}};
}
function payload(revision = 1) {return {ok: true, settings: {revision, enabled: false, keep: 7, interval_hours: 24}, backups: [], ready: true, free_bytes: 1e9, estimated_seconds: 12, last_seconds: 10};}
function respond(request, data = payload(), ok = true) {request.resolve({ok, json: async () => data});}
async function open(state, value = payload()) {const promise = state.api.open(); respond(state.requests.at(-1), value); await promise;}

test('schedule drafts retain their original revision across refresh and cannot overwrite another administrator', async () => {
  const state = setup(); await open(state);
  state.get('backupKeep').value = '3'; state.get('backupKeep').events.input();
  await open(state, payload(2)); assert.equal(state.get('backupKeep').value, '3');
  const saving = state.get('backupSave').events.click(), request = state.requests.at(-1);
  assert.deepEqual(JSON.parse(request.options.body), {revision: 1, enabled: false, interval_hours: 24, keep: 3});
  assert.equal(request.options.headers['X-Admin-Token'], 'first-admin');
  respond(request, {ok: false, error: 'Settings changed; refresh and retry'}, false); await saving;
  assert.match(state.get('backupStatus').textContent, /Settings changed/);
});

test('late responses from a previous account never restore private archive metadata', async () => {
  const state = setup(), previous = state.api.open();
  state.changeToken('second-admin'); const current = state.api.open();
  respond(state.requests[1]); await current;
  const privateData = payload(); privateData.backups = [{name: 'private-name.zip', created: 1, kind: 'forced', bytes: 12, seconds: 1}];
  respond(state.requests[0], privateData); await previous;
  assert.equal(state.get('backupList').children[0].children[0].textContent, 'No completed server backups yet.');
  state.changeToken(''); assert.equal(state.get('backupList').children.length, 0);
  assert.equal(state.get('backupNow').disabled, true);
});

test('preflight failures poll to a persistent exact path without a standby transition', async () => {
  const state = setup(); await open(state, {...payload(), active:true, phase:'preparing'});
  assert.match(state.get('backupStatus').textContent, /Checking backup inputs/);
  const poll = [...state.timers.values()][0]();
  const failed = {...payload(), last_error:'Backup failed during preparing: symbolic link: /srv/eagle/user_files/link.py', last_error_path:'/srv/eagle/user_files/link.py', last_finished_at:123};
  respond(state.requests.at(-1), failed); await poll;
  assert.match(state.get('backupStatus').textContent, /\/srv\/eagle\/user_files\/link.py/);
  assert.equal(state.get('backupStatus').dataset.state, 'error');
  assert.equal(state.timers.size, 0);
  await open(state, failed);
  assert.match(state.get('backupStatus').textContent, /symbolic link/);
  await open(state, {...payload(), last_finished_at:124});
  assert.equal(state.get('backupStatus').textContent, 'Backup completed successfully.');
});

test('workspace warning log pages beyond 100 accounts and never renders paths as HTML', async () => {
  const state = setup(), data = payload();
  data.backups = [{name:'forced_20261216T120000Z_123456abcdef.zip',created:1,kind:'forced',bytes:123,seconds:1,links_count:384,link_accounts:128}];
  data.last_finished_at = 1;
  await open(state,data);
  assert.match(state.get('backupStatus').textContent,/384.*128/);
  assert.equal(state.get('backupStatus').dataset.state,'warning');
  state.get('backupLinkDetails').open = true;
  const first = state.get('backupLinkDetails').events.toggle();
  const record = {path:'user_files/account_000/Examples/escape',source_path:'/srv/eagle/user_files/account_000/Examples/<script>',target:'../../../../',kind:'symlink'};
  respond(state.requests.at(-1),{ok:true,links:Array.from({length:100},()=>record),total:384,accounts:128,matched:384,offset:0,next_offset:100}); await first;
  assert.match(state.get('backupLinkPage').textContent,/1–100.*384.*128/);
  assert.match(state.get('backupLinkRows').textContent,/<script>/);
  assert.equal(state.get('backupLinkNext').disabled,false);
  const next = state.get('backupLinkNext').events.click();
  assert.match(state.requests.at(-1).url,/offset=100/);
  respond(state.requests.at(-1),{ok:true,links:[{...record,path:'user_files/account_127/last'}],total:384,accounts:128,matched:384,offset:100,next_offset:null}); await next;
  assert.equal(state.get('backupLinkPrevious').disabled,false);
  const stale = state.get('backupLinkPrevious').events.click();
  const request = state.requests.at(-1);
  state.changeToken('second-admin');
  respond(request,{ok:true,links:[record],total:384,accounts:128,matched:384,offset:0,next_offset:100}); await stale;
  assert.equal(state.get('backupLinkRows').textContent,'');
  assert.equal(state.get('backupLinkDetails').hidden,true);
});

test('filename reports preserve pairs across pages and reject stale-account responses', async () => {
  const state=setup(), data=payload();
  data.backups=[{name:'forced_20261216T120000Z_123456abcdef.zip',created:1,kind:'forced',bytes:123,seconds:1,path_issue_count:256}];
  data.last_finished_at=1; await open(state,data);
  assert.match(state.get('backupStatus').textContent,/256 destination-compatibility/);
  state.get('backupPathDetails').open=true;
  const first=state.get('backupPathDetails').events.toggle();
  const row={path:'user_files/student/Main.py',other:'user_files/student/main.py',reason:'Case differs'};
  respond(state.requests.at(-1),{ok:true,issues:Array.from({length:100},()=>row),total:256,matched:256,offset:0,next_offset:100}); await first;
  assert.match(state.get('backupPathRows').textContent,/Main.py/); assert.match(state.get('backupPathRows').textContent,/main.py/);
  const next=state.get('backupPathNext').events.click(), request=state.requests.at(-1);
  assert.match(request.url,/offset=100/);
  state.changeToken('new-admin');
  respond(request,{ok:true,issues:[row],total:256,matched:256,offset:100,next_offset:null}); await next;
  assert.equal(state.get('backupPathRows').textContent,'');
});
