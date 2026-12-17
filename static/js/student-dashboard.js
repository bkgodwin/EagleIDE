/**
 * Student dashboard — skill mastery progress and achievement toasts.
 */
(function () {
  'use strict';

  const BAND_RANK = { untested: 0, red: 1, bronze: 2, silver: 3, gold: 4 };
  const BAND_LABEL = {
    untested: 'Untested',
    red: 'Red',
    bronze: 'Bronze',
    silver: 'Silver',
    gold: 'Gold',
  };
  const STORAGE_PREFIX = 'eagleide-skill-bands-';
  let listenersAttached = false;
  let masteryPollTimer = null;
  let pastAssignments = [];
  let examSequence = 0;
  let examScope='', examFilter='all', examSearch='';

  async function renderExamsPane() {
    const pane=document.getElementById('studentExamsPane'),token=ctx().USER_TOKEN,classId=getClassId(),sequence=++examSequence;
    if(!pane)return;
    if(!token||!classId){pane.textContent='Select a class to view exams.';return;}
    const scope=token+':'+classId;
    if(examScope!==scope){examScope=scope;examFilter='all';examSearch='';}
    pane.textContent='Loading exams…';
    const current=()=>sequence===examSequence&&token===ctx().USER_TOKEN&&classId===getClassId();
    try {
      const response=await fetch('/api/assignments',{headers:{'X-User-Token':token},cache:'no-store',signal:AbortSignal.timeout(15000)});
      const data=await response.json();if(!current())return;
      if(!response.ok||!data.ok)throw Error(data.error||'Could not load exams.');
      const exams=data.assignments.filter(a=>a.examMode&&a.targetClassId===classId&&!a.exam?.removed).sort((a,b)=>String(b.examDate||'').localeCompare(String(a.examDate||'')));
      const category=a=>['active','paused'].includes(a.exam?.status)?'active':a.exam?.attemptCount?'completed':'upcoming';
      pane.innerHTML='<div class="student-exams-summary"><div><strong>'+exams.length+'</strong><span>Exams</span></div><div><strong>'+exams.filter(a=>category(a)==='active').length+'</strong><span>In progress</span></div><div><strong>'+exams.filter(a=>a.exam?.reportAvailable||a.exam?.reviewAvailable).length+'</strong><span>Released reviews or reports</span></div></div><div class="student-exams-toolbar"><label>Search exams<input type="search" data-exam-search placeholder="Exam name"></label><label>Show<select data-exam-filter><option value="all">All exams</option><option value="upcoming">Upcoming</option><option value="active">In progress / paused</option><option value="completed">Completed</option><option value="released">Released reviews &amp; reports</option></select></label><p data-exam-count role="status"></p></div><div class="student-exams-grid" data-exam-grid></div>';
      const search=pane.querySelector('[data-exam-search]'),filter=pane.querySelector('[data-exam-filter]');
      search.value=examSearch;filter.value=examFilter;
      const render=()=>{
        examSearch=search.value;examFilter=filter.value;
        const visible=exams.filter(a=>(examFilter==='all'||examFilter==='released'&&(a.exam?.reportAvailable||a.exam?.reviewAvailable)||category(a)===examFilter)&&String(a.name).toLocaleLowerCase().includes(examSearch.trim().toLocaleLowerCase()));
        pane.querySelector('[data-exam-count]').textContent=visible.length+' of '+exams.length+' exams';
        pane.querySelector('[data-exam-grid]').innerHTML=visible.length?visible.map(window.ExamUI.card).join(''):'<p class="student-exams-empty">'+(exams.length?'No exams match this view.':'Your teacher has not assigned any exams for this class yet.')+'</p>';
      };
      search.oninput=filter.onchange=render;render();
    }catch(e){if(current())pane.textContent=e.message;}
  }

  function ctx() {
    return window.EagleIDE?.getContext?.() || {};
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAssignmentFeedback(value) {
    const renderer = window.EagleIDE?.renderAssignmentAiFeedback;
    if (typeof renderer === 'function') return renderer(value, { audience: 'student' });
    return `<p>${escapeHtml(value)}</p>`;
  }

  function isStudent() {
    const c = ctx();
    return !!(c.USER_TOKEN && !c.TEACHER_TOKEN && !c.ADMIN_TOKEN);
  }

  function getClassId() {
    const c = ctx();
    return c.getCurrentClassContext?.()?.id || c.currentStudentClassId || null;
  }

  function renderClassesPane() {
    const c = ctx();
    const list = document.getElementById('studentClassMembershipList');
    const count = document.getElementById('studentClassCount');
    const joinPanel = document.getElementById('joinClassPanel');
    const classes = Array.isArray(c.studentClasses) ? c.studentClasses : [];
    const activeId = getClassId();
    if (joinPanel) joinPanel.style.display = isStudent() ? '' : 'none';
    if (count) count.textContent = String(classes.length);
    if (!list) return;
    if (!classes.length) {
      list.innerHTML = '<div class="student-classes-empty"><strong>No classes yet</strong><span>Enter a teacher\'s join code to add your first class.</span></div>';
      return;
    }
    list.innerHTML = classes.map(cls => `
      <article class="student-class-membership${cls.id === activeId ? ' is-active' : ''}">
        <div><strong>${escapeHtml(cls.name || 'Class')}</strong><span>${cls.id === activeId ? 'Current class' : 'Class member'}</span></div>
        ${cls.id === activeId ? '<span class="student-current-class-badge">Current</span>' : ''}
      </article>
    `).join('');
    list.querySelectorAll('.student-select-class-btn').forEach(button => {
      button.addEventListener('click', () => {
        const selector = document.getElementById('classSelector');
        if (!selector) return;
        selector.value = button.dataset.classId || '';
        selector.dispatchEvent(new Event('change', { bubbles: true }));
      });
    });
  }

  function storageKey(classId) {
    return `${STORAGE_PREFIX}${classId || 'none'}`;
  }

  function loadStoredBands(classId) {
    try {
      const raw = localStorage.getItem(storageKey(classId));
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveStoredBands(classId, bands) {
    try {
      localStorage.setItem(storageKey(classId), JSON.stringify(bands || {}));
    } catch {}
  }

  function scoreLabel(score) {
    if (score === null || score === undefined) return '—';
    return `${Math.round(Number(score))}%`;
  }

  function renderSkillCard(skill) {
    const band = skill.band || 'untested';
    const untested = band === 'untested';
    return `
      <article class="student-skill-card${untested ? ' is-untested' : ''}">
        <div class="student-skill-medal student-skill-medal--${escapeHtml(band)}" title="${escapeHtml(BAND_LABEL[band] || band)}"></div>
        <div class="student-skill-name">${escapeHtml(skill.name)}</div>
        <div class="student-skill-score">${escapeHtml(scoreLabel(skill.score))}</div>
        <div class="student-skill-band student-skill-band--${escapeHtml(band)}">${escapeHtml(BAND_LABEL[band] || band)}</div>
        <p class="student-skill-description">${escapeHtml(skill.description || 'No description provided for this skill.')}</p>
      </article>
    `;
  }

  async function fetchMastery(classId) {
    const c = ctx();
    if (!c.USER_TOKEN || !classId) return null;
    const res = await fetch(`/api/student/mastery?classId=${encodeURIComponent(classId)}`, {
      headers: { 'X-User-Token': c.USER_TOKEN },
    });
    const data = await res.json().catch(() => ({}));
    if (!data?.ok) return null;
    return data.report || null;
  }

  function detectLevelUps(classId, skills, { silent = false } = {}) {
    if (!classId || !Array.isArray(skills)) return [];
    const previous = loadStoredBands(classId);
    const next = {};
    const upgrades = [];

    skills.forEach((skill) => {
      const name = skill?.name;
      if (!name) return;
      const band = skill.band || 'untested';
      next[name] = band;
      const oldBand = previous[name] || 'untested';
      const oldRank = BAND_RANK[oldBand] ?? 0;
      const newRank = BAND_RANK[band] ?? 0;
      if (newRank > oldRank) {
        upgrades.push({
          name,
          from: oldBand,
          to: band,
          score: skill.score,
        });
      }
    });

    const hadPrevious = Object.keys(previous).length > 0;
    saveStoredBands(classId, next);

    if (silent || !hadPrevious || !upgrades.length) return [];
    return upgrades;
  }

  function showAchievementToasts(upgrades) {
    const stack = document.getElementById('studentAchievementToastStack');
    if (!stack || !upgrades.length) return;

    const toast = document.createElement('div');
    toast.className = 'student-achievement-toast';
    toast.innerHTML = `
      <div class="student-achievement-toast-title">New achievement${upgrades.length > 1 ? 's' : ''}!</div>
      <ul class="student-achievement-toast-list">
        ${upgrades.map((item) => `
          <li class="student-achievement-toast-item">
            <span class="student-skill-medal student-skill-medal--${escapeHtml(item.to)}" style="width:28px;height:28px;border-width:2px;"></span>
            <span><strong>${escapeHtml(item.name)}</strong> — ${escapeHtml(BAND_LABEL[item.from] || item.from)} → ${escapeHtml(BAND_LABEL[item.to] || item.to)}${item.score != null ? ` (${Math.round(item.score)}%)` : ''}</span>
          </li>
        `).join('')}
      </ul>
    `;
    stack.appendChild(toast);

    const dismissMs = Math.min(9000, 3500 + (upgrades.length * 900));
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 260);
    }, dismissMs);
  }

  async function renderMasteryPane() {
    const pane = document.getElementById('studentMasteryPane');
    if (!pane) return;
    const classId = getClassId();
    if (!classId) {
      pane.innerHTML = '<div style="color:#888; padding:12px 0;">Join a class to track skill mastery.</div>';
      return;
    }
    pane.innerHTML = '<div style="color:#888; padding:12px 0;">Loading skill mastery…</div>';
    const report = await fetchMastery(classId);
    if (!report) {
      pane.innerHTML = '<div style="color:#ef5350; padding:12px 0;">Could not load skill mastery.</div>';
      return;
    }
    const skills = report.skills || [];
    const className = report.class?.name || 'Class';
    pane.innerHTML = `
      <div style="font-size:12px; color:var(--theme-text-dim); margin-bottom:10px;">
        ${escapeHtml(className)} · ${skills.length} skill${skills.length === 1 ? '' : 's'} tracked
      </div>
      <div class="student-skill-scroll">
        <div class="student-skill-grid">
          ${skills.length
            ? skills.map(renderSkillCard).join('')
            : '<div style="grid-column:1/-1; padding:16px; color:#888;">No skills have been added for this class yet.</div>'}
        </div>
      </div>
    `;
  }

  function assignmentLanguage(fileName) {
    const name = String(fileName || '').toLowerCase();
    if (name.endsWith('.js')) return 'javascript';
    if (name.endsWith('.html') || name.endsWith('.htm')) return 'html';
    if (name.endsWith('.css')) return 'css';
    return 'python';
  }

  function assignmentMaxScore(assignment) {
    return (assignment.allowFileSubmission === false ? 0 : Number(assignment.maxScore || 0))
      + Number(assignment.quiz?.totalPoints || 0);
  }

  async function renderPastAssignmentsPane() {
    const pane = document.getElementById('studentPastAssignmentsPane');
    if (!pane) return;
    const c = ctx();
    const classId = getClassId();
    if (!c.USER_TOKEN || !classId) {
      pastAssignments = [];
      pane.innerHTML = '<div class="student-past-empty">Select a class to view past assignments.</div>';
      return;
    }
    pane.innerHTML = '<div class="student-past-empty">Loading past assignments…</div>';
    try {
      const response = await fetch(`/api/assignments/past?classId=${encodeURIComponent(classId)}`, {
        headers: { 'X-User-Token': c.USER_TOKEN },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) throw new Error(data?.error || 'Could not load past assignments.');
      pastAssignments = data.assignments || [];
      if (!pastAssignments.length) {
        pane.innerHTML = '<div class="student-past-empty">No previously unlocked assignments have been locked yet.</div>';
        return;
      }
      pane.innerHTML = pastAssignments.map((assignment, index) => {
        const submission = assignment.studentSubmission;
        const total = submission?.totalScore ?? submission?.codeScore ?? null;
        const maxScore = assignmentMaxScore(assignment);
        const codePreview = String(submission?.code || '').slice(0, 4000);
        return `
          <article class="student-past-assignment-card">
            <header>
              <div><span class="student-classes-eyebrow">Locked assignment</span><h3>${escapeHtml(assignment.name || 'Assignment')}</h3></div>
              <span class="assignment-score-badge ${total == null ? 'pending' : 'scored'}">${total == null ? 'Not graded' : `${total} / ${maxScore}`}</span>
            </header>
            <p class="student-past-task">${escapeHtml(assignment.task || '(No task description)')}</p>
            ${submission ? `
              <div class="student-past-meta">${submission.groupSubmittedByName && !submission.withdrawn
                ? escapeHtml(window.AssignmentWorkflow.groupSubmissionCredit(submission.groupSubmittedByName, submission.groupSubmittedAt))
                : `Submitted ${escapeHtml(submission.submittedAt || '—')}`} · ${escapeHtml(submission.fileName || 'submission')}</div>
              ${submission.aiFeedback ? `<details class="student-past-feedback assignment-feedback-details"><summary>View teacher feedback</summary>${renderAssignmentFeedback(submission.aiFeedback)}</details>` : ''}
              ${codePreview ? `<details class="student-past-code"><summary>View preserved submission</summary><pre><code>${escapeHtml(codePreview)}${String(submission.code || '').length > codePreview.length ? '\n…' : ''}</code></pre></details>` : '<div class="student-past-meta">No code file was submitted.</div>'}
              <button class="btn secondary student-past-view-btn" type="button" data-index="${index}">View submission</button>
            ` : '<div class="student-past-meta">You did not submit work for this assignment.</div>'}
          </article>
        `;
      }).join('');
      pane.querySelectorAll('.student-past-view-btn').forEach(button => {
        button.addEventListener('click', () => window.AssignmentWorkflow.openFiles(pastAssignments[Number(button.dataset.index)].id));
      });
    } catch (error) {
      pastAssignments = [];
      pane.innerHTML = `<div class="student-past-empty is-error">${escapeHtml(error?.message || 'Could not load past assignments.')}</div>`;
    }
  }

  async function checkAchievements({ silent = false } = {}) {
    if (!isStudent()) return;
    const classId = getClassId();
    if (!classId) return;
    const report = await fetchMastery(classId);
    if (!report) return;
    const upgrades = detectLevelUps(classId, report.skills || [], { silent });
    if (upgrades.length) showAchievementToasts(upgrades);
  }

  async function changePassword(event) {
    event?.preventDefault?.();
    const c = ctx();
    const currentInput = document.getElementById('studentCurrentPassword');
    const newInput = document.getElementById('studentNewPassword');
    const confirmInput = document.getElementById('studentConfirmPassword');
    const status = document.getElementById('studentPasswordStatus');
    const button = document.getElementById('studentChangePasswordBtn');
    const currentPassword = currentInput?.value || '';
    const newPassword = newInput?.value || '';
    const confirmPassword = confirmInput?.value || '';
    const setStatus = (message, isError = false) => {
      if (!status) return;
      status.textContent = message;
      status.classList.toggle('is-error', isError);
      status.classList.toggle('is-success', !!message && !isError);
    };
    if (!c.USER_TOKEN) return setStatus('Please sign in again before changing your password.', true);
    if (!currentPassword || !newPassword || !confirmPassword) return setStatus('Complete all password fields.', true);
    if (newPassword.length < 8) return setStatus('The new password must be at least 8 characters.', true);
    if (newPassword !== confirmPassword) return setStatus('The new passwords do not match.', true);
    button.disabled = true;
    setStatus('Changing password…');
    try {
      const response = await fetch('/api/student/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-User-Token': c.USER_TOKEN },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.ok) {
        setStatus(data?.error || 'Could not change the password. Please try again.', true);
        return;
      }
      currentInput.value = '';
      newInput.value = '';
      confirmInput.value = '';
      setStatus('Password changed. This device will remain signed in.');
    } catch {
      setStatus('Could not reach the server. Check your connection and try again.', true);
    } finally {
      button.disabled = false;
    }
  }

  function stopMasteryPolling() {
    if (masteryPollTimer) {
      clearInterval(masteryPollTimer);
      masteryPollTimer = null;
    }
  }

  function startMasteryPolling() {
    stopMasteryPolling();
    if (!isStudent()) return;
    masteryPollTimer = setInterval(() => {
      if (document.hidden) return;
      checkAchievements({ silent: false }).catch(() => {});
    }, 300000);
  }

  function openDashboard() {
    const modal = document.getElementById('studentDashboardModal');
    if (!modal || !isStudent()) return;
    modal.style.display = 'flex';
    const hasClass = !!getClassId();
    modal.querySelectorAll('.teacher-dash-navbtn').forEach(button => {
      button.classList.toggle('active', button.dataset.view === (hasClass ? 'student-dash-mastery' : 'student-dash-classes'));
    });
    modal.querySelectorAll('.teacher-dash-view').forEach(view => {
      view.classList.toggle('active', view.id === (hasClass ? 'student-dash-mastery' : 'student-dash-classes'));
    });
    renderClassesPane();
    renderMasteryPane().catch(() => {});
    renderPastAssignmentsPane().catch(() => {});
    checkAchievements({ silent: true }).catch(() => {});
  }

  function closeDashboard() {
    const modal = document.getElementById('studentDashboardModal');
    if (modal) modal.style.display = 'none';
  }

  function bindUi() {
    if (listenersAttached) return;
    listenersAttached = true;

    document.getElementById('studentDashboardBtn')?.addEventListener('click', openDashboard);
    document.getElementById('studentDashCloseBtn')?.addEventListener('click', closeDashboard);
    document.getElementById('studentDashMobileCloseBtn')?.addEventListener('click', closeDashboard);
    document.getElementById('studentExamsRefresh')?.addEventListener('click', renderExamsPane);
    document.getElementById('studentPasswordForm')?.addEventListener('submit', changePassword);
    document.querySelectorAll('#studentDashboardModal .teacher-dash-navbtn').forEach(button => {
      button.addEventListener('click', () => {
        const viewId = button.dataset.view;
        document.querySelectorAll('#studentDashboardModal .teacher-dash-navbtn').forEach(item => item.classList.toggle('active', item === button));
        document.querySelectorAll('#studentDashboardModal .teacher-dash-view').forEach(view => view.classList.toggle('active', view.id === viewId));
        button.scrollIntoView?.({ block: 'nearest', inline: 'center' });
        if (viewId === 'student-dash-classes') renderClassesPane();
        if (viewId === 'student-dash-mastery') renderMasteryPane().catch(() => {});
        if (viewId === 'student-dash-past') renderPastAssignmentsPane().catch(() => {});
        if (viewId === 'student-dash-exams') renderExamsPane();
      });
    });
    document.getElementById('joinClassCodeInput')?.addEventListener('keydown', event => {
      if (event.key === 'Enter') document.getElementById('joinClassBtn')?.click();
    });

    const modal = document.getElementById('studentDashboardModal');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) closeDashboard();
    });
  }

  function onAuthChanged() {
    const btn = document.getElementById('studentDashboardBtn');
    const show = isStudent();
    if (btn) btn.style.display = show ? '' : 'none';
    if (!show) {
      examSequence++;document.getElementById('studentExamsPane')?.replaceChildren();
      closeDashboard();
      stopMasteryPolling();
      return;
    }
    startMasteryPolling();
    renderClassesPane();
    checkAchievements({ silent: true }).catch(() => {});
    if(document.getElementById('student-dash-exams')?.classList.contains('active'))renderExamsPane();
  }

  window.StudentDashboard = {
    open: openDashboard,
    close: closeDashboard,
    refreshMastery: renderMasteryPane,
    refreshClasses: renderClassesPane,
    refreshExams: () => {if(document.getElementById('student-dash-exams')?.classList.contains('active'))renderExamsPane();},
    checkAchievements,
    onAuthChanged,
    onClassChanged() {
      onAuthChanged();
      renderClassesPane();
      renderMasteryPane().catch(() => {});
      renderPastAssignmentsPane().catch(() => {});
      renderExamsPane();
    },
  };

  function boot() {
    bindUi();
    onAuthChanged();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
