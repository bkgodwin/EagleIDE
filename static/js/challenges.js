/* Python practice uses the visible IDE buffer; no second code editor. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  if (!$('aiChallengeTab')) return;
  let identity = '', generation = 0, catalogRequest = 0, leaderboardRequest = 0;
  let bank = [], levels = [], current = null, retry = false, busy = false, rolling = false;
  let leaderboard = [], sort = 'placementScore', direction = -1;
  const context = () => window.EagleIDE?.getContext?.() || {};
  const classId = () => context().getCurrentClassContext?.()?.id || '';
  const headers = () => {
    const c = context(), h = { 'Content-Type': 'application/json' };
    for (const [key, name] of [['USER_TOKEN', 'X-User-Token'], ['TEACHER_TOKEN', 'X-Teacher-Token'],
      ['ADMIN_TOKEN', 'X-Admin-Token'], ['WIKI_MANAGER_TOKEN', 'X-Wiki-Manager-Token']]) {
      if (c[key]) { h[name] = c[key]; break; }
    }
    return h;
  };
  const status = text => { $('chStatus').textContent = text; };
  const scoreLabel = r => `${r.score} / ${r.max} pts${r.medal ? ` · ${r.medal}` : ''}`;
  const element = (tag, text, cls) => {
    const node = document.createElement(tag); node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  async function api(path, data) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), data?.code !== undefined ? 650000 : 20000);
    try {
      const r = await fetch(path, { method: data === undefined ? 'GET' : 'POST', headers: headers(),
        ...(data === undefined ? {} : { body: JSON.stringify({ ...data, classId: classId() }) }), signal: controller.signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) { const e = new Error(j.error || `Request failed (${r.status})`); e.previous = j.previous; throw e; }
      return j;
    } finally { clearTimeout(timer); }
  }
  function view(name) {
    for (const node of document.querySelectorAll('[data-challenge-panel]')) node.hidden = node.dataset.challengePanel !== name;
    for (const button of document.querySelectorAll('[data-challenge-view]')) button.setAttribute('aria-pressed', String(button.dataset.challengeView === name));
    if (name === 'leaderboard') refreshLeaderboard();
  }
  function renderRules() {
    const level = levels.find(x => x.difficulty === Number($('challengeDifficulty').value));
    if (!level) return;
    $('challengeLevelGuide').textContent = `${level.name} · ${level.max} possible points. Bronze ${level.bronze}+` +
      (level.silver === null ? ' · Silver unlocks at level 2' : ` · Silver ${level.silver}+`) +
      (level.gold === null ? ' · Gold unlocks at level 3' : ` · Gold ${level.gold}+`);
    $('challengeRigor').textContent = level.rigor;
  }
  function renderBank() {
    const query = $('challengeSearch').value.trim().toLowerCase(), progress = $('challengeProgressFilter').value;
    const topic = $('challengeTopic').value, difficulty = Number($('challengeDifficulty').value);
    const rows = bank.filter(x => x.difficulty === difficulty && (!topic || x.topic === topic) &&
      (!query || `${x.title} ${x.topic} ${x.challenge}`.toLowerCase().includes(query)) &&
      (progress === 'all' || (progress === 'attempted' ? !!x.previous : !x.previous)));
    const list = $('challengeLibrary'); list.replaceChildren();
    for (const row of rows) {
      const button = element('button', '', 'challenge-library-item'); button.type = 'button';
      button.append(element('strong', row.title), element('span', `${row.topic} · ${row.points} pts`, 'challenge-muted'),
        element('span', row.previous ? scoreLabel(row.previous) : 'Not attempted', row.previous?.medal ? `challenge-medal ${row.previous.medal}` : 'challenge-muted'));
      button.disabled = busy || rolling;
      button.addEventListener('click', () => select(row)); list.append(button);
    }
    if (!rows.length) list.append(element('p', 'No matches. Change the search or filters.', 'challenge-muted'));
    const done = bank.filter(x => x.previous).length, score = bank.reduce((n, x) => n + (x.previous?.score || 0), 0);
    $('challengeLibraryCount').textContent = `${rows.length} challenges at level ${difficulty}`;
    $('challengeProgressSummary').textContent = `${done} / ${bank.length} attempted · ${score} points earned`;
    renderRules();
  }
  function renderScore(result) {
    $('challengeScoreCard').hidden = !result;
    if (!result) return;
    $('challengeScoreValue').textContent = scoreLabel(result);
    $('challengeScoreValue').className = result.medal ? `challenge-medal ${result.medal}` : '';
    $('challengeScoreSummary').textContent = result.summary || 'Your previously recorded score.';
    $('challengeFeedback').replaceChildren(...(result.improvements || []).map(t => element('li', t)));
    $('challengeFeedbackTitle').hidden = !(result.improvements || []).length;
  }
  function select(row) {
    if (busy || rolling) return;
    current = row; retry = false;
    $('challengeTitle').textContent = row.title;
    $('challengeMeta').textContent = `Level ${row.difficulty} · ${row.topic} · ${row.points} possible points`;
    $('challengeOutput').textContent = row.challenge;
    $('challengeRequirements').replaceChildren(...row.requirements.map(t => element('li', t)));
    $('challengeExample').textContent = row.examples;
    $('challengeExample').hidden = !row.examples;
    $('challengeEmpty').hidden = true; $('challengeTask').hidden = false;
    $('challengeRepeat').hidden = !row.previous;
    $('challengeRepeatScore').textContent = row.previous ? `You have already attempted this challenge: ${scoreLabel(row.previous)}. Roll again or choose Try again. Your next submission replaces this score, even if it is lower.` : '';
    renderScore(row.previous);
    $('scoreStatus').textContent = '';
    status('Challenge ready'); view('practice'); controls();
  }
  function controls() {
    const c = context(), snapshot = c.getEditorSnapshot?.() || {}, file = c.getCurrentFile?.();
    const student = !!c.USER_TOKEN && !!c.currentUser;
    const available = c.getCurrentClassContext?.()?.settings?.challenges_enabled !== false &&
      c.getCurrentClassContext?.()?.settings?.ai_enabled !== false && c.currentConfig?.ai_explainer_enabled !== false;
    const validFile = snapshot.language === 'python' && /\.py$/i.test(snapshot.fileName || '') &&
      !file?.submission && !file?.audit && !file?.historyPlayback && !file?.groupTeacher;
    $('challengeAccountStatus').textContent = student ? (available ? 'Scores save automatically to your student account.' : 'Challenges or AI are disabled for this class.') :
      (c.TEACHER_TOKEN || c.ADMIN_TOKEN || c.WIKI_MANAGER_TOKEN ? 'Staff preview · student scoring is unavailable.' : 'Sign in and join a class to submit.');
    $('challengeFile').textContent = `Submitting: ${snapshot.fileName || 'open a Python file'} · current editor contents`;
    $('scoreBtn').disabled = !student || !available || !validFile || !current || busy || rolling || (!!current.previous && !retry);
    $('scoreBtn').textContent = busy ? 'Grading…' : retry ? 'Submit & replace score' : 'Submit open Python file';
    $('challengeRetry').disabled = busy || retry; $('challengeRetry').textContent = retry ? 'Retry enabled — edit, run, then submit' : 'Try again';
    $('challengeRoll').disabled = busy || rolling;
    $('challengeRollAgain').disabled = busy || rolling;
    $('challengeNew').disabled = busy || rolling;
    if (current && student && !validFile && !busy) $('scoreStatus').textContent = 'Open an editable Python (.py) file in the IDE to submit.';
    else if (validFile && $('scoreStatus').textContent === 'Open an editable Python (.py) file in the IDE to submit.') $('scoreStatus').textContent = '';
  }
  async function loadCatalog() {
    const g = generation, ticket = ++catalogRequest;
    try {
      status('Loading challenges…');
      const j = await api(`/api/challenge/catalog?classId=${encodeURIComponent(classId())}`);
      if (g !== generation || ticket !== catalogRequest) return;
      bank = j.challenges; levels = j.levels;
      const oldTopic = $('challengeTopic').value;
      $('challengeTopic').replaceChildren(element('option', 'All topics'));
      $('challengeTopic').firstChild.value = '';
      for (const topic of [...new Set(bank.map(x => x.topic))].sort()) { const o = element('option', topic); o.value = topic; $('challengeTopic').append(o); }
      if ([...$('challengeTopic').options].some(x => x.value === oldTopic)) $('challengeTopic').value = oldTopic;
      renderBank(); status('Choose a challenge or roll a random one.');
    } catch (e) { if (g === generation && ticket === catalogRequest) status(e.message); }
  }
  async function roll() {
    if (busy || rolling) return;
    const g = generation; rolling = true; controls(); renderBank(); status('Rolling…');
    try {
      const j = await api('/api/challenge/random', { difficulty: Number($('challengeDifficulty').value) });
      if (g !== generation) return;
      rolling = false; select(j);
    } catch (e) { if (g === generation) status(e.message); }
    finally { if (g === generation) { rolling = false; controls(); renderBank(); } }
  }
  async function submit() {
    controls(); if ($('scoreBtn').disabled) return;
    const g = generation, selected = current, snapshot = context().getEditorSnapshot();
    busy = true; controls(); renderBank(); $('scoreStatus').textContent = 'Checking your code and grading the requirements…';
    try {
      const j = await api('/api/challenge/submit', { code: snapshot.code, fileName: snapshot.fileName, language: snapshot.language,
        challengeId: selected.challengeId, expectedRevision: selected.previous?.revision || 0, retry });
      if (g !== generation || selected !== current) return;
      selected.previous = j; retry = false; $('challengeRepeat').hidden = false;
      $('challengeRepeatScore').textContent = 'Score saved. Trying again replaces this score, even if it is lower.';
      renderScore(j); $('scoreStatus').textContent = `Saved ${scoreLabel(j)} from ${snapshot.fileName}.`;
      const item = bank.find(x => x.challengeId === selected.challengeId); if (item) item.previous = j;
      leaderboard = j.leaderboard; renderLeaderboard();
    } catch (e) {
      if (g !== generation) return;
      $('scoreStatus').textContent = e.message;
      if (e.previous) { selected.previous = e.previous; retry = false; renderScore(e.previous); $('challengeRepeat').hidden = false;
        $('challengeRepeatScore').textContent = `Current score: ${scoreLabel(e.previous)}. Choose Try again to replace it.`; }
    } finally { if (g === generation) { busy = false; controls(); renderBank(); } }
  }
  function renderLeaderboard() {
    const rows = [...leaderboard].sort((a, b) => (sort === 'name' ? direction * a.name.localeCompare(b.name) : direction * (a[sort] - b[sort])) || a.rank - b.rank);
    const body = $('lbTable').tBodies[0]; body.replaceChildren();
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const key of ['rank', 'name', 'placementScore', 'score', 'bronze', 'silver', 'gold']) tr.append(element('td', String(row[key] ?? 0), ['bronze', 'silver', 'gold'].includes(key) ? `challenge-medal ${key}` : ''));
      body.append(tr);
    }
    if (!rows.length) { const tr = document.createElement('tr'), td = element('td', 'No students in the selected class yet.'); td.colSpan = 7; tr.append(td); body.append(tr); }
    for (const th of $('lbTable').querySelectorAll('th[data-sort]')) th.setAttribute('aria-sort', th.dataset.sort === sort ? (direction === 1 ? 'ascending' : 'descending') : 'none');
  }
  async function refreshLeaderboard() {
    const g = generation, ticket = ++leaderboardRequest;
    try {
      $('challengeLeaderboardStatus').textContent = 'Loading class leaderboard…';
      const j = await api(`/api/challenge/leaderboard?classId=${encodeURIComponent(classId())}`);
      if (g !== generation || ticket !== leaderboardRequest) return;
      leaderboard = j.leaderboard; renderLeaderboard(); $('challengeLeaderboardStatus').textContent = `${leaderboard.length} students · scores from latest attempts`;
    } catch (e) { if (g === generation && ticket === leaderboardRequest) $('challengeLeaderboardStatus').textContent = e.message; }
  }
  function refreshContext() {
    const c = context(), next = [c.USER_TOKEN, c.TEACHER_TOKEN, c.ADMIN_TOKEN, c.WIKI_MANAGER_TOKEN, classId()].join('|');
    if (identity !== next) {
      identity = next; generation++; bank = []; levels = []; current = null; busy = false; rolling = false; retry = false;
      leaderboard = []; renderLeaderboard(); $('challengeLibrary').replaceChildren(); $('challengeTask').hidden = true;
      for (const id of ['challengeTitle','challengeMeta','challengeOutput','challengeExample','challengeRepeatScore',
        'challengeScoreValue','challengeScoreSummary','scoreStatus','challengeLeaderboardStatus']) $(id).textContent = '';
      $('challengeRequirements').replaceChildren(); $('challengeFeedback').replaceChildren();
      $('challengeEmpty').hidden = false; $('challengeProgressSummary').textContent = ''; $('challengeLibraryCount').textContent = '';
      $('challengeScoreCard').hidden = true; status(''); view('browse'); loadCatalog();
    }
    controls();
  }
  for (const button of document.querySelectorAll('[data-challenge-view]')) button.addEventListener('click', () => view(button.dataset.challengeView));
  for (const id of ['challengeDifficulty', 'challengeTopic', 'challengeProgressFilter']) $(id).addEventListener('change', renderBank);
  $('challengeSearch').addEventListener('input', renderBank);
  $('challengeRoll').addEventListener('click', roll); $('challengeRollAgain').addEventListener('click', roll);
  $('challengeNew').addEventListener('click', () => { view('browse'); $('challengeDifficulty').focus(); });
  $('challengeRetry').addEventListener('click', () => { if (busy || !current?.previous) return; retry = true; controls(); $('scoreStatus').textContent = 'Edit your code in the IDE, run it, then submit. The new score replaces the old score.'; });
  $('scoreBtn').addEventListener('click', submit); $('challengeReload').addEventListener('click', loadCatalog);
  $('challengeLeaderboardRefresh').addEventListener('click', refreshLeaderboard);
  for (const th of $('lbTable').querySelectorAll('th[data-sort]')) th.querySelector('button').addEventListener('click', () => {
    direction = sort === th.dataset.sort ? -direction : th.dataset.sort === 'name' ? 1 : -1; sort = th.dataset.sort; renderLeaderboard();
  });
  // File switches/typing do not always publish a new account context.
  document.addEventListener('click', () => queueMicrotask(controls));
  window.addEventListener('eagle-context-updated', refreshContext);
  window.EagleChallenges = { refreshContext, refreshLeaderboard };
  refreshContext();
})();
