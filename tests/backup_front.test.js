const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('public standby blocks all features and upgrades, exposes only timing, then resumes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eagle-backup-front-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const statusPath = path.join(root, 'status.json');
  const {backupStandby} = await import('../lab_gateway/backup-standby.mjs');
  const server = http.createServer();
  const gate = backupStandby(server, {statusPath, assetDir: path.join(__dirname, '../static')});
  server.on('request', (req, res) => {if (!gate.handle(req, res)) res.end('normal');});
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {server.closeAllConnections(); server.close();});
  const base = 'http://127.0.0.1:' + server.address().port;
  assert.equal(await (await fetch(base + '/')).text(), 'normal');
  fs.writeFileSync(statusPath, JSON.stringify({active: true, started: Date.now()/1000 - 3, estimated_seconds: 20, secret: 'not-public'}));
  await new Promise(resolve => setTimeout(resolve, 180));
  for (const url of ['/', '/api/admin/backups', '/_eagle/lab/server/connect', '/static/js/app-core.js']) {
    const response = await fetch(base + url); assert.equal(response.status, 503);
    assert.equal(response.headers.get('X-Eagle-Backup'), '1'); assert.match(response.headers.get('cache-control'), /no-store/);
  }
  const status = await (await fetch(base + '/api/backup/status')).json();
  assert.equal(status.active, true); assert.equal(status.estimated_seconds, 20); assert.equal(status.secret, undefined);
  assert.ok(status.elapsed_seconds >= 3);
  assert.equal((await fetch(base + '/_eagle/backup/standby.js')).status, 200);
  let upgrade = ''; assert.equal(gate.upgrade({}, {end(text) {upgrade = text;}}), true); assert.match(upgrade, /503/);
  fs.writeFileSync(statusPath, JSON.stringify({active: false}));
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(await (await fetch(base + '/')).text(), 'normal');
});

test('an admitted forced run delivers acceptance when standby begins before its response', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'eagle-backup-admission-'));
  t.after(() => fs.rmSync(root, {recursive:true, force:true}));
  const statusPath = path.join(root, 'status.json');
  const {backupStandby} = await import('../lab_gateway/backup-standby.mjs');
  const server = http.createServer(), gate = backupStandby(server, {statusPath, assetDir:path.join(__dirname, '../static')});
  server.on('request', (req,res) => {
    if (gate.handle(req,res)) return;
    fs.writeFileSync(statusPath, JSON.stringify({active:true, started:Date.now()/1000}));
    req.resume();
    setTimeout(() => {res.writeHead(202, {'Content-Type':'application/json'}); res.end('{"ok":true}');}, 450);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {server.closeAllConnections(); server.close();});
  const base = 'http://127.0.0.1:' + server.address().port;
  const accepted = await fetch(base + '/api/admin/backups/run', {method:'POST', body:'{}'});
  assert.equal(accepted.status, 202); assert.equal((await accepted.json()).ok, true);
  const duplicate = await fetch(base + '/api/admin/backups/run', {method:'POST', body:'{}'});
  assert.equal(duplicate.status, 503);
});
