/* Private metadata only: never request archive contents or store credentials. */
(function () {
  'use strict';
  const el = id => document.getElementById(id);
  const token = () => window.EagleIDE?.getContext?.().ADMIN_TOKEN || '';
  let owner = '', epoch = 0, sequence = 0, data = null, dirty = false, pending = false, editRevision = null, refreshTimer = null;
  const format = seconds => seconds == null ? 'Not measured yet' : window.BackupStandby.duration(seconds);
  const bytes = value => value < 1048576 ? (value / 1024).toFixed(1) + ' KiB' : value < 1073741824 ? (value / 1048576).toFixed(1) + ' MiB' : (value / 1073741824).toFixed(2) + ' GiB';
  const visible = () => el('backupsPane').classList.contains('active') && el('adminSettingsModal').style.display !== 'none';
  function reset() {
    if (owner === token()) return;
    owner = token(); epoch++; sequence++; data = null; dirty = false; pending = false; editRevision = null;
    clearTimeout(refreshTimer); refreshTimer = null;
    el('backupList').replaceChildren(); el('backupStatus').textContent = ''; el('backupTiming').textContent = '';
    el('backupNext').textContent = ''; el('backupSpace').textContent = '';
    el('backupEnabled').checked = false; el('backupInterval').value = '24'; el('backupKeep').value = '7'; controls();
  }
  function controls() {
    el('backupSave').disabled = !data || !dirty || pending || data.active;
    el('backupNow').disabled = !data || !data.ready || pending || data.active;
    for (const id of ['backupEnabled', 'backupInterval', 'backupKeep']) el(id).disabled = !data || pending || data.active;
    el('backupRefresh').disabled = pending;
  }
  async function api(options = {}, suffix = '') {
    const who = owner, version = epoch;
    if (!who) throw Error('Administrator sign-in required.');
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 12000);
    let response, result;
    try {
      response = await fetch('/api/admin/backups' + suffix, {...options, signal: controller.signal, headers: {'Content-Type': 'application/json', 'X-Admin-Token': who}});
      result = await response.json();
    } finally {clearTimeout(timeout);}
    if (who !== token() || version !== epoch) {const error = Error('Stale backup response'); error.stale = true; throw error;}
    if (!response.ok || !result.ok) throw Error(result.error || 'Backup request failed.');
    return result;
  }
  function node(tag, text) {const result = document.createElement(tag); result.textContent = text; return result;}
  function render() {
    if (!dirty) {
      editRevision = data.settings.revision;
      el('backupEnabled').checked = data.settings.enabled;
      el('backupInterval').value = data.settings.interval_hours;
      el('backupKeep').value = data.settings.keep;
    }
    el('backupTiming').textContent = `Estimated site pause: ${format(data.estimated_seconds)} · Last backup: ${format(data.last_seconds)}`;
    el('backupNext').textContent = data.settings.enabled ? 'Next automatic backup: ' + new Date(data.settings.next_at * 1000).toLocaleString() : 'Automatic backups are off.';
    el('backupSpace').textContent = `Free server space: ${bytes(data.free_bytes)} · Stored archives: ${data.backups.length}`;
    el('backupStatus').textContent = data.active ? (data.phase === 'preparing' ? 'Checking backup inputs. The site remains available until checks pass…' : 'Backup in progress. Please Standby...') :
      data.last_error || (data.last_finished_at ? 'Backup completed successfully.' : data.ready ? '' : 'Backup controls become available when the server starts with its public listener.');
    el('backupStatus').dataset.state = data.active ? 'running' : data.last_error ? 'error' : 'success';
    clearTimeout(refreshTimer); refreshTimer = null;
    if (data.active) refreshTimer = setTimeout(() => {if (owner === token() && visible()) return load();}, 1500);
    el('backupList').replaceChildren();
    for (const record of data.backups) {
      const row = document.createElement('tr');
      const created = node('td', new Date(record.created * 1000).toLocaleString()); created.append(node('small', record.name));
      const actions = document.createElement('td'), button = node('button', record.name === data.protected ? 'Newest — protected' : 'Delete');
      button.type = 'button'; button.className = 'btn secondary'; button.disabled = record.name === data.protected || pending || data.active;
      button.addEventListener('click', () => remove(record.name)); actions.append(button);
      row.append(created, node('td', record.kind === 'forced' ? 'Forced · kept' : record.kind === 'restored' ? 'Restored archive · kept' : 'Automatic'), node('td', bytes(record.bytes)), node('td', format(record.seconds)), actions);
      el('backupList').append(row);
    }
    if (!data.backups.length) {const row = document.createElement('tr'), cell = node('td', 'No completed server backups yet.'); cell.colSpan = 5; row.append(cell); el('backupList').append(row);}
    controls();
  }
  async function load() {
    reset(); if (!owner) return;
    const next = ++sequence;
    try {const result = await api(); if (next !== sequence) return; data = result; render();}
    catch (error) {
      if (!error.stale && owner === token() && next === sequence) {
        el('backupStatus').textContent = error.name === 'AbortError' ? 'Backup status check timed out. Retrying…' : error.message;
        if (data?.active) {clearTimeout(refreshTimer); refreshTimer = setTimeout(() => {if (visible()) return load();}, 3000);}
      }
    }
  }
  async function mutate(options, suffix = '') {
    reset(); if (pending || !owner) return;
    const version = epoch; pending = true; sequence++; controls();
    try {await api(options, suffix); if (!suffix) dirty = false; await load();}
    catch (error) {if (!error.stale && version === epoch && owner === token()) el('backupStatus').textContent = error.message;}
    finally {if (version === epoch && owner === token()) {pending = false; controls();}}
  }
  async function remove(name) {
    if (!window.confirm('Permanently delete this stored backup?')) return;
    await mutate({method: 'DELETE', body: JSON.stringify({name})});
  }
  function save() {
    const interval = Number(el('backupInterval').value), keep = Number(el('backupKeep').value);
    if (!Number.isInteger(interval) || interval < 1 || interval > 8760 || !Number.isInteger(keep) || keep < 1 || keep > 365) {
      el('backupStatus').textContent = 'Enter whole numbers: frequency 1–8760 hours; retention 1–365 automatic backups.'; return;
    }
    return mutate({method: 'POST', body: JSON.stringify({revision: editRevision, enabled: el('backupEnabled').checked, interval_hours: interval, keep})});
  }
  for (const id of ['backupEnabled', 'backupInterval', 'backupKeep']) el(id).addEventListener('input', () => {dirty = true; controls();});
  el('backupSave').addEventListener('click', save);
  el('backupNow').addEventListener('click', () => mutate({method: 'POST', body: '{}'}, '/run'));
  el('backupRefresh').addEventListener('click', load);
  window.addEventListener('eagle:backup-complete', () => {reset(); if (owner && visible()) load();});
  window.AdminBackups = Object.freeze({open: load, onAuthChanged: reset});
})();
