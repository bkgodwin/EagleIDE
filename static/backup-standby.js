/* Keep live editor drafts mounted and inaccessible while the server is paused. */
(function () {
  'use strict';
  const nativeFetch = window.fetch.bind(window);
  let active = false, polling = false, overlay = document.getElementById('backupStandby'), last = null;
  let originalFocus = null, previous = [];
  const standalone = document.body?.dataset.backupStandalone === 'true';
  const duration = value => {
    const seconds = Math.max(0, Math.ceil(Number(value) || 0));
    return seconds < 60 ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}` : `${Math.floor(seconds / 60)} min ${seconds % 60} sec`;
  };
  function render(state) {
    last = state;
    if (state.active && !active) {
      originalFocus = document.activeElement;
      if (!overlay) {
        overlay = document.createElement('section'); overlay.id = 'backupStandby'; overlay.className = 'backup-standby';
        overlay.setAttribute('role', 'status'); overlay.setAttribute('aria-live', 'polite'); overlay.tabIndex = -1;
        const card = document.createElement('div'); card.className = 'backup-standby-card';
        const spinner = document.createElement('span'); spinner.className = 'backup-spinner'; spinner.setAttribute('aria-hidden', 'true');
        const heading = document.createElement('h1'); heading.textContent = 'Backup in progress. Please Standby...';
        const explanation = document.createElement('p'); explanation.textContent = 'Your work stays open. Features will resume automatically when the backup finishes.';
        const estimate = document.createElement('p'); estimate.dataset.backupEstimate = '';
        const elapsed = document.createElement('p'); elapsed.dataset.backupElapsed = '';
        card.append(spinner, heading, explanation, estimate, elapsed); overlay.append(card); document.body.append(overlay);
      }
      previous = [...document.body.children].filter(node => node !== overlay).map(node => [node, node.inert]);
      previous.forEach(([node]) => {node.inert = true;}); overlay.focus?.();
    }
    if (!state.active && active) {
      if (standalone) {window.location.reload(); return;}
      overlay?.remove(); overlay = null;
      previous.forEach(([node, inert]) => {node.inert = inert;}); previous = [];
      originalFocus?.focus?.({preventScroll: true});
      window.dispatchEvent(new CustomEvent('eagle:backup-complete'));
    }
    active = !!state.active;
    if (!active || !overlay) return;
    const elapsed = Math.max(0, Number(state.elapsed_seconds) || 0), estimate = Number(state.estimated_seconds) || 0;
    overlay.querySelector('[data-backup-estimate]').textContent = !estimate ? 'Measuring the first backup; a completion estimate is not available yet.' :
      elapsed < estimate ? `Estimated time remaining: ${duration(estimate - elapsed)} (based on previous backups).` :
        'This backup is taking longer than the estimate. Please keep this page open.';
    overlay.querySelector('[data-backup-elapsed]').textContent = `Elapsed: ${duration(elapsed)}${estimate ? ` · Estimated total: ${duration(estimate)}` : ''}`;
  }
  async function check() {
    if (polling) return;
    polling = true;
    try {const response = await nativeFetch('/api/backup/status', {cache: 'no-store'}); if (response.ok) render(await response.json());}
    catch { /* Never dismiss a known maintenance screen on a network failure. */ }
    finally {polling = false;}
  }
  window.fetch = async function (...args) {
    const response = await nativeFetch(...args);
    if (response.headers.get('X-Eagle-Backup') === '1') {
      render({...last, active: true}); check();
    }
    return response;
  };
  window.BackupStandby = Object.freeze({check, duration});
  if (standalone) {active = true;}
  check(); setInterval(check, 2000);
})();
