/* Assignment cards, attachment selection, protected previews, and classroom controls. */
(() => {
  'use strict';
  let bridge, tab = 'current', account = '';
  const expanded = new Set();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const date = value => value ? new Date(value).toLocaleString() : 'No due date';
  const size = bytes => Number(bytes) >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(Number(bytes || 0) / 1024)} KB`;
  const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const groupSubmissionCredit = (name, timestamp) =>
    `Submitted by ${name || 'a group member'}${timestamp ? ` · ${date(timestamp)}` : ''}`;
  const submitted = a => !!a.studentSubmissionSummary?.submittedAt && !a.studentSubmissionSummary.withdrawn;
  let highlights = true;
  const editorMarks = [];
  function setHighlights(value) {
    highlights = value;
    document.body?.classList?.toggle('assignment-hide-paste', !value);
    try {localStorage.setItem('eagleide-paste-highlights',value ? '1' : '0');} catch {}
  }
  function highlightSource(content, ranges) {
    let cursor = 0, html = '';
    for (const [start,end] of ranges || []) {
      if (start < cursor || end > content.length) continue;
      html += esc(content.slice(cursor,start)) + `<mark class="assignment-pasted-text">${esc(content.slice(start,end))}</mark>`;
      cursor = end;
    }
    return html + esc(content.slice(cursor));
  }
  function clearEditorHighlights() {editorMarks.splice(0).forEach(mark => mark.clear());}
  function highlightEditor(ranges) {
    clearEditorHighlights();
    const cm = window.eagleEditor;
    cm?.operation(() => (ranges || []).forEach(([start,end]) => editorMarks.push(cm.markText(cm.posFromIndex(start),cm.posFromIndex(end),{className:'assignment-pasted-text'}))));
  }
  const responseQuestions = a => (a.quiz?.questions || []).filter(question => !['text_box','image','video','diagram'].includes(question.type));
  function teacherToolbar(a, owner) {
    const lab = a.assignmentType === 'lab_report';
    const gradeLabel = lab ? 'Grade report by question' : 'Grade written responses by question';
    const gradeButton = a.quiz?.questions?.some(q => ['written','written_code','diagram_response'].includes(q.type))
      ? `<button type="button" class="btn ${lab ? 'run' : 'secondary'} assignment-grade-question">${gradeLabel}</button>` : '';
    return `<div class="assignment-review-tools">${owner ? `<button type="button" class="btn secondary assignment-extension-requests">Extension requests${a.pendingExtensionRequests ? ` <span class="assignment-request-count">${a.pendingExtensionRequests}</span>` : ''}</button><button type="button" class="btn secondary assignment-extend">Grant extension</button>` : ''}${gradeButton}${lab ? '' : `<label><input type="checkbox" class="assignment-paste-toggle" ${highlights ? 'checked' : ''}> Highlight pasted text</label>`}</div>`;
  }
  function extendStudent(a, email = '') {
    const roster = bridge.roster(a.targetClassId);
    const m = modal('Grant extension', `<p>Enter school days. Use 0 to reopen submissions through today’s dismissal.</p><label>Student<select class="extension-student">${roster.map(s => `<option value="${esc(s.email)}" ${email === s.email ? 'selected' : ''}>${esc([s.first_name ?? s.name,s.last_name].filter(Boolean).join(' ') || s.email)}</option>`).join('')}</select></label><label>School days<input class="extension-days" type="number" min="0" max="365" step="1" value="1" required></label><p class="extension-current"></p><p role="status"></p><div class="modal-actions"><button type="button" class="btn secondary extension-remove">Revoke extension</button><button type="button" class="btn run extension-save">Preview deadline</button></div>`);
    const student = m.root.querySelector('.extension-student');
    const update = () => {const until=a.studentExtensions?.[student.value]?.until; m.root.querySelector('.extension-current').textContent = until ? `Current make-up deadline: ${date(until)}` : 'No individual make-up deadline.';};
    student.onchange = update; update();
    const save = async (action, days) => {
      const buttons = m.root.querySelectorAll('.modal-actions button'); buttons.forEach(b => b.disabled=true);
      try {
        const payload = {assignmentId:a.id, studentEmail:student.value, days};
        if (action === 'grant' && !await confirmExtension(payload)) return;
        await mutate('/api/assignments/extend-student',{...payload, action}); m.close(); await bridge.reloadAssignments();
      } catch(error) {m.root.querySelector('[role="status"]').textContent=error.message;}
      finally {buttons.forEach(b => b.disabled=false);}
    };
    m.root.querySelector('.extension-save').onclick = () => {const input=m.root.querySelector('.extension-days'); if(input.reportValidity()) save('grant', Number(input.value));};
    m.root.querySelector('.extension-remove').onclick = () => save('revoke');
  }

  function classDate(value, zone) {
    if (!value) return 'No due date';
    return new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short', ...(zone ? {timeZone:zone} : {})}).format(new Date(value));
  }

  async function confirmExtension(payload, valid = () => true) {
    const preview = await mutate('/api/assignments/extend-student', {...payload, action:'preview'});
    if (!valid()) return false;
    const zone = preview.timeZone;
    return confirm(`Reopen through ${classDate(preview.extension.until, zone)}${zone ? ` (${zone})` : ''}?\n${preview.submissionWindowMessage || 'Submission is available through this deadline.'}`);
  }

  function requestExtension(a) {
    if (!a) return;
    const m = modal(`Request extension · ${a.name}`, '<form class="assignment-extension-form"><label>School days<input name="days" type="number" min="0" max="365" step="1" value="1" required></label><p>Use 0 to request the rest of today’s school day.</p><label>Reason<textarea name="reason" rows="4" maxlength="500" required></textarea></label><p role="status"></p><div class="modal-actions"><button class="btn run" type="submit">Send request</button></div></form>');
    const form = m.root.querySelector('form');
    const auth = JSON.stringify(bridge.studentHeaders());
    form.onsubmit = async event => {
      event.preventDefault();
      if (auth !== JSON.stringify(bridge.studentHeaders())) return m.close();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        await mutate('/api/assignments/extension-requests', {assignmentId:a.id, days:Number(form.elements.days.value), reason:form.elements.reason.value}, true);
        m.close();
        if (auth === JSON.stringify(bridge.studentHeaders())) await bridge.reloadAssignments();
      } catch (error) {
        form.querySelector('[role="status"]').textContent = error.message;
        button.disabled = false;
      }
    };
  }

  function extensionRequestCard(row, valid, onDecision, finalized = false) {
    const article = document.createElement('article');
    article.className = 'assignment-request';
    const pending = row.status === 'pending' && !finalized;
    const days = row.days === 0 ? 'Rest of today’s school day' : `${row.days} school day${row.days === 1 ? '' : 's'} requested`;
    article.innerHTML = `<div><strong>${esc(row.name)}</strong><time datetime="${esc(row.requestedAt)}">${esc(date(row.requestedAt))}</time></div>
      ${row.assignmentName ? `<div class="teacher-notification-context">${esc(row.assignmentName)} · ${esc(row.className)}</div>` : ''}
      <p>${esc(row.reason)}</p><small>${row.status === 'approved' ? `Approved through ${esc(date(row.until))}` : `${esc(days)}${row.status === 'denied' ? ' · Denied' : ''}`}</small>
      ${pending ? `<form><label>Modify school days<input name="days" type="number" min="0" max="365" step="1" value="${row.days}" required></label><button type="submit" class="btn run">Accept</button><button type="button" class="btn secondary assignment-request-deny">Deny</button><span role="status"></span></form>` : ''}`;
    if (!pending) return article;
    const form = article.querySelector('form');
    const input = form.elements.days;
    const accept = form.querySelector('[type="submit"]');
    input.oninput = () => {
      accept.textContent = Number(input.value) === row.days ? 'Accept' : 'Approve modified days';
    };
    const decide = async action => {
      if (!valid()) return;
      const controls = [...form.querySelectorAll('button, input')];
      const payload = {assignmentId:row.assignmentId, classId:row.classId,
        studentEmail:row.studentEmail, requestId:row.id, days:Number(input.value)};
      controls.forEach(control => {control.disabled = true;});
      const status = form.querySelector('[role="status"]');
      status.textContent = '';
      try {
        if (action === 'approve' && !await confirmExtension(payload, valid)) return;
        if (!valid()) return;
        const result = await mutate('/api/assignments/extend-student', {...payload, action});
        if (!valid()) return;
        await onDecision(result.request);
      } catch(error) {
        if (valid()) status.textContent = error.message;
      } finally {
        controls.forEach(control => {control.disabled = false;});
      }
    };
    form.onsubmit = event => {event.preventDefault(); decide('approve');};
    form.querySelector('.assignment-request-deny').onclick = () => decide('deny');
    return article;
  }

  let notificationAuth = '', notificationLoad = 0;
  const notificationCards = new Map();

  function setNotificationAccess(allowed) {
    const section = document.getElementById('teacherNotifications');
    if (!section) return;
    const next = allowed ? JSON.stringify(bridge?.managerHeaders()) : '';
    section.hidden = !next;
    if (next === notificationAuth) return;
    notificationAuth = next;
    notificationLoad++;
    notificationCards.clear();
    document.getElementById('teacherNotificationsList').replaceChildren();
    document.getElementById('teacherNotificationsStatus').textContent = '';
    document.getElementById('teacherNotificationsRefresh').onclick = () => refreshNotifications();
  }

  async function refreshNotifications(announcement = '') {
    if (!notificationAuth) return;
    const auth = notificationAuth, sequence = ++notificationLoad;
    const authorized = () => auth === notificationAuth && auth === JSON.stringify(bridge.managerHeaders());
    const valid = () => authorized() && sequence === notificationLoad;
    const host = document.getElementById('teacherNotificationsList');
    const status = document.getElementById('teacherNotificationsStatus');
    if (!notificationCards.size) status.textContent = announcement || 'Loading extension requests…';
    try {
      const {requests} = await json('/api/assignments/extension-requests/pending', {
        headers:bridge.managerHeaders(), cache:'no-store'
      });
      if (!valid()) return;
      const pending = new Set(requests.map(row => row.id));
      for (const [id, card] of notificationCards) {
        if (!pending.has(id)) {card.remove(); notificationCards.delete(id);}
      }
      for (const [index, row] of requests.entries()) {
        let card = notificationCards.get(row.id);
        if (!card) {
          card = extensionRequestCard(row, () => authorized() && card.isConnected, async result => {
            card.remove();
            notificationCards.delete(row.id);
            await refreshNotifications(result?.status === 'approved' ? 'Extension approved.' : 'Extension denied.');
            if (authorized()) bridge.reloadAssignments([row.assignmentId]);
          });
          notificationCards.set(row.id, card);
        }
        if (host.children[index] !== card) host.insertBefore(card, host.children[index] || null);
      }
      const count = requests.length ? `${requests.length} pending request${requests.length === 1 ? '' : 's'}.` : 'No pending extension requests.';
      status.textContent = announcement ? `${announcement} ${count}` : count;
    } catch(error) {
      if (valid()) status.textContent = error.message;
    }
  }

  async function reviewExtensions(a) {
    const m = modal(`Extension requests · ${a.name}`, '<div class="assignment-request-list" aria-live="polite">Loading requests…</div>');
    const host = m.root.querySelector('.assignment-request-list');
    const headers = bridge.managerHeaders(), auth = JSON.stringify(headers);
    const valid = () => m.root.isConnected && auth === JSON.stringify(bridge.managerHeaders());
    try {
      const {requests} = await json(`/api/assignments/extension-requests?${new URLSearchParams({assignmentId:a.id})}`, {headers});
      if (!valid()) return;
      host.textContent = requests.length ? '' : 'No extension requests yet.';
      for (const row of requests) {
        const request = {...row, assignmentId:a.id, classId:a.targetClassId};
        const card = extensionRequestCard(request, valid, async result => {
          card.replaceWith(extensionRequestCard({...request, ...result}, valid, null, true));
          await bridge.reloadAssignments([a.id]);
        }, !!a.gradingCompletedAt);
        host.append(card);
      }
    } catch(error) {
      if (valid()) host.textContent = error.message;
    }
  }

  async function json(url, options = {}) {
    const response = await bridge.request(url, options);
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) {
      const error = new Error(result.error || 'The assignment request could not be completed.');
      error.status = response.status;
      throw error;
    }
    return result;
  }
  const mutate = (url, value, student = false) => json(url, {method:'POST', headers:{'Content-Type':'application/json', ...(student ? bridge.studentHeaders() : bridge.managerHeaders())}, body:JSON.stringify(value)});

  function modal(title, body, className = '') {
    const previous = document.activeElement;
    const root = document.createElement('div'); root.className = `modal glass-modal assignment-workflow-modal ${className}`;
    root.innerHTML = `<div class="modal-content" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="assignment-modal-header"><h3>${esc(title)}</h3><button type="button" class="btn secondary assignment-modal-close">Close</button></header>${body}</div>`;
    document.body.append(root);
    const cleanups = [], lifecycle = {};
    const close = () => {if(lifecycle.beforeClose && !lifecycle.beforeClose()) return; cleanups.forEach(fn => fn()); root.remove(); if (previous?.isConnected) previous.focus();};
    root.querySelector('.assignment-modal-close').onclick = close;
    root.onclick = event => {if (event.target === root) close();};
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') {event.preventDefault(); event.stopPropagation(); close();}
      if (event.key !== 'Tab') return;
      const focusable = [...root.querySelectorAll('button, input, select, textarea, a[href], summary')].filter(el => !el.disabled && el.offsetParent !== null);
      const first = focusable[0], last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {event.preventDefault(); last?.focus();}
      if (!event.shiftKey && document.activeElement === last) {event.preventDefault(); first?.focus();}
    });
    root.querySelector('.assignment-modal-close').focus();
    return Object.assign(lifecycle,{root, close, cleanups});
  }

  function card(a, canSubmit) {
    const s = a.studentSubmissionSummary, id = a.id || a.name;
    const past = a.isPast ?? !a.active;
    const mayAttempt = !past || a.deadlineOpen;
    const total = s?.totalScore ?? s?.codeScore, responseCount = responseQuestions(a).length;
    return `<details class="assignment-card student-assignment-card ${past ? 'is-past' : ''}" data-assignment-id="${esc(id)}" ${expanded.has(id) ? 'open' : ''}>
      <summary><span class="assignment-title-copy"><strong>${submitted(a) ? '<span class="assignment-submitted-check" aria-label="Submitted">✓</span> ' : ''}${esc(a.name)}</strong><span class="assignment-title-due">${a.dueAt ? `Due ${esc(classDate(a.dueAt, a.timeZone))}` : 'No due date'}</span></span>${s ? `<span class="assignment-card-state">${s.withdrawn ? 'Un-submitted by teacher' : total != null ? `${esc(total)} / ${bridge.maxScore(a)}` : 'Submitted'}</span>` : ''}</summary>
      <div class="assignment-card-body">
        ${a.accommodationNote ? `<p class="assignment-accommodation-note">${esc(a.accommodationNote)}</p>` : ''}
        ${a.controlledFilePath ? `<button type="button" class="btn secondary assignment-open-controlled" data-path="${esc(a.controlledFilePath)}">Open original assignment file</button>` : ''}
        <div class="task assignment-markdown" data-assignment-markdown="${esc(id)}">${esc(a.task || '(No task description)')}</div>
        <div class="meta">Maximum score: ${bridge.maxScore(a)}${a.maxFileSubmissions ? ` · File attempts: ${s?.fileSubmissionCount || 0} / ${a.maxFileSubmissions}` : ''}</div>
        ${responseCount ? `<div class="meta">Questions: ${s?.quizAnsweredCount || 0} / ${responseCount} answered${a.quizSettings?.maxSubmissions ? ` · Quiz attempts: ${s?.quizSubmissionCount || 0} / ${a.quizSettings.maxSubmissions}` : ''}</div>` : ''}
        ${(a.skillTags || []).length ? `<div class="skill-tags">${a.skillTags.map(tag => `<span class="skill-chip">${esc(tag)}</span>`).join('')}</div>` : ''}
        ${mayAttempt && a.submissionWindowMessage ? `<p class="assignment-window-note ${a.submissionWindowOpen ? '' : 'is-closed'}">${esc(a.submissionWindowMessage)}</p>` : ''}
        ${a.submissionOverrideUntil ? `<p class="assignment-window-note">Open today until ${esc(classDate(a.submissionOverrideUntil,a.timeZone))}.</p>` : ''}
        ${mayAttempt && !a.submissionWindowOpen && a.nextWindowChangeAt ? `<p class="assignment-window-note">Next submission window ${esc(classDate(a.nextWindowChangeAt,a.timeZone))}.</p>` : ''}
        ${s?.groupSubmittedByName && !s.withdrawn ? `<p class="group-submission-credit">${esc(groupSubmissionCredit(s.groupSubmittedByName, s.groupSubmittedAt))}</p>` : ''}
        ${s?.aiFeedback ? `<details class="assignment-feedback-details"><summary>View teacher feedback</summary>${bridge.feedback(s.aiFeedback, {audience:'student'})}</details>` : ''}
        <div class="assignment-actions">
          ${s ? `<button type="button" class="btn secondary view-student-submission-btn" data-id="${esc(id)}">View submission</button><button type="button" class="btn secondary view-score-report-btn" data-id="${esc(id)}">Score report</button>` : ''}
          ${mayAttempt && a.allowFileSubmission !== false ? `<button type="button" class="btn run submit-assignment-btn" data-id="${esc(id)}" ${canSubmit && a.canSubmitFiles !== false ? '' : 'disabled'}>${submitted(a) ? 'Turn in again' : 'Turn in'}</button>` : ''}
          ${mayAttempt && a.quiz?.questions?.length ? `<button type="button" class="btn secondary open-questions-btn" data-id="${esc(id)}" ${canSubmit && a.canSubmit !== false ? '' : 'disabled'}>${a.assignmentType === 'lab_report' ? 'Open lab report' : `Questions (${a.quiz.questions.length})`}</button>` : ''}
          ${!a.gradingCompletedAt && a.releasedAt && a.extensionRequest?.status !== 'pending' ? `<button type="button" class="btn secondary assignment-request-extension" data-id="${esc(id)}">Request extension</button>` : ''}
        </div>
        ${a.extensionRequest ? `<p class="assignment-extension-state" role="status">Extension request ${esc(a.extensionRequest.status)}${a.extensionRequest.status === 'approved' ? ` · through ${esc(date(a.extensionRequest.until))}` : ''}</p>` : ''}
      </div></details>`;
  }

  function bindStudent(root) {
    root.querySelectorAll('.assignment-open-controlled').forEach(button => button.onclick = () => bridge.openPath(button.dataset.path));
    root.querySelectorAll('.student-assignment-card').forEach(detail => detail.addEventListener('toggle', () => {if (detail.open) expanded.add(detail.dataset.assignmentId); else expanded.delete(detail.dataset.assignmentId);}));
    root.querySelectorAll('.submit-assignment-btn').forEach(button => button.onclick = () => submitDialog(button.dataset.id));
    root.querySelectorAll('.assignment-request-extension').forEach(button => button.onclick = () => requestExtension(bridge.assignment(button.dataset.id)));
    root.querySelectorAll('.view-student-submission-btn').forEach(button => button.onclick = () => openFiles(button.dataset.id));
    root.querySelectorAll('.open-questions-btn').forEach(button => button.onclick = () => bridge.questions(button.dataset.id));
    root.querySelectorAll('.view-score-report-btn').forEach(button => button.onclick = () => bridge.scoreReport(button.dataset.id));
    document.querySelectorAll('[data-student-assignment-tab]').forEach(button => {
      const active = button.dataset.studentAssignmentTab === tab;
      button.setAttribute('aria-selected', String(active)); button.classList.toggle('active', active);
      button.setAttribute('tabindex', active ? '0' : '-1');
      button.onclick = () => {tab = button.dataset.studentAssignmentTab; bridge.renderStudent();};
      button.onkeydown = event => {
        if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
        event.preventDefault();
        const tabs=['current','past','exams'];tab = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[(tabs.indexOf(tab)+(event.key==='ArrowRight'?1:2))%3];
        bridge.renderStudent();
        document.querySelector(`[data-student-assignment-tab="${tab}"]`)?.focus();
      };
    });
  }

  function submitDialog(reference) {
    const a = bridge.assignment(reference);
    if (!a || !bridge.studentHeaders()['X-User-Token']) return;
    if (a.allowFileSubmission === false || a.canSubmitFiles === false) return alert(a.submissionWindowMessage || 'Submissions are currently unavailable.');
    const files = bridge.files().filter(f => !f.in_trash && !String(f.path).startsWith('Trash/'));
    const open = bridge.openFile();
    const selected = files.some(f => f.path === open?.path) ? open.path : files[0]?.path;
    const multi = !!a.allowMultiFileSubmission;
    const m = modal(`Turn in · ${a.name}`, `<div class="assignment-turn-in-form"><p>Choose ${multi ? 'the files' : 'one file'} to turn in. Available edit history and pasted-text marks travel with submitted workspace files.</p>
      ${multi ? `<div class="assignment-file-choices">${files.map(f => `<label><input type="checkbox" name="workspaceFile" value="${esc(f.path)}" ${f.path === selected ? 'checked' : ''}><span>${esc(f.path)}</span><small>${size(f.size)}</small></label>`).join('') || '<p>No workspace files yet. You can upload attachments below.</p>'}</div>` : `<label for="assignmentFileSelect">Workspace file</label><select id="assignmentFileSelect"><option value="">Choose a file or upload below</option>${files.map(f => `<option value="${esc(f.path)}" ${f.path === selected ? 'selected' : ''}>${esc(f.path)}</option>`).join('')}</select>`}
      <label class="assignment-upload-label">${multi ? 'Add attachments' : 'Or upload a file'}<input type="file" id="assignmentUploadFiles" ${multi ? 'multiple' : ''}></label>
      <small>${multi ? 'Up to 20 files and 25 MB total. ' : ''}Uploads may total up to 15 MB.</small>
      ${responseQuestions(a).length ? `<p class="meta">Questions answered ${a.studentSubmissionSummary?.quizAnsweredCount || 0} of ${responseQuestions(a).length}. ${a.studentSubmissionSummary?.quizComplete ? 'Answers are saved.' : 'You can finish the questions after turning in your files.'}</p>` : ''}
      <p class="assignment-selected-files" aria-live="polite"></p><p class="assignment-dialog-status" role="status"></p><div class="modal-actions">${window.GroupProjectUI?.canSubmit(a) ? '<button type="button" class="btn secondary assignment-submit-group">Choose group files</button>' : ''}<button type="button" class="btn run assignment-submit-selected">Turn in</button></div></div><div class="assignment-submission-receipt" hidden></div>`, 'assignment-submit-dialog');
    const status = m.root.querySelector('[role="status"]'), button = m.root.querySelector('.assignment-submit-selected');
    const groupButton = m.root.querySelector('.assignment-submit-group');
    if (groupButton && window.GroupProjectUI) groupButton.onclick = () => {
      m.close();
      window.GroupProjectUI.assignmentDialog(a, () => bridge.reloadAssignments([a.id]));
    };
    if (!multi) {
      const select = m.root.querySelector('#assignmentFileSelect'), upload = m.root.querySelector('#assignmentUploadFiles');
      select.onchange = () => {if (select.value) upload.value = '';};
      upload.onchange = () => {if (upload.files.length) select.value = '';};
    }
    const auth = JSON.stringify(bridge.studentHeaders());
    const sizes = new Map(files.map(file => [file.path, Number(file.size) || 0]));
    let submissionKey, submitting = false;
    const selection = () => {
      const uploads = [...(m.root.querySelector('#assignmentUploadFiles')?.files || [])];
      const paths = multi ? [...m.root.querySelectorAll('[name="workspaceFile"]:checked')].map(input => input.value) : uploads.length ? [] : [m.root.querySelector('#assignmentFileSelect')?.value].filter(Boolean);
      const uploadedBytes = uploads.reduce((sum, file) => sum + file.size, 0);
      return {paths, uploads, uploadedBytes, total:uploadedBytes + paths.reduce((sum, path) => sum + (sizes.get(path) || 0), 0)};
    };
    const updateSelection = () => {
      const {paths, uploads, total} = selection();
      m.root.querySelector('.assignment-selected-files').textContent = paths.length || uploads.length
        ? `${[...paths, ...uploads.map(file => file.name)].join(', ')} · ${size(total)}`
        : 'No files selected.';
    };
    m.root.addEventListener('change', () => {submissionKey = null; updateSelection();});
    updateSelection();
    m.beforeClose = () => !submitting;
    button.onclick = async () => {
      const {paths, uploads, uploadedBytes, total} = selection();
      if (!paths.length && !uploads.length) {status.textContent = 'Choose at least one file.'; return;}
      if (paths.length + uploads.length > 20 || uploadedBytes > 15 * 1024 * 1024 || total > 25 * 1024 * 1024) {
        status.textContent = 'Choose at most 20 files and 25 MB total, including at most 15 MB of uploads.'; return;
      }
      submissionKey ||= globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      const payload = {assignmentId:a.id, classId:a.targetClassId, filePaths:paths, submissionKey};
      submitting = button.disabled = true; status.textContent = 'Saving and submitting…';
      const fields = [...m.root.querySelectorAll('.assignment-turn-in-form input, .assignment-turn-in-form select')];
      fields.forEach(field => { field.disabled = true; });
      try {
        if (auth !== JSON.stringify(bridge.studentHeaders())) throw new Error('Your account changed. Reopen the submission menu.');
        if (paths.includes(bridge.openFile()?.path) && !await bridge.save()) throw new Error('Your current file could not be saved. Save your edits before submitting.');
        if (window.WorkspaceHistory) await window.WorkspaceHistory.flushForSubmission(paths);
        if (auth !== JSON.stringify(bridge.studentHeaders())) throw new Error('Your account changed. Reopen the submission menu.');
        let result;
        if (uploads.length) {
          const form = new FormData(); form.append('payload', JSON.stringify(payload)); uploads.forEach(file => form.append('files',file));
          result = await json('/api/assignments/submit', {method:'POST', headers:bridge.studentHeaders(), body:form});
        } else result = await mutate('/api/assignments/submit', payload, true);
        submitting = false;
        if (auth !== JSON.stringify(bridge.studentHeaders())) return m.close();
        const receipt = result.receipt || result.submission;
        if (!receipt) return m.close();
        const panel = m.root.querySelector('.assignment-submission-receipt');
        panel.innerHTML = `<h4>${result.submission?.withdrawn ? 'Submission was withdrawn' : 'Files turned in'}</h4><p>${esc(classDate(receipt.submittedAtIso || receipt.submittedAt,a.timeZone))}</p>
          <ul>${(receipt.files || []).map(file => `<li>${esc(file.name)}</li>`).join('')}</ul>
          <div class="modal-actions">${a.quiz?.questions?.length ? '<button type="button" class="btn secondary assignment-receipt-questions">Continue to questions</button>' : ''}<button type="button" class="btn run assignment-receipt-done">Done</button></div>`;
        m.root.querySelector('.assignment-turn-in-form').hidden = true;
        panel.hidden = false;
        const done = panel.querySelector('.assignment-receipt-done');
        done.onclick = m.close;
        done.focus();
        const questions = panel.querySelector('.assignment-receipt-questions');
        if (questions) questions.disabled = true;
        await bridge.reloadAssignments([a.id]);
        const refreshed = bridge.assignment(a.id);
        if (questions && refreshed?.canSubmit && !refreshed.studentSubmissionSummary?.quizComplete) {
          questions.disabled = false;
          questions.onclick = () => {m.close(); bridge.questions(a.id);};
        } else if (questions) {
          questions.hidden = true;
        }
      } catch (error) {status.textContent = error.message; button.disabled = false;}
      finally {
        submitting = false;
        fields.forEach(field => { field.disabled = false; });
      }
    };
  }

  const submissionFilesMarkup = '<div class="assignment-version-control"></div><div class="assignment-submission-layout"><nav class="assignment-submission-files" aria-label="Submitted files"></nav><section class="assignment-submission-preview" aria-live="polite">Loading submission…</section></div><div class="assignment-submitted-answers"></div>';
  function openFiles(reference, studentEmail = '', fileId = '') {
    const a = bridge.assignment(reference) || {id:reference, name:'Assignment'};
    const m = modal(`${a.name} · Submission`, submissionFilesMarkup, 'assignment-files-dialog');
    return loadSubmissionFiles(a, studentEmail, fileId, m);
  }

  function mountReviewFiles(root, a, submission, fileId, canPlay) {
    root.hidden = false;
    root.innerHTML = submissionFilesMarkup;
    const cleanups = [];
    loadSubmissionFiles(a, submission.email, fileId, {root, cleanups, canPlay}, submission.revisionId || '');
    return () => {
      cleanups.forEach(cleanup => cleanup());
      root.hidden = true;
      root.replaceChildren();
    };
  }

  function renderWorkTimeline(preview, timeline) {
    const details = document.createElement('details');
    details.className = 'group-work-timeline';
    details.innerHTML = '<summary>File activity timeline</summary>';
    preview.append(details);
    const visits = timeline?.visits || [];
    if (!visits.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No open-file activity was recorded for this version.';
      details.append(empty);
      return;
    }
    const times = [...new Set(visits.flatMap(visit => [visit.start, visit.end]).concat(timeline.capturedAt))].sort((a, b) => a - b);
    const people = new Map();
    for (const visit of visits) {
      if (!people.has(visit.person.id)) people.set(visit.person.id, {person:visit.person, visits:[]});
      people.get(visit.person.id).visits.push(visit);
    }
    const first = times[0];
    const duration = Math.max(1, times.at(-1) - first);
    const percent = time => (time - first) * 100 / duration;
    details.insertAdjacentHTML('beforeend', `<p>${timeline.truncated ? 'Showing recent visits. ' : ''}Activity comes from the shared editor. A lost connection can take up to 35 seconds to register.</p>
      <div class="group-timeline-lanes"></div>
      <label class="group-timeline-seek">Move between activity changes<input type="range" min="0" max="${times.length - 1}" value="0" step="1"></label>
      <output class="group-timeline-viewers"></output>`);
    const lanes = details.querySelector('.group-timeline-lanes');
    const cursor = document.createElement('span');
    cursor.className = 'group-timeline-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    for (const {person, visits:personVisits} of people.values()) {
      const lane = document.createElement('div');
      lane.className = 'group-timeline-lane';
      lane.innerHTML = `<span>${esc(person.name)}</span><div class="group-timeline-track" aria-hidden="true"></div>`;
      const track = lane.querySelector('.group-timeline-track');
      for (const visit of personVisits) {
        const bar = document.createElement('span');
        bar.className = `group-timeline-visit group-color-${Number(person.color) || 0}`;
        bar.style.left = `${percent(visit.start)}%`;
        bar.style.width = `${percent(visit.end) - percent(visit.start)}%`;
        track.append(bar);
      }
      lanes.append(lane);
    }
    lanes.append(cursor);
    const input = details.querySelector('input');
    const output = details.querySelector('output');
    const update = () => {
      const time = times[Number(input.value)];
      cursor.style.setProperty('--timeline-position', `${percent(time)}%`);
      const open = new Map(visits.filter(visit =>
        visit.start <= time && (time < visit.end || (time === timeline.capturedAt && visit.openAtSubmission))
      ).map(visit => [visit.person.id, visit.person.name]));
      const message = open.size ? `Open by ${[...open.values()].join(', ')}` : 'No recorded viewers';
      input.setAttribute('aria-valuetext', `${date(time)} · ${message}`);
      output.textContent = `${date(time)} · ${message}`;
    };
    input.addEventListener('input', update);
    update();
  }

  async function loadSubmissionFiles(a, studentEmail, fileId, m, reviewRevision = null) {
    const teacher = !!studentEmail;
    const headers = teacher ? bridge.managerHeaders() : bridge.studentHeaders();
    const auth = JSON.stringify(headers);
    let revision = '', sequence = 0, objectUrl = '', disposed = false;
    const preview = m.root.querySelector('.assignment-submission-preview');
    const params = extra => new URLSearchParams({assignmentId:a.id, ...(teacher ? {studentEmail} : {}), ...(revision ? {revisionId:revision} : {}), ...extra});
    const valid = () => !disposed && m.root.isConnected && auth === JSON.stringify(teacher ? bridge.managerHeaders() : bridge.studentHeaders());
    const release = () => {if (objectUrl) URL.revokeObjectURL(objectUrl); objectUrl = '';};
    m.cleanups.push(() => {disposed = true; sequence++; release();});
    async function download(f) {
      const response = await bridge.request(`/api/assignments/submission-file?${params({fileId:f.id, download:'1'})}`, {headers});
      if (!response.ok) throw new Error('Could not download attachment.');
      const blob = await response.blob(); if (!valid()) return;
      const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = f.name;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    async function show(f, cursor = 0) {
      if (m.canPlay) disposeEditorDevelopment();
      const request = ++sequence;
      release(); preview.textContent = 'Loading file…';
      try {
        const result = await json(`/api/assignments/submission-file?${params({fileId:f.id, cursor:String(cursor)})}`, {headers});
        if (request !== sequence || !valid()) return;
        preview.innerHTML = `<div class="assignment-file-preview-header"><strong>${esc(f.name)}</strong><div class="assignment-preview-actions">${teacher && !m.canPlay && !a.gradingCompletedAt && !f.projectPath ? '<button type="button" class="btn secondary attachment-history">Edit history</button>' : ''}<button type="button" class="btn secondary attachment-download">Download</button></div></div>`;
        preview.classList.toggle('group-submission-preview', !!f.projectPath);
        preview.querySelector('.attachment-download').onclick = () => download(f).catch(error => alert(error.message));
        const historyButton = preview.querySelector('.attachment-history');
        if (historyButton) historyButton.onclick = () => openDevelopment(a, studentEmail, revision, f.id);
        const contributions = window.GroupProjectUI;
        if (result.kind === 'text') {
          let content = result.content || '';
          if (!result.pasteRanges?.length && !result.contribution?.spans?.length && f.name.toLowerCase().endsWith('.json')) {try {content = JSON.stringify(JSON.parse(content), null, 2);} catch {}}
          const pre = document.createElement('pre');
          pre.className = 'assignment-file-source';
          pre.innerHTML = highlightSource(content, teacher ? result.pasteRanges : []);
          contributions?.contributionControls(preview, result.contribution, enabled => {
            pre.innerHTML = contributions.highlight(content, enabled ? result.contribution : null, result.pasteRanges);
          }, teacher, f.contributors || []);
          preview.append(pre);
        } else if (result.kind === 'csv') {
          const wrap = document.createElement('div'); wrap.className = 'assignment-csv-preview';
          wrap.innerHTML = `<table><thead><tr>${result.header.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${result.rows.map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
          preview.append(wrap);
          const next = document.createElement('button'); next.type = 'button'; next.className = 'btn secondary'; next.textContent = 'Next rows'; next.disabled = result.nextCursor === null;
          next.onclick = () => show(f,result.nextCursor); preview.append(next);
          if (cursor) {const first = document.createElement('button'); first.type = 'button'; first.className = 'btn secondary'; first.textContent = 'First rows'; first.onclick = () => show(f,0); preview.append(first);}
        } else if (result.kind === 'image') {
          const response = await bridge.request(`/api/assignments/submission-file?${params({fileId:f.id, download:'1'})}`, {headers});
          if (!response.ok) throw new Error('Could not load image.');
          const blob = await response.blob(); if (request !== sequence || !valid()) return;
          objectUrl = URL.createObjectURL(blob); const img = document.createElement('img'); img.src = objectUrl; img.alt = f.name; preview.append(img);
        } else {const p = document.createElement('p'); p.textContent = result.message; preview.append(p);}
        if (result.kind !== 'text') contributions?.contributionControls(preview, null, null, teacher, f.contributors || []);
        if (teacher && f.projectPath) renderWorkTimeline(preview, result.workTimeline);
        m.root.querySelectorAll('[data-submitted-file]').forEach(button => button.classList.toggle('active',button.dataset.submittedFile === f.id));
        if (revision && m.canPlay?.() && !f.projectPath) {
          const clip = {revision, attachment:f.id, legacyFallback:!!a.fileControl};
          const source = document.createElement('pre');
          source.className = 'assignment-file-source assignment-history-frame';
          attachEditorDevelopment(a, studentEmail, {
            clip: () => clip,
            valid: file => request === sequence && valid() && m.canPlay(file),
            render(content, frame, follow) {
              source.innerHTML = highlightSource(content, frame.pasteRanges);
              if (!source.isConnected) preview.append(source);
              preview.classList.add('is-history');
              if (follow) followSource(source, content, frame.from + frame.insert.length);
            },
            restore() {
              source.remove();
              preview.classList.remove('is-history');
            },
          });
        }
      } catch (error) {if (request === sequence && valid()) preview.textContent = error.message;}
    }
    async function load(version = '') {
      revision = version; const request = ++sequence; preview.textContent = 'Loading submission…';
      try {
        const data = await json(`/api/assignments/submission-files?${params({})}`, {headers});
        if (!valid() || request !== sequence || version !== revision) return;
        revision = data.revisionId || '';
        const control = m.root.querySelector('.assignment-version-control');
        if (reviewRevision === null) {
          control.innerHTML = teacher ? `<label>Submission version<select aria-label="Submission version"><option value="${esc(data.latestRevisionId || '')}">Latest submission</option>${data.history.map((h,i) => `<option value="${esc(h.revisionId)}">Previous ${i+1} · ${esc(h.submittedAt || 'Unknown time')}</option>`).join('')}</select></label>` : `<p>Submitted ${esc(data.submittedAt || '—')} · Read-only copy</p>`;
        }
        const select = control.querySelector('select'); if (select) {select.value = revision; select.onchange = () => load(select.value);}
        control.querySelector('.group-submission-credit')?.remove();
        if (data.groupMode === 'group' && data.groupRecipients?.length) {
          const credit = document.createElement('p');
          credit.className = 'group-submission-credit';
          credit.textContent = `${groupSubmissionCredit(data.groupSubmittedByName, data.submittedAtIso || data.submittedAt)} · ${data.groupRecipients.join(', ')}`;
          control.append(credit);
        }
        const files = m.root.querySelector('.assignment-submission-files');
        files.innerHTML = data.files.map(f => `<button type="button" class="assignment-submitted-file" data-submitted-file="${esc(f.id)}"><span>${esc(f.projectPath || f.name)}</span><small>${size(f.size)}</small></button>`).join('');
        files.hidden = !data.files.length;
        files.querySelectorAll('button').forEach(button => button.onclick = () => show(data.files.find(f => f.id === button.dataset.submittedFile)));
        const answers = m.root.querySelector('.assignment-submitted-answers');
        answers.innerHTML = data.quizResponses.length ? `<h4>Submitted question answers</h4>${data.quizResponses.map(r => {const q=a.quiz?.questions?.find(q => q.id === r.questionId); const answer = q?.options && typeof r.answer === 'number' ? q.options[r.answer] : r.answer; return `<details><summary>${esc(q?.question || r.questionId)}</summary><pre>${esc(answer ?? '')}</pre></details>`;}).join('')}` : '';
        if (data.files.length) await show(data.files.find(f => f.id === fileId) || data.files[0]);
        else preview.textContent = data.quizResponses.length ? 'Question answers are shown below.' : 'No files or answers in this submission.';
      } catch (error) {if (valid() && request === sequence) preview.textContent = error.message;}
    }
    await load(reviewRevision || '');
  }

  async function gradeByQuestion(a) {
    if(a.examMode)return window.EagleFeatures.openExamDashboard(a);
    const lab = a.assignmentType === 'lab_report';
    const questions = (a.quiz?.questions || []).map((q, index) => ({...q, number:index+1}))
      .filter(q => ['written','written_code','diagram_response'].includes(q.type));
    if (!questions.length) return;
    const headers = JSON.stringify(bridge.managerHeaders());
    if (lab && !window.LabReportContent) {
      try { await window.EagleFeatures.load('eagleLab'); }
      catch { alert('Could not open lab report grading.'); return; }
      if (headers !== JSON.stringify(bridge.managerHeaders())) return;
    }
    const content = lab ? window.LabReportContent : null;
    const roster = [...bridge.roster(a.targetClassId)].sort((x,y) => String(x.last_name || '').localeCompare(String(y.last_name || '')) || String(x.first_name ?? x.name ?? '').localeCompare(String(y.first_name ?? y.name ?? '')));
    const m = modal(`${a.name} · ${lab ? 'Grade by question' : 'Written responses'}`, `
      <div class="question-grading-nav">
        <button type="button" class="btn secondary question-previous">← Previous</button>
        <label>${lab ? 'Report section' : 'Question'}<select class="question-select"></select></label>
        <button type="button" class="btn secondary question-next">Next →</button>
      </div>
      <div class="question-grading-prompt"></div>
      ${lab ? '<div class="question-grading-review"><p class="question-grading-progress" role="status"></p><label>Show<select class="question-grading-filter"><option value="all">Entire class</option><option value="ungraded">Needs grading</option><option value="graded">Graded</option><option value="missing">No response</option></select></label></div>' : ''}
      <div class="question-grading-responses"></div><p class="question-grading-empty" hidden></p>`, 'question-grading-dialog');
    const select = m.root.querySelector('.question-select'), filter = m.root.querySelector('.question-grading-filter');
    const next = m.root.querySelector('.question-next'), previous = m.root.querySelector('.question-previous');
    const host = m.root.querySelector('.question-grading-responses'), prompt = m.root.querySelector('.question-grading-prompt');
    const empty = m.root.querySelector('.question-grading-empty'), progress = m.root.querySelector('.question-grading-progress');
    select.innerHTML = questions.map((q,i) => `<option value="${i}">${lab ? 'Section '+q.number : 'Question '+(i+1)} · ${esc((lab ? window.LabReportEditor.summary(q.question) : q.question).slice(0,70))}</option>`).join('');
    if (content) m.cleanups.push(content.mount(prompt, {assignmentId:a.id, classId:a.targetClassId, livePreview:true}));
    const pending = new Set();
    const submissions = new Map((a.submissions || []).map(s => [s.email?.toLowerCase(),s]));
    let changed = false, selected = 0, selectedFilter = 'all';
    const dirty = () => !!host.querySelector('[data-score-dirty="true"]');
    m.beforeClose = () => !dirty() || confirm('Discard unsaved scores?');
    const closeOnAccountChange = () => {
      if (headers === JSON.stringify(bridge.managerHeaders())) return;
      m.beforeClose = null;
      m.close();
    };
    window.addEventListener('eagle-context-updated', closeOnAccountChange);
    m.cleanups.push(() => {
      window.removeEventListener('eagle-context-updated', closeOnAccountChange);
      Promise.allSettled([...pending]).then(() => {
        if (changed && headers === JSON.stringify(bridge.managerHeaders())) bridge.reloadAssignments([a.id]);
      });
    });
    function syncNav() {
      select.disabled = !!pending.size;
      previous.disabled = select.disabled || selected === 0;
      next.disabled = select.disabled || selected === questions.length - 1;
    }
    function updateProgress() {
      if (!lab) return;
      const rows = [...host.children];
      let graded = 0, answered = 0;
      for (const row of rows) {
        const status = row.dataset.gradeStatus;
        if (status !== 'missing') answered++;
        if (status === 'graded') graded++;
        row.hidden = selectedFilter !== 'all' && status !== selectedFilter && row.dataset.scoreDirty !== 'true';
      }
      progress.textContent = `${graded} of ${answered} responses graded · ${rows.length - answered} without a response`;
      empty.hidden = rows.some(row => !row.hidden);
      empty.textContent = rows.length ? 'No students match this filter.' : 'No students are enrolled in this class.';
    }
    const diagramCleanups=[];
    m.cleanups.push(()=>diagramCleanups.splice(0).forEach(fn=>fn()));
    const render = () => {
      diagramCleanups.splice(0).forEach(fn=>fn());
      const q = questions[selected];
      syncNav();
      prompt.innerHTML = content
        ? `<p class="meta">Section ${q.number} · ${q.points} points</p>${content.render(q.question)}`
        : `<h4>${esc(q.question)}</h4><span>${q.points} points · ${selected+1} of ${questions.length}</span>${q.codeSnippet ? `<pre>${esc(q.codeSnippet)}</pre>` : ''}`;
      host.textContent = '';
      for (const student of roster) {
        const candidate = submissions.get(student.email?.toLowerCase());
        const sub = candidate?.withdrawn ? null : candidate;
        const response = sub?.quizResponses?.find(r => r.questionId === q.id && (!lab || String(r.answer ?? '').trim()));
        const row = document.createElement('section'); row.className = 'question-grading-row';
        row.innerHTML = `<h5>${esc([student.first_name ?? student.name,student.last_name].filter(Boolean).join(' ') || student.email)}</h5><pre class="question-grading-answer">${esc(response ? response.answer ?? '' : lab ? 'No response' : 'Not submitted')}</pre>${response ? `<div class="question-score-options"><button type="button" class="btn secondary" data-score="0">0</button><button type="button" class="btn secondary" data-score="${q.points/2}">Half · ${q.points/2}</button><button type="button" class="btn secondary" data-score="${q.points}">Full · ${q.points}</button><label>Score<input type="number" min="0" max="${q.points}" step="any" value="${response.manualScore ?? response.pointsEarned ?? ''}" aria-label="Score for ${esc(student.name || student.email)}"></label><button type="button" class="btn secondary question-score-save">Save</button><span role="status"></span></div>` : ''}`;
        row.dataset.gradeStatus = !response ? 'missing' : response.manualScore != null || response.aiScore != null ? 'graded' : 'ungraded';
        host.append(row);
        if(content&&q.type==='diagram_response'&&response){row.querySelector('.question-grading-answer').outerHTML=content.diagramMarkup(response.answer);diagramCleanups.push(content.mount(row));}
        if (!response) continue;
        const input = row.querySelector('input'), status = row.querySelector('[role="status"]');
        const graded = () => response.manualScore != null || response.aiScore != null;
        const selection = () => row.querySelectorAll('[data-score]').forEach(button => button.setAttribute('aria-pressed', String(graded() && input.value !== '' && Number(button.dataset.score) === Number(input.value))));
        status.textContent = graded() ? 'Saved' : 'Not graded';
        selection();
        const save = async score => {
          if (headers !== JSON.stringify(bridge.managerHeaders())) {status.textContent='Account changed. Reopen grading.'; return;}
          if (score === null || !Number.isFinite(score) || score < 0 || score > q.points) {status.textContent=`Enter 0 to ${q.points}.`; return;}
          const controls = row.querySelectorAll('button,input'); controls.forEach(el => el.disabled=true); status.textContent='Saving…';
          const job = mutate('/api/quiz/score-question',{assignmentId:a.id,studentEmail:student.email,questionId:q.id,manualScore:score,revisionId:sub.revisionId ?? null});
          pending.add(job);
          syncNav();
          try {
            const result = await job; changed=true;
            response.manualScore=score; response.pointsEarned=result.pointsEarned; sub.quizScore=result.quizScore; sub.totalScore=result.totalScore;
            input.value=String(score); row.dataset.scoreDirty='false'; row.dataset.gradeStatus='graded';
            selection(); status.textContent='Saved'; updateProgress();
            if (row.hidden) filter?.focus();
          } catch(error) {status.textContent=error.message;}
          finally {
            pending.delete(job); controls.forEach(el => el.disabled=false);
            syncNav();
          }
        };
        row.querySelectorAll('[data-score]').forEach(button => button.onclick = () => save(Number(button.dataset.score)));
        row.querySelector('.question-score-save').onclick = () => {if(input.reportValidity()) save(input.value === '' ? null : Number(input.value));};
        input.onkeydown = event => {if(event.key === 'Enter') {event.preventDefault(); row.querySelector('.question-score-save').click();}};
        input.oninput = () => {row.dataset.scoreDirty='true'; status.textContent='Unsaved score — choose Save';};
      }
      updateProgress();
    };
    const confirmDrafts = () => !dirty() || confirm('Discard unsaved scores for this question?');
    const navigate = index => {
      if (!confirmDrafts()) { select.value = String(selected); return; }
      selected = index;
      select.value = String(index);
      render();
    };
    select.onchange = () => navigate(Number(select.value));
    previous.onclick = () => navigate(selected - 1);
    next.onclick = () => navigate(selected + 1);
    if (filter) filter.onchange = () => { selectedFilter = filter.value; updateProgress(); };
    render();
  }

  function teacherFiles(a, sub) {
    const files = sub.files || (sub.submissionPath ? [{id:'legacy', name:sub.submittedFileName}] : []);
    return `<div class="assignment-teacher-file-list">${files.map(f => `<button type="button" class="btn secondary assignment-view-file" data-email="${esc(sub.email)}" data-file="${esc(f.id)}">${esc(f.name)}</button>`).join('') || '—'}</div>${sub.history?.length ? `<button type="button" class="btn secondary assignment-view-history" data-email="${esc(sub.email)}">History (${sub.history.length} previous)</button>` : ''}`;
  }
  function bindTeacher(root, a, owner) {
    root.querySelectorAll('.assignment-development-open').forEach(button => button.onclick = () => openDevelopment(a, button.dataset.email || ''));
    root.querySelector('.assignment-grading-complete')?.addEventListener('click', async event => {
      if (!owner || !confirm('Finalize grading? Submissions close now and edit history is scheduled for deletion within three days. Submitted work, grades and feedback stay available.')) return;
      event.target.disabled = true;
      try {await mutate('/api/assignments/grading-complete', {assignmentId:a.id}); root.dataset.forceRefresh='true'; await bridge.reloadAssignments();}
      catch(error) {alert(error.message); event.target.disabled=false;}
    });
    root.querySelector('.assignment-extend')?.addEventListener('click', () => extendStudent(a));
    root.querySelector('.assignment-extension-requests')?.addEventListener('click', () => reviewExtensions(a));
    root.querySelectorAll('.assignment-extend-student').forEach(button => button.onclick = () => extendStudent(a,button.dataset.email));
    root.querySelector('.assignment-grade-question')?.addEventListener('click', () => gradeByQuestion(a));
    root.querySelector('.assignment-paste-toggle')?.addEventListener('change', event => setHighlights(event.target.checked));
    root.querySelectorAll('.assignment-view-file').forEach(button => button.onclick = () => bridge.reviewSubmission(a.id || a.name, button.dataset.email, button.dataset.file));
    root.querySelectorAll('.assignment-view-history').forEach(button => button.onclick = () => openFiles(a.id,button.dataset.email));
    root.querySelectorAll('.assignment-edit-feedback').forEach(button => button.onclick = () => editFeedback(a,button.dataset.email));
    root.querySelectorAll('.assignment-unsubmit').forEach(button => button.onclick = async () => {
      if (!owner) return;
      button.disabled = true;
      const sub = a.submissions.find(s => s.email === button.dataset.email);
      try {await mutate('/api/assignments/unsubmit',{assignmentId:a.id,studentEmail:button.dataset.email,revisionId:sub?.revisionId}); await bridge.reloadAssignments();}
      catch(error) {alert(error.message); button.disabled = false;}
    });
  }
  function developmentControls(compact = false) {
    const summary = '<p class="development-summary" role="status">Loading history…</p>';
    const options = '<label>Speed<select class="development-speed"><option value="1">1×</option><option value="5">5×</option><option value="20">20×</option></select></label><label><input type="checkbox" class="development-skip" checked> Skip idle gaps over 5 seconds</label><label><input type="checkbox" class="development-follow" checked> Follow edits</label>';
    const note = '<small class="development-note">Playback shows sampled edits and saved checkpoints. Highlighted text was pasted in the editor. The timeline can include gaps.</small>';
    return `${compact ? '' : summary}
      <div class="development-controls"><button type="button" class="btn run development-play" disabled>Play</button><button type="button" class="btn secondary development-previous" aria-label="Previous change" disabled>←</button><button type="button" class="btn secondary development-next" aria-label="Next change" disabled>→</button>${compact ? '' : options}</div>
      <label class="development-seek-label"><span class="${compact ? 'sr-only' : ''}">Edit timeline</span><input type="range" class="development-seek" min="1" max="1" value="1" step="1" disabled></label>
      ${compact ? `<button type="button" class="btn secondary development-submitted">Show submitted</button><details class="development-options"><summary>Playback options</summary><div>${options}<button type="button" class="btn secondary development-refresh">Refresh history</button>${summary}${note}</div></details>` : ''}
      <div class="development-caption">
        <div class="development-time-legend" aria-label="Timeline colors"><span class="development-in-class">In class</span><span class="development-outside-class">Outside class</span><span>Schedule unavailable</span></div>
        <div class="development-position" aria-live="polite"></div>
      </div>
      ${compact ? '' : note}`;
  }
  function completionHint(first, last) {
    const minutes = Math.max(0, (Date.parse(last) - Date.parse(first)) / 60000);
    return Number.isFinite(minutes) ? `Completion time hint: ${minutes.toFixed(minutes < 1 ? 2 : 1)} min` : 'Completion time unavailable';
  }
  // Scroll only when the changed position leaves the visible source area. Used by
  // the modal and textarea fallback; CodeMirror handles its own rendered metrics.
  function followSource(source, content, offset) {
    const style = getComputedStyle(source), before = content.slice(0, offset).split('\n');
    const lineHeight = parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 14) * 1.4;
    const padding = parseFloat(style.paddingTop) || 0;
    const top = padding + (before.length - 1) * lineHeight;
    if (top < source.scrollTop + lineHeight) source.scrollTop = Math.max(0, top - lineHeight);
    else if (top + lineHeight > source.scrollTop + source.clientHeight - lineHeight) source.scrollTop = Math.max(0, top + 2 * lineHeight - source.clientHeight);
    // A canvas gives the monospace editor's real glyph width, including tabs.
    const line = before[before.length - 1].replace(/\t/g, ' '.repeat(parseInt(style.tabSize, 10) || 4));
    const context = document.createElement('canvas').getContext('2d');
    if (context) {
      context.font = style.font;
      const left = (parseFloat(style.paddingLeft) || 0) + context.measureText(line).width;
      if (left < source.scrollLeft + 16) source.scrollLeft = Math.max(0, left - 16);
      else if (left > source.scrollLeft + source.clientWidth - 32) source.scrollLeft = Math.max(0, left + 32 - source.clientWidth);
    }
  }
  function renderEditorFrame(content, frame, follow) {
    clearEditorHighlights();
    const offset = Math.min(content.length, frame.from + frame.insert.length), cm = window.eagleEditor;
    if (cm) {
      const scroll = cm.getScrollInfo();
      const patch = window.AssignmentDevelopment.splice(cm.getValue(), content);
      cm.operation(() => {
        if (patch.delete || patch.insert) cm.replaceRange(patch.insert, cm.posFromIndex(patch.from), cm.posFromIndex(patch.from + patch.delete), 'developmentPlayback');
        cm.clearHistory();
      });
      cm.scrollTo(scroll.left, scroll.top);
      if (follow) cm.scrollIntoView(cm.posFromIndex(offset), 24);
    } else {
      const source = document.getElementById('editor'), top = source.scrollTop, left = source.scrollLeft;
      source.value = content; source.scrollTop = top; source.scrollLeft = left;
      if (follow) followSource(source, content, offset);
    }
    if (frame.pasteRanges?.length) highlightEditor(frame.pasteRanges);
  }

  const timeLabel = frame => frame.classTime === 'inside' ? 'In class' : frame.classTime === 'outside' ? 'Outside class' : 'Schedule unavailable';
  function colorTimeline(seek, marks, total) {
    if (!seek.style) return;
    const colors = {inside:'var(--history-in-class)', outside:'var(--history-outside-class)', unknown:'var(--history-unknown)'};
    const bands = (marks || []).map((mark, index) => {
      const start = 100 * (mark.seq - 1) / total;
      const end = 100 * ((marks[index + 1]?.seq || total + 1) - 1) / total;
      return `${colors[mark.classTime] || colors.unknown} ${start}% ${end}%`;
    });
    if (bands.length) seek.style.setProperty('--history-bands', `linear-gradient(to right,${bands.join(',')})`);
    else seek.style.removeProperty('--history-bands');
  }
  function mountDevelopmentPlayer(root, a, options) {
    const select=root.querySelector('.development-student'), seek=root.querySelector('.development-seek'), play=root.querySelector('.development-play');
    const summary=root.querySelector('.development-summary'), position=root.querySelector('.development-position');
    const previous=root.querySelector('.development-previous'), nextButton=root.querySelector('.development-next');
    const headers=bridge.managerHeaders(), auth=JSON.stringify(headers), cache=new Map(), abort=new AbortController();
    let total=0, current=1, sequence=0, playing=false, timeout=null, selected='', disposed=false, seekTimer, clip;
    const valid=()=>!disposed && root.isConnected && auth===JSON.stringify(bridge.managerHeaders()) && (!options.valid || options.valid());
    const params=extra=>new URLSearchParams({assignmentId:a.id,studentEmail:selected,...extra});
    function requestPage(extra) {
      const endpoint = clip && !clip.legacy ? 'workspace-history' : 'development';
      const attachment = clip ? {revisionId:clip.revision, fileId:clip.attachment} : {};
      return json(`/api/assignments/${endpoint}?${params({...attachment,...extra})}`, {headers,signal:abort.signal});
    }
    const stop=()=>{playing=false; clearTimeout(timeout); play.textContent='Play';};
    const pause=()=>{stop(); sequence++; clearTimeout(seekTimer);};
    async function page(seq) {
      if(!valid()) throw new Error('Review context changed');
      const pageStudent=selected, pageClip=clip;
      for(const entry of cache.values()) if(entry.frames.some(f=>f.seq===seq)) return entry;
      const start=Math.floor((seq-1)/120)*120+1;
      let data=await requestPage({cursor:String(start)});
      if(!valid() || pageStudent!==selected || pageClip!==clip) throw new Error('Review file changed');
      // Large replacements can shorten a page; fetch the requested position directly.
      if(!data.frames.some(f=>f.seq===seq)) data=await requestPage({cursor:String(seq)});
      if(!valid() || pageStudent!==selected || pageClip!==clip) throw new Error('Review file changed');
      cache.set(data.frames[0]?.seq || seq,data);
      while(cache.size>3) cache.delete(cache.keys().next().value);
      return data;
    }
    async function show(seq, schedule=false) {
      if(!valid()) return stop();
      const request=++sequence;
      try {
        const data=await page(seq);
        if(!valid() || request!==sequence) return;
        let content=data.base, frame;
        for(const f of data.frames) {content=window.AssignmentDevelopment.apply(content,f); if(f.seq===seq) {frame=f;break;}}
        if(!frame) return stop();
        if(options.prepare) await options.prepare();
        if(!valid() || request!==sequence) return;
        options.render(content,frame,root.querySelector('.development-follow').checked);
        current=seq; seek.value=String(seq);
        const stamp = classDate(frame.at, frame.timeZone);
        seek.setAttribute('aria-valuetext',`Change ${seq} of ${total}, ${stamp}, ${timeLabel(frame)}`);
        position.textContent=`Change ${seq} / ${total} · ${stamp}${frame.timeZone ? ` (${frame.timeZone})` : ''} · ${timeLabel(frame)} · ${frame.kind==='offline' ? 'Offline edit · device time' : frame.kind==='editor' ? 'Editor sample' : frame.kind==='resync' ? 'Checkpoint after a gap' : 'File checkpoint'} · Received ${classDate(frame.receivedAt, frame.timeZone)}${options.restore ? ' · Read-only history' : ''}`;
        if(schedule && playing) {
          if(seq>=total) return stop();
          const nextData=await page(seq+1);
          if(!valid() || request!==sequence || !playing) return;
          const next=nextData.frames.find(f=>f.seq===seq+1);
          let gap=Math.max(0,Date.parse(next.at)-Date.parse(frame.at));
          if(root.querySelector('.development-skip').checked && gap>5000) gap=1000;
          const speed=Number(root.querySelector('.development-speed').value);
          timeout=setTimeout(()=>show(seq+1,true),Math.max(50,gap/speed));
        }
      } catch(error) {if(valid() && request===sequence) {stop(); position.textContent=error.message;}}
    }
    function restore() {
      pause();
      if(valid()) options.restore?.();
      current=total || 1; seek.value=String(current);
      seek.setAttribute('aria-valuetext','Showing submitted file');
      position.textContent='Showing submitted code. Play or seek to inspect read-only history.';
    }
    async function load() {
      if(!valid()) return;
      pause(); if(valid()) options.restore?.();
      const request=++sequence; selected=select ? select.value : options.email; cache.clear(); position.textContent='';
      clip=options.clip?.();
      options.onAvailability?.(false);
      options.onStatus?.('loading');
      colorTimeline(seek, [], 1);
      seek.disabled=true; play.disabled=true; previous.disabled=true; nextButton.disabled=true; total=0;
      if(!selected || (options.clip && !clip)) {summary.textContent='Choose a submitted file to view its history.'; return;}
      summary.textContent='Loading history…'; options.clear?.();
      try {
        let result=await requestPage({index:'1'});
        if(!result.total && !result.historyPending && clip?.legacyFallback && valid() && request===sequence) {
          clip={...clip,legacy:true};
          result=await requestPage({index:'1'});
        }
        if(!valid() || request!==sequence) return;
        total=result.total;
        if(!total) {
          options.onStatus?.(result.historyPending ? 'pending' : 'unavailable');
          summary.textContent=result.gradingCompletedAt ? 'Grading finalized. Edit history is closed.' : 'No edit history is available for this submitted version.';
          return;
        }
        summary.textContent=`${result.path} · ${total.toLocaleString()} changes · ${completionHint(result.firstAt,result.lastAt)} · First edit ${classDate(result.firstAt, result.marks?.[0]?.timeZone)} · Last edit ${classDate(result.lastAt, result.marks?.at(-1)?.timeZone)}${result.partial ? ' · Partial history. See the submitted file for the final version.' : ''}`;
        colorTimeline(seek, result.marks, total);
        if (result.marks?.length < total) summary.textContent += ' · Timeline colors are sampled.';
        seek.max=String(total); seek.disabled=false; play.disabled=false; previous.disabled=false; nextButton.disabled=false;
        options.onAvailability?.(true);
        options.onStatus?.(result.partial ? 'partial' : 'ready');
        if(options.restore) restore(); else await show(1);
      } catch(error) {
        if(valid() && request===sequence) {
          summary.textContent=error.message;
          options.onStatus?.('error');
        }
      }
    }
    if(select) select.onchange=load;
    root.querySelector('.development-refresh').onclick=load;
    play.onclick=()=>{if(playing) pause(); else if(total) {playing=true; play.textContent='Pause'; show(current>=total?1:current,true);}};
    seek.oninput=()=>{pause(); seekTimer=setTimeout(()=>show(Number(seek.value)),70);};
    previous.onclick=()=>{pause(); if(total) return show(Math.max(1,current-1));};
    nextButton.onclick=()=>{pause(); if(total) return show(Math.min(total,current+1));};
    root.querySelector('.development-speed').onchange=()=>{if(playing) {clearTimeout(timeout); show(current,true);}};
    root.querySelector('.development-submitted')?.addEventListener('click',restore);
    return {ready:load(), reload:load, pause, dispose(){pause(); disposed=true; cache.clear(); abort.abort();}};
  }
  let editorPlayer=null;
  function disposeEditorDevelopment() {
    if(!editorPlayer) return;
    if(editorPlayer.valid()) editorPlayer.restore();
    clearTimeout(editorPlayer.retryTimer);
    editorPlayer.player.dispose(); editorPlayer=null;
    const root=document.getElementById('submissionDevelopmentPanel'); root.hidden=true; root.replaceChildren();
    const status=document.getElementById('submissionHistoryStatus');
    if (status) status.hidden=true;
  }
  function syncEditorDevelopment(file) {
    if(editorPlayer && !editorPlayer.valid(file)) disposeEditorDevelopment();
  }
  function pauseEditorDevelopment() {editorPlayer?.player.pause();}
  function attachEditorDevelopment(a, email, adapter) {
    disposeEditorDevelopment();
    if(!a.fileControl && !adapter.clip?.()) return;
    const root=document.getElementById('submissionDevelopmentPanel');
    root.innerHTML=developmentControls(true);
    const status=document.getElementById('submissionHistoryStatus');
    const retry = status?.querySelector('button');
    const label = status?.querySelector('[role="status"]');
    const review = {valid:adapter.valid,restore:adapter.restore,retries:0};
    const messages = {
      loading:'Checking for recorded edits…', pending:'Edit history is still processing.',
      unavailable:'No recorded edits for this file.', error:'Could not load edit history.',
      partial:'Partial edit history. Show submitted opens the final file.',
    };
    review.player=mountDevelopmentPlayer(root,a,{...adapter,email,
      onAvailability(available) {
        root.hidden = !available;
        window.eagleEditor?.refresh();
      },
      onStatus(state) {
        if (!status) return;
        clearTimeout(review.retryTimer);
        status.hidden = state === 'ready';
        label.textContent = messages[state] || '';
        retry.hidden = state !== 'error' && state !== 'pending';
        if (state === 'pending' && review.retries++ < 3) review.retryTimer = setTimeout(() => review.player.reload(), 4000);
      },
    });
    if (retry) retry.onclick = () => {review.retries=0; review.player.reload();};
    editorPlayer=review;
    return review.player.ready;
  }
  async function openDevelopment(a, email = '', revisionId = '', fileId = '') {
    const roster = [...bridge.roster(a.targetClassId)];
    for (const s of a.submissions || []) if (!roster.some(r => r.email === s.email)) roster.push(s);
    roster.sort((x,y) => String(x.last_name || '').localeCompare(String(y.last_name || '')) || String(x.first_name || x.name || x.email).localeCompare(String(y.first_name || y.name || y.email)));
    const m = modal(`${a.name} · Edit history`, `<div class="development-toolbar"><label>Student<select class="development-student">${roster.map(s => `<option value="${esc(s.email)}">${esc(s.name || s.email)}</option>`).join('')}</select></label><label>Submitted file<select class="development-file"></select></label><button type="button" class="btn secondary development-more" hidden>Older timelines</button><button type="button" class="btn secondary development-refresh">Refresh history</button></div>
      ${developmentControls()}<pre class="assignment-file-source development-source" tabindex="0" aria-label="Recorded code"></pre>`, 'development-dialog');
    const select=m.root.querySelector('.development-student'), fileSelect=m.root.querySelector('.development-file');
    const source=m.root.querySelector('.development-source'), more=m.root.querySelector('.development-more');
    if(email) select.value=email;
    let clips=[], request=0, nextOffset=0;
    const headers=bridge.managerHeaders(), auth=JSON.stringify(headers), abort=new AbortController();
    const valid=()=>m.root.isConnected && auth===JSON.stringify(bridge.managerHeaders());
    const player=mountDevelopmentPlayer(m.root,a,{valid,clip:()=>clips[Number(fileSelect.value)],clear(){source.textContent='';},render(content,frame,follow){
      const top=source.scrollTop, left=source.scrollLeft;
      source.innerHTML=highlightSource(content,frame.pasteRanges); source.scrollTop=top; source.scrollLeft=left;
      if(follow) followSource(source,content,Math.min(content.length,frame.from+frame.insert.length));
    }});
    async function load(offset=0) {
      const ticket=++request, student=select.value;
      if (!offset) {
        const sub=(a.submissions || []).find(row => row.email === student);
        clips=[sub,...(sub?.history || [])].filter(Boolean).flatMap(row => (row.files || []).map(f => ({
          revision:row.revisionId, attachment:f.id, name:f.name, submitted:row.submittedAt,
          legacyFallback:!!a.fileControl,
        })));
        if (revisionId && fileId && !clips.some(row => row.revision === revisionId && row.attachment === fileId)) {
          clips.unshift({revision:revisionId, attachment:fileId, name:'Selected submitted file', legacyFallback:!!a.fileControl});
        }
      }
      const params=new URLSearchParams({assignmentId:a.id, studentEmail:student, offset});
      try {
        const result=await json(`/api/assignments/workspace-history?${params}`,{headers,signal:abort.signal});
        if (!valid() || ticket!==request) return;
        for (const row of result.clips || []) {
          if (!clips.some(existing => existing.revision===row.revision && existing.attachment===row.attachment)) {
            clips.push({...row, submitted:row.submitted*1000});
          }
        }
        nextOffset=result.nextOffset;
        more.hidden=nextOffset==null;
        const previous=offset ? fileSelect.value : '';
        fileSelect.innerHTML=clips.map((row,index)=>`<option value="${index}">${esc(row.name)}${row.submitted ? ` · ${esc(date(row.submitted))}` : ''}</option>`).join('');
        if (previous) fileSelect.value=previous;
        else {
          const target=clips.findIndex(row=>row.revision===revisionId && (!fileId || row.attachment===fileId));
          if (target>=0) fileSelect.value=String(target);
        }
        await player.reload();
      } catch(error) {
        if (valid() && ticket===request) m.root.querySelector('.development-summary').textContent=error.message;
      }
    }
    select.onchange=()=>{ revisionId=fileId=''; player.pause(); load(); };
    fileSelect.onchange=player.reload;
    more.onclick=()=>load(nextOffset);
    m.root.querySelector('.development-refresh').onclick=()=>load();
    m.cleanups.push(player.dispose,()=>abort.abort());
    await load();
  }
  function editFeedback(a, email, sub = a.submissions.find(s => s.email === email)) {
    if (!sub) return;
    const headers = bridge.managerHeaders();
    const authorized = () => JSON.stringify(headers) === JSON.stringify(bridge.managerHeaders());
    const value = (sub.teacherFeedbackEdited ? sub.teacherFeedback : sub.shareableAiFeedback ?? sub.aiFeedback) || '';
    const m = modal(`Feedback · ${sub.name || email}`, `<p class="assignment-feedback-sharing">${a.shareAiFeedback ? 'Students can see saved feedback for this assignment.' : 'Feedback is private until sharing is enabled.'}</p>
      <div class="assignment-feedback-workspace${sub.aiFeedback ? ' has-original' : ''}">
        <label>Feedback<textarea class="assignment-feedback-editor" maxlength="12000" placeholder="Write feedback for this submission">${esc(value)}</textarea></label>
        ${sub.aiFeedback ? `<details class="assignment-feedback-details"${window.matchMedia?.('(min-width: 850px)').matches ? ' open' : ''}><summary>Original grading feedback</summary>${bridge.feedback(sub.aiFeedback)}</details>` : ''}
      </div>
      <footer class="assignment-feedback-footer"><p role="status"></p><div class="modal-actions"><button class="btn secondary assignment-select-feedback" type="button" hidden>Select draft text</button><button class="btn secondary assignment-cancel-feedback" type="button">Cancel</button><button class="btn run assignment-save-feedback" type="button">Save feedback</button></div></footer>`, 'assignment-feedback-dialog');
    const input = m.root.querySelector('textarea');
    let saving = false;
    m.beforeClose = () => !saving && (!authorized() || input.value === value || confirm('Discard unsaved feedback?'));
    m.root.querySelector('.assignment-cancel-feedback').onclick = m.close;
    const selectDraft = m.root.querySelector('.assignment-select-feedback');
    selectDraft.onclick = () => {input.focus(); input.select();};
    input.focus();
    m.root.querySelector('.assignment-save-feedback').onclick = async event => {
      if (!authorized()) return m.close();
      saving = input.disabled = event.target.disabled = true;
      try {
        await json('/api/assignments/feedback', {
          method:'POST', headers:{'Content-Type':'application/json', ...headers},
          body:JSON.stringify({assignmentId:a.id, studentEmail:email, revisionId:sub.revisionId ?? null, feedback:input.value}),
        });
        m.beforeClose = null;
        m.close();
        if (authorized()) await bridge.reloadAssignments([a.id]);
      } catch(error) {
        m.root.querySelector('[role="status"]').textContent = error.message;
        saving = input.disabled = event.target.disabled = false;
        if (error.status === 409) selectDraft.hidden = false;
      }
    };
  }
  function present(reference) {
    const a = bridge.assignment(reference); if (!a) return;
    const m = modal(a.name, `<p class="assignment-presentation-due">${a.dueAt ? `Due ${esc(date(a.dueAt))}` : 'No due date'}</p><div class="assignment-presentation-description"></div>`, 'assignment-presentation');
    bridge.markdown(m.root.querySelector('.assignment-presentation-description'),a.task || '(No task description)');
  }
  function windowForm(cls) {
    const value = cls.settings?.assignment_submission_window || {start:'08:00',end:'15:00',timeZone:localZone()};
    const weekdays = [0,1,2,3,4];
    const days = (name, selected) => ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map((day,i) => `<label><input type="checkbox" name="${name}" value="${i}" ${selected.includes(i) ? 'checked' : ''}>${day}</label>`).join('');
    return `<section class="assignment-window-settings"><h4>Class schedule</h4><p>Meeting hours control in-class submissions and color the edit timeline. School dismissal determines extension deadlines.</p>
      <div class="assignment-window-fields"><label>Class starts<input type="time" class="assignment-window-start" value="${esc(value.start)}"></label><label>Class ends<input type="time" class="assignment-window-end" value="${esc(value.end)}"></label><label>School dismissal<input type="time" class="assignment-window-dismissal" value="${esc(value.dismissal || value.end)}"></label><label>Class time zone<input type="text" class="assignment-window-zone" value="${esc(value.timeZone)}" placeholder="America/Chicago"></label></div>
      <fieldset class="assignment-schedule-days"><legend>Class meets</legend>${days('meetingDays', value.meetingDays || weekdays)}</fieldset><fieldset class="assignment-schedule-days"><legend>School days</legend>${days('schoolDays', value.schoolDays || weekdays)}</fieldset>
      <label><input type="checkbox" class="assignment-window-enabled" ${value.enabled ? 'checked' : ''}> Apply class hours to older assignments that inherit the class setting</label><button type="button" class="btn secondary assignment-save-window">Save schedule</button><span class="assignment-window-status" role="status"></span></section>`;
  }
  function accommodationLabel(student) {
    const a = student.accommodations || {};
    return [a.noDueDate ? 'No due date' : a.extendedWeekdays ? `+${a.extendedWeekdays} weekdays` : '',a.examTimeMultiplier>1?`Exam time ×${a.examTimeMultiplier}`:'',a.examReadAloud?'Exam read aloud':''].filter(Boolean).join(' · ') || 'None';
  }
  function bindClass(root, cls) {
    root.querySelector('.assignment-save-window')?.addEventListener('click', async event => {
      const status = root.querySelector('.assignment-window-status'); event.target.disabled = true;
      const selected = name => [...root.querySelectorAll(`[name="${name}"]:checked`)].map(input => Number(input.value));
      try {await mutate(`/api/teacher/classes/${encodeURIComponent(cls.id)}/submission-window`,{window:{enabled:root.querySelector('.assignment-window-enabled').checked,start:root.querySelector('.assignment-window-start').value,end:root.querySelector('.assignment-window-end').value,dismissal:root.querySelector('.assignment-window-dismissal').value,timeZone:root.querySelector('.assignment-window-zone').value,meetingDays:selected('meetingDays'),schoolDays:selected('schoolDays')}}); await bridge.reloadClasses();}
      catch(error) {status.textContent = error.message; event.target.disabled = false;}
    });
    root.querySelectorAll('.assignment-accommodation-edit').forEach(button => button.onclick = () => {
      const student = cls.students.find(s => s.email === button.dataset.email), value = student.accommodations || {};
      const m = modal(`Accommodations · ${student.name || student.email}`, `<label>Additional weekdays<input type="number" class="accommodation-days" min="0" max="365" step="1" value="${value.extendedWeekdays || 0}"></label><p>Weekends are skipped: Friday plus two weekdays is Tuesday.</p><label><input type="checkbox" class="accommodation-no-due" ${value.noDueDate ? 'checked' : ''}> No due date — accept late submissions</label><p>This student sees their own adjusted deadline. A teacher's manual lock still applies.</p><label>Timed exam multiplier<input type="number" class="accommodation-exam-time" min="1" max="5" step="0.25" value="${value.examTimeMultiplier || 1}"></label><p>1 = standard time, 1.5 = 50% extra time, 2 = double time. Applies when a new attempt starts.</p><label><input type="checkbox" class="accommodation-read-aloud" ${value.examReadAloud ? 'checked' : ''}> Read exam questions and answer options aloud</label><p role="status"></p><div class="modal-actions"><button type="button" class="btn run accommodation-save">Save accommodations</button></div>`);
      m.root.querySelector('.accommodation-save').onclick = async event => {
        event.target.disabled = true;
        try {await mutate(`/api/teacher/classes/${encodeURIComponent(cls.id)}/accommodations`,{studentEmail:student.email,timeZone:cls.settings?.assignment_submission_window?.timeZone || localZone(),accommodations:{extendedWeekdays:Number(m.root.querySelector('.accommodation-days').value),noDueDate:m.root.querySelector('.accommodation-no-due').checked,examTimeMultiplier:Number(m.root.querySelector('.accommodation-exam-time').value),examReadAloud:m.root.querySelector('.accommodation-read-aloud').checked}}); m.close(); await bridge.reloadClasses(); await bridge.reloadAssignments();}
        catch(error) {m.root.querySelector('[role="status"]').textContent = error.message; event.target.disabled = false;}
      };
    });
  }
  window.AssignmentWorkflow = {modal, configure(value) {bridge = value; try {highlights=localStorage.getItem('eagleide-paste-highlights') !== '0';} catch {} if(document.body) setHighlights(highlights); window.eagleEditor?.on?.('beforeChange', (_cm,change) => {if(change.origin === 'setValue') clearEditorHighlights();});}, teacherToolbar, setNotificationAccess, refreshNotifications, groupSubmissionCredit, highlightSource, highlightEditor, card, bindStudent, submitDialog, openFiles, teacherFiles, bindTeacher, present, windowForm, bindClass, accommodationLabel,
    attachEditorDevelopment, syncEditorDevelopment, disposeEditorDevelopment, pauseEditorDevelopment, renderEditorFrame, mountReviewFiles, editFeedback, openDevelopment,
    focusStudentAssignment(assignment, email) {if(email!==account) {account=email;expanded.clear();} tab=assignment.examMode?'exams':(assignment.isPast ?? !assignment.active) ? 'past' : 'current'; expanded.add(assignment.id);},
    studentTab(email) {if (email !== account) {account=email; tab='current'; expanded.clear();} return tab;}};
})();
