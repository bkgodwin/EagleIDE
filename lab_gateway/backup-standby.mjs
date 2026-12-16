// Served by the public listener while Python and every data writer are paused.
import fs from 'node:fs';
import path from 'node:path';

export function backupStandby(server, {statusPath, assetDir} = {}) {
  let cached = {active: false}, checked = 0;
  const responses = new Set(), upgrades = new Set();
  function state() {
    if (Date.now() - checked > 150) {
      checked = Date.now();
      try { cached = JSON.parse(fs.readFileSync(statusPath, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT' || !statusPath) cached = {active: false}; }
    }
    return {active: cached.active === true, started: Number(cached.started) || null,
      estimated_seconds: Number(cached.estimated_seconds) || null,
      elapsed_seconds: cached.active ? Math.max(0, Date.now() / 1000 - Number(cached.started || Date.now() / 1000)) : 0};
  }
  const headers = type => ({'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'"});
  function unavailable(req, res) {
    if (res.headersSent) return res.destroy();
    const json = req.url.startsWith('/api/') || req.url.startsWith('/socket.io');
    res.writeHead(503, {...headers(json ? 'application/json' : 'text/html; charset=utf-8'), 'Retry-After': '3', 'X-Eagle-Backup': '1'});
    res.end(json ? JSON.stringify({ok: false, backup_in_progress: true, error: 'Backup in progress. Please Standby...'}) :
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Backup in progress</title><link rel="stylesheet" href="/_eagle/backup/standby.css"><script src="/_eagle/backup/standby.js" defer></script></head><body data-backup-standalone="true"><main id="backupStandby" class="backup-standby" role="status" aria-live="polite"><div class="backup-standby-card"><span class="backup-spinner" aria-hidden="true"></span><h1>Backup in progress. Please Standby...</h1><p>Your server is saving a complete backup.</p><p data-backup-estimate>Checking estimated completion time…</p><p data-backup-elapsed></p></div></main></body></html>');
  }
  const timer = setInterval(() => {
    if (!state().active) return;
    for (const socket of upgrades) socket.destroy();
    for (const [res, req] of responses) unavailable(req, res);
  }, 200);
  timer.unref(); server.on('close', () => clearInterval(timer));
  server.on('upgrade', (_req, socket) => {upgrades.add(socket); socket.once('close', () => upgrades.delete(socket));});
  return {
    handle(req, res) {
      const pathname = req.url.split('?')[0];
      if (pathname === '/api/backup/status' && ['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(200, headers('application/json')); res.end(JSON.stringify({ok: true, ...state()})); return true;
      }
      for (const [url, file, type] of [
        ['/_eagle/backup/standby.js', 'backup-standby.js', 'text/javascript; charset=utf-8'],
        ['/_eagle/backup/standby.css', 'backup-standby.css', 'text/css; charset=utf-8'],
      ]) {
        if (pathname !== url || !['GET', 'HEAD'].includes(req.method)) continue;
        try {const data = fs.readFileSync(path.join(assetDir, file)); res.writeHead(200, headers(type)); res.end(req.method === 'HEAD' ? '' : data);}
        catch {res.writeHead(503, headers('text/plain')); res.end('Backup standby is temporarily unavailable.');}
        return true;
      }
      if (state().active) {unavailable(req, res); req.resume(); return true;}
      // An already-admitted run request must deliver its 202 even if preparation
      // finishes before Flask sends the response. New requests still gate above.
      if (!(pathname === '/api/admin/backups/run' && req.method === 'POST')) {
        const entry = [res, req]; responses.add(entry); res.once('close', () => responses.delete(entry));
      }
      return false;
    },
    upgrade(_req, socket) {
      if (!state().active) return false;
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nRetry-After: 3\r\nContent-Length: 0\r\n\r\n'); return true;
    },
  };
}
