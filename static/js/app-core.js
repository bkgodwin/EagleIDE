const INPUT_TOKEN = "[[_IDE_INPUT_]]";
    var editor = window.eagleEditorApi || null;

    function setMainEditorReadOnly(readOnly) {
      window.EagleEditorEditMenu?.reset?.();
      try { window.eagleEditor?.setOption('readOnly', !!readOnly); } catch {}
      const textarea = document.getElementById('editor');
      if (textarea) textarea.readOnly = !!readOnly;
    }

    function getMainEditor() {
      if (window.eagleEditorApi) return window.eagleEditorApi;
      if (window.eagleEditor) {
        return {
          getValue: () => window.eagleEditor.getValue(),
          setValue: (v) => window.eagleEditor.setValue(v),
        };
      }
      const ta = document.getElementById('editor');
      return {
        getValue: () => ta?.value ?? '',
        setValue: (v) => { if (ta) ta.value = v; },
      };
    }

    function syncEditorBridge() {
      editor = getMainEditor();
    }
    syncEditorBridge();
    const AUTH_SESSION_KEY = 'eagle-auth-session-v1';
    let ADMIN_TOKEN = null;
    let TEACHER_TOKEN = null;
    let USER_TOKEN = null;
    let WIKI_MANAGER_TOKEN = null;
    const SHELL_DEBUG_STORAGE_KEY = 'eagleide-shell-debug-messages-v1';
    let currentUser = null;   // { email, name }
    let currentTeacher = null;
    let teacherClasses = [];
    let teacherSkills = [];
    const selectedTeacherSkillIds = new Set();
    let editingSkillId = null;
    let currentTeacherClassId = null;
    let activeAssignmentsClassId = null;
    let activeStudentsByClass = {};
    let inQuizStudentsByClass = {};
    let lastSignInByClass = {};
    let teacherDashboardRosterPoll = null;
    let studentClasses = [];
    let studentClassData = null;
    let currentStudentClassId = null;
    let teacherStreamLiveClasses = {};
    let currentOpenFile = null; // { path, name } of open file in sidebar
    let currentBufferDirty = false;
    let fileSavePromise = null;
    let fileOpenRequestId = 0;
    let auditPreviewActive = false;
    let auditPreviewMeta = null;
    let auditEditorBackup = null;
    let registerMode = false;
    let authSubmitPending = false;
    let authGeneration = 0;
    let sessionRestore = null;
    let bootSessionPending = true;
    let bootFilesPending = true;
    let sessionRecoveryPending = false;
    let socketClassRooms = new Set();
    let socketClassToken = '';
    let currentConfig = null;
    let pythonRuntimeAdminData = null;
    let mySid = null;
    let isProgramRunning = false;
    let activeRunSource = null;
    let executionQueueState = null;
    let adminExecutionPoll = null;
    let adminExecutionRequestPending = false;
    let inlineRunHandlers = null;
    let csvEditorActive = false;
    let csvAutosaveTimer = null;
    let fileArtifactPreviewActive = false;
    let fileArtifactObjectUrl = '';
    let fileArtifactPreviewRequestId = 0;
    let fileArtifactDatabaseItem = null;
    let fileArtifactDatabaseMetadata = {};
    let pendingTeacherSnapshot = null;
    let teacherStreamScope = '';
    let teacherCursorMarker = null;
    let _teacherCodeFlushRaf = null;
    let errorLineMarkers = []; // Track error line highlights
    let waitingForUserInput = false; // Track if we're waiting for user input
    let _inTraceback = false; // Track if we're currently inside a Python traceback block
    let htmlRuntimeWindow = null;
    let htmlRuntimeId = '';
    let htmlRuntimeCloseMonitor = null;
    const WORKSPACE_TAB_EDITOR = 'editor';
    const WORKSPACE_TAB_FILES = 'files';
    let _workspaceTab = WORKSPACE_TAB_EDITOR;
    let teacherBroadcastActive = false;
    let teacherBroadcastFlushTimer = null;
    let lastTeacherBroadcast = null;
    let teacherBroadcastSnapshotId = 0;
    const LANGUAGE_INFO = {
      python: { mode: 'python', label: 'Python', highlight: 'python' },
      javascript: { mode: 'javascript', label: 'JavaScript', highlight: 'javascript' },
      html: { mode: 'htmlmixed', label: 'HTML', highlight: 'xml' },
      markdown: { mode: 'markdown', label: 'Markdown', highlight: 'markdown' },
      json: { mode: {name:'javascript', json:true}, label:'JSON', highlight:'json' },
      css: { mode: 'css', label: 'CSS', highlight: 'css' }
    };

    function getLanguageInfoForFileName(fileName) {
      const lower = String(fileName || '').trim().toLowerCase();
      if (lower.endsWith('.json')) return LANGUAGE_INFO.json;
      if (lower.endsWith('.md')) return LANGUAGE_INFO.markdown;
      if (lower.endsWith('.js')) return LANGUAGE_INFO.javascript;
      if (lower.endsWith('.html') || lower.endsWith('.htm')) return LANGUAGE_INFO.html;
      if (lower.endsWith('.css')) return LANGUAGE_INFO.css;
      return LANGUAGE_INFO.python;
    }

    function getLanguageInfoForKey(key) {
      const normalized = String(key || '').trim().toLowerCase();
      if (normalized === 'javascript' || normalized === 'js') return LANGUAGE_INFO.javascript;
      if (normalized === 'html' || normalized === 'htmlmixed' || normalized === 'xml') return LANGUAGE_INFO.html;
      if (normalized === 'css') return LANGUAGE_INFO.css;
      if (normalized === 'markdown' || normalized === 'md') return LANGUAGE_INFO.markdown;
      return LANGUAGE_INFO.python;
    }

    function getManualLanguageInfo() {
      const sel = document.getElementById('languageSelector');
      const isLoggedIn = isAuthenticated() && !guestWorkspace();
      if (isLoggedIn) return getLanguageInfoForFileName(currentOpenFile?.name || '');
      const val = String(sel?.value || 'auto').toLowerCase();
      if (val === 'python') return LANGUAGE_INFO.python;
      if (val === 'javascript') return LANGUAGE_INFO.javascript;
      if (val === 'html') return LANGUAGE_INFO.html;
      if (val === 'css') return LANGUAGE_INFO.css;
      return null;
    }

    function isAuthenticated() {
      return !!(USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN || currentUser || currentTeacher);
    }

    function canUseShellDebugMessages() {
      return !!(TEACHER_TOKEN || ADMIN_TOKEN);
    }

    function showSystemShellMessages() {
      if (!canUseShellDebugMessages()) return false;
      try { return localStorage.getItem(SHELL_DEBUG_STORAGE_KEY) === '1'; } catch { return false; }
    }

    function syncShellDebugSettings() {
      const enabled = showSystemShellMessages();
      const teacherToggle = document.getElementById('teacherShellDebugMessages');
      const adminToggle = document.getElementById('adminShellDebugMessages');
      if (teacherToggle) teacherToggle.checked = enabled;
      if (adminToggle) adminToggle.checked = enabled;
      refreshEagleIDEContext();
    }

    function setShellDebugMessages(enabled) {
      if (!canUseShellDebugMessages()) return;
      try { localStorage.setItem(SHELL_DEBUG_STORAGE_KEY, enabled ? '1' : '0'); } catch {}
      syncShellDebugSettings();
    }

    function clearAuthStateMemory() {
      ADMIN_TOKEN = null;
      TEACHER_TOKEN = null;
      USER_TOKEN = null;
      WIKI_MANAGER_TOKEN = null;
      currentUser = null;
      currentTeacher = null;
    }

    function normalizeExclusiveAuthRole() {
      if (WIKI_MANAGER_TOKEN) { USER_TOKEN = null; TEACHER_TOKEN = null; ADMIN_TOKEN = null; currentTeacher = null; return; }
      if (USER_TOKEN) { TEACHER_TOKEN = null; ADMIN_TOKEN = null; currentTeacher = null; return; }
      if (TEACHER_TOKEN) { USER_TOKEN = null; ADMIN_TOKEN = null; currentUser = null; return; }
      if (ADMIN_TOKEN) { USER_TOKEN = null; TEACHER_TOKEN = null; currentUser = null; currentTeacher = null; }
    }

    function saveAuthSession() {
      try {
        normalizeExclusiveAuthRole();
        const payload = {
          adminToken: ADMIN_TOKEN || null,
          teacherToken: TEACHER_TOKEN || null,
          userToken: USER_TOKEN || null,
          wikiManagerToken: WIKI_MANAGER_TOKEN || null,
          currentUser: currentUser || null,
          currentTeacher: currentTeacher || null,
        };
        if (!payload.adminToken && !payload.teacherToken && !payload.userToken && !payload.wikiManagerToken) {
          sessionStorage.removeItem(AUTH_SESSION_KEY);
          return;
        }
        sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(payload));
      } catch (err) {
        console.warn('Failed to persist auth session.', err);
      }
    }

    function restoreAuthSession() {
      try {
        const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
        if (!raw) return false;
        const payload = JSON.parse(raw);
        if (!payload || typeof payload !== 'object') return false;
        ADMIN_TOKEN = typeof payload.adminToken === 'string' ? payload.adminToken : null;
        TEACHER_TOKEN = typeof payload.teacherToken === 'string' ? payload.teacherToken : null;
        USER_TOKEN = typeof payload.userToken === 'string' ? payload.userToken : null;
        WIKI_MANAGER_TOKEN = typeof payload.wikiManagerToken === 'string' ? payload.wikiManagerToken : null;
        currentUser = payload.currentUser && typeof payload.currentUser === 'object' ? payload.currentUser : null;
        currentTeacher = payload.currentTeacher && typeof payload.currentTeacher === 'object' ? payload.currentTeacher : null;
        normalizeExclusiveAuthRole();
        return !!(ADMIN_TOKEN || TEACHER_TOKEN || USER_TOKEN || WIKI_MANAGER_TOKEN);
      } catch (err) {
        console.warn('Failed to restore auth session.', err);
        return false;
      }
    }

    async function validateRestoredAuthSession() {
      const role = WIKI_MANAGER_TOKEN ? 'wiki_manager' : USER_TOKEN ? 'student' : TEACHER_TOKEN ? 'teacher' : ADMIN_TOKEN ? 'admin' : null;
      const token = USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN;
      const isSameSession = () => token === (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN);
      if (!token) return false;
      try {
        const header = role === 'wiki_manager' ? 'X-Wiki-Manager-Token' : role === 'student' ? 'X-User-Token' : role === 'teacher' ? 'X-Teacher-Token' : 'X-Admin-Token';
        const res = await fetchAuthRequest('/api/auth/me', { headers: { [header]: token } }, 1);
        if (!isSameSession()) return isAuthenticated();
        if (res.status === 401 || res.status === 403) return false;
        if (!res.ok) return null;
        const j = await res.json();
        if (!isSameSession()) return isAuthenticated();
        // Invalid proxy responses and incomplete JSON are not proof of an
        // expired session. Only reject a server-confirmed authentication error.
        if (!j?.ok || (role !== 'admin' && (!j.user || typeof j.user !== 'object'))) return null;
        if (role !== 'admin' && j.user.role !== role) return false;
        if (role === 'student' || role === 'wiki_manager') {
          currentUser = j.user;
          currentTeacher = null;
          TEACHER_TOKEN = null;
          ADMIN_TOKEN = null;
        } else if (role === 'teacher') {
          currentTeacher = j.user;
          currentUser = null;
          USER_TOKEN = null;
          ADMIN_TOKEN = null;
        } else {
          currentUser = null;
          currentTeacher = null;
          USER_TOKEN = null;
          TEACHER_TOKEN = null;
        }
        if (role === 'teacher') await window.LabExams?.recoverPreview();
        saveAuthSession();
        return true;
      } catch (err) {
        console.warn('Failed to validate restored auth session.', err);
        return null;
      }
    }

    function getActiveLanguageInfo() {
      const manual = getManualLanguageInfo();
      if (manual) return manual;
      const mode = String(window.eagleEditor?.getOption?.('mode') || '').toLowerCase();
      if (mode.includes('javascript')) return LANGUAGE_INFO.javascript;
      if (mode.includes('html')) return LANGUAGE_INFO.html;
      if (mode.includes('css')) return LANGUAGE_INFO.css;
      return getLanguageInfoForFileName(currentOpenFile?.name || '');
    }

    function refreshEditors() {
      if (window.EagleIDE?.layout?.refreshEditors) {
        window.EagleIDE.layout.refreshEditors();
        return;
      }
      try { window.eagleEditor?.refresh?.(); } catch {}
      try { teacherEditor?.refresh?.(); } catch {}
    }

    function syncEditorLanguage(fileName = currentOpenFile?.name || '') {
      const info = getManualLanguageInfo() || getLanguageInfoForFileName(fileName);
      // Setting an unchanged CodeMirror mode still clears token state and
      // restarts editor feedback. File opens call this from several UI helpers.
      try { if (window.eagleEditor?.getOption('mode') !== info.mode) window.eagleEditor?.setOption('mode', info.mode); } catch {}
      const editorHeader = document.querySelector('#editorPanel header');
      if (editorHeader) {
        editorHeader.setAttribute('aria-label', `Code editor with ${info.label} syntax highlighting`);
      }
      return info;
    }

    function csvBufferContent() {
      return window.WorkspaceData?.signature() || '';
    }

    function setCsvMode(enabled, content = '') {
      const csvWrap = document.getElementById('csvEditor');
      const cmWrap = document.querySelector('#editorPanel .CodeMirror');
      const ta = document.getElementById('editor');
      csvEditorActive = !!enabled;
      if (csvEditorActive) {
        window.WorkspaceData.showCsv(content, currentOpenFile);
        if (csvWrap) csvWrap.classList.remove('hidden');
        if (cmWrap) cmWrap.style.display = 'none';
        if (ta) ta.style.display = 'none';
      } else {
        window.WorkspaceData?.closeCsv();
        if (csvWrap) {
          csvWrap.classList.add('hidden');
          csvWrap.innerHTML = '';
        }
        if (cmWrap) cmWrap.style.display = '';
        if (ta) ta.style.display = cmWrap ? 'none' : '';
        syncEditorLanguage();
      }
    }

    function clearFileArtifactPreview() {
      fileArtifactPreviewRequestId += 1;
      const preview = document.getElementById('fileArtifactPreview');
      const image = document.getElementById('fileArtifactPreviewImage');
      const database = document.getElementById('fileArtifactDatabaseInfo');
      const databaseSelect = document.getElementById('fileArtifactDatabaseTable');
      const databaseTableWrap = document.getElementById('fileArtifactDatabaseTableWrap');
      const databaseHead = document.getElementById('fileArtifactDatabaseHead');
      const databaseBody = document.getElementById('fileArtifactDatabaseBody');
      const databaseNote = document.getElementById('fileArtifactDatabaseNote');
      const status = document.getElementById('fileArtifactPreviewStatus');
      if (fileArtifactObjectUrl) {
        URL.revokeObjectURL(fileArtifactObjectUrl);
        fileArtifactObjectUrl = '';
      }
      fileArtifactPreviewActive = false;
      fileArtifactDatabaseItem = null;
      fileArtifactDatabaseMetadata = {};
      preview?.classList.add('hidden');
      document.querySelector('#editorPanel .student-editor-wrap')?.classList.remove('artifact-preview-active');
      if (image) {
        image.hidden = true;
        image.removeAttribute('src');
        image.alt = '';
      }
      if (database) database.hidden = true;
      if (databaseSelect) databaseSelect.replaceChildren();
      if (databaseTableWrap) databaseTableWrap.hidden = true;
      if (databaseHead) databaseHead.replaceChildren();
      if (databaseBody) databaseBody.replaceChildren();
      if (databaseNote) databaseNote.textContent = '';
      if (status) {
        status.hidden = false;
        status.classList.remove('error');
        status.textContent = 'Loading preview…';
      }
      const cmWrap = document.querySelector('#editorPanel .CodeMirror');
      const ta = document.getElementById('editor');
      if (!csvEditorActive) {
        if (cmWrap) cmWrap.style.display = '';
        if (ta) ta.style.display = cmWrap ? 'none' : '';
      }
    }

    function renderDatabaseArtifactPreview(data) {
      const select = document.getElementById('fileArtifactDatabaseTable');
      const refresh = document.getElementById('fileArtifactDatabaseRefresh');
      const status = document.getElementById('fileArtifactDatabaseStatus');
      const tableWrap = document.getElementById('fileArtifactDatabaseTableWrap');
      const head = document.getElementById('fileArtifactDatabaseHead');
      const body = document.getElementById('fileArtifactDatabaseBody');
      const note = document.getElementById('fileArtifactDatabaseNote');
      const tables = Array.isArray(data?.tables) ? data.tables : [];
      const columns = Array.isArray(data?.columns) ? data.columns : [];
      const rows = Array.isArray(data?.rows) ? data.rows : [];

      if (select) {
        select.replaceChildren();
        tables.forEach(table => {
          const option = document.createElement('option');
          option.value = String(table?.name || '');
          option.textContent = String(table?.name || '');
          option.selected = option.value === String(data?.selected_table || '');
          select.appendChild(option);
        });
        select.disabled = !tables.length;
        select.onchange = () => {
          if (fileArtifactDatabaseItem) {
            loadDatabaseArtifactPreview(fileArtifactDatabaseItem, fileArtifactDatabaseMetadata, select.value);
          }
        };
      }
      if (refresh) {
        refresh.disabled = false;
        refresh.onclick = () => {
          if (fileArtifactDatabaseItem) {
            loadDatabaseArtifactPreview(
              fileArtifactDatabaseItem,
              fileArtifactDatabaseMetadata,
              select?.value || ''
            );
          }
        };
      }
      if (head) head.replaceChildren();
      if (body) body.replaceChildren();

      if (!tables.length) {
        if (status) {
          status.hidden = false;
          status.classList.remove('error');
          status.textContent = 'This database does not contain any user tables yet.';
        }
        if (tableWrap) tableWrap.hidden = true;
        if (note) note.textContent = '';
        return;
      }

      if (head) {
        const headerRow = document.createElement('tr');
        columns.forEach(column => {
          const cell = document.createElement('th');
          const name = String(column?.name || '');
          const type = String(column?.type || '').trim();
          cell.textContent = name;
          cell.title = [
            type || 'No declared type',
            column?.primary_key ? 'Primary key' : '',
            column?.not_null ? 'Not null' : '',
          ].filter(Boolean).join(' · ');
          headerRow.appendChild(cell);
        });
        head.appendChild(headerRow);
      }
      if (body) {
        if (!rows.length) {
          const row = document.createElement('tr');
          const cell = document.createElement('td');
          cell.colSpan = Math.max(1, columns.length);
          cell.className = 'file-artifact-database-empty';
          cell.textContent = 'This table has no rows.';
          row.appendChild(cell);
          body.appendChild(row);
        } else {
          rows.forEach(values => {
            const row = document.createElement('tr');
            columns.forEach((_column, index) => {
              const cell = document.createElement('td');
              const value = Array.isArray(values) ? values[index] : null;
              cell.textContent = value === null ? 'NULL' : String(value ?? '');
              if (value === null) cell.classList.add('database-null-value');
              row.appendChild(cell);
            });
            body.appendChild(row);
          });
        }
      }
      if (tableWrap) tableWrap.hidden = false;
      if (status) status.hidden = true;
      if (note) {
        const details = [`${rows.length} row${rows.length === 1 ? '' : 's'} shown`];
        if (data?.rows_truncated) details.push('additional rows not loaded');
        if (data?.columns_truncated) details.push('additional columns not loaded');
        if (data?.tables_truncated) details.push('additional tables not listed');
        details.push('read-only preview');
        note.textContent = details.join(' · ');
      }
    }

    async function loadDatabaseArtifactPreview(item, metadata = {}, tableName = '') {
      const requestId = ++fileArtifactPreviewRequestId;
      const status = document.getElementById('fileArtifactDatabaseStatus');
      const tableWrap = document.getElementById('fileArtifactDatabaseTableWrap');
      const refresh = document.getElementById('fileArtifactDatabaseRefresh');
      if (status) {
        status.hidden = false;
        status.classList.remove('error');
        status.textContent = 'Loading database…';
      }
      if (tableWrap) tableWrap.hidden = true;
      if (refresh) refresh.disabled = true;
      const params = new URLSearchParams({ path: item.path });
      if (tableName) params.set('table', tableName);
      try {
        const response = await fetchWithDeadline('/api/files/database-preview?' + params.toString(), {
          headers: fileAuthHeaders(),
          cache: 'no-store'
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data?.ok) {
          throw new Error(data?.error || 'Database preview failed');
        }
        if (requestId !== fileArtifactPreviewRequestId) return;
        renderDatabaseArtifactPreview(data);
        const meta = document.getElementById('fileArtifactPreviewMeta');
        if (meta) {
          meta.textContent = [
            metadata.size ? _formatBytes(Number(metadata.size) || 0) : '',
            `${(data.tables || []).length} table${(data.tables || []).length === 1 ? '' : 's'}`,
            item.path,
          ].filter(Boolean).join(' · ');
        }
      } catch (error) {
        if (requestId !== fileArtifactPreviewRequestId) return;
        if (refresh) refresh.disabled = false;
        if (status) {
          status.hidden = false;
          status.classList.add('error');
          status.textContent = error?.message || 'Database preview failed';
        }
      }
    }

    async function showFileArtifactPreview(kind, item, metadata = {}) {
      clearFileArtifactPreview();
      const requestId = ++fileArtifactPreviewRequestId;
      setCsvMode(false);
      fileArtifactPreviewActive = true;
      const preview = document.getElementById('fileArtifactPreview');
      const image = document.getElementById('fileArtifactPreviewImage');
      const database = document.getElementById('fileArtifactDatabaseInfo');
      const status = document.getElementById('fileArtifactPreviewStatus');
      const icon = document.getElementById('fileArtifactPreviewIcon');
      const name = document.getElementById('fileArtifactPreviewName');
      const meta = document.getElementById('fileArtifactPreviewMeta');
      const cmWrap = document.querySelector('#editorPanel .CodeMirror');
      const ta = document.getElementById('editor');
      const studentEditorWrap = document.querySelector('#editorPanel .student-editor-wrap');
      studentEditorWrap?.classList.add('artifact-preview-active');
      if (cmWrap) cmWrap.style.display = 'none';
      if (ta) ta.style.display = 'none';
      preview?.classList.remove('hidden');
      if (name) name.textContent = item.name || item.path || 'File';
      if (meta) meta.textContent = metadata.size ? `${_formatBytes(Number(metadata.size) || 0)} · ${item.path}` : item.path;

      if (kind === 'database') {
        if (icon) icon.textContent = '🗄️';
        if (status) status.hidden = true;
        if (database) database.hidden = false;
        fileArtifactDatabaseItem = { ...item };
        fileArtifactDatabaseMetadata = { ...metadata };
        await loadDatabaseArtifactPreview(fileArtifactDatabaseItem, fileArtifactDatabaseMetadata);
        return;
      }

      if (icon) icon.textContent = '🖼️';
      try {
        const response = await fetchWithDeadline('/api/files/preview?path=' + encodeURIComponent(item.path), {
          headers: fileAuthHeaders(),
          cache: 'no-store'
        });
        if (!response.ok) {
          const error = await response.json().catch(() => ({}));
          throw new Error(error.error || 'Image preview failed');
        }
        const blob = await response.blob();
        if (requestId !== fileArtifactPreviewRequestId) return;
        if (!String(blob.type || '').startsWith('image/')) throw new Error('Invalid image response');
        fileArtifactObjectUrl = URL.createObjectURL(blob);
        if (image) {
          image.onload = () => {
            if (requestId !== fileArtifactPreviewRequestId) return;
            if (status) status.hidden = true;
            if (meta) {
              const dimensions = image.naturalWidth && image.naturalHeight
                ? `${image.naturalWidth} × ${image.naturalHeight}`
                : '';
              meta.textContent = [dimensions, metadata.size ? _formatBytes(Number(metadata.size) || 0) : '', item.path]
                .filter(Boolean).join(' · ');
            }
          };
          image.onerror = () => {
            if (requestId !== fileArtifactPreviewRequestId) return;
            if (status) {
              status.hidden = false;
              status.classList.add('error');
              status.textContent = 'The browser could not decode this image.';
            }
          };
          image.alt = `Preview of ${item.name || 'image'}`;
          image.src = fileArtifactObjectUrl;
          image.hidden = false;
        }
      } catch (error) {
        if (requestId !== fileArtifactPreviewRequestId) return;
        if (status) {
          status.hidden = false;
          status.classList.add('error');
          status.textContent = error?.message || 'Image preview failed';
        }
      }
    }

    function aiRequestHeaders() {
      const headers = { 'Content-Type': 'application/json' };
      if (WIKI_MANAGER_TOKEN) headers['X-Wiki-Manager-Token'] = WIKI_MANAGER_TOKEN;
      else if (USER_TOKEN) headers['X-User-Token'] = USER_TOKEN;
      else if (TEACHER_TOKEN) headers[isCoTeacher() ? 'X-User-Token' : 'X-Teacher-Token'] = TEACHER_TOKEN;
      else if (ADMIN_TOKEN) headers['X-Admin-Token'] = ADMIN_TOKEN;
      return headers;
    }

    function buildAiContext(extra = {}) {
      const info = getActiveLanguageInfo();
      const classCtx = getCurrentClassContext();
      return {
        language: info.mode,
        fileName: currentOpenFile?.name || '',
        classId: classCtx?.id || '',
        aiRigor: classCtx?.settings?.ai_grading_rigor || 5,
        ...extra
      };
    }

    const SYSTEM_MESSAGE_PATTERN = /^\[.*?\]/;
    const WARNING_LINE_PATTERN = /^\[Warning\](?:\s|$)/;
    const SHELL_DEBUG_MESSAGE_PATTERN = /^\[(?:Connected|Socket error|Sending code|Run acknowledged|Process started|Process finished|Stopped|Could not start run)\](?:\s|$)/;
    const TRACEBACK_START_PATTERN = /^Traceback \(most recent call last\):/;
    const TRACEBACK_EXCEPTION_LINE_PATTERN = /^\w[\w.]*(?:Error|Exception|Warning|Interrupt)[:\s]/;
    const TRACEBACK_SPECIAL_END_PATTERN = /^(KeyboardInterrupt|SystemExit|StopIteration|GeneratorExit)\s*$/;
    const STANDALONE_EXCEPTION_PATTERN = /^\w[\w.]*(?:Error|Exception|Warning|Interrupt)[:\s]/;
    const EXCEPTION_TYPE_PATTERN = /^([A-Za-z_][\w.]*(?:Error|Exception|Interrupt))(?::|\s|$)/;
    const EXCEPTION_FLASH_ANIMATION_MS = 400;
    const EXCEPTION_FLASH_ITERATIONS = 5;
    // Small buffer so class removal happens after CSS animation completion.
    const EXCEPTION_FLASH_BUFFER_MS = 200;
    const EXCEPTION_FLASH_DURATION_MS =
      (EXCEPTION_FLASH_ANIMATION_MS * EXCEPTION_FLASH_ITERATIONS) + EXCEPTION_FLASH_BUFFER_MS;
    const outputEl = document.getElementById('output');
    const stdinEl = document.getElementById('stdin');
    const MAX_SHELL_OUTPUT_CHARS = 220000;
    const MAX_SHELL_OUTPUT_NODES = 5000;
    let shellOutputChars = 0;
    let shellScrollFrame = null;
    const exceptionHelpBtn = document.getElementById('exceptionHelpBtn');
    const exceptionHelpModal = document.getElementById('exceptionHelpModal');
    const exceptionHelpContent = document.getElementById('exceptionHelpContent');
    let exceptionHelpEntries = [];
    let exceptionHelpByName = new Map();
    let lastRunExceptionType = null;
    let lastRunExceptionEntry = null;
    let exceptionInCurrentRun = false;

    async function loadExceptionHelpEntries() {
      try {
        const res = await fetch('/api/exception-help');
        const data = await res.json();
        if (!data?.ok || !Array.isArray(data?.entries)) return;
        exceptionHelpEntries = data.entries;
        exceptionHelpByName = new Map();
        for (const entry of exceptionHelpEntries) {
          const key = String(entry?.exception || '').trim().toLowerCase();
          if (key) exceptionHelpByName.set(key, entry);
        }
      } catch (e) {
        console.warn('Failed to load exception help data:', e);
      }
    }

    function normalizeExceptionType(raw) {
      const val = String(raw || '').trim();
      if (!val) return '';
      const lastSegment = val.split('.').pop() || val;
      return lastSegment.trim();
    }

    function findExceptionHelpEntry(exceptionType) {
      const normalized = normalizeExceptionType(exceptionType);
      if (!normalized) return null;
      return (
        exceptionHelpByName.get(normalized.toLowerCase()) ||
        exceptionHelpByName.get('exception') ||
        null
      );
    }

    function detectExceptionType(line) {
      const m = String(line || '').trim().match(EXCEPTION_TYPE_PATTERN);
      return m ? normalizeExceptionType(m[1]) : null;
    }

    function markExceptionFromLine(line) {
      const exceptionType = detectExceptionType(line);
      if (!exceptionType) return;
      exceptionInCurrentRun = true;
      lastRunExceptionType = exceptionType;
      lastRunExceptionEntry = findExceptionHelpEntry(exceptionType);
    }

    function hideExceptionHelpButton() {
      if (!exceptionHelpBtn) return;
      exceptionHelpBtn.style.display = 'none';
      exceptionHelpBtn.classList.remove('flash');
    }

    function showExceptionHelpButton() {
      if (!exceptionHelpBtn) return;
      exceptionHelpBtn.style.display = 'inline-flex';
      exceptionHelpBtn.classList.remove('flash');
      void exceptionHelpBtn.offsetWidth;
      exceptionHelpBtn.classList.add('flash');
      setTimeout(() => {
        exceptionHelpBtn.classList.remove('flash');
      }, EXCEPTION_FLASH_DURATION_MS);
    }

    function openExceptionHelpModal() {
      if (!exceptionHelpModal || !exceptionHelpContent) return;
      const entry = lastRunExceptionEntry || findExceptionHelpEntry(lastRunExceptionType);
      if (!entry) {
        const missingEntryMsg = `Last exception: ${lastRunExceptionType || 'Unknown'}\n\n` +
          'No troubleshooting entry was found.\n' +
          'Please check Python documentation (https://docs.python.org/3/library/exceptions.html) ' +
          'or ask your instructor for help with this exception type.';
        exceptionHelpContent.textContent = missingEntryMsg;
      } else {
        const title = entry.exception || lastRunExceptionType || 'Exception';
        const desc = entry.description || 'No description available.';
        const tips = entry.troubleshooting || 'No troubleshooting steps available.';
        exceptionHelpContent.textContent = `Exception: ${title}\n\nDescription:\n${desc}\n\nTroubleshooting:\n${tips}`;
      }
      exceptionHelpModal.style.display = 'flex';
    }

    function closeExceptionHelpModal() {
      if (exceptionHelpModal) exceptionHelpModal.style.display = 'none';
    }

    loadExceptionHelpEntries();

    // --- File auth helpers ---
    function fileAuthHeaders() {
      if (WIKI_MANAGER_TOKEN) return { 'X-Wiki-Manager-Token': WIKI_MANAGER_TOKEN };
      if (USER_TOKEN) {
        const headers = { 'X-User-Token': USER_TOKEN };
        const classId = getCurrentClassContext()?.id || '';
        if (classId) headers['X-Class-ID'] = classId;
        return headers;
      }
      if (TEACHER_TOKEN) return { 'X-Teacher-Token': TEACHER_TOKEN };
      if (ADMIN_TOKEN) return { 'X-Admin-Token': ADMIN_TOKEN };
      return {};
    }
    function fileJsonHeaders() {
      return { 'Content-Type': 'application/json', ...fileAuthHeaders() };
    }
    function assignmentManagerHeaders() {
      if (TEACHER_TOKEN) return { 'X-Teacher-Token': TEACHER_TOKEN };
      return {};
    }

    function emitJoinClassRoom(role, token, classId) {
      if (!socket?.connected || !role || !token || !classId) return;
      const roomRole = isCoTeacher() ? 'student' : role;
      const identity = roomRole + ':' + token;
      if (socketClassToken !== identity) { socketClassToken = identity; socketClassRooms = new Set(); }
      if (socketClassRooms.has(classId)) return;
      socketClassRooms.add(classId);
      const rooms = socketClassRooms;
      socket.timeout(8000).emit('join_class_room', {
        role: roomRole, token, class_id: classId, open_file: workspacePresenceFileName(),
      }, (error, response) => {
        if (error || !response?.ok) rooms.delete(classId);
      });
    }

    function emitLeaveClassRoom(classId) {
      if (!socket?.connected || !classId) return;
      socketClassRooms.delete(classId);
      socket.emit('leave_class_room', { class_id: classId });
    }

    function rejoinClassRooms() {
      if (!socket?.connected) return;
      if (TEACHER_TOKEN && currentTeacherClassId) {
        emitJoinClassRoom('teacher', TEACHER_TOKEN, currentTeacherClassId);
        if (teacherStreamingEnabled && teacherBroadcastActive) {
          socket.emit('teacher_stream_status', {
            token: TEACHER_TOKEN,
            role: 'teacher',
            class_id: currentTeacherClassId,
            active: true,
          });
        }
        return;
      }
      if (USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN) {
        studentClasses.forEach((cls) => {
          if (cls?.id) emitJoinClassRoom('student', USER_TOKEN, cls.id);
        });
      }
    }
    window.rejoinClassRooms = rejoinClassRooms;

    function getSelectedStudentClassId() {
      const availableIds = studentClasses.map(cls => cls?.id).filter(Boolean);
      if (currentStudentClassId && availableIds.includes(currentStudentClassId)) return currentStudentClassId;
      return availableIds[0] || null;
    }

    function syncStudentClassSelection(persist = true) {
      const nextId = window.EagleActiveClass.resolve('student',currentUser?.email,studentClasses,currentStudentClassId);
      currentStudentClassId = nextId;
      studentClassData = studentClasses.find(cls => cls.id === currentStudentClassId) || null;
      if (currentUser) currentUser.class_id = studentClassData?.id || null;
      if (persist) window.EagleActiveClass.remember('student',currentUser?.email,currentStudentClassId);
      return studentClassData;
    }

    function isStudentViewer() {
      return !!(USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN);
    }

    function centerTeacherStream(cursorLine = pendingTeacherSnapshot?.cursorLine) {
      if (!teacherStreamFollowing || !teacherPaneOpen || document.hidden || cursorLine == null) return;
      const pane = document.getElementById('teacherStreamPane');
      const cm = teacherEditor;
      if (cm) {
        if (!cm.getWrapperElement().clientHeight) return;
        let scroll = cm.getScrollInfo();
        // Extra space lets the first and last lines reach the viewport center.
        const padding = Math.max(4, Math.ceil((scroll.clientHeight - cm.defaultTextHeight()) / 2));
        if (pane.style.getPropertyValue('--stream-follow-padding') !== `${padding}px`) {
          pane.style.setProperty('--stream-follow-padding', `${padding}px`);
          cm.refresh();
          scroll = cm.getScrollInfo();
        }
        const coords = cm.charCoords({line:cursorLine, ch:pendingTeacherSnapshot?.cursorCh ?? 0}, 'local');
        const top = Math.max(0, Math.min(scroll.height - scroll.clientHeight,
          (coords.top + coords.bottom - scroll.clientHeight) / 2));
        const gutter = cm.getGutterElement().offsetWidth;
        const left = Math.max(0, Math.min(scroll.width - scroll.clientWidth,
          coords.left < scroll.left + gutter ? coords.left - gutter - 12 :
            coords.right > scroll.left + scroll.clientWidth ? coords.right - scroll.clientWidth + 12 : scroll.left));
        if (Math.abs(scroll.top - top) >= 1 || Math.abs(scroll.left - left) >= 1) cm.scrollTo(left, top);
      } else {
        const view = document.getElementById('teacherStreamFallback');
        if (!view?.clientHeight) return;
        const lineHeight = parseFloat(getComputedStyle(view).lineHeight);
        const padding = Math.max(8, Math.ceil((view.clientHeight - lineHeight) / 2));
        pane.style.setProperty('--stream-follow-padding', `${padding}px`);
        view.scrollTop = padding + (cursorLine + .5) * lineHeight - view.clientHeight / 2;
        const caret = view.querySelector('.teacher-stream-fallback-caret')?.getBoundingClientRect();
        const bounds = view.getBoundingClientRect();
        if (caret?.left < bounds.left) view.scrollLeft += caret.left - bounds.left - 12;
        else if (caret?.right > bounds.right) view.scrollLeft += caret.right - bounds.right + 12;
      }
    }
    window.centerTeacherStream = centerTeacherStream;

    function setTeacherStreamFollowing(follow) {
      teacherStreamFollowing = follow;
      const button = document.getElementById('teacherStreamFollowBtn');
      button.setAttribute('aria-pressed', String(follow));
      button.title = follow ? 'Unlock view to scroll independently' : 'Lock view to the teacher’s cursor';
      if (follow) {
        flushPendingTeacherStream();
      } else {
        const pane = document.getElementById('teacherStreamPane');
        const padding = parseFloat(pane.style.getPropertyValue('--stream-follow-padding'));
        if (!padding) return;
        const scroll = teacherEditor?.getScrollInfo();
        const view = document.getElementById('teacherStreamFallback');
        const top = view.scrollTop;
        pane.style.removeProperty('--stream-follow-padding');
        if (scroll) {
          teacherEditor.refresh();
          teacherEditor.scrollTo(scroll.left, scroll.top - padding + 4);
        } else {
          view.scrollTop = top - padding + 8;
        }
      }
    }

    function renderTeacherStreamFallback(code, head, anchor) {
      const view = document.getElementById('teacherStreamFallback');
      const {scrollLeft, scrollTop} = view;
      if (!head) {
        view.textContent = code;
      } else {
        const offset = ({line, ch}) => {
          let start = 0;
          for (let i = 0; i < line; i++) start = code.indexOf('\n', start) + 1;
          return start + ch;
        };
        const cursor = offset(head);
        const other = anchor ? offset(anchor) : cursor;
        const start = Math.min(cursor, other), end = Math.max(cursor, other);
        const caret = document.createElement('span');
        caret.className = 'teacher-stream-fallback-caret';
        caret.setAttribute('aria-hidden', 'true');
        view.replaceChildren(code.slice(0, start));
        if (cursor === start) view.append(caret);
        if (start !== end) {
          const selection = document.createElement('mark');
          selection.className = 'teacher-stream-fallback-selection';
          selection.textContent = code.slice(start, end);
          view.append(selection);
        }
        if (cursor !== start) view.append(caret);
        view.append(code.slice(end));
      }
      view.scrollLeft = scrollLeft;
      view.scrollTop = scrollTop;
    }

    function applyTeacherCodeToViewer({ code, language, cursorLine, cursorCh = null, selectionAnchor = null, message }) {
      const cm = initTeacherViewer();
      const indicator = document.getElementById('teacherStreamCursor');
      const head = cursorLine != null && cursorCh != null ? {line:cursorLine, ch:cursorCh} : null;
      const anchor = head && selectionAnchor;
      indicator.textContent = message || (cursorLine == null ? 'Teacher stream' :
        `Teacher cursor · Line ${cursorLine + 1}${head ? `, column ${head.ch + 1}` : ''}`);
      if (cm) {
        const scroll = cm.getScrollInfo();
        const mode = getLanguageInfoForKey(language).mode;
        cm.operation(() => {
          if (cm.getOption('mode') !== mode) cm.setOption('mode', mode);
          if (teacherCursorMarker) cm.removeLineClass(teacherCursorMarker, 'background', 'teacher-stream-cursor-line');
          if (cm.getValue() !== code) {
            cm.setValue(code);
            cm.clearHistory();
          }
          if (teacherStreamFollowing && cursorLine != null) window.EagleEditorBehavior?.unfoldLine(cm, cursorLine);
          teacherCursorMarker = cursorLine == null ? null : cm.addLineClass(cursorLine, 'background', 'teacher-stream-cursor-line');
          const position = head || {line:0, ch:0};
          cm.setSelection(anchor || position, position, {scroll:false});
          cm.getWrapperElement().classList.toggle('teacher-stream-pointing', !!head);
          cm.scrollTo(scroll.left, scroll.top);
        });
      } else {
        renderTeacherStreamFallback(code, head, anchor);
      }
      if (teacherStreamFollowing) centerTeacherStream(cursorLine);
    }

    function flushPendingTeacherStream() {
      _teacherCodeFlushRaf = null;
      if (!teacherPaneOpen || !currentOpenFile || document.hidden || _workspaceTab === WORKSPACE_TAB_FILES) return;
      applyTeacherCodeToViewer(pendingTeacherSnapshot || { code: '', language: 'python', cursorLine: null });
    }
    window.applyPendingTeacherStream = flushPendingTeacherStream;

    function queueTeacherStreamCode(snapshot) {
      pendingTeacherSnapshot = snapshot;
      if (!teacherPaneOpen || !currentOpenFile || document.hidden || _workspaceTab === WORKSPACE_TAB_FILES) return;
      if (!_teacherCodeFlushRaf) {
        _teacherCodeFlushRaf = requestAnimationFrame(flushPendingTeacherStream);
      }
    }

    function presentTeacherStreamForStudent(forceOpen) {
      if (!isStudentViewer() || !canCurrentUserAccessIDE()) return;
      const classId = getCurrentClassContext()?.id;
      if (!classId || !teacherStreamLiveClasses[classId]) return;
      if (!teacherPaneEnabled) updateTeacherStreamPaneVisibility();
      if (forceOpen && !teacherPaneOpen) setTeacherPaneOpen(true);
      if (teacherPaneOpen) flushPendingTeacherStream();
      updateTeacherStreamToggleState();
    }

    function handleTeacherStreamStatus(msg) {
      if (!msg?.class_id) return;
      const wasLive = !!teacherStreamLiveClasses[msg.class_id];
      const isLive = !!msg.active;
      teacherStreamLiveClasses[msg.class_id] = isLive;
      const selectedClassId = getCurrentClassContext()?.id;
      if (selectedClassId !== msg.class_id) return;
      if (!isLive && pendingTeacherSnapshot) queueTeacherStreamCode({
        ...pendingTeacherSnapshot, cursorLine: null, cursorCh: null, selectionAnchor: null,
      });
      if (isStudentViewer() && isLive && !wasLive) presentTeacherStreamForStudent(true);
      updateTeacherStreamToggleState();
    }

    function updateTeacherStreamToggleState() {
      const btn = document.getElementById('teacherPaneToggleBtn');
      const activeClassId = getCurrentClassContext()?.id;
      const isLive = !!(activeClassId && teacherStreamLiveClasses[activeClassId]);
      if (btn) {
        btn.classList.toggle('live', isLive);
        const action = teacherPaneOpen ? 'Hide' : 'Show';
        btn.title = isLive ? `${action} live teacher code stream` : `${action} teacher code stream`;
        btn.setAttribute('aria-label', btn.title);
      }
      const liveIndicator = document.getElementById('editorLiveIndicator');
      const showLiveChip = !!isLive && (
        (!!teacherStreamingEnabled && !!TEACHER_TOKEN)
        || (isStudentViewer() && !!teacherPaneEnabled)
      );
      if (liveIndicator) liveIndicator.classList.toggle('on', showLiveChip);
    }

    function updateStreamingToggleButton() {
      const btn = document.getElementById('streamingToggleBtn');
      if (!btn) return;
      if (teacherStreamingEnabled) {
        btn.textContent = lastTeacherBroadcast?.warning ? '📡 Stream On · file too large' : '📡 Stream On';
        btn.title = lastTeacherBroadcast?.warning || '';
        btn.classList.remove('stop');
      } else {
        btn.textContent = '📡 Stream Off';
        btn.title = '';
        btn.classList.add('stop');
      }
    }

    async function loadStudentClassData({ strict = false } = {}) {
      if (!USER_TOKEN) {
        studentClasses = [];
        studentClassData = null;
        currentStudentClassId = null;
        return null;
      }
      const token = USER_TOKEN;
      try {
        const request = strict ? fetchAuthRequest : fetch;
        const res = await request('/api/classes/current', { headers: { 'X-User-Token': token } }, 1);
        const j = await res.json();
        if (token !== USER_TOKEN) return studentClassData;
        if (!res.ok || !j?.ok || !Array.isArray(j.classList)) throw new Error(j?.error || 'Class data unavailable');
        studentClasses = j.classList.map((c) => ({
          ...c,
          settings: mergeClassroomSettings(c.settings),
        }));
        if (!studentClasses.some(c => c.id === currentStudentClassId)) {
          currentStudentClassId = j.activeClassId || null;
        }
        syncStudentClassSelection(false);
        studentClasses.forEach(cls => {
          if (cls?.id) emitJoinClassRoom('student', USER_TOKEN, cls.id);
        });
      } catch (err) {
        if (strict) throw err;
        // A failed refresh must not erase the selected class or its controls.
        console.warn('Could not refresh student classes; retaining current class.', err);
      }
      refreshEagleIDEContext();
      window.StudentNotebook?.onAuthChanged?.();
      return studentClassData;
    }

    async function loadTeacherClasses({ strict = false } = {}) {
      if (!TEACHER_TOKEN) { teacherClasses = []; currentTeacherClassId = null; activeAssignmentsClassId = null; return []; }
      const token = TEACHER_TOKEN;
      try {
        const request = strict ? fetchAuthRequest : fetch;
        const res = await request('/api/teacher/classes', { headers: { 'X-Teacher-Token': token } }, 1);
        const j = await res.json();
        if (token !== TEACHER_TOKEN) return teacherClasses;
        if (!res.ok || !j?.ok || !Array.isArray(j.classes)) throw new Error(j?.error || 'Class data unavailable');
        teacherClasses = normalizeTeacherClasses(j.classes);
        if (!currentTeacherClassId || !teacherClasses.some(c => c.id === currentTeacherClassId)) {
          currentTeacherClassId = window.EagleActiveClass.resolve('teacher',currentTeacher?.email,teacherClasses,j.activeClassId);
        }
        refreshEagleIDEContext();
        if (currentTeacherClassId) emitJoinClassRoom('teacher', TEACHER_TOKEN, currentTeacherClassId);
        window.ClassroomSignals?.onAuthChanged?.();
        if (!activeAssignmentsClassId || !teacherClasses.some(c => c.id === activeAssignmentsClassId)) {
          activeAssignmentsClassId = currentTeacherClassId;
        }
      } catch (err) {
        if (strict) throw err;
        console.warn('Could not refresh teacher classes; retaining current class.', err);
      }
      return teacherClasses;
    }

    async function loadTeacherSkills() {
      if (!TEACHER_TOKEN) {
        teacherSkills = [];
        selectedTeacherSkillIds.clear();
        editingSkillId = null;
        return [];
      }
      try {
        const res = await fetch('/api/teacher/skills' + (isCoTeacher() ? '?classId=' + encodeURIComponent(currentTeacherClassId || '') : ''), { headers: { 'X-Teacher-Token': TEACHER_TOKEN } });
        const j = await res.json().catch(() => ({}));
        teacherSkills = j?.skills || [];
        const availableIds = new Set(teacherSkills.map(skill => skill.id));
        [...selectedTeacherSkillIds].forEach(skillId => {
          if (!availableIds.has(skillId)) selectedTeacherSkillIds.delete(skillId);
        });
      } catch {
        teacherSkills = [];
        selectedTeacherSkillIds.clear();
      }
      return teacherSkills;
    }

    function getCurrentClassContext() {
      if (TEACHER_TOKEN) {
        const classId = currentTeacherClassId || teacherClasses[0]?.id || null;
        return teacherClasses.find(c => c.id === classId) || teacherClasses[0] || null;
      }
      return studentClasses.find(c => c.id === getSelectedStudentClassId()) || studentClassData || null;
    }

    function guestWorkspace() {
      if(ADMIN_TOKEN || WIKI_MANAGER_TOKEN || (TEACHER_TOKEN && !isCoTeacher()))return false;
      return (!USER_TOKEN && !TEACHER_TOKEN) || !(studentClasses.length || (isCoTeacher() && teacherClasses.length));
    }

    function canCurrentUserAccessIDE() {
      if (ADMIN_TOKEN || TEACHER_TOKEN || WIKI_MANAGER_TOKEN) return true;
      if (USER_TOKEN) {
        const classCtx = getCurrentClassContext();
        return !classCtx || classCtx.settings?.student_ide_access_enabled !== false;
      }
      return currentConfig?.guest_ide_access_enabled !== false;
    }

    function mergeClassroomSettings(settings) {
      const s = settings || {};
      return {
        ...s,
        ai_enabled: s.ai_enabled !== false,
        wiki_enabled: s.wiki_enabled !== false,
        challenges_enabled: s.challenges_enabled !== false,
        student_ide_access_enabled: s.student_ide_access_enabled !== false,
        raise_hand_enabled: s.raise_hand_enabled !== false,
        teacher_file_send_enabled: s.teacher_file_send_enabled !== false,
        student_send_to_teacher_enabled: s.student_send_to_teacher_enabled !== false,
        student_peer_sharing_enabled: s.student_peer_sharing_enabled === true,
      };
    }

    function applyClassSettingsPatch(classId, settings) {
      if (!classId || !settings) return;
      const merged = mergeClassroomSettings(settings);
      const patchClass = (cls) => (cls?.id === classId ? { ...cls, settings: { ...cls.settings, ...merged } } : cls);
      teacherClasses = teacherClasses.map(patchClass);
      studentClasses = studentClasses.map(patchClass);
      if (studentClassData?.id === classId) {
        studentClassData = { ...studentClassData, settings: { ...studentClassData.settings, ...merged } };
      }
      refreshEagleIDEContext();
      applyClassTabVisibility();
      updateSendFileButtonVisibility();
      window.ClassroomSignals?.onAuthChanged?.();
      window.GroupProjects?.refresh();
      const teacherDash = document.getElementById('teacherDashboardModal');
      if (TEACHER_TOKEN && teacherDash && teacherDash.style.display !== 'none') {
        renderTeacherClassManagement();
      }
    }

    function normalizeTeacherClasses(classes) {
      return (classes || []).map((c) => ({
        ...c,
        settings: mergeClassroomSettings(c.settings),
      }));
    }

    function fileNameForLanguage(language, fallbackName, enforceExtension = false) {
      const name = String(fallbackName || '').trim();
      const mode = String(language || '').toLowerCase();
      const extension =
        mode.includes('javascript') || mode === 'js' ? '.js' :
        mode.includes('html') ? '.html' :
        mode.includes('css') ? '.css' : '.py';
      if (name && !enforceExtension) return name;
      if (name) return name.replace(/\.[a-zA-Z0-9]+$/, '') + extension;
      return 'notebook-snippet' + extension;
    }

    function notifyRunState() {
      window.dispatchEvent(new CustomEvent('eagle-run-state-change', {
        detail: {
          running: !!isProgramRunning,
          source: activeRunSource,
        },
      }));
    }

    function getEditorSnapshot() {
      syncEditorBridge();
      const info = getActiveLanguageInfo();
      return {
        code: csvEditorActive ? csvBufferContent() : editor.getValue(),
        language: info.mode,
        languageLabel: info.label,
        fileName: currentOpenFile?.name || fileNameForLanguage(info.mode),
        filePath: currentOpenFile?.path || '',
      };
    }

    async function setEditorSnapshot(snapshot = {}) {
      if (!canCurrentUserAccessIDE()) return false;
      syncEditorBridge();
      if (auditPreviewActive) closeAuditPreview();
      const draftHasContent = Boolean(currentOpenFile?.draft && String(editor.getValue() || '').trim());
      if (draftHasContent || (currentBufferDirty && guestWorkspace())) {
        const replace = window.confirm('The current editor contains unsaved work. Replace it with this code copy?');
        if (!replace) return false;
      }
      const saved = await saveCurrentFile();
      if (!saved) {
        window.alert('The current file could not be saved. The code copy was not opened.');
        return false;
      }
      const language = String(snapshot.language || 'python').toLowerCase();
      const fileName = fileNameForLanguage(language, snapshot.fileName, snapshot.source === 'wiki');
      let createdWikiFile = null;
      if (!guestWorkspace() && snapshot.source === 'wiki') {
        try {
          const response = await fetchWithDeadline('/api/files/wiki-example', {
            method: 'POST',
            headers: fileJsonHeaders(),
            body: JSON.stringify({
              code: String(snapshot.code || ''),
              language,
              page_title: snapshot.wikiSource?.title || 'Wiki Page',
            }),
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result?.ok) throw new Error(result?.error || 'Could not save the wiki example.');
          createdWikiFile = result;
        } catch (error) {
          window.alert(error?.message || 'The wiki example could not be saved.');
          return false;
        }
      }
      currentOpenFile = createdWikiFile ? {
        path: createdWikiFile.path,
        name: createdWikiFile.name,
        kind: 'text',
        wikiSource: snapshot.wikiSource || null,
      } : {
        path: '',
        name: fileName,
        draft: true,
        draftSource: snapshot.source || 'external',
        wikiSource: snapshot.wikiSource || null,
      };
      setCsvMode(false);
      editor.setValue(String(snapshot.code || ''));
      currentBufferDirty = false;
      const languageSelector = document.getElementById('languageSelector');
      if (!!guestWorkspace() && languageSelector) {
        if (language.includes('javascript') || language === 'js') languageSelector.value = 'javascript';
        else if (language.includes('html')) languageSelector.value = 'html';
        else if (language.includes('css')) languageSelector.value = 'css';
        else languageSelector.value = 'python';
      }
      updateActiveFileName();
      updateEditorOverlay();
      setWorkspaceTab('editor');
      refreshEditors();
      if (createdWikiFile) await loadFileTree();
      return true;
    }

    function runInlineCode(source, { code, language, fileName, labReport, onOutput, onFinished, onAck } = {}) {
      if (isProgramRunning || !canExecuteCode()) return false;
      inlineRunHandlers = {
        onOutput: typeof onOutput === 'function' ? onOutput : null,
        onFinished: typeof onFinished === 'function' ? onFinished : null,
        onAck: typeof onAck === 'function' ? onAck : null,
      };
      setRunButtonState(true, source);
      socket.emit('run_code', {
        code: String(code || ''),
        language: String(language || 'python'),
        user_token: isCoTeacher() ? TEACHER_TOKEN : (USER_TOKEN || ''),
        teacher_token: isCoTeacher() ? '' : (TEACHER_TOKEN || ''),
        wiki_manager_token: WIKI_MANAGER_TOKEN || '',
        admin_token: ADMIN_TOKEN || '',
        class_id: getCurrentClassContext()?.id || '',
        file_path: '',
        ...(labReport ? {labReport} : {}),
      });
      return true;
    }

    function sendInlineInput(source, data) {
      if (!isProgramRunning || activeRunSource !== source || !canExecuteCode()) return false;
      socket.emit('send_input', { data: String(data ?? '') });
      return true;
    }

    function stopInlineRun(source) {
      if (!isProgramRunning || activeRunSource !== source) return false;
      if (socket?.connected) socket.emit('stop', {});
      return true;
    }

    const runLabReportCode = options => runInlineCode('lab_report', options);
    const sendLabReportInput = data => sendInlineInput('lab_report', data);
    const stopLabReportRun = () => stopInlineRun('lab_report');
    const runNotebookCode = options => runInlineCode('notebook', options);
    const sendNotebookInput = data => sendInlineInput('notebook', data);
    const stopNotebookRun = () => stopInlineRun('notebook');
    const runDiagramCode = options => runInlineCode('diagram', options);
    const sendDiagramInput = data => sendInlineInput('diagram', data);
    const stopDiagramRun = () => stopInlineRun('diagram');

    async function startStepTrace(snapshot = null) {
      if (isProgramRunning || !canExecuteCode()) return false;
      const groupFile = currentOpenFile?.groupFileId;
      const project = groupFile ? await groupRunTarget(groupFile) : null;
      if (groupFile && !project) return false;
      const source = groupFile ? getEditorSnapshot() : (snapshot || getEditorSnapshot());
      const language = String(source?.language || '').toLowerCase();
      if (!language.includes('python')) return false;
      clearShellOutput();
      clearErrorHighlights();
      _inTraceback = false;
      waitingForUserInput = false;
      exceptionInCurrentRun = false;
      lastRunExceptionType = null;
      lastRunExceptionEntry = null;
      hideExceptionHelpButton();
      closeExceptionHelpModal();
      if (currentOpenFile && (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN)) {
        saveCurrentFile().catch(() => false);
      }
      setRunButtonState(true, 'step');
      socket.emit('trace_code', {
        code: String(source.code || ''),
        language: 'python',
        user_token: isCoTeacher() ? TEACHER_TOKEN : (USER_TOKEN || ''),
        teacher_token: isCoTeacher() ? '' : (TEACHER_TOKEN || ''),
        wiki_manager_token: WIKI_MANAGER_TOKEN || '',
        admin_token: ADMIN_TOKEN || '',
        class_id: getCurrentClassContext()?.id || '',
        file_path: source.filePath || '',
        ...(project ? {groupProject:project} : {}),
      });
      return true;
    }

    function stopStepTrace() {
      if (!isProgramRunning || activeRunSource !== 'step' || !socket) return false;
      socket.emit('stop', {});
      return true;
    }

    function setShellOutput(text) {
      const value = String(text || '');
      cancelQueuedShellOutput();
      outputEl.textContent = value;
      shellOutputChars = value.length;
      scheduleShellScroll();
    }

    function setStepShellOutput(text) {
      const value = String(text || '').replace(/\r\n?/g, '\n');
      cancelQueuedShellOutput();
      const fragment = document.createDocumentFragment();
      value.split('\n').forEach(line => {
        const row = document.createElement('span');
        row.className = 'step-shell-output-line';
        row.textContent = line || '\u00a0';
        fragment.appendChild(row);
      });
      outputEl.replaceChildren(fragment);
      shellOutputChars = value.length;
      scheduleShellScroll();
    }

    function refreshEagleIDEContext() {
      if(guestWorkspace() && typeof window.name==='string' && window.name.startsWith('eagle-public-source:')){
        const handoff=window.name;window.name='';
        try{const value=JSON.parse(handoff.slice(20));if(typeof value.code==='string'&&value.code.length<=2097152)queueMicrotask(()=>setEditorSnapshot(value));}catch{}
      }
      const prev = window.EagleIDE || {};
      window.EagleIDE = {
        ...prev,
        getContext: () => ({
          USER_TOKEN,
          WIKI_MANAGER_TOKEN,
          TEACHER_TOKEN,
          ADMIN_TOKEN,
          currentUser,
          currentTeacher,
          currentConfig,
          currentTeacherClassId,
          currentStudentClassId,
          teacherClasses,
          studentClasses,
          studentClassData,
          getCurrentClassContext,
          selectActiveClass,
          refreshClassSelection:async()=>{if(TEACHER_TOKEN)await loadTeacherClasses();else if(USER_TOKEN)await loadStudentClassData();renderClassSelector();},
          canAccessIDE: canCurrentUserAccessIDE(),
          guestWorkspace: guestWorkspace(),
          loadFileTree,
          getCurrentFile: () => currentOpenFile,
          saveCurrentFile,
          createDiagramPython,
          openWorkspacePath: async path => {await loadFileTree(); await openFile({path, name:path.split('/').pop(), type:'file'});},
          openAgendaAssignment,
          selectAgendaClass,
          openLessonPlanDashboard: () => openTeacherDashboard('dash-lesson-plans'),
          openAuditPreview,
          closeAuditPreview,
          getEditorSnapshot,
          setEditorSnapshot,
          runLabReportCode,
          sendLabReportInput,
          stopLabReportRun,
          runNotebookCode,
          runDiagramCode,
          sendDiagramInput,
          stopDiagramRun,
          sendNotebookInput,
          stopNotebookRun,
          startStepTrace,
          stopStepTrace,
          setShellOutput,
          setStepShellOutput,
          isProgramRunning,
          activeRunSource,
          showSystemShellMessages: showSystemShellMessages(),
        }),
      };
      window.dispatchEvent(new CustomEvent('eagle-context-updated', { detail: window.EagleIDE.getContext() }));
    }
    refreshEagleIDEContext();

    function updateTeacherStreamPaneVisibility() {
      const classCtx = getCurrentClassContext();
      const isStudentInClass = !!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN && !!classCtx && canCurrentUserAccessIDE();
      const scope = isStudentInClass ? JSON.stringify([USER_TOKEN, classCtx.id]) : '';
      if (scope !== teacherStreamScope) {
        teacherStreamScope = scope;
        pendingTeacherSnapshot = null;
        setTeacherStreamFollowing(false);
        if (teacherEditor) {
          if (teacherCursorMarker) teacherEditor.removeLineClass(teacherCursorMarker, 'background', 'teacher-stream-cursor-line');
          teacherEditor.setValue('');
          teacherEditor.clearHistory();
          teacherEditor.getWrapperElement().classList.remove('teacher-stream-pointing');
        }
        document.getElementById('teacherStreamFallback').textContent = '';
        const indicator = document.getElementById('teacherStreamCursor');
        if (indicator) indicator.textContent = 'Teacher stream';
        teacherCursorMarker = null;
      }
      setTeacherPaneEnabled(isStudentInClass);
      updateTeacherStreamToggleState();
      if (isStudentInClass) syncEditorLanguage(currentOpenFile?.name || '');
    }

    function applyClassTabVisibility() {
      const classCtx = getCurrentClassContext();
      const isAuthenticatedUser = !!(USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN);
      const isGuest = guestWorkspace();
      document.body.classList.toggle('guest-workspace',isGuest);
      if(isGuest)hideFileBrowser();
      const isStudentNoClass = !!USER_TOKEN && !!currentUser && !classCtx;
      const aiEnabledForClass = !!classCtx?.settings?.ai_enabled;
      const challengesEnabledForClass = classCtx?.settings?.challenges_enabled !== false;
      const wikiEnabledForClass = !!classCtx?.settings?.wiki_enabled;
      const tExplain = document.getElementById('aiTabBtn');
      const tChal = document.getElementById('aiChallengeTabBtn');
      const tAssist = document.getElementById('assistantTabBtn');
      const tWiki = document.getElementById('lessonTabBtn');
      const tAssignment = document.getElementById('assignmentTabBtn');
      const aiMasterEnabled = !!currentConfig?.ai_explainer_enabled;
      // A class AI switch limits students, not the teacher who manages it.
      const effectiveAiEnabled = aiMasterEnabled && (ADMIN_TOKEN || TEACHER_TOKEN || WIKI_MANAGER_TOKEN || aiEnabledForClass);
      const shouldHideAiTabs = isGuest;
      const canViewWikiContent = true;
      const canShowWikiTab = true;
      const canSeeAssignments = !!TEACHER_TOKEN || (!!USER_TOKEN && !!classCtx);
      if (tAssignment) tAssignment.style.display = canSeeAssignments ? '' : 'none';
      if (tExplain) tExplain.style.display = (!shouldHideAiTabs && effectiveAiEnabled) ? '' : 'none';
      const effectiveChallengesEnabled = effectiveAiEnabled && (ADMIN_TOKEN || TEACHER_TOKEN || WIKI_MANAGER_TOKEN || challengesEnabledForClass);
      if (tChal) tChal.style.display = (!shouldHideAiTabs && effectiveChallengesEnabled) ? '' : 'none';
      if (tAssist) tAssist.style.display = (!shouldHideAiTabs && effectiveAiEnabled) ? '' : 'none';
      if (tWiki) tWiki.style.display = canShowWikiTab ? '' : 'none';
      const classJoinNotice = document.getElementById('classJoinNotice');
      if (classJoinNotice) classJoinNotice.style.display = isStudentNoClass ? '' : 'none';
      window.ClassroomSignals?.onAuthChanged?.();
      updateSendFileButtonVisibility();
      const lessonLocal = document.getElementById('lessonLocal');
      const lessonFrame = document.getElementById('lessonFrame');
      const embeddedWiki = document.getElementById('wikiEmbeddedReader');
      if (embeddedWiki) {
        if (lessonLocal) lessonLocal.style.display = 'none';
        if (lessonFrame) lessonFrame.style.display = 'none';
      } else if (classCtx?.settings?.wiki_html && canViewWikiContent) {
        lessonLocal.innerHTML = classCtx.settings.wiki_html;
        lessonLocal.style.display = 'block';
        lessonFrame.style.display = 'none';
      } else if (classCtx?.settings?.wiki_url && canViewWikiContent) {
        lessonLocal.style.display = 'none';
        lessonFrame.style.display = 'block';
        lessonFrame.src = classCtx.settings.wiki_url;
      } else if (currentConfig?.lesson_use_local) {
        lessonFrame.style.display = 'none';
        lessonLocal.style.display = 'block';
        lessonLocal.innerHTML = currentConfig?.lesson_html || '<p>(No local lesson content yet)</p>';
      } else {
        lessonLocal.style.display = 'none';
        lessonFrame.style.display = 'block';
        lessonFrame.src = currentConfig?.lesson_url || '';
      }
      const hiddenActiveTab = [...document.querySelectorAll('.tab-btn.active')].find(btn => getComputedStyle(btn).display === 'none');
      if (hiddenActiveTab) document.getElementById('notesTabBtn')?.click();
      updateTeacherStreamPaneVisibility();
    }

    const CLASS_SELECTOR_ADD_OPTION_VALUE = '__add_class__';

    function renderClassSelector() {
      const wrap = document.getElementById('classSelectorWrap');
      const select = document.getElementById('classSelector');
      const classCtx = getCurrentClassContext();
      if (TEACHER_TOKEN && teacherClasses.length) {
        wrap.style.display = 'inline-flex';
        wrap.style.alignItems = 'stretch';
        select.innerHTML = teacherClasses.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.join_code)})</option>`).join('');
        select.value = currentTeacherClassId || teacherClasses[0].id;
      } else if (studentClasses.length) {
        wrap.style.display = 'inline-flex';
        wrap.style.alignItems = 'stretch';
        select.innerHTML = [
          ...studentClasses.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`),
          `<option value="${CLASS_SELECTOR_ADD_OPTION_VALUE}">+ Add Class</option>`
        ].join('');
        select.value = getSelectedStudentClassId() || studentClasses[0].id;
      } else {
        wrap.style.display = 'none';
        select.innerHTML = '';
      }
      for(const id of ['teacherActiveClassSelect','studentActiveClassSelect']){
        const control=document.getElementById(id);if(!control)continue;
        control.innerHTML=select.innerHTML;control.value=select.value;
        control.closest('.dashboard-active-class').hidden=!select.options.length;
      }
      if (TEACHER_TOKEN && classCtx?.id) emitJoinClassRoom('teacher', TEACHER_TOKEN, classCtx.id);
      applyClassTabVisibility();
      updateTeacherStreamToggleState();
      window.StudentDashboard?.onClassChanged?.();
    }

    function selectTeacherClass(classId) {
      const nextId = String(classId || '').trim();
      if (!TEACHER_TOKEN || !nextId || !teacherClasses.some(cls => cls.id === nextId)) return false;
      const previousId = currentTeacherClassId;
      const changed = !!previousId && previousId !== nextId;
      if (changed) {
        if (auditPreviewActive) closeAuditPreview();
        // Stop and cancel pending sends while the previous class is still
        // current. Never carry a broadcast into another class implicitly.
        setTeacherStreamingEnabled(false);
        emitLeaveClassRoom(previousId);
      }
      currentTeacherClassId = nextId;
      window.EagleActiveClass.remember('teacher',currentTeacher?.email,nextId);
      activeAssignmentsClassId = nextId;
      if (changed) currentAdminAssignmentName = null;
      refreshEagleIDEContext();
      syncTeacherDashboardClassSelectors();
      renderTeacherReferenceAssignments();
      emitJoinClassRoom('teacher', TEACHER_TOKEN, nextId);
      window.ClassroomSignals?.onAuthChanged?.();
      window.ClassroomSignals?.loadTeacherSignals?.();
      updateSendFileButtonVisibility();
      if (teacherStreamingEnabled && socket) {
        socket.emit('teacher_stream_status', {
          token: TEACHER_TOKEN,
          role: 'teacher',
          class_id: nextId,
          active: true,
        });
      }
      if (teacherStreamingEnabled && !teacherBroadcastActive) startTeacherBroadcast();
      if (teacherStreamingEnabled) scheduleTeacherBroadcastFlush(true);
      return true;
    }

    let activeClassChanging=false;
    async function selectActiveClass(classId) {
      const classes=TEACHER_TOKEN?teacherClasses:studentClasses;
      if(activeClassChanging||!classes.some(c=>c.id===classId)||window.LabExams?.isActive())return false;
      const original=TEACHER_TOKEN||USER_TOKEN;
      const previous=TEACHER_TOKEN?currentTeacherClassId:currentStudentClassId;
      if(previous===classId){renderClassSelector();return true;}
      activeClassChanging=true;
      const controls=['classSelector','teacherActiveClassSelect','studentActiveClassSelect'].map(id=>document.getElementById(id)).filter(Boolean);
      controls.forEach(control=>control.disabled=true);
      try{
        if(window.ExternalTools?.active?.()&&!window.ExternalTools.leave())return false;
        if(window.LabExamDashboard?.closeForClassChange?.()===false)return false;
        if(window.LessonPlans?.prepareClassChange?.()===false)return false;
        if(await window.EagleLab?.prepareClassChange?.()===false)return false;
        if(TEACHER_TOKEN&&activeSubmissionContext&&!await saveReviewedScore())return false;
        if(original!==(TEACHER_TOKEN||USER_TOKEN))return false;
        const response=await fetch('/api/auth/active-class',{method:'POST',headers:{'Content-Type':'application/json',[TEACHER_TOKEN?'X-Teacher-Token':'X-User-Token']:original},body:JSON.stringify({classId}),signal:AbortSignal.timeout(12000)});
        const result=await response.json();
        if(!response.ok||!result.ok)throw Error(result.error||'Could not remember the selected class');
        if(original!==(TEACHER_TOKEN||USER_TOKEN))return false;
        if(TEACHER_TOKEN){
          hideSubmissionScoringPanel();
          if(!selectTeacherClass(classId))return false;
          renderTeacherClassManagement();renderAdminAssignments();renderClassReports().catch(()=>{});
          refreshActiveStudentsForClass(classId);window.StudentNotebook?.onTeacherDashboardOpen?.();
        }else{
          currentStudentClassId=classId;syncStudentClassSelection();refreshEagleIDEContext();
          window.StudentNotebook?.onAuthChanged?.();updateTeacherStreamPaneVisibility();
          if(teacherStreamLiveClasses[classId])presentTeacherStreamForStudent(true);else updateTeacherStreamToggleState();
        }
        renderClassSelector();applyClassTabVisibility();loadAssignments();
        return true;
      }catch(error){if(original===(TEACHER_TOKEN||USER_TOKEN))alert(error.message||'Could not change the active class');return false;}
      finally{activeClassChanging=false;controls.forEach(control=>control.disabled=false);renderClassSelector();}
    }

    // Append a single line (no embedded newlines) to the shell output with correct coloring.
    function _appendLine(line, parent = outputEl) {
      if (!line) return; // skip null, undefined, and empty string
      if (/^\[(?:Run rejected:|Connection error:|Save failed|Execution connection lost)/.test(line)) {
        const span = document.createElement('span');
        span.className = 'shell-error';
        span.textContent = line;
        parent.appendChild(span);
        return;
      }
      if (WARNING_LINE_PATTERN.test(line)) {
        const span = document.createElement('span');
        span.className = 'shell-warning';
        span.textContent = line;
        parent.appendChild(span);
        return;
      }
      // System messages: [Connected], [Process started], etc.
      if (SYSTEM_MESSAGE_PATTERN.test(line)) {
        if (SHELL_DEBUG_MESSAGE_PATTERN.test(line) && !showSystemShellMessages()) return;
        const span = document.createElement('span');
        span.className = 'sys-msg';
        span.textContent = line;
        parent.appendChild(span);
        return;
      }
      // Start of a Python traceback
      if (TRACEBACK_START_PATTERN.test(line)) {
        _inTraceback = true;
        const span = document.createElement('span');
        span.className = 'shell-error';
        span.textContent = line;
        parent.appendChild(span);
        return;
      }
      // Lines that are part of an active traceback
      if (_inTraceback) {
        const span = document.createElement('span');
        span.className = 'shell-error';
        span.textContent = line;
        parent.appendChild(span);
        // The exception type line ends the traceback (e.g. "NameError: name 'x' is not defined")
        if (TRACEBACK_EXCEPTION_LINE_PATTERN.test(line) || TRACEBACK_SPECIAL_END_PATTERN.test(line)) {
          markExceptionFromLine(line);
          _inTraceback = false;
        }
        // Highlight error line numbers (from "File ..., line N" lines)
        const lineMatch = line.match(/^\s+File ".*?", line (\d+)/);
        if (lineMatch && window.eagleEditor) {
          const lineNum = parseInt(lineMatch[1]) - 1;
          highlightErrorLine(lineNum);
        }
        return;
      }
      // Standalone exception line outside a traceback (bare exception without Traceback header)
      if (STANDALONE_EXCEPTION_PATTERN.test(line)) {
        markExceptionFromLine(line);
        const span = document.createElement('span');
        span.className = 'shell-error';
        span.textContent = line;
        parent.appendChild(span);
        return;
      }
      // Normal output
      parent.appendChild(document.createTextNode(line));
    }

    function trimShellOutput() {
      let removed = false;
      const oldestRemovableNode = () => {
        const first = outputEl.firstChild;
        if (first?.classList?.contains('shell-output-truncated')) return first.nextSibling;
        return first;
      };
      while (outputEl.childNodes.length > MAX_SHELL_OUTPUT_NODES || shellOutputChars > MAX_SHELL_OUTPUT_CHARS) {
        const node = oldestRemovableNode();
        if (!node) break;
        shellOutputChars = Math.max(0, shellOutputChars - String(node.textContent || '').length);
        node.remove();
        removed = true;
      }
      if (removed && !outputEl.querySelector('.shell-output-truncated')) {
        const marker = document.createElement('span');
        marker.className = 'sys-msg shell-output-truncated';
        marker.textContent = '[Earlier output removed to keep the browser responsive]\n';
        outputEl.prepend(marker);
      }
    }

    function scheduleShellScroll() {
      if (shellScrollFrame) return;
      shellScrollFrame = requestAnimationFrame(() => {
        shellScrollFrame = null;
        outputEl.scrollTop = outputEl.scrollHeight;
      });
    }

    let queuedShellOutput = '';
    let queuedShellOutputFrame = 0;

    function cancelQueuedShellOutput() {
      queuedShellOutput = '';
      if (queuedShellOutputFrame) cancelAnimationFrame(queuedShellOutputFrame);
      queuedShellOutputFrame = 0;
    }

    function clearShellOutput() {
      cancelQueuedShellOutput();
      outputEl.textContent = '';
      shellOutputChars = 0;
    }

    function appendDirectShellText(text, className = '') {
      flushQueuedShellOutput();
      const value = String(text || '');
      if (!value) return;
      if (!outputEl.firstChild) shellOutputChars = 0;
      const node = className ? document.createElement('span') : document.createTextNode(value);
      if (className) {
        node.className = className;
        node.textContent = value;
      }
      outputEl.appendChild(node);
      shellOutputChars += value.length;
      trimShellOutput();
      scheduleShellScroll();
    }

    // Render a (possibly multi-line) chunk with correct per-line coloring.
    const renderShellOutput = (s) => {
      if (!s) return;
      if (!outputEl.firstChild) shellOutputChars = 0;
      // Split into lines while preserving newlines at end of each segment
      const segments = s.split(/(?<=\n)/);
      const fragment = document.createDocumentFragment();
      let visibleChars = 0;
      for (const seg of segments) {
        if (SHELL_DEBUG_MESSAGE_PATTERN.test(seg) && !showSystemShellMessages()) continue;
        _appendLine(seg, fragment);
        visibleChars += seg.length;
      }
      outputEl.appendChild(fragment);
      shellOutputChars += visibleChars;
      trimShellOutput();
      scheduleShellScroll();
    };

    function flushQueuedShellOutput() {
      if (queuedShellOutputFrame) cancelAnimationFrame(queuedShellOutputFrame);
      queuedShellOutputFrame = 0;
      if (!queuedShellOutput) return;
      const text = queuedShellOutput;
      queuedShellOutput = '';
      renderShellOutput(text);
    }

    function queueShellOutput(text) {
      if (!text) return;
      queuedShellOutput += text;
      // Keep latency low for ordinary output while collapsing output floods into
      // one DOM update per frame. Flush large batches promptly to bound memory.
      if (queuedShellOutput.length >= 64 * 1024) {
        flushQueuedShellOutput();
        return;
      }
      if (!queuedShellOutputFrame) {
        queuedShellOutputFrame = requestAnimationFrame(flushQueuedShellOutput);
      }
    }

    // System and state messages remain ordered ahead of queued program output.
    const appendOut = (s) => {
      flushQueuedShellOutput();
      renderShellOutput(s);
    };

    function highlightErrorLine(lineNum) {
      if (!window.eagleEditor) return;
      const cm = window.eagleEditor;
      window.EagleEditorBehavior?.unfoldLine(cm, lineNum);
      const line = cm.getLine(lineNum);
      if (!line) return;
      
      const marker = cm.markText(
        { line: lineNum, ch: 0 },
        { line: lineNum, ch: line.length },
        { className: 'cm-error-line' }
      );
      errorLineMarkers.push(marker);
      
      // Show the clear button
      document.getElementById('clearErrorsBtn').hidden = false;
    }

    function clearErrorHighlights() {
      errorLineMarkers.forEach(marker => marker.clear());
      errorLineMarkers = [];
      document.getElementById('clearErrorsBtn').hidden = true;
    }

    // Initialize Socket.IO only if available
    let socket = null;
    if (typeof io !== 'undefined') {
      try {
        // Start with same-origin HTTP for school proxies that block WebSockets.
        socket = io({ transports: ["polling", "websocket"], timeout: 10000, reconnectionDelay: 1500,
          reconnectionDelayMax: 15000, randomizationFactor: 0.8, autoConnect: false });
        window.eagleSocket = socket;
        window.dispatchEvent(new CustomEvent('eagle-socket-ready', { detail: { socket } }));
        socket.on('connected', (m) => {
          mySid = m?.sid || null;
          window.mySid = mySid;
          appendOut('[Connected]\n');
        });
        socket.on('connect', () => {
          socketClassRooms = new Set();
          const connectedId = socket.id;
          if (!window.EagleIDE.connection.isLost()) {
            window.EagleIDE.connection.check().then(ready => {
              if (ready && socket.connected && socket.id === connectedId) rejoinClassRooms();
              setRunButtonState(isProgramRunning);
            });
          }
        });
        socket.on('disconnect', () => {
          resetDisconnectedExecution();
        });
        // The persistent connection notice avoids flooding the shell on retries.
        socket.on('connect_error', resetDisconnectedExecution);
        socket.on('run_queued', msg => {
          executionQueueState = {
            executionId: String(msg?.execution_id || ''),
            status: 'queued',
            position: Math.max(1, Number(msg?.position) || 1),
            totalWaiting: Math.max(1, Number(msg?.total_waiting) || 1),
          };
          renderExecutionQueueState();
          setRunButtonState(true, activeRunSource || 'editor');
          const notice = `[Awaiting execution… (${ordinal(executionQueueState.position)} in line)]\n`;
          if (['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) inlineRunHandlers?.onOutput?.(notice);
          else appendOut(notice);
        });
        socket.on('run_queue_update', msg => {
          const executionId = String(msg?.execution_id || '');
          if (executionQueueState?.executionId && executionId && executionQueueState.executionId !== executionId) return;
          executionQueueState = {
            executionId,
            status: msg?.status === 'starting' ? 'starting' : 'queued',
            position: Math.max(0, Number(msg?.position) || 0),
            totalWaiting: Math.max(0, Number(msg?.total_waiting) || 0),
          };
          renderExecutionQueueState();
          setRunButtonState(true, activeRunSource || 'editor');
        });
        socket.on('run_ack', () => {
          clearExecutionQueueState();
          setRunButtonState(true, activeRunSource || 'editor');
          if (['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) {
            inlineRunHandlers?.onAck?.();
            return;
          }
          appendOut('[Run acknowledged]\n');
        });
        socket.on('output', msg => {
          let s = msg.data || '';
          if (!s) return;
          if (['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) {
            inlineRunHandlers?.onOutput?.(s);
            return;
          }
          if (s.includes(INPUT_TOKEN)) {
            // Split on INPUT_TOKEN to handle any output that preceded the prompt in the same batch
            const tokenIdx = s.indexOf(INPUT_TOKEN);
            const before = s.substring(0, tokenIdx);
            // Display all text before the INPUT_TOKEN (prior output + prompt) through appendOut
            // The prompt itself is the last line of `before` (no trailing newline)
            if (before) {
              const lastNl = before.lastIndexOf('\n');
              if (lastNl >= 0) {
                // Output lines before the prompt
                appendOut(before.substring(0, lastNl + 1));
                // Prompt text (no newline — stays on same line as future input)
                const prompt = before.substring(lastNl + 1);
                if (prompt) appendDirectShellText(prompt);
              } else {
                // Entire `before` is the prompt with no preceding newline
                appendDirectShellText(before);
              }
            }
            waitingForUserInput = true;
            try {
              stdinEl.focus();
              stdinEl.select();
            } catch (e) {
              console.warn('Failed to focus stdin:', e);
            }
          } else if (waitingForUserInput && !s.startsWith('[')) {
            // The first line is the echoed user input; any lines after that are regular output
            const nlIdx = s.indexOf('\n');
            const echoLine = nlIdx >= 0 ? s.substring(0, nlIdx) : s.replace(/\n$/, '');
            const remainder = nlIdx >= 0 ? s.substring(nlIdx + 1) : '';
            // Display echo in green
            appendDirectShellText(echoLine + '\n', 'shell-user-input');
            waitingForUserInput = false;
            // Process any remaining output after the echo normally
            if (remainder) appendOut(remainder);
            outputEl.scrollTop = outputEl.scrollHeight;
          } else {
            queueShellOutput(s);
          }
        });
        socket.on('run_artifacts', msg => {
          const artifacts = Array.isArray(msg?.artifacts) ? msg.artifacts : [];
          if (artifacts.length && (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN)) loadFileTree();
        });
        socket.on('finished', () => {
          flushQueuedShellOutput();
          clearExecutionQueueState();
          if (['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) {
            inlineRunHandlers?.onFinished?.();
            inlineRunHandlers = null;
            setRunButtonState(false);
            if (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN) loadFileTree();
            return;
          }
          if (activeRunSource === 'step') {
            _inTraceback = false;
            waitingForUserInput = false;
            setRunButtonState(false);
            window.StepMode?.onRunnerFinished?.();
            if (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN) loadFileTree();
            return;
          }
          _inTraceback = false; // Reset traceback state when process finishes
          waitingForUserInput = false;
          setRunButtonState(false);
          if (exceptionInCurrentRun) {
            showExceptionHelpButton();
          } else {
            hideExceptionHelpButton();
          }
          appendOut('[Process finished]\n');
          // Refresh file browser so files created by the program appear immediately
          if (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN) loadFileTree();
        });
        
        socket.on('teacher_code', (msg) => {
          if (!msg || typeof msg.code !== 'string' || !msg.class_id) return;
          if (msg.class_id !== getCurrentClassContext()?.id) return;
          if (!isStudentViewer()) return;
          queueTeacherStreamCode(msg);
        });
        socket.on('teacher_cursor', (msg) => {
          const previous = pendingTeacherSnapshot;
          if (!isStudentViewer() || !previous || !msg || msg.class_id !== getCurrentClassContext()?.id ||
              msg.snapshotId !== previous.snapshotId) return;
          queueTeacherStreamCode({...previous, ...msg});
        });
        socket.on('teacher_stream_status', handleTeacherStreamStatus);
        socket.on('class_presence_updated', (data) => {
          const classKey = String(data?.classId || '');
          if (!TEACHER_TOKEN || !classKey) return;
          activeStudentsByClass[classKey] = new Set((data.activeStudents || []).map(e => String(e || '').toLowerCase()));
          inQuizStudentsByClass[classKey] = new Set((data.inQuizStudents || []).map(e => String(e || '').toLowerCase()));
          lastSignInByClass[classKey] = data.lastSignInByEmail || {};
          openFilesByClass[classKey] = data.openFilesByEmail || {};
          updateRosterCells(classKey);
        });
        socket.on('coteacher_access_changed', async () => {
          const token = USER_TOKEN || (isCoTeacher() ? TEACHER_TOKEN : '');
          if (!token) return;
          const response = await fetch('/api/auth/me', {headers:{'X-User-Token':token}}).catch(()=>null);
          const data = await response?.json().catch(()=>null);
          if (!data?.ok) return;
          if (isCoTeacher()) {
            document.getElementById('teacherDashboardModal').style.display = 'none';
            await applyAuthLoginPayload({token, user:data.user, role:'student'});
          } else { currentUser=data.user; saveAuthSession(); updateAuthUI(); refreshEagleIDEContext(); }
        });
        socket.on('class_membership_revoked', async (msg) => {
          if (!USER_TOKEN || !currentUser) return;
          const previousClasses = [...studentClasses];
          const removedClass = previousClasses.find(cls => cls?.id === msg?.class_id);
          const refreshed = await loadStudentClassData().then(() => true).catch(() => false);
          if (!refreshed) {
            alert('Your class access may have changed. Please refresh and sign in again if needed.');
          } else if (removedClass) {
            alert(studentClasses.length
              ? `You were removed from ${removedClass.name}.`
              : `You were removed from ${removedClass.name}. You no longer have access to any classes.`);
          } else {
            alert('Your class access was updated by your teacher.');
          }
          renderClassSelector();
          updateAuthUI();
          await loadAssignments();
        });
        socket.on('exam_content_updated',msg=>window.dispatchEvent(new CustomEvent('eagle-exam-content-updated',{detail:msg})));
        socket.on('assignment_workflow_updated', (msg) => {
          const dashboard = document.getElementById('teacherDashboardModal');
          if (TEACHER_TOKEN && dashboard?.style.display === 'flex' && dashboard.querySelector('#dash-reports.active')) {
            window.AssignmentWorkflow?.refreshNotifications?.();
          }
          if (msg?.classId && [currentTeacherClassId, activeAssignmentsClassId, getSelectedStudentClassId()].includes(msg.classId)) {
            if(!window.LabExams?.isActive()){loadAssignments(msg.assignmentId ? [msg.assignmentId] : []);window.LessonPlans?.loadHomePlan?.();window.StudentDashboard?.refreshExams?.();}
          }
        });
        socket.on('classroom_settings_updated', (msg) => {
          if (!msg?.class_id || !msg?.settings) return;
          applyClassSettingsPatch(msg.class_id, msg.settings);
        });
      } catch (e) {
        console.error('Socket.IO initialization failed:', e);
        appendOut('[Socket.IO unavailable - IDE functionality limited]\n');
      }
    } else {
      appendOut('[Socket.IO library not loaded - IDE functionality limited]\n');
    }

    for(const id of ['classSelector','teacherActiveClassSelect','studentActiveClassSelect'])document.getElementById(id)?.addEventListener('change',async event=>{
      if(event.target.value===CLASS_SELECTOR_ADD_OPTION_VALUE){
        window.StudentDashboard?.open?.();
        document.querySelector('#studentDashboardModal [data-view="student-dash-classes"]')?.click();
        document.getElementById('joinClassCodeInput')?.focus();renderClassSelector();return;
      }
      await selectActiveClass(event.target.value);
    });

    function isHtmlRuntimeFile(name) {
      const lower = String(name || '').trim().toLowerCase();
      return lower.endsWith('.html') || lower.endsWith('.htm');
    }

    function makeHtmlRuntimeChannelId() {
      if (window.crypto?.randomUUID) return window.crypto.randomUUID().replace(/[^A-Za-z0-9_-]/g, '');
      return `rt${Date.now()}${Math.random().toString(36).slice(2)}`.replace(/[^A-Za-z0-9_-]/g, '');
    }

    function appendHtmlRuntimeLog(payload) {
      const lvl = String(payload.level || 'info').toUpperCase();
      const msg = String(payload.message || '').trim();
      if (!msg) return;
      appendOut(`[HTML ${lvl}] ${msg}\n`);
    }

    function teardownHtmlRuntimeBroadcast() {
      if (htmlRuntimeCloseMonitor) {
        clearTimeout(htmlRuntimeCloseMonitor);
        htmlRuntimeCloseMonitor = null;
      }
      try {
        if (htmlRuntimeWindow?.channel) htmlRuntimeWindow.channel.close();
      } catch {}
      if (htmlRuntimeWindow) htmlRuntimeWindow.channel = null;
    }

    async function cleanupHtmlRuntimeSession(runtimeId = htmlRuntimeId) {
      const rid = String(runtimeId || '').trim();
      if (!rid) return;
      try {
        await fetch('/api/html-runtime/cleanup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ runtime_id: rid })
        });
      } catch {}
      if (rid === htmlRuntimeId) htmlRuntimeId = '';
    }

    function notifyHtmlRuntimePopup(payload) {
      try {
        htmlRuntimeWindow?.channel?.postMessage(payload);
      } catch {}
    }

    function closeHtmlRuntimeWindow() {
      const runtimeId = htmlRuntimeId;
      notifyHtmlRuntimePopup({ type: 'stop', reason: 'Execution stopped.' });
      try {
        if (htmlRuntimeWindow?.popup && !htmlRuntimeWindow.popup.closed) {
          htmlRuntimeWindow.popup.close();
        } else if (htmlRuntimeWindow && !htmlRuntimeWindow.closed) {
          htmlRuntimeWindow.close();
        }
      } catch {}
      teardownHtmlRuntimeBroadcast();
      htmlRuntimeWindow = null;
      cleanupHtmlRuntimeSession(runtimeId);
    }

    function ordinal(value) {
      const number = Math.max(1, Math.floor(Number(value) || 1));
      const mod100 = number % 100;
      if (mod100 >= 11 && mod100 <= 13) return `${number}th`;
      return `${number}${number % 10 === 1 ? 'st' : number % 10 === 2 ? 'nd' : number % 10 === 3 ? 'rd' : 'th'}`;
    }

    function renderExecutionQueueState() {
      const status = document.getElementById('executionQueueStatus');
      const text = document.getElementById('executionQueueStatusText');
      const cancel = document.getElementById('executionQueueCancelBtn');
      if (!status || !text || !cancel) return;
      if (!executionQueueState) {
        status.hidden = true;
        cancel.disabled = false;
        cancel.textContent = 'Cancel';
        return;
      }
      status.hidden = false;
      text.textContent = executionQueueState.status === 'starting'
        ? 'Starting execution…'
        : `Awaiting execution… (${ordinal(executionQueueState.position)} in line)`;
      cancel.hidden = executionQueueState.status === 'starting';
    }

    function clearExecutionQueueState() {
      executionQueueState = null;
      renderExecutionQueueState();
    }

    function canExecuteCode() {
      const ready = !!socket?.connected && !window.EagleIDE?.connection?.isLost();
      if (!ready) appendOut('[Connection error: check your network connection and keep this tab open until you reconnect.]\n');
      return ready;
    }

    function resetDisconnectedExecution() {
      if (executionQueueState) appendOut('[Queued execution cancelled because the connection closed]\n');
      else if (isProgramRunning) appendOut('[Execution connection lost. Reconnect before running again.]\n');
      clearExecutionQueueState();
      waitingForUserInput = false;
      _inTraceback = false;
      if (['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) {
        inlineRunHandlers?.onOutput?.('[Connection lost. Check your network connection and keep this tab open.]\n');
        inlineRunHandlers?.onFinished?.();
        inlineRunHandlers = null;
      }
      if (activeRunSource === 'step') window.StepMode?.onConnectionLost?.();
      setRunButtonState(false);
    }

    function setRunButtonState(running, source = activeRunSource || 'editor') {
      isProgramRunning = !!running;
      activeRunSource = isProgramRunning ? source : null;
      const runBtn = document.getElementById('runBtn');
      if (!runBtn) {
        notifyRunState();
        refreshEagleIDEContext();
        return;
      }
      if (window.EagleIDE?.connection?.isLost() || !socket?.connected) {
        const sendBtn = document.getElementById('sendBtn');
        if (sendBtn) sendBtn.disabled = true;
        runBtn.disabled = true;
        runBtn.textContent = 'Run ▶';
        runBtn.classList.remove('stop', 'run');
        runBtn.classList.add('run-disabled');
        runBtn.title = 'Reconnect to run code';
        document.getElementById('stepModeBtn')?.setAttribute('disabled', 'disabled');
        notifyRunState();
        refreshEagleIDEContext();
        return;
      }
      const sendBtn = document.getElementById('sendBtn');
      if (sendBtn) sendBtn.disabled = false;
      if (isProgramRunning && executionQueueState) {
        runBtn.textContent = executionQueueState.status === 'starting' ? 'Starting…' : 'Queued…';
        runBtn.disabled = true;
        runBtn.classList.remove('stop', 'run');
        runBtn.classList.add('run-disabled');
        runBtn.title = executionQueueState.status === 'starting'
          ? 'Execution is starting'
          : `Awaiting execution; ${ordinal(executionQueueState.position)} in line`;
        document.getElementById('stepModeBtn')?.setAttribute('disabled', 'disabled');
        renderExecutionQueueState();
        notifyRunState();
        refreshEagleIDEContext();
        return;
      } else if (isProgramRunning && ['notebook', 'diagram', 'lab_report'].includes(activeRunSource)) {
        runBtn.textContent = activeRunSource === 'diagram' ? 'Diagram Running' : activeRunSource === 'lab_report' ? 'Report Running' : 'Notebook Running';
        runBtn.disabled = true;
        runBtn.classList.remove('stop');
        runBtn.classList.add('run-disabled');
      } else if (isProgramRunning && activeRunSource === 'step') {
        runBtn.textContent = 'Tracing…';
        runBtn.disabled = true;
        runBtn.classList.remove('stop');
        runBtn.classList.add('run-disabled');
      } else {
        runBtn.disabled = false;
        runBtn.textContent = isProgramRunning ? 'Stop ⏹' : 'Run ▶';
        runBtn.classList.toggle('stop', isProgramRunning);
        runBtn.classList.remove('run-disabled');
      }
      runBtn.classList.toggle('run', !isProgramRunning);
      runBtn.title = isProgramRunning
        ? (['notebook', 'diagram', 'lab_report'].includes(activeRunSource) ? 'Inline code is running' : (activeRunSource === 'step' ? 'Step Mode is recording this execution' : 'Stop current program'))
        : 'Run current program';
      if (!isProgramRunning) document.getElementById('stepModeBtn')?.removeAttribute('disabled');
      notifyRunState();
      refreshEagleIDEContext();
    }

    function stopCurrentRun() {
      closeHtmlRuntimeWindow();
      if (socket?.connected) socket.emit('stop', {});
      setRunButtonState(false, 'editor');
    }

    function openHtmlRuntimePopupShell() {
      closeHtmlRuntimeWindow();
      if (!('BroadcastChannel' in window)) {
        appendOut('[HTML Runtime] This browser does not support isolated HTML previews.\n');
        return false;
      }
      const channelId = makeHtmlRuntimeChannelId();
      const channel = new BroadcastChannel(`eagle-html-runtime-${channelId}`);
      channel.onmessage = (event) => {
        const payload = event.data || {};
        if (payload.type === 'ready') {
          if (htmlRuntimeWindow) {
            htmlRuntimeWindow.ready = true;
            if (htmlRuntimeWindow.pendingRuntime) {
              htmlRuntimeWindow.channel.postMessage(htmlRuntimeWindow.pendingRuntime);
              htmlRuntimeWindow.pendingRuntime = null;
            }
          }
        } else if (payload.type === 'eagle-html-runtime-log') {
          appendHtmlRuntimeLog(payload);
        } else if (payload.type === 'closed') {
          const closedRuntimeId = String(payload.runtime_id || '');
          if (closedRuntimeId && closedRuntimeId === htmlRuntimeId) cleanupHtmlRuntimeSession(closedRuntimeId);
          teardownHtmlRuntimeBroadcast();
          htmlRuntimeWindow = null;
          setRunButtonState(false);
        }
      };
      htmlRuntimeId = '';
      const popup = window.open(`/api/html-runtime/popup/${encodeURIComponent(channelId)}`, `eagle-html-runtime-${channelId}`, 'popup=yes,width=1100,height=760');
      if (!popup) {
        appendOut('[HTML Runtime] Popup blocked by browser.\n');
        try { channel.close(); } catch {}
        setRunButtonState(false);
        return false;
      }
      htmlRuntimeWindow = { popup, channel, channelId, ready: false, pendingRuntime: null };
      appendOut('[HTML Runtime] Preparing WebView...\n');
      return true;
    }

    function openHtmlRuntimePopup(runtimeData) {
      if (!runtimeData?.runtime_id || !runtimeData?.view_url) {
        appendOut('[HTML Runtime] Invalid runtime response\n');
        notifyHtmlRuntimePopup({ type: 'error', message: 'Invalid runtime response.' });
        setRunButtonState(false);
        return;
      }

      htmlRuntimeId = runtimeData.runtime_id;
      const timeoutSeconds = Number(runtimeData.timeout_seconds || 30);
      if (runtimeData.safety_notice) {
        appendOut(`[HTML Runtime] ${String(runtimeData.safety_notice)}\n`);
      }
      const title = `HTML WebView • ${currentOpenFile?.name || 'index.html'}`;
      if (htmlRuntimeCloseMonitor) clearTimeout(htmlRuntimeCloseMonitor);
      htmlRuntimeCloseMonitor = setTimeout(() => {
        setRunButtonState(false);
        cleanupHtmlRuntimeSession(runtimeData.runtime_id);
      }, Math.max(1000, Math.floor((timeoutSeconds + 5) * 1000)));
      const loadMessage = {
        type: 'load',
        runtime: {
          runtime_id: runtimeData.runtime_id,
          view_url: runtimeData.view_url,
          timeout_seconds: timeoutSeconds,
          allow_popups: !!runtimeData.allow_popups,
          title
        }
      };
      if (htmlRuntimeWindow?.ready) {
        notifyHtmlRuntimePopup(loadMessage);
      } else if (htmlRuntimeWindow) {
        htmlRuntimeWindow.pendingRuntime = loadMessage;
      }
      appendOut('[HTML Runtime] WebView opened.\n');
    }

    window.addEventListener('message', (event) => {
      // Only the actual preview popup on this origin may post runtime logs.
      if (event.origin !== window.location.origin || event.source !== htmlRuntimeWindow?.popup) return;
      const payload = event.data || {};
      if (payload.type !== 'eagle-html-runtime-log') return;
      const lvl = String(payload.level || 'info').toUpperCase();
      const msg = String(payload.message || '').trim();
      if (!msg) return;
      appendOut(`[HTML ${lvl}] ${msg}\n`);
    });

    async function groupRunTarget(fileId) {
      if (currentOpenFile?.groupTeacher) {
        appendOut('[Download the shared file to run it from your workspace.]\n');
        return null;
      }
      const saved = await window.GroupProjects?.flush();
      const project = window.GroupProjects?.runTarget();
      if (!saved || project?.fileId !== fileId) {
        appendOut('[Sync the group file before running.]\n');
        return null;
      }
      return project;
    }

    document.getElementById('runBtn').addEventListener('click', async () => {
      if (!canExecuteCode()) return;
      window.StepMode?.exit?.();
      if (isProgramRunning && activeRunSource !== 'editor') {
        return;
      }
      if (isProgramRunning) {
        stopCurrentRun();
        return;
      }
      // Auto-expand sidebar to show output
      const collapsed = document.body.classList.contains('right-collapsed');
      if (collapsed) {
        document.getElementById('rightEdgeToggleBtn')?.click();
      }
      // Auto-show shell if hidden
      const shellHidden = document.body.classList.contains('shell-hidden');
      if (shellHidden) {
        setRightPaneView('both');
      }
      clearShellOutput();
      clearErrorHighlights();
      _inTraceback = false;      // reset traceback coloring state for new run
      waitingForUserInput = false;
      exceptionInCurrentRun = false;
      lastRunExceptionType = null;
      lastRunExceptionEntry = null;
      hideExceptionHelpButton();
      closeExceptionHelpModal();
      if (currentOpenFile?.name?.toLowerCase().endsWith('.md')) {
        appendOut('[Markdown is a notes file. Use Read Markdown to see the formatted document.]\n');
        return;
      }
      if (csvEditorActive || currentOpenFile?.name?.toLowerCase().endsWith('.json')) {
        appendOut('[Run skipped: data files are edited in the viewer.]\n');
        return;
      }
      if (fileArtifactPreviewActive || (currentOpenFile?.kind && currentOpenFile.kind !== 'text')) {
        appendOut('[Run skipped: images and database files are workspace artifacts, not executable code.]\n');
        return;
      }
      const groupFile = currentOpenFile?.groupFileId;
      if (currentOpenFile?.groupTeacher) {
        appendOut('[Download the shared file to run it from your workspace.]\n');
        return;
      }
      if (isHtmlRuntimeFile(currentOpenFile?.name || '')) {
        if (!groupFile && !currentOpenFile?.path) {
          appendOut('[HTML Runtime] Open an HTML file first.\n');
          return;
        }
        if (!openHtmlRuntimePopupShell()) return;
        setRunButtonState(true, 'editor');
        if (currentOpenFile && (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN)) {
          try {
            if (!await saveCurrentFile() || currentBufferDirty) {
              notifyHtmlRuntimePopup({ type: 'error', message: 'Save did not complete. Check your connection before running HTML.' });
              appendOut('[HTML Runtime Error] Save did not complete; preview was not started.\n');
              setRunButtonState(false);
              return;
            }
          } catch (err) {
            appendOut(`[Warning: could not save "${currentOpenFile.name}" before running: ${err}]\n`);
          }
        }
        try {
          const project = groupFile ? window.GroupProjects?.runTarget() : null;
          if (groupFile && project?.fileId !== groupFile) {
            notifyHtmlRuntimePopup({type:'error', message:'Reopen the group file before starting a preview.'});
            setRunButtonState(false);
            return;
          }
          const res = await fetch('/api/html-runtime/start', {
            method: 'POST',
            headers: fileJsonHeaders(),
            body: JSON.stringify({file_path:currentOpenFile.path, ...(project ? {groupProject:project} : {})})
          });
          const j = await res.json().catch(() => ({}));
          if (!j?.ok) {
            appendOut(`[HTML Runtime Error] ${j?.error || 'Failed to start HTML runtime'}\n`);
            notifyHtmlRuntimePopup({ type: 'error', message: j?.error || 'Failed to start HTML runtime' });
            setRunButtonState(false);
            return;
          }
          openHtmlRuntimePopup(j);
        } catch (err) {
          appendOut('[HTML Runtime Error] Network error while starting HTML runtime.\n');
          notifyHtmlRuntimePopup({ type: 'error', message: 'Network error while starting HTML runtime.' });
          setRunButtonState(false);
        }
        return;
      }
      const project = groupFile ? await groupRunTarget(groupFile) : null;
      if (groupFile && !project) return;
      // Save current file before running Python or JavaScript.
      if (!groupFile && currentOpenFile && (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN)) {
        // The runner receives the current editor buffer directly, so a slow
        // classroom network must not block Run while the same buffer autosaves.
        saveCurrentFile().then(ok => {
          if (!ok) appendOut(`[Warning: could not autosave "${currentOpenFile?.name || 'file'}"; the current code still ran.]\n`);
        }).catch(err => {
          appendOut(`[Warning: could not autosave "${currentOpenFile?.name || 'file'}": ${err?.message || err}]\n`);
        });
      }
      appendOut('[Sending code]\n');
      if (!canExecuteCode()) return;
      setRunButtonState(true, 'editor');
      if (socket) {
        socket.emit('run_code', {
          code: editor.getValue(),
          language: getActiveLanguageInfo().mode,
          user_token: isCoTeacher() ? TEACHER_TOKEN : (USER_TOKEN || ''),
          teacher_token: isCoTeacher() ? '' : (TEACHER_TOKEN || ''),
          wiki_manager_token: WIKI_MANAGER_TOKEN || '',
        admin_token: ADMIN_TOKEN || '',
          class_id: getCurrentClassContext()?.id || '',
          file_path: groupFile ? currentOpenFile.name : (currentOpenFile?.path || ''),
          ...(project ? {groupProject:project} : {})
        });
      } else {
        appendOut('[Error: Cannot run code - Socket.IO not available]\n');
        setRunButtonState(false);
      }
    });
    exceptionHelpBtn?.addEventListener('click', async () => {
      if (!exceptionHelpByName.size) {
        await loadExceptionHelpEntries();
        if (lastRunExceptionType) {
          lastRunExceptionEntry = findExceptionHelpEntry(lastRunExceptionType);
        }
      }
      openExceptionHelpModal();
    });
    document.getElementById('exceptionHelpCloseBtn')?.addEventListener('click', closeExceptionHelpModal);
    exceptionHelpModal?.addEventListener('click', (e) => {
      if (e.target === exceptionHelpModal) closeExceptionHelpModal();
    });
    document.getElementById('executionQueueCancelBtn')?.addEventListener('click', (event) => {
      if (!executionQueueState || !canExecuteCode()) return;
      event.currentTarget.disabled = true;
      event.currentTarget.textContent = 'Cancelling…';
      socket.emit('stop', {});
    });
    setRunButtonState(false);

    function appendShellCommandEcho(line) {
      const prompt = window.ShellCommands?.getPromptDisplay?.() || '$ ';
      appendDirectShellText(prompt + line + '\n', 'shell-user-input');
    }

    async function runFileFromShell(item, language) {
      if (isProgramRunning || !item?.path || !canExecuteCode()) return false;
      const shellHidden = document.body.classList.contains('shell-hidden');
      if (shellHidden) setRightPaneView('both');
      clearShellOutput();
      clearErrorHighlights();
      _inTraceback = false;
      waitingForUserInput = false;
      exceptionInCurrentRun = false;
      lastRunExceptionType = null;
      lastRunExceptionEntry = null;
      hideExceptionHelpButton();
      closeExceptionHelpModal();
      const filePath = _normalizeTreePath(item.path);
      let code = '';
      try {
        const res = await fetchWithDeadline('/api/files/read?path=' + encodeURIComponent(filePath), { headers: fileAuthHeaders() });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) {
          appendOut(`[Error: could not read "${item.name}"]\n`);
          return false;
        }
        code = j.content || '';
      } catch {
        appendOut('[Error: network error while reading file]\n');
        return false;
      }
      appendOut(`[Running ${item.name}]\n`);
      if (isProgramRunning || !canExecuteCode()) return false;
      setRunButtonState(true, 'editor');
      socket.emit('run_code', {
        code,
        language: language === 'javascript' ? 'javascript' : 'python',
        user_token: isCoTeacher() ? TEACHER_TOKEN : (USER_TOKEN || ''),
        teacher_token: isCoTeacher() ? '' : (TEACHER_TOKEN || ''),
        wiki_manager_token: WIKI_MANAGER_TOKEN || '',
        admin_token: ADMIN_TOKEN || '',
        class_id: getCurrentClassContext()?.id || '',
        file_path: filePath,
      });
      return true;
    }

    function handleShellItemDeleted(item) {
      applyFilePathChange(item.path, null);
    }

    function shellCommandModeActive() {
      return !!window.ShellCommands?.shouldHandle?.(isProgramRunning, waitingForUserInput);
    }

    async function sendInput(){
      if (window.EagleIDE?.connection?.isLost()) return;
      const v = stdinEl.value ?? '';
      stdinEl.value = '';
      if (isProgramRunning && waitingForUserInput) {
        if (socket?.connected) socket.emit('send_input', { data: v });
        return;
      }
      if (shellCommandModeActive()) {
        if (String(v).trim()) appendShellCommandEcho(v);
        await window.ShellCommands.handle(v);
        return;
      }
      if (isProgramRunning) {
        appendOut('[Input ignored: program is running]\n');
        return;
      }
      if (socket?.connected) socket.emit('send_input', { data: v });
    }
    document.getElementById('sendBtn').addEventListener('click', sendInput);
    stdinEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendInput();
      }
    });

    // Clear error highlights button
    document.getElementById('clearErrorsBtn').addEventListener('click', () => {
      clearErrorHighlights();
    });

    // ---- Theme toggle (light / dark mode) ----
    (function(){
      const THEME_KEY = 'ide-theme';
      const btn = document.getElementById('themeToggleBtn');
      let isLight = false;
      try { isLight = localStorage.getItem(THEME_KEY) === 'light'; } catch {}

      function applyTheme() {
        const configLoaded = !!currentConfig;
        const useSolidBackground = !!currentConfig?.ide_solid_background_enabled;
        const solidBackgroundColor = currentConfig?.ide_solid_background_color || '#101827';
        const lightBackground = currentConfig?.ide_background_light_url || '/api/background';
        const darkBackground = currentConfig?.ide_background_dark_url || '/api/background_dark';
        document.body.classList.toggle('ide-solid-background', useSolidBackground);
        document.documentElement.style.setProperty('--ide-solid-background-color', solidBackgroundColor);
        if (isLight) {
          document.body.classList.add('light-mode');
          document.documentElement.style.setProperty('--theme-bg-image', configLoaded && !useSolidBackground ? `url("${lightBackground}")` : 'none');
          btn.textContent = '☀️';
        } else {
          document.body.classList.remove('light-mode');
          document.documentElement.style.setProperty('--theme-bg-image', configLoaded && !useSolidBackground ? `url("${darkBackground}")` : 'none');
          btn.textContent = '🌙';
        }
        // Clear any inline backgroundImage so the CSS variable takes effect
        document.body.style.backgroundImage = '';
        // Follow the page only when no explicit editor palette was selected.
        const cmTheme = isLight ? 'default' : 'monokai';
        try {
          if (window.EagleEditorAppearance) window.EagleEditorAppearance.applyAll();
          else document.querySelectorAll('.CodeMirror').forEach(w => {
            if (w.CodeMirror) { w.CodeMirror.setOption('theme', cmTheme); w.CodeMirror.refresh(); }
          });
        } catch {}
        try { localStorage.setItem(THEME_KEY, isLight ? 'light' : 'dark'); } catch {}
      }

      applyTheme();
      btn.addEventListener('click', () => { isLight = !isLight; applyTheme(); });
      window.addEventListener('eagle-backgrounds-updated', applyTheme);
    })();

    // Tabs switching (refresh leaderboard when opening Challenge)
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
        btn.classList.add('active'); document.getElementById(btn.dataset.tab).classList.add('active');
        if (btn.dataset.tab === 'aiChallengeTab') refreshLeaderboard();
        if (btn.dataset.tab === 'assignmentTab') loadAssignments();
      });
    });

    async function loadConfig(){
      const notesView = document.getElementById('notesView');
      if (notesView && !notesView.innerHTML.trim()) {
        notesView.innerHTML = '<div class="skeleton" style="height:80px;margin:12px;"></div>';
      }
      const res = await fetch('/api/config'); const j = await res.json().catch(()=>({}));
      if (j?.ok) { currentConfig = j.data; applyConfig(currentConfig); }
    }

    function renderHomeContent(htmlContent) {
      const view = document.getElementById('notesView');
      if (!view) return;
      if (window.DOMPurify) {
        view.innerHTML = DOMPurify.sanitize(htmlContent || '');
      } else {
        view.textContent = htmlContent || '';
      }
    }

    function applyConfig(cfg){
      if (!cfg) return;
      renderHomeContent(cfg.notes_html || '');

      // Apply page title and top bar color
      if (cfg.page_title) {
        document.title = cfg.page_title;
        document.querySelector('.topbar .brand div:first-child').textContent = cfg.page_title.split('(')[0].trim();
      }
      if (cfg.topbar_color) {
        document.documentElement.style.setProperty('--theme-topbar', cfg.topbar_color);
      }
      document.documentElement.style.setProperty(
        '--wiki-home-bg-image',
        `url("${cfg.home_background_url || '/api/home-background'}")`,
      );
      window.dispatchEvent(new CustomEvent('eagle-backgrounds-updated'));

      const iframe = document.getElementById('lessonFrame');
      const localDiv = document.getElementById('lessonLocal');
      const urlIn = document.getElementById('lessonUrlInput');
      const useLocal = document.getElementById('lessonUseLocal');
      if (urlIn) urlIn.value = cfg.lesson_url || '';
      if (useLocal) useLocal.checked = !!cfg.lesson_use_local;
      if (document.getElementById('wikiEmbeddedReader')) {
        if (iframe) iframe.style.display = 'none';
        if (localDiv) localDiv.style.display = 'none';
      } else if (cfg.lesson_use_local){
        iframe.style.display = 'none'; localDiv.style.display = 'block';
        localDiv.innerHTML = cfg.lesson_html || '<p>(No local lesson content yet)</p>';
      } else {
        localDiv.style.display = 'none'; iframe.style.display = 'block'; iframe.src = cfg.lesson_url || '';
      }

      const enabled = !!cfg.ai_explainer_enabled;
      const tExplain = document.getElementById('aiTabBtn');
      const tChal = document.getElementById('aiChallengeTabBtn');
      const tAssist = document.getElementById('assistantTabBtn');
      if (tExplain) tExplain.style.display = enabled ? '' : 'none';
      if (tChal) tChal.style.display = enabled ? '' : 'none';
      if (tAssist) tAssist.style.display = enabled ? '' : 'none';

      const aiEnabledBox = document.getElementById('aiEnabled');
      if (aiEnabledBox) aiEnabledBox.checked = enabled;
      const u = document.getElementById('aiUrlInput'); if (u) u.value = cfg.ai_ollama_url || '';
      const m = document.getElementById('aiModelInput'); if (m) m.value = cfg.ai_model || 'gemma3:4b';
      const ap = document.getElementById('assistantPromptInput'); if (ap) ap.value = cfg.ai_assistant_preprompt || '';
      const eagleLabNav = document.getElementById('eagleLabViewBtn');
      if (eagleLabNav) eagleLabNav.hidden = !ADMIN_TOKEN && !window.EagleLabAccess?.get?.().available;
      window.EagleLabAccess?.refresh?.(cfg);
      window.EagleLab?.applyConfig?.(cfg);
      applyClassTabVisibility();
      refreshEagleIDEContext();
    }
    async function saveConfig(partial){
      try {
        const headers = {'Content-Type':'application/json'};
        if (ADMIN_TOKEN) headers['X-Admin-Token'] = ADMIN_TOKEN;
        const res = await fetch('/api/config/save', { method:'POST', headers, body:JSON.stringify({data: partial}) });
        const j = await res.json().catch(()=>({}));
        if (!res.ok || !j?.ok){
          const result = { ok: false, error: j?.error || 'Save failed' };
          alert(result.error);
          return result;
        }
        currentConfig = {...(currentConfig||{}), ...(j.data || partial)};
        return j;
      } catch {
        const result = { ok: false, error: 'Network error while saving settings.' };
        alert(result.error);
        return result;
      }
    }
    // Feature modules loaded after app-core share this request instead of each
    // issuing their own /api/config fetch during startup.
    window.EagleIDE.configReady = loadConfig().catch(() => null);

    (function initEditorControls() {
      const MIN_FONT_SIZE = 12;
      const MAX_FONT_SIZE = 50;
      const DEFAULT_FONT_SIZE = 14;
      const FONT_KEY = 'eagleide-font-size';
      const SHELL_FONT_KEY = 'eagleide-shell-font-size';
      const AUTOCOMPLETE_KEY = 'eagleide-autocomplete';
      const fontRange = document.getElementById('fontRange');
      const fontVal = document.getElementById('fontVal');
      const shellFontRange = document.getElementById('shellFontRange');
      const shellFontVal = document.getElementById('shellFontVal');
      const autocompleteBtn = document.getElementById('autocompleteBtn');
      let autocompleteEnabled = true;
      let fontFrame = 0;

      const clampFontSize = (value) => Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, parseInt(value, 10) || DEFAULT_FONT_SIZE));
      function applyFontSize(value, persist = true) {
        const next = clampFontSize(value);
        fontRange.value = String(next);
        fontVal.textContent = String(next);
        if (fontFrame) cancelAnimationFrame(fontFrame);
        fontFrame = requestAnimationFrame(() => {
          document.documentElement.style.setProperty('--cm-font-size', `${next}px`);
          refreshEditors();
        });
        if (persist) {
          try { localStorage.setItem(FONT_KEY, String(next)); } catch {}
        }
      }

      function applyShellFontSize(value, persist = true) {
        const next = clampFontSize(value);
        shellFontRange.value = String(next);
        shellFontVal.textContent = String(next);
        document.documentElement.style.setProperty('--shell-font-size', `${next}px`);
        if (persist) {
          try { localStorage.setItem(SHELL_FONT_KEY, String(next)); } catch {}
        }
      }

      function applyAutocomplete(enabled, persist = true) {
        autocompleteEnabled = !!enabled;
        window.toggleEagleCompletion?.(autocompleteEnabled);
        autocompleteBtn.textContent = `Auto ${autocompleteEnabled ? 'On' : 'Off'}`;
        if (persist) {
          try { localStorage.setItem(AUTOCOMPLETE_KEY, autocompleteEnabled ? '1' : '0'); } catch {}
        }
      }

      try {
        applyFontSize(localStorage.getItem(FONT_KEY) || fontRange.value, false);
        applyShellFontSize(localStorage.getItem(SHELL_FONT_KEY) || shellFontRange.value, false);
        applyAutocomplete(localStorage.getItem(AUTOCOMPLETE_KEY) !== '0', false);
      } catch {
        applyFontSize(fontRange.value, false);
        applyShellFontSize(shellFontRange.value, false);
        applyAutocomplete(true, false);
      }

      fontRange.addEventListener('input', (e) => applyFontSize(e.target.value));
      shellFontRange.addEventListener('input', (e) => applyShellFontSize(e.target.value));
      autocompleteBtn.addEventListener('click', () => applyAutocomplete(!autocompleteEnabled));
      document.getElementById('languageSelector')?.addEventListener('change', () => syncEditorLanguage());
      syncEditorLanguage();
    })();

    // ---- Layout controls (sidebar toggle + splitters) ----
    function syncRightPaneView() {
      const viewButton = document.getElementById('paneViewBtn');
      const label = document.getElementById('paneViewLabel');
      const shellHidden = document.body.classList.contains('shell-hidden');
      const resourcesHidden = document.body.classList.contains('resources-collapsed');
      const view = shellHidden ? 'resources' : (resourcesHidden ? 'shell' : 'both');
      if (label) label.textContent = { both: 'Both', shell: 'Shell', resources: 'Resources' }[view];
      if (viewButton) {
        const titles = {
          both: 'Showing shell and resources. Click to show only the shell.',
          shell: 'Showing only the shell. Click to show only resources.',
          resources: 'Showing only resources. Click to show shell and resources.'
        };
        viewButton.title = titles[view];
        viewButton.setAttribute('aria-label', titles[view]);
        viewButton.setAttribute('data-view', view);
      }
    }

    function setRightPaneView(view, persist = true) {
      document.body.classList.toggle('shell-hidden', view === 'resources');
      document.body.classList.toggle('resources-collapsed', view === 'shell');
      syncRightPaneView();
      if (persist) {
        try {
          localStorage.setItem('eagleide-shell-hidden', view === 'resources' ? '1' : '0');
          localStorage.setItem('eagleide-resources-collapsed', view === 'shell' ? '1' : '0');
        } catch {}
      }
      window.EagleIDE?.layout?.refreshEditors?.();
    }

    (function initLayoutControls() {
      const root = document.documentElement;
      const outer = document.getElementById('outer');
      const rightstack = document.getElementById('rightstack');
      const hsplitter = document.getElementById('hsplitter');
      const vsplitter = document.getElementById('vsplitter');
      const editorContentStack = document.getElementById('editorContentStack');
      const editorStreamSplitter = document.getElementById('editorStreamSplitter');
      const teacherPaneToggleBtn = document.getElementById('teacherPaneToggleBtn');
      const rightEdgeToggleBtn = document.getElementById('rightEdgeToggleBtn');
      const paneViewBtn = document.getElementById('paneViewBtn');
      const paneControls = document.getElementById('rightPaneControls');
      const workspaceControls = document.querySelector('.workspace-floating-controls');
      const RIGHT_COLLAPSE_KEY = 'eagleide-right-collapsed';
      const RESOURCES_COLLAPSE_KEY = 'eagleide-resources-collapsed';
      const LEFT_WIDTH_KEY = 'eagleide-left-width';
      const SHELL_SIZE_KEY = 'eagleide-shell-size';
      const EDITOR_HEIGHT_KEY = 'eagleide-editor-height';
      const SHELL_WIDTH_KEY = 'eagleide-shell-width';
      const horizontalLayout = () => document.body.classList.contains('workspace-horizontal');

      const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

      function setLeftWidth(percent, persist = true) {
        const normalized = clamp(percent, 20, 80);
        root.style.setProperty(horizontalLayout() ? '--editor-height' : '--left-width', `${normalized}%`);
        hsplitter?.setAttribute('aria-valuenow', String(Math.round(normalized)));
        window.EagleIDE?.layout?.refreshEditors?.();
        if (persist) {
          try { localStorage.setItem(horizontalLayout() ? EDITOR_HEIGHT_KEY : LEFT_WIDTH_KEY, String(normalized)); } catch {}
        }
      }

      function setShellSize(percent, persist = true) {
        const normalized = clamp(percent, 15, 75);
        root.style.setProperty(horizontalLayout() ? '--shell-width' : '--shell-size', `${normalized}%`);
        vsplitter?.setAttribute('aria-valuenow', String(Math.round(normalized)));
        if (persist) {
          try { localStorage.setItem(horizontalLayout() ? SHELL_WIDTH_KEY : SHELL_SIZE_KEY, String(normalized)); } catch {}
        }
      }

      function applyRightSidebarState(collapsed, persist = true) {
        document.body.classList.toggle('right-collapsed', collapsed);
        if (rightEdgeToggleBtn) {
          const hadFocus = document.activeElement === rightEdgeToggleBtn;
          // Share the editor's control row when closed so the reopen arrow cannot cover Files/Editor.
          const host = collapsed ? workspaceControls : paneControls;
          if (host) host.appendChild(rightEdgeToggleBtn);
          rightEdgeToggleBtn.textContent = horizontalLayout() ? (collapsed ? '▲' : '▼') : (collapsed ? '◀' : '▶');
          rightEdgeToggleBtn.title = collapsed ? 'Show shell and resources panes' : 'Hide shell and resources panes';
          rightEdgeToggleBtn.setAttribute('aria-label', rightEdgeToggleBtn.title);
          rightEdgeToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
          if (hadFocus) rightEdgeToggleBtn.focus({ preventScroll: true });
        }
        if (persist) {
          try { localStorage.setItem(RIGHT_COLLAPSE_KEY, collapsed ? '1' : '0'); } catch {}
        }
        window.EagleIDE?.layout?.refreshEditors?.();
      }

      if (rightEdgeToggleBtn) {
        rightEdgeToggleBtn.addEventListener('click', () => {
          const collapsed = !document.body.classList.contains('right-collapsed');
          applyRightSidebarState(collapsed);
        });
      }
      paneViewBtn?.addEventListener('click', () => {
        const current = document.body.classList.contains('shell-hidden') ? 'resources'
          : (document.body.classList.contains('resources-collapsed') ? 'shell' : 'both');
        setRightPaneView({ both: 'shell', shell: 'resources', resources: 'both' }[current]);
      });

      function syncOrientation() {
        hsplitter?.setAttribute('aria-orientation', horizontalLayout() ? 'horizontal' : 'vertical');
        vsplitter?.setAttribute('aria-orientation', horizontalLayout() ? 'vertical' : 'horizontal');
        let left = NaN, shell = NaN;
        try {
          left = parseFloat(localStorage.getItem(horizontalLayout() ? EDITOR_HEIGHT_KEY : LEFT_WIDTH_KEY));
          shell = parseFloat(localStorage.getItem(horizontalLayout() ? SHELL_WIDTH_KEY : SHELL_SIZE_KEY));
        } catch {}
        setLeftWidth(Number.isFinite(left) ? left : (horizontalLayout() ? 55 : 50), false);
        setShellSize(Number.isFinite(shell) ? shell : (horizontalLayout() ? 50 : 35), false);
        applyRightSidebarState(document.body.classList.contains('right-collapsed'), false);
      }
      window.EagleIDE?.layout?.onOrientationChange?.(syncOrientation);
      syncOrientation();
      try {
        const storedTeacherPane = parseFloat(localStorage.getItem(TEACHER_PANE_SIZE_KEY) || '');
        if (Number.isFinite(storedTeacherPane)) setTeacherPaneSize(storedTeacherPane, false);
        applyRightSidebarState(localStorage.getItem(RIGHT_COLLAPSE_KEY) === '1', false);
        const view = localStorage.getItem('eagleide-shell-hidden') === '1' ? 'resources'
          : (localStorage.getItem(RESOURCES_COLLAPSE_KEY) === '1' ? 'shell' : 'both');
        setRightPaneView(view, false);
      } catch {
        applyRightSidebarState(false, false);
        setRightPaneView('both', false);
        setTeacherPaneSize(50, false);
      }

      teacherPaneToggleBtn?.addEventListener('click', () => {
        if (!teacherPaneEnabled) return;
        setTeacherPaneOpen(!teacherPaneOpen);
      });
      document.getElementById('teacherStreamFollowBtn')?.addEventListener('click', () => {
        setTeacherStreamFollowing(!teacherStreamFollowing);
      });
      document.getElementById('teacherStreamFallback')?.addEventListener('scroll', () => centerTeacherStream());

      function attachPointerDrag(element, canStart, onMove) {
        if (!element) return;
        element.addEventListener('pointerdown', (event) => {
          if (!canStart() || !event.isPrimary || event.button !== 0) return;
          event.preventDefault();
          const pointerId = event.pointerId;
          document.body.classList.add('workspace-resizing');
          try { element.setPointerCapture(pointerId); } catch (err) { console.debug('Pointer capture unavailable:', err); }
          const move = (moveEvent) => {
            if (moveEvent.pointerId === pointerId) onMove(moveEvent);
          };
          const up = (upEvent) => {
            if (upEvent.pointerId != null && upEvent.pointerId !== pointerId) return;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            window.removeEventListener('blur', up);
            element.removeEventListener('lostpointercapture', up);
            try { element.releasePointerCapture(pointerId); } catch (err) { console.debug('Pointer release unavailable:', err); }
            document.body.classList.remove('workspace-resizing');
            window.EagleIDE?.layout?.refreshEditors?.();
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
          window.addEventListener('pointercancel', up);
          window.addEventListener('blur', up);
          element.addEventListener('lostpointercapture', up);
        }, { passive: false });
      }

      function attachKeyboardResize(element, variable, setter, min, max, defaultValue, reversed = false) {
        if (!element) return;
        element.tabIndex = 0;
        element.setAttribute('aria-label', element.title || 'Resize panel');
        element.setAttribute('aria-valuemin', String(min));
        element.setAttribute('aria-valuemax', String(max));
        const currentDefault = () => typeof defaultValue === 'function' ? defaultValue() : defaultValue;
        const currentValue = () => parseFloat(getComputedStyle(root).getPropertyValue(typeof variable === 'function' ? variable() : variable)) || currentDefault();
        element.setAttribute('aria-valuenow', String(Math.round(currentValue())));
        element.addEventListener('keydown', (event) => {
          const horizontal = element.getAttribute('aria-orientation') === 'horizontal';
          const decrease = horizontal ? 'ArrowUp' : 'ArrowLeft';
          const increase = horizontal ? 'ArrowDown' : 'ArrowRight';
          let next;
          if (event.key === 'Home') next = min;
          else if (event.key === 'End') next = max;
          else if (event.key === decrease || event.key === increase) {
            const direction = (event.key === increase ? 1 : -1) * (reversed ? -1 : 1);
            next = currentValue() + direction * (event.shiftKey ? 10 : 2);
          } else return;
          event.preventDefault();
          setter(next);
        });
        element.addEventListener('dblclick', () => setter(currentDefault()));
      }

      attachKeyboardResize(hsplitter, () => horizontalLayout() ? '--editor-height' : '--left-width', setLeftWidth, 20, 80, () => horizontalLayout() ? 55 : 50);
      attachKeyboardResize(vsplitter, () => horizontalLayout() ? '--shell-width' : '--shell-size', setShellSize, 15, 75, () => horizontalLayout() ? 50 : 35);
      attachKeyboardResize(editorStreamSplitter, '--teacher-pane-size', setTeacherPaneSize, 25, 70, 50, true);

      attachPointerDrag(hsplitter,
        () => !document.body.classList.contains('right-collapsed'),
        (moveEvent) => {
          const rect = outer.getBoundingClientRect();
          const length = horizontalLayout() ? rect.height : rect.width;
          if (!length) return;
          const next = ((horizontalLayout() ? moveEvent.clientY - rect.top : moveEvent.clientX - rect.left) / length) * 100;
          setLeftWidth(next);
        }
      );

      attachPointerDrag(vsplitter,
        () => !document.body.classList.contains('shell-hidden'),
        (moveEvent) => {
          const rect = rightstack.getBoundingClientRect();
          const length = horizontalLayout() ? rect.width : rect.height;
          if (!length) return;
          const next = ((horizontalLayout() ? moveEvent.clientX - rect.left : moveEvent.clientY - rect.top) / length) * 100;
          setShellSize(next);
        }
      );

      attachPointerDrag(editorStreamSplitter,
        () => !!teacherPaneEnabled && !!teacherPaneOpen && !!editorContentStack,
        (moveEvent) => {
          const rect = editorContentStack.getBoundingClientRect();
          const relativeY = moveEvent.clientY - rect.top;
          if (!rect.height) return;
          const bottomPercent = ((rect.height - relativeY) / rect.height) * 100;
          setTeacherPaneSize(bottomPercent);
          try { window.eagleEditor?.refresh?.(); } catch {}
          try { teacherEditor?.refresh?.(); } catch {}
        }
      );
    })();

    // ---- Login UI ----
    function updateLoginModeUI(clearError = true) {
      const reg = document.getElementById('registerSection');
      const btn = document.getElementById('toggleRegisterBtn');
      const submit = document.getElementById('loginSubmitBtn');
      const title = document.getElementById('loginModalTitle');
      if (reg) reg.style.display = registerMode ? 'block' : 'none';
      if (btn) btn.textContent = registerMode ? 'Back to Sign In' : 'Create Student Account';
      if (submit) submit.textContent = registerMode ? 'Create Account' : 'Sign In';
      if (title) title.textContent = registerMode ? 'Create Student Account' : 'Sign In';
      const err = document.getElementById('authError');
      if (err && clearError) err.textContent = '';
    }

    function openLoginModal() {
      registerMode = false;
      updateLoginModeUI();
      document.getElementById('loginModal').style.display = 'flex';
    }

    function closeLoginModal() {
      document.getElementById('loginModal').style.display = 'none';
    }

    document.getElementById('wikiManagerAccountBtn')?.addEventListener('click', () => {
      if (WIKI_MANAGER_TOKEN) document.getElementById('wikiManagerAccountModal').style.display = 'flex';
    });
    document.getElementById('wikiManagerAccountClose')?.addEventListener('click', () => {
      document.getElementById('wikiManagerAccountModal').style.display = 'none';
    });
    document.getElementById('wikiManagerPasswordForm')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget, status = form.querySelector('[role="status"]');
      const payload = Object.fromEntries(new FormData(form)), token = WIKI_MANAGER_TOKEN;
      if (!token) return;
      if (payload.newPassword !== payload.confirmPassword) { status.textContent = 'Passwords do not match.'; return; }
      form.querySelector('button').disabled = true;
      try {
        const response = await fetch('/api/wiki-manager/change-password', {method:'POST', headers:{'Content-Type':'application/json','X-Wiki-Manager-Token':token},body:JSON.stringify(payload)});
        const result = await response.json();
        if (WIKI_MANAGER_TOKEN !== token) return;
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not change password.');
        form.reset(); status.textContent = 'Password updated.';
      } catch (error) { if (WIKI_MANAGER_TOKEN === token) status.textContent = error.message; }
      finally { form.querySelector('button').disabled = false; }
    });

    function isCoTeacher() { return !!currentTeacher?.is_coteacher; }

    function openProfileEditor(user, endpoint, headers, afterSave) {
      const modal = document.createElement('div'); modal.className = 'modal'; modal.style.display = 'flex';
      modal.innerHTML = `<form class="modal-content profile-editor" role="dialog" aria-modal="true" aria-label="Edit profile">
        <h3>Edit profile</h3><label>First name<input name="first_name" value="${escapeHtml(user.first_name ?? user.name ?? '')}" maxlength="120" required autocomplete="given-name"></label>
        <label>Last name<input name="last_name" value="${escapeHtml(user.last_name || '')}" maxlength="120" autocomplete="family-name"></label>
        <label>Student ID number<input name="student_id" value="${escapeHtml(user.student_id || '')}" maxlength="64"></label>
        <p role="status"></p><div class="modal-actions"><button class="btn secondary" type="button" data-cancel>Cancel</button><button class="btn run" type="submit">Save profile</button></div></form>`;
      document.body.append(modal);
      const form=modal.querySelector('form'), status=modal.querySelector('[role="status"]');
      modal.querySelector('[data-cancel]').onclick=()=>modal.remove();
      modal.onkeydown=event=>{if(event.key==='Escape') modal.remove();};
      form.onsubmit=async event=>{
        event.preventDefault(); const button=form.querySelector('[type="submit"]'); button.disabled=true;
        try {
          const data=Object.fromEntries(new FormData(form)); if(user.email) data.email=user.email;
          const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
          const result=await response.json(); if(!response.ok||!result.ok) throw new Error(result.error||'Could not save profile');
          await afterSave?.(result); modal.remove();
        } catch(error) { status.textContent=error.message; } finally {button.disabled=false;}
      };
      form.querySelector('input').focus();
    }
    document.querySelectorAll('.profile-edit-btn').forEach(button=>button.onclick=()=>{
      const user=currentUser||currentTeacher;
      if(!user) return;
      openProfileEditor(user,'/api/auth/profile',fileAuthHeaders(), result=>{
        if(currentUser) currentUser=result.user;
        if(currentTeacher) currentTeacher={...result.user,role:'teacher',is_coteacher:isCoTeacher()};
        saveAuthSession();updateAuthUI();window.EagleIDE?.emitContextChanged?.();
      });
    });
    document.getElementById('coteacherModeBtn').onclick=async()=>{
      if(!await saveCurrentFile()) return alert('Save your current file before switching dashboards.');
      const co=isCoTeacher(), token=co?TEACHER_TOKEN:USER_TOKEN;
      try {
        const res=await fetch('/api/auth/me',{headers:{[co?'X-User-Token':'X-Teacher-Token']:token}});
        const data=await res.json(); if(!res.ok||!data.ok) throw new Error(data.error||'CoTeacher access is unavailable');
        await applyAuthLoginPayload({role:co?'student':'teacher',token,user:data.user});
        if(!co) openTeacherDashboard('dash-reports');
        else document.getElementById('teacherDashboardModal').style.display='none';
      } catch(error) {alert(error.message);}
    };

    function updateAuthUI({ refreshClasses = true } = {}) {
      window.TeacherAssignments?.setScope(JSON.stringify(assignmentManagerHeaders()));
      window.AssignmentWorkflow?.setNotificationAccess?.(!!TEACHER_TOKEN && !isCoTeacher());
      const guestBadge = document.getElementById('guestBadge');
      const rightEdgeToggleBtn = document.getElementById('rightEdgeToggleBtn');
      const loginBtn = document.getElementById('loginBtn');
      const signOutBtn = document.getElementById('signOutBtn');
      const workspaceSwitchBtn = document.getElementById('workspaceSwitchBtn');
      const adminSettingsBtn = document.getElementById('adminSettingsBtn');
      const adminUsersBtn = document.getElementById('adminUsersBtn');
      const serverHealthBtn = document.getElementById('serverHealthBtn');
      const streamingToggleBtn = document.getElementById('streamingToggleBtn');
      const modeWrap = document.getElementById('modeSelectorWrap');
      const isLoggedIn = isAuthenticated();
      document.body.classList.toggle('guest-mode', !isLoggedIn);
      document.body.classList.toggle('guest-workspace', guestWorkspace());
      document.body.classList.toggle('admin-owner', !!ADMIN_TOKEN);
      guestBadge.style.display = isLoggedIn ? 'none' : '';
      if (modeWrap) modeWrap.style.display = isLoggedIn ? 'none' : 'inline-flex';
      if (rightEdgeToggleBtn) rightEdgeToggleBtn.style.display = isLoggedIn ? 'flex' : 'none';
      if (workspaceSwitchBtn) workspaceSwitchBtn.style.display = isLoggedIn ? '' : 'none';
      if (!isLoggedIn) {
        if (document.body.classList.contains('right-collapsed')) rightEdgeToggleBtn?.click();
        setRightPaneView('both', false);
        hideFileBrowser();
      }
      // Toggle sign-in/sign-out buttons
      if (isLoggedIn) {
        loginBtn.style.display = 'none';
        const accountName = (currentUser?.name || currentTeacher?.name || currentUser?.email || currentTeacher?.email || 'Admin').trim();
        if (signOutBtn) {
          signOutBtn.style.display = '';
          signOutBtn.title = `Sign out (${accountName})`;
        }
      } else {
        loginBtn.style.display = '';
        loginBtn.textContent = 'Sign In';
        loginBtn.title = 'Sign in';
        if (signOutBtn) signOutBtn.style.display = 'none';
      }
      document.getElementById('wikiManagerAccountBtn').style.display = WIKI_MANAGER_TOKEN ? '' : 'none';
      adminSettingsBtn.style.display = ADMIN_TOKEN ? '' : 'none';
      adminSettingsBtn.title = 'Admin Settings';
      const teacherDashboardBtn = document.getElementById('teacherDashboardBtn');
      if (teacherDashboardBtn) teacherDashboardBtn.style.display = TEACHER_TOKEN ? '' : 'none';
      const studentDashboardBtn = document.getElementById('studentDashboardBtn');
      if (studentDashboardBtn) {
        const showStudentDash = !!(USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN);
        studentDashboardBtn.style.display = showStudentDash ? '' : 'none';
      }
      if (adminUsersBtn) adminUsersBtn.style.display = ADMIN_TOKEN ? '' : 'none';
      if (serverHealthBtn) serverHealthBtn.style.display = ADMIN_TOKEN ? '' : 'none';
      const roleMenuBtn = document.getElementById('roleMenuBtn');
      if (roleMenuBtn) roleMenuBtn.style.display = isLoggedIn ? '' : 'none';
      streamingToggleBtn.style.display = TEACHER_TOKEN && !isCoTeacher() ? '' : 'none';
      const coButton=document.getElementById('coteacherModeBtn');
      coButton.hidden=!isCoTeacher() && !(currentUser?.coteacher_class_ids?.length);
      coButton.textContent=isCoTeacher()?'Return to student dashboard':'CoTeacher dashboard';
      if (!TEACHER_TOKEN) {
        setTeacherStreamingEnabled(false);
      } else {
        updateStreamingToggleButton();
      }
      syncEditorBridge();
      updateEditorOverlay();
      renderClassSelector();
      if (typeof window.afterAuthUiUpdate === "function") window.afterAuthUiUpdate({ refreshClasses });
      refreshEagleIDEContext();
      window.ClassroomSignals?.onAuthChanged?.();
      window.StudentNotebook?.onAuthChanged?.();
      window.StudentDashboard?.onAuthChanged?.();
      window.AdminCleanup?.onAuthChanged?.();
      window.AdminBackups?.onAuthChanged?.();
      updateSendFileButtonVisibility();
      if (TEACHER_TOKEN) startTeacherClassroomPolling();
      else stopTeacherClassroomPolling();
    }

    let _teacherClassroomPoll = null;
    function startTeacherClassroomPolling() {
      stopTeacherClassroomPolling();
      if (!TEACHER_TOKEN || isCoTeacher()) return;
      _teacherClassroomPoll = setInterval(() => {
        if (!TEACHER_TOKEN || document.hidden) return;
        window.ClassroomSignals?.loadTeacherSignals?.();
      }, 30000);
    }
    function stopTeacherClassroomPolling() {
      if (_teacherClassroomPoll) {
        clearInterval(_teacherClassroomPoll);
        _teacherClassroomPoll = null;
      }
    }

    function formatDuration(totalSeconds) {
      const s = Math.max(0, Number(totalSeconds) || 0);
      const days = Math.floor(s / 86400);
      const hours = Math.floor((s % 86400) / 3600);
      const mins = Math.floor((s % 3600) / 60);
      if (days > 0) return `${days}d ${hours}h ${mins}m`;
      if (hours > 0) return `${hours}h ${mins}m`;
      return `${mins}m`;
    }

    function renderServerHealthFeed(alerts) {
      const feed = document.getElementById('serverHealthFeed');
      if (!feed) return;
      const items = Array.isArray(alerts) ? alerts : [];
      if (!items.length) {
        feed.innerHTML = '<div style="color:#888; font-size:12px;">No server events recorded yet.</div>';
        return;
      }
      feed.innerHTML = '';
      items.forEach(item => {
        const row = document.createElement('div');
        row.className = `server-health-alert${String(item?.level || '').toLowerCase() === 'critical' ? ' critical' : ''}`;
        const details = item?.details && typeof item.details === 'object'
          ? Object.entries(item.details).filter(([key, value]) => key && value !== null && value !== undefined && String(value) !== '')
          : [];
        const detailsText = details.length ? ' • ' + details.map(([k, v]) => `${k}: ${v}`).join(' | ') : '';
        row.innerHTML = `
          <div class="meta">${escapeHtml(item?.timestamp || '—')} • ${escapeHtml(String(item?.type || 'event'))} • ${escapeHtml(String(item?.level || 'info').toUpperCase())}</div>
          <div>${escapeHtml(item?.message || '')}${escapeHtml(detailsText)}</div>
        `;
        feed.appendChild(row);
      });
    }

    function formatExecutionAge(totalSeconds) {
      const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
      if (seconds < 60) return `${seconds}s`;
      const minutes = Math.floor(seconds / 60);
      return `${minutes}m ${seconds % 60}s`;
    }

    function renderAdminExecutionQueue(data) {
      const list = document.getElementById('adminExecutionList');
      const summary = document.getElementById('adminExecutionSummary');
      if (!list || !summary) return;
      const active = Array.isArray(data?.active) ? data.active : [];
      const queued = Array.isArray(data?.queued) ? data.queued : [];
      summary.textContent = `${active.length} of ${Number(data?.capacity || 0)} active · ${queued.length} waiting`;
      const rows = [
        ...active.map(item => ({ ...item, queueLabel: item.state === 'waiting_for_input' ? 'Waiting for input' : item.state === 'starting' ? 'Starting' : 'Running', age: item.elapsed_seconds })),
        ...queued.map(item => ({ ...item, queueLabel: `${ordinal(item.position)} in line`, age: item.wait_seconds })),
      ];
      if (!rows.length) {
        list.innerHTML = '<div class="execution-admin-empty">No active or queued code executions.</div>';
        return;
      }
      list.innerHTML = `<table class="execution-admin-table">
        <thead><tr><th>User</th><th>Status</th><th>Program</th><th>Time</th><th></th></tr></thead>
        <tbody>${rows.map(item => `<tr>
          <td><strong>${escapeHtml(item.display_name || 'Guest')}</strong><small>${escapeHtml(item.email || item.role || '')}</small></td>
          <td><span class="execution-admin-state">${escapeHtml(item.queueLabel)}</span><small>${escapeHtml(item.kind === 'trace' ? 'Step Mode' : item.role || '')}</small></td>
          <td>${escapeHtml(item.file_name || 'Untitled')}<small>${escapeHtml(item.language || 'python')}</small></td>
          <td>${escapeHtml(formatExecutionAge(item.age))}</td>
          <td><button type="button" class="btn secondary execution-admin-kill" data-execution-kill="${escapeHtml(item.execution_id || '')}" data-execution-name="${escapeHtml(item.display_name || 'this user')}">Kill</button></td>
        </tr>`).join('')}</tbody>
      </table>`;
    }

    async function loadAdminExecutionQueue() {
      if (!ADMIN_TOKEN || adminExecutionRequestPending) return;
      adminExecutionRequestPending = true;
      try {
        const res = await fetch('/api/admin/executions', { headers: { 'X-Admin-Token': ADMIN_TOKEN } });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok || !payload?.ok) throw new Error(payload?.error || 'Could not load executions');
        renderAdminExecutionQueue(payload.data || {});
      } catch (error) {
        const list = document.getElementById('adminExecutionList');
        if (list) list.innerHTML = `<div class="execution-admin-empty">${escapeHtml(error?.message || 'Could not load executions')}</div>`;
      } finally {
        adminExecutionRequestPending = false;
      }
    }

    function startAdminExecutionPolling() {
      stopAdminExecutionPolling();
      loadAdminExecutionQueue();
      adminExecutionPoll = setInterval(() => {
        if (!document.hidden && document.getElementById('serverHealthModal')?.style.display !== 'none') {
          loadAdminExecutionQueue();
        }
      }, 2000);
    }

    function stopAdminExecutionPolling() {
      if (!adminExecutionPoll) return;
      clearInterval(adminExecutionPoll);
      adminExecutionPoll = null;
    }

    async function killAdminExecution(executionId, displayName, button) {
      if (!ADMIN_TOKEN || !executionId) return;
      if (!confirm(`Halt the code execution for ${displayName || 'this user'}?`)) return;
      if (button) button.disabled = true;
      try {
        const res = await fetch('/api/admin/executions/kill', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
          body: JSON.stringify({ execution_id: executionId }),
        });
        const payload = await res.json().catch(() => ({}));
        if (!res.ok || !payload?.ok) throw new Error(payload?.error || 'Could not halt execution');
        await loadAdminExecutionQueue();
      } catch (error) {
        alert(error?.message || 'Could not halt execution');
      } finally {
        if (button) button.disabled = false;
      }
    }

    async function loadServerHealth() {
      if (!ADMIN_TOKEN) return;
      const res = await fetch('/api/admin/server-health', { headers: { 'X-Admin-Token': ADMIN_TOKEN } });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) {
        alert(j?.error || 'Failed to load server health');
        return;
      }
      const d = j.data || {};
      const formatResourceUsage = (percent, usedBytes, totalBytes) =>
        `${Number(percent || 0).toFixed(1)}% (${_formatBytes(usedBytes || 0)} / ${_formatBytes(totalBytes || 0)})`;
      const cpu = Number(d.cpu_percent || 0).toFixed(1) + '%';
      const memory = formatResourceUsage(d.memory?.percent, d.memory?.used_bytes, d.memory?.total_bytes);
      const storage = formatResourceUsage(d.storage?.percent, d.storage?.used_bytes, d.storage?.total_bytes);
      document.getElementById('serverHealthUptime').textContent = formatDuration(d.uptime_seconds || 0);
      document.getElementById('serverHealthCpu').textContent = cpu;
      document.getElementById('serverHealthMemory').textContent = memory;
      document.getElementById('serverHealthStorage').textContent = storage;
      document.getElementById('serverHealthSignins').textContent =
        `Last 24 hours: ${Number(d.sign_ins?.last_24_hours || 0)} | Last 7 days: ${Number(d.sign_ins?.last_7_days || 0)} | Last 30 days: ${Number(d.sign_ins?.last_30_days || 0)}`;
      document.getElementById('serverHealthLog').textContent = (d.server_log_tail || []).join('\n') || 'No server logs yet.';
      document.getElementById('serverHealthUpdatedAt').textContent =
        `Updated: ${new Date().toLocaleString()} • Started: ${d.started_at || '—'}`;
      renderServerHealthFeed(d.alerts || []);
      loadAdminExecutionQueue();
      window.ClassroomFiles?.loadClassroomLog?.();
    }

    // Show/hide an "no file selected" overlay on the editor when signed in but no file open
    function updateEditorOverlay() {
      const editorPanel = document.getElementById('editorPanel');
      const isLoggedIn = isAuthenticated();
      editorPanel.classList.toggle('audit-preview-active', !!(auditPreviewActive || currentOpenFile?.audit));
      if (auditPreviewActive || currentOpenFile?.audit || currentOpenFile?.historyPlayback || currentOpenFile?.readOnly || (currentOpenFile?.submission && isCoTeacher())) {
        editorPanel.classList.remove('editor-disabled');
        setMainEditorReadOnly(true);
        return;
      }
      if (isLoggedIn && !currentOpenFile) {
        editorPanel.classList.add('editor-disabled');
        setMainEditorReadOnly(true);
      } else {
        editorPanel.classList.remove('editor-disabled');
        setMainEditorReadOnly(false);
      }
    }

    async function applyAuthLoginPayload(j, { restored = false } = {}) {
      WIKI_MANAGER_TOKEN = null;
      if (j.role === 'wiki_manager') {
        clearAuthStateMemory();
        WIKI_MANAGER_TOKEN = j.token;
        currentUser = j.user;
        teacherClasses = []; studentClasses = []; studentClassData = null;
        currentTeacherClassId = null; currentStudentClassId = null;
        document.body.classList.remove('admin-mode');
        setTeacherStreamingEnabled(false); setTeacherPaneOpen(false);
        saveAuthSession(); closeLoginModal();
        if (!restored) { updateAuthUI({ refreshClasses: false }); await showFileBrowser(); }
        return;
      }
      if (j.role === 'admin') {
        ADMIN_TOKEN = j.token;
        USER_TOKEN = null;
        TEACHER_TOKEN = null;
        currentTeacher = null;
        currentUser = null;
        teacherClasses = [];
        studentClasses = [];
        currentTeacherClassId = null;
        currentStudentClassId = null;
        document.body.classList.add('admin-mode');
        setTeacherStreamingEnabled(false);
      } else if (j.role === 'teacher') {
        TEACHER_TOKEN = j.token;
        currentTeacher = j.user;
        USER_TOKEN = null;
        currentUser = null;
        ADMIN_TOKEN = null;
        studentClasses = [];
        studentClassData = null;
        currentStudentClassId = null;
        document.body.classList.add('admin-mode');
        saveAuthSession();
        await window.LabExams?.recoverPreview();
        if (!restored) await loadTeacherClasses();
        renderClassSelector();
        setTeacherStreamingEnabled(false);
      } else {
        USER_TOKEN = j.token;
        currentUser = j.user;
        TEACHER_TOKEN = null;
        currentTeacher = null;
        ADMIN_TOKEN = null;
        teacherClasses = [];
        currentTeacherClassId = null;
        document.body.classList.remove('admin-mode');
        saveAuthSession();
        if (!restored) await loadStudentClassData().catch((err) => {
          console.warn('Failed to refresh student class data after login.', err);
          alert('Signed in, but class data failed to load. Please refresh the page and try again.');
          return null;
        });
        setTeacherPaneOpen(false);
      }
      saveAuthSession();
      closeLoginModal();
      if (!restored) { updateAuthUI({ refreshClasses: false }); await showFileBrowser(); }
    }

    function waitForAuthRetry(delayMs) {
      return new Promise(resolve => setTimeout(resolve, delayMs));
    }

    async function fetchAuthRequest(url, options = {}, attempts = 3) {
      const passwordLogin = url === '/api/auth/login' || url === '/api/admin/login';
      const maxAttempts = passwordLogin ? Math.min(2, attempts) : attempts;
      let lastError = null;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        // Password checks can spend up to 10 seconds waiting for a server slot.
        const timeout = controller ? setTimeout(() => controller.abort(), passwordLogin ? 20000 : 8000) : null;
        let retryDelay = 350 * (attempt + 1);
        try {
          const response = await fetch(url, { ...options, signal: controller?.signal });
          if (attempt === maxAttempts - 1) return response;
          const retryAfter = Number(response.headers?.get('Retry-After'));
          if (passwordLogin ? response.status !== 503 || !(retryAfter > 0) : ![502, 503, 504].includes(response.status)) return response;
          if (retryAfter > 0) retryDelay = Math.min(5000, retryAfter * 1000);
          lastError = new Error(`Server temporarily unavailable (${response.status})`);
        } catch (error) {
          lastError = error;
          // A timed-out POST can still be waiting or running on the server.
          if (passwordLogin || attempt === maxAttempts - 1) break;
        } finally {
          if (timeout) clearTimeout(timeout);
        }
        await waitForAuthRetry(retryDelay + Math.floor(Math.random() * 500));
      }
      if (lastError?.name === 'AbortError') {
        const timeoutError = new Error('The sign-in request timed out. The network may be slow; please try again.');
        timeoutError.code = 'timeout';
        throw timeoutError;
      }
      const networkError = new Error('Could not reach the EagleIDE server. Check Wi-Fi and try again.');
      networkError.code = 'network';
      throw networkError;
    }

    async function fetchWithDeadline(url, options = {}, timeoutMs = 12000) {
      if (window.EagleIDE?.connection) {
        const response = await window.EagleIDE.connection.request(url, options, timeoutMs);
        const token = options.headers?.['X-User-Token'] || options.headers?.['X-Teacher-Token'] ||
          options.headers?.['X-Wiki-Manager-Token'] || options.headers?.['X-Admin-Token'];
        if (response.status === 401 && token && token === (USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN) &&
            !sessionRecoveryPending) {
          sessionRecoveryPending = true;
          window.EagleIDE.connection.reportFailure();
        }
        return response;
      }
      if (typeof AbortController === 'undefined') return fetch(url, options);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { ...options, signal: controller.signal });
      } catch (error) {
        if (error?.name === 'AbortError') throw new Error('The server took too long to respond. Check your connection and try again.');
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    }

    async function tryUnifiedSignIn(email, password) {
      try {
        const authRes = await fetchAuthRequest('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const authJson = await authRes.json().catch(() => ({}));
        if (authRes.ok && authJson?.ok && authJson.token && authJson.user) {
          await applyAuthLoginPayload(authJson);
          return { ok: true };
        }
        // Only invalid credentials warrant trying the administrator endpoint.
        // Preserve disabled-account and server/network errors instead of
        // masking them with the result of a second, unrelated request.
        if (authRes.status !== 401) {
          return { ok: false, error: authJson?.error || 'Sign-in is temporarily unavailable. Please try again.' };
        }
        const adminRes = await fetchAuthRequest('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const adminJson = await adminRes.json().catch(() => ({}));
        if (adminRes.ok && adminJson?.ok && adminJson.token) {
          await applyAuthLoginPayload({ ...adminJson, role: 'admin' });
          return { ok: true };
        }
        const authError = String(authJson?.error || '').trim();
        const adminError = String(adminJson?.error || '').trim();
        const generic = 'Invalid email or password';
        let error = generic;
        if (authError && authError !== generic) {
          error = authError;
        } else if (adminError && adminError !== generic) {
          error = adminError;
        } else {
          error = authError || adminError || generic;
        }
        return { ok: false, error };
      } catch (error) {
        return { ok: false, error: error?.message || 'Could not reach the server. Check Wi-Fi and try again.' };
      }
    }

    function prepareWorkspaceSession({ restarted, reconnecting }) {
      if (sessionRestore) return sessionRestore;
      if (!bootSessionPending && !sessionRecoveryPending && !restarted && !reconnecting) return true;
      if (authSubmitPending) return true;
      const generation = authGeneration;
      const token = USER_TOKEN || TEACHER_TOKEN || ADMIN_TOKEN || WIKI_MANAGER_TOKEN;
      const wasBoot = bootSessionPending;
      sessionRecoveryPending = true;
      sessionRestore = (async () => {
        if (token && !restarted) {
          const valid = await validateRestoredAuthSession();
          if (generation !== authGeneration) return true;
          if (valid === null) return false;
          if (valid) {
            if (wasBoot) {
              if (USER_TOKEN) await loadStudentClassData({ strict: true });
              else if (TEACHER_TOKEN) await loadTeacherClasses({ strict: true });
            }
            return true;
          }
        } else if (!wasBoot && !token) {
          return true;
        }
        const response = await fetchAuthRequest('/api/auth/restore', { method: 'POST' }, 1);
        const data = await response.json().catch(() => ({}));
        if (generation !== authGeneration) return true;
        if (response.ok && data?.ok && data.token && data.role && data.user) {
          const previousRole = WIKI_MANAGER_TOKEN ? 'wiki_manager' : USER_TOKEN ? 'student' : TEACHER_TOKEN ? 'teacher' : ADMIN_TOKEN ? 'admin' : null;
          const previousEmail = currentUser?.email || currentTeacher?.email;
          if (token && (token !== data.token || previousRole !== data.role ||
              (previousEmail && previousEmail.toLowerCase() !== data.user?.email?.toLowerCase()))) {
            endUnrestorableWorkspaceSession();
          } else if (wasBoot) {
            socketClassRooms = new Set();
            await applyAuthLoginPayload(data, { restored: true });
            if (USER_TOKEN) await loadStudentClassData({ strict: true });
            else if (TEACHER_TOKEN) await loadTeacherClasses({ strict: true });
          } else {
            if (USER_TOKEN || WIKI_MANAGER_TOKEN) currentUser = data.user;
            else if (TEACHER_TOKEN) currentTeacher = data.user;
            saveAuthSession();
            socketClassRooms = new Set();
            if (USER_TOKEN) await loadStudentClassData({ strict: true });
            else if (TEACHER_TOKEN) await loadTeacherClasses({ strict: true });
            if (generation === authGeneration) updateAuthUI({ refreshClasses: false });
          }
          return true;
        }
        if (['no_saved_session', 'expired_saved_session', 'invalid_saved_session', 'account_unavailable'].includes(data.code)) {
          if (token) endUnrestorableWorkspaceSession();
          return true;
        }
        return false;
      })().catch(() => false).then(ready => {
        if (ready && generation === authGeneration) {
          bootSessionPending = false;
          sessionRecoveryPending = false;
        }
        return ready;
      }).finally(() => { sessionRestore = null; });
      return sessionRestore;
    }

    function endUnrestorableWorkspaceSession() {
      // Preserve the editor buffer, but never save it under a different account.
      if (currentOpenFile && (currentBufferDirty || currentOpenFile.draft)) {
        const name = currentOpenFile.name;
        const content = csvEditorActive ? window.WorkspaceData.recoverCsvPage() : editor.getValue();
        setCsvMode(false);
        currentOpenFile = { path: '', name, draft: true, recovered: true };
        editor.setValue(content);
        currentBufferDirty = true;
      } else {
        clearFileArtifactPreview();
        setCsvMode(false);
        currentOpenFile = null;
        editor.setValue('');
      }
      clearAuthStateMemory();
      studentClasses = []; studentClassData = null; currentStudentClassId = null;
      teacherClasses = []; currentTeacherClassId = null;
      _allFileTree = [];
      socketClassRooms.clear();
      saveAuthSession();
      document.body.classList.remove('admin-mode');
      updateActiveFileName();
      if (!bootFilesPending) updateAuthUI();
      appendOut('[Your saved sign-in expired. Sign in again to open files.]\n');
    }

    // Login button: open unified login modal
    document.getElementById('loginBtn').addEventListener('click', () => openLoginModal());
    document.getElementById('signOutBtn')?.addEventListener('click', async () => {
      if (window.ExternalTools?.unsavedStorage?.() && !window.ExternalTools.leave()) return;
      if (window.GroupProjects && !await window.GroupProjects.prepareSignOut()) return;
      window.ExternalTools?.accountLeaving?.();
      if (!isAuthenticated()) return;
      authGeneration++;
      bootFilesPending = bootSessionPending = sessionRecoveryPending = false;
      if (isProgramRunning && socket) socket.emit('stop', {});
      clearExecutionQueueState();
      stopAdminExecutionPolling();
      teacherSkills = [];
      editingSkillId = null;
      if (USER_TOKEN || WIKI_MANAGER_TOKEN) {
        await fetch('/api/auth/logout', { method: 'POST', headers: fileAuthHeaders() }).catch(() => {});
        WIKI_MANAGER_TOKEN = null;
        document.getElementById('wikiManagerAccountModal').style.display = 'none';
        USER_TOKEN = null;
        currentUser = null;
        studentClasses = [];
        studentClassData = null;
        currentStudentClassId = null;
        teacherStreamLiveClasses = {};
        currentOpenFile = null;
        setRunButtonState(false);
        clearFileArtifactPreview();
        setCsvMode(false);
        editor.setValue('');
        if (typeof updateActiveFileName === 'function') updateActiveFileName();
        hideFileBrowser();
      }
      if (TEACHER_TOKEN) {
        setTeacherStreamingEnabled(false);
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Teacher-Token': TEACHER_TOKEN } }).catch(() => {});
        TEACHER_TOKEN = null;
        currentTeacher = null;
        teacherClasses = [];
        currentTeacherClassId = null;
        teacherStreamLiveClasses = {};
        document.body.classList.remove('admin-mode');
        currentOpenFile = null;
        setRunButtonState(false);
        clearFileArtifactPreview();
        setCsvMode(false);
        editor.setValue('');
        if (typeof updateActiveFileName === 'function') updateActiveFileName();
        hideFileBrowser();
        document.getElementById('teacherDashboardModal').style.display = 'none';
        teacherDashListenersAttached = false;
        stopTeacherDashboardRosterPolling();
      }
      if (ADMIN_TOKEN) {
        setTeacherStreamingEnabled(false);
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-Admin-Token': ADMIN_TOKEN } }).catch(() => {});
        ADMIN_TOKEN = null;
        document.body.classList.remove('admin-mode');
        teacherStreamLiveClasses = {};
        setRunButtonState(false);
        setCsvMode(false);
        document.getElementById('adminSettingsBtn').style.display = 'none';
        document.getElementById('streamingToggleBtn').style.display = 'none';
        const adminUsersBtn = document.getElementById('adminUsersBtn');
        if (adminUsersBtn) adminUsersBtn.style.display = 'none';
        const serverHealthBtn = document.getElementById('serverHealthBtn');
        if (serverHealthBtn) serverHealthBtn.style.display = 'none';
        document.getElementById('adminUsersModal').style.display = 'none';
        document.getElementById('serverHealthModal').style.display = 'none';
        currentOpenFile = null;
        clearFileArtifactPreview();
        hideFileBrowser();
        editor.setValue('');
        if (typeof updateActiveFileName === 'function') updateActiveFileName();
      }
      saveAuthSession();
      updateStreamingToggleButton();
      updateTeacherStreamToggleState();
      updateAuthUI();
      window.location.reload();
    });
    document.getElementById('toggleRegisterBtn').addEventListener('click', () => {
      registerMode = !registerMode;
      updateLoginModeUI();
    });
    document.getElementById('loginCancelBtn').addEventListener('click', closeLoginModal);
    document.getElementById('loginSubmitBtn').addEventListener('click', async () => {
      if (authSubmitPending) return;
      const errEl = document.getElementById('authError');
      errEl.textContent = '';
      const email = document.getElementById('authEmailInput').value.trim();
      const password = document.getElementById('authPasswordInput').value;
      if (!email || !password) { errEl.textContent = 'Email and password required.'; return; }
      const first_name = registerMode ? document.getElementById('regFirstName').value.trim() : '';
      const last_name = registerMode ? document.getElementById('regLastName').value.trim() : '';
      const student_id = registerMode ? document.getElementById('regStudentId').value.trim() : '';
      const name = first_name;
      if (registerMode && (!last_name || !student_id)) { errEl.textContent = 'Last name and student ID are required.'; return; }
      if (registerMode && !name) { errEl.textContent = 'Name is required.'; return; }
      const submitBtn = document.getElementById('loginSubmitBtn');
      const toggleBtn = document.getElementById('toggleRegisterBtn');
      authSubmitPending = true;
      authGeneration++;
      bootFilesPending = bootSessionPending = sessionRecoveryPending = false;
      submitBtn.disabled = true;
      toggleBtn.disabled = true;
      submitBtn.textContent = registerMode ? 'Creating account…' : 'Signing in…';
      try {
        if (registerMode) {
          const res = await fetchAuthRequest('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email, password, first_name, last_name, student_id })
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || !j?.ok || !j.token || !j.user) { errEl.textContent = j.error || 'Registration failed'; return; }
          await applyAuthLoginPayload(j);
          return;
        }
        const signInResult = await tryUnifiedSignIn(email, password);
        if (!signInResult.ok) errEl.textContent = signInResult.error || 'Invalid email or password';
      } catch (err) {
        console.warn('Could not complete sign-in request.', err);
        errEl.textContent = 'Network error. Please try again.';
      } finally {
        authSubmitPending = false;
        submitBtn.disabled = false;
        toggleBtn.disabled = false;
        updateLoginModeUI(false);
      }
    });
    document.getElementById('authPasswordInput').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') document.getElementById('loginSubmitBtn').click();
    });
    // The connection controller staggers its first health check across tabs.
    restoreAuthSession();
    window.EagleIDE.connection.prepareSession(prepareWorkspaceSession);

    // Teacher Code Broadcasting
    function teacherBroadcastSelection(code) {
      const cm = window.eagleEditor;
      let head, anchor;
      if (cm) {
        head = cm.getCursor('head');
        anchor = cm.getCursor('anchor');
      } else {
        const textarea = document.getElementById('editor');
        const position = offset => {
          const before = code.slice(0, offset);
          return {line:(before.match(/\n/g) || []).length, ch:before.length - before.lastIndexOf('\n') - 1};
        };
        const start = position(textarea.selectionStart), end = position(textarea.selectionEnd);
        [head, anchor] = textarea.selectionDirection === 'backward' ? [start, end] : [end, start];
      }
      return {
        cursorLine:head.line, cursorCh:head.ch,
        selectionAnchor:head.line === anchor.line && head.ch === anchor.ch ? null : {line:anchor.line, ch:anchor.ch},
      };
    }

    function canBroadcastEditor() {
      return !!TEACHER_TOKEN && !auditPreviewActive && !currentOpenFile?.audit && !currentOpenFile?.groupTeacher &&
        !currentOpenFile?.submission && !currentOpenFile?.historyPlayback;
    }

    function flushTeacherBroadcast(force = false) {
      if (!teacherStreamingEnabled || !teacherBroadcastActive || document.hidden || !canBroadcastEditor()) return;
      const token = TEACHER_TOKEN;
      const role = TEACHER_TOKEN ? 'teacher' : '';
      const activeClassId = getCurrentClassContext()?.id;
      if (!token || !role || !activeClassId || !socket?.connected || window.EagleIDE?.connection?.isLost()) return;
      const currentCode = editor.getValue();
      const langInfo = getActiveLanguageInfo();
      const language = langInfo?.highlight || 'python';
      const selection = teacherBroadcastSelection(currentCode);
      const {cursorLine, cursorCh, selectionAnchor} = selection;
      const last = lastTeacherBroadcast;
      const sameSource = !force && last?.code === currentCode && last.language === language && last.classId === activeClassId;
      if (sameSource && (last.warning || (last.cursorLine === cursorLine && last.cursorCh === cursorCh &&
          last.selectionAnchor?.line === selectionAnchor?.line && last.selectionAnchor?.ch === selectionAnchor?.ch))) return;
      const cursorOnly = sameSource && last.accepted;
      const snapshotId = cursorOnly ? last.snapshotId : ++teacherBroadcastSnapshotId;
      const next = {code:currentCode, language, classId:activeClassId, snapshotId, ...selection};
      lastTeacherBroadcast = next;
      socket.timeout(3500).emit('teacher_code_update', {
        token,
        role,
        class_id: activeClassId,
        snapshotId,
        ...(cursorOnly ? {} : {code:currentCode}),
        language,
        ...selection,
      }, (error, result) => {
        if (lastTeacherBroadcast !== next) return;
        if (!error && result?.ok) next.accepted = true;
        else if (result?.warning) next.warning = result.warning;
        else lastTeacherBroadcast = null;
        updateStreamingToggleButton();
      });
    }

    function scheduleTeacherBroadcastFlush(force = false) {
      if (!teacherStreamingEnabled || !teacherBroadcastActive) return;
      if (force) {
        clearTimeout(teacherBroadcastFlushTimer);
        teacherBroadcastFlushTimer = null;
        flushTeacherBroadcast(true);
        return;
      }
      if (teacherBroadcastFlushTimer) return;
      teacherBroadcastFlushTimer = setTimeout(() => {
        teacherBroadcastFlushTimer = null;
        flushTeacherBroadcast(false);
      }, 500);
    }
    
    function startTeacherBroadcast() {
      if (teacherBroadcastActive || !TEACHER_TOKEN) return;
      const classId = getCurrentClassContext()?.id;
      if (!classId) return;
      teacherBroadcastActive = true;
      if (socket) {
        socket.emit('teacher_stream_status', {
          token: TEACHER_TOKEN,
          role: 'teacher',
          class_id: classId,
          active: true
        });
      }
      flushTeacherBroadcast(true);
    }
    
    function stopTeacherBroadcast() {
      lastTeacherBroadcast = null;
      if (teacherBroadcastFlushTimer) {
        clearTimeout(teacherBroadcastFlushTimer);
        teacherBroadcastFlushTimer = null;
      }
      if (teacherBroadcastActive) {
        const activeClassId = getCurrentClassContext()?.id;
        teacherBroadcastActive = false;
        if (socket && activeClassId) {
          socket.emit('teacher_stream_status', {
            token: TEACHER_TOKEN,
            role: 'teacher',
            class_id: activeClassId,
            active: false
          });
        }
      }
    }

    if (window.eagleEditor) {
      window.eagleEditor.on('change', () => scheduleTeacherBroadcastFlush(false));
      window.eagleEditor.on('cursorActivity', () => scheduleTeacherBroadcastFlush(false));
    } else {
      for (const event of ['input', 'keyup', 'pointerup', 'selectionchange']) {
        document.getElementById('editor')?.addEventListener(event, () => scheduleTeacherBroadcastFlush(false));
      }
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        scheduleTeacherBroadcastFlush(true);
        if (teacherPaneOpen) flushPendingTeacherStream();
      }
    });

    function setTeacherStreamingEnabled(enabled) {
      const next = !!enabled && canBroadcastEditor();
      teacherStreamingEnabled = next;
      if (next) {
        startTeacherBroadcast();
      } else {
        stopTeacherBroadcast();
      }
      updateStreamingToggleButton();
      updateTeacherStreamToggleState();
    }

    // Streaming toggle button handler
    document.getElementById('streamingToggleBtn').addEventListener('click', () => {
      setTeacherStreamingEnabled(!teacherStreamingEnabled);
    });
    updateStreamingToggleButton();

    function renderPythonRuntimeAdmin(data) {
      pythonRuntimeAdminData = data || null;
      const containmentEl = document.getElementById('pythonContainmentStatus');
      const memoryInput = document.getElementById('pythonMemoryLimitModal');
      const concurrencyInput = document.getElementById('pythonConcurrencyLimitModal');
      const memoryHint = document.getElementById('pythonMemoryLimitHint');
      const concurrencyHint = document.getElementById('pythonConcurrencyLimitHint');
      const stats = document.getElementById('pythonRuntimeLiveStats');
      const list = document.getElementById('pythonModuleAccessList');
      const locked = document.getElementById('pythonSecurityLockedModules');
      if (!data?.ok) {
        if (containmentEl) {
          containmentEl.className = 'python-containment-status blocked';
          containmentEl.innerHTML = `<strong>Runtime status unavailable</strong><span>${escapeHtml(data?.error || 'Could not load Python runtime settings.')}</span>`;
        }
        return;
      }

      const settings = data.settings || {};
      const hard = data.hard_limits || {};
      if (memoryInput) {
        memoryInput.max = String(hard.max_memory_mb || 2048);
        memoryInput.value = String(settings.python_memory_limit_mb || 750);
      }
      if (concurrencyInput) {
        concurrencyInput.max = String(hard.max_concurrent_runs || 128);
        concurrencyInput.value = String(settings.python_max_concurrent_runs || 8);
      }
      if (memoryHint) memoryHint.textContent = `Allowed range 128–${hard.max_memory_mb || 2048} MB.`;
      if (concurrencyHint) concurrencyHint.textContent = `Default 8 · operator ceiling ${hard.max_concurrent_runs || 128} · CPU-safe capacity ${hard.cpu_aware_concurrent_runs || '—'}; memory reservations may reduce live capacity.`;
      if (stats) {
        stats.textContent = `${Number(data.active_runs || 0)} active · ${Number(data.queued_runs || 0)} queued · ${Number(data.reserved_memory_mb || 0).toFixed(1)} MB reserved · Python execution ${settings.python_execution_timeout_seconds || 30}s (maximum ${hard.wall_seconds || 300}s) · write budget ${hard.write_mb || 10} MB`;
      }

      const containment = data.containment || {};
      if (containmentEl) {
        const ready = !!containment.ready;
        containmentEl.className = `python-containment-status ${ready ? 'ready' : 'blocked'}`;
        containmentEl.innerHTML = ready
          ? `<strong>Native containment ready</strong><span>Linux Landlock ABI ${escapeHtml(String(containment.abi || 'available'))} will confine SQLite, Inspect, NumPy, Pillow, and Matplotlib to each student's workspace.</span>`
          : `<strong>Native modules fail closed on this host</strong><span>${escapeHtml(containment.reason || 'Linux Landlock ABI 3 or newer is required.')} Safe pure-Python modules continue to work.</span>`;
      }

      if (locked) {
        locked.innerHTML = (data.security_locked_modules || [])
          .map(name => `<code>${escapeHtml(name)}</code>`).join('');
      }
      if (!list) return;
      const categories = new Map();
      (data.module_catalog || []).forEach(row => {
        const category = row.category || 'Other';
        if (!categories.has(category)) categories.set(category, []);
        categories.get(category).push(row);
      });
      const access = settings.python_module_access || {};
      list.innerHTML = Array.from(categories.entries()).map(([category, rows]) => `
        <section class="python-module-category">
          <h5>${escapeHtml(category)}</h5>
          <div class="python-module-category-grid">
            ${rows.map(row => {
              const dependencyText = (row.depends_on || []).length
                ? ` Depends on ${row.depends_on.join(', ')}.`
                : '';
              const containmentText = row.requires_containment
                ? '<em>Native containment required</em>'
                : '';
              return `<label class="python-module-toggle">
                <input type="checkbox" data-python-module="${escapeHtml(row.name)}" ${access[row.name] !== false ? 'checked' : ''}>
                <span><strong>${escapeHtml(row.label || row.name)}</strong><small>${escapeHtml((row.description || '') + dependencyText)}</small>${containmentText}</span>
              </label>`;
            }).join('')}
          </div>
        </section>
      `).join('');
    }

    async function loadPythonRuntimeAdmin() {
      if (!ADMIN_TOKEN) return;
      const containmentEl = document.getElementById('pythonContainmentStatus');
      if (containmentEl) {
        containmentEl.className = 'python-containment-status';
        containmentEl.innerHTML = '<strong>Checking native containment…</strong><span>Reading live runner limits and module policy.</span>';
      }
      try {
        const response = await fetch('/api/admin/python-runtime', {
          headers: { 'X-Admin-Token': ADMIN_TOKEN },
          cache: 'no-store'
        });
        const data = await response.json().catch(() => ({}));
        renderPythonRuntimeAdmin(data);
      } catch {
        renderPythonRuntimeAdmin({ ok: false, error: 'Network error while loading runtime status.' });
      }
    }

    function collectPythonModuleAccess() {
      const access = {};
      const inputs = document.querySelectorAll('[data-python-module]');
      inputs.forEach(input => {
        access[input.dataset.pythonModule] = !!input.checked;
      });
      return inputs.length ? access : { ...(currentConfig?.python_module_access || {}) };
    }

    function syncSolidBackgroundControl() {
      const enabled = document.getElementById('ideSolidBackgroundEnabled');
      const color = document.getElementById('ideSolidBackgroundColor');
      if (color) color.disabled = !enabled?.checked;
    }
    document.getElementById('ideSolidBackgroundEnabled')?.addEventListener('change', syncSolidBackgroundControl);

    // Admin settings modal handlers
    document.getElementById('adminSettingsBtn').addEventListener('click', () => {
      if (!ADMIN_TOKEN) return;
      window.AdminCleanup?.pause?.();
      document.getElementById('settingsSaveBtn').disabled = false;
      document.getElementById('settingsSaveBtn').textContent = 'Save Settings';
      document.getElementById('adminSettingsModal').style.display = 'flex';
      document.getElementById('settingsSaveBtn').hidden = false;
      syncShellDebugSettings();
      document.querySelectorAll('[data-admin-settings-section]').forEach(button => {
        button.classList.toggle('active', button.dataset.adminSettingsSection === 'general');
      });
      document.querySelectorAll('[data-admin-settings-pane]').forEach(pane => {
        pane.classList.toggle('active', pane.dataset.adminSettingsPane === 'general');
      });
      
      // Page settings
      document.getElementById('pageTitleInput').value = currentConfig?.page_title || 'Eagles Web IDE (Python)';
      document.getElementById('topBarColorInput').value = currentConfig?.topbar_color || 'linear-gradient(90deg,#a5c8f0,#7fb2eb)';
      document.getElementById('ideSolidBackgroundEnabled').checked = !!currentConfig?.ide_solid_background_enabled;
      document.getElementById('ideSolidBackgroundColor').value = currentConfig?.ide_solid_background_color || '#101827';
      syncSolidBackgroundControl();
      
      // AI settings
      document.querySelectorAll('[data-ai-thinking-feature]').forEach(el=>el.checked=!!currentConfig?.ai_thinking?.[el.dataset.aiThinkingFeature]);
      document.getElementById('aiEnabledModal').checked = currentConfig?.ai_explainer_enabled || false;
      document.getElementById('aiNotebookFeedbackEnabledModal').checked = currentConfig?.ai_notebook_feedback_enabled !== false;
      document.getElementById('aiUrlInputModal').value = currentConfig?.ai_ollama_url || 'http://127.0.0.1:11434';
      document.getElementById('aiModelInputModal').value = currentConfig?.ai_model || 'gemma3:4b';
      document.getElementById('aiTimeoutInputModal').value = Number(currentConfig?.ai_request_timeout_seconds || 120);
      document.getElementById('aiRubricContextInputModal').value = Number(currentConfig?.ai_rubric_context_tokens || 16384);
      document.getElementById('assistantPromptInputModal').value = currentConfig?.ai_assistant_preprompt || '';
      const aiTestStatus = document.getElementById('aiTestStatus');
      if (aiTestStatus) {
        aiTestStatus.textContent = '';
        aiTestStatus.className = '';
      }

      // HTML runtime settings
      document.getElementById('htmlRuntimeEnabledModal').checked = currentConfig?.html_runtime_enabled !== false;
      document.getElementById('htmlRuntimeTimeoutModal').value = Number(currentConfig?.html_runtime_timeout_seconds || 30);
      document.getElementById('htmlAllowExternalModal').checked = !!currentConfig?.html_runtime_allow_external_internet;
      document.getElementById('htmlAllowPopupsModal').checked = !!currentConfig?.html_runtime_allow_popups;
      document.getElementById('htmlAllowNavigationModal').checked = !!currentConfig?.html_runtime_allow_navigation;
      document.getElementById('htmlMaxFpsModal').value = Number(currentConfig?.html_runtime_max_fps || 30);
      document.getElementById('htmlMemoryLimitModal').value = Number(currentConfig?.html_runtime_memory_limit_mb || 128);
      document.getElementById('htmlMaxDomNodesModal').value = Number(currentConfig?.html_runtime_max_dom_nodes || 3000);
      document.getElementById('htmlMaxPopupSpawnModal').value = Number(currentConfig?.html_runtime_max_popups || 2);

      // Registration setting
      document.getElementById('registrationEnabledModal').checked = currentConfig?.registration_enabled !== false;
      document.getElementById('guestIdeAccessEnabledModal').checked = currentConfig?.guest_ide_access_enabled !== false;
      document.getElementById('infraSimEnabledModal').checked = !!(currentConfig?.infra_sim_enabled ?? currentConfig?.network_sim_enabled);
      document.getElementById('eagleLabEnabledModal').checked = !!currentConfig?.eagle_lab_enabled;
      document.getElementById('pythonMemoryLimitModal').value = Number(currentConfig?.python_memory_limit_mb || 750);
      document.getElementById('pythonExecutionTimeoutModal').value = Number(currentConfig?.python_execution_timeout_seconds || 30);
      document.getElementById('pythonConcurrencyLimitModal').value = Number(currentConfig?.python_max_concurrent_runs || 8);
      loadPythonRuntimeAdmin();

      const status = document.getElementById('adminSettingsStatus');
      if (status) status.textContent = '';
    });

    document.querySelectorAll('[data-admin-settings-section]').forEach(button => {
      button.addEventListener('click', async () => {
        const section = button.dataset.adminSettingsSection;
        document.querySelectorAll('[data-admin-settings-section]').forEach(item => item.classList.toggle('active', item === button));
        document.querySelectorAll('[data-admin-settings-pane]').forEach(pane => pane.classList.toggle('active', pane.dataset.adminSettingsPane === section));
        if (section === 'python-runtime') loadPythonRuntimeAdmin();
        window.AdminCleanup?.pause?.();
        const save = document.getElementById('settingsSaveBtn');
        save.textContent = section === 'cleanup' ? 'Save cleanup rules' : 'Save Settings';
        save.disabled = section === 'cleanup';
        save.hidden = section === 'backups';
        if (section === 'backups') {
          const who = ADMIN_TOKEN;
          try {
            await window.EagleFeatures.load('serverBackups');
            if (who === ADMIN_TOKEN && document.getElementById('backupsPane').classList.contains('active')) window.AdminBackups.open();
          } catch (error) { document.getElementById('backupStatus').textContent = 'Could not load backup controls. Reopen this tab to retry.'; }
        }
        if (section === 'cleanup') {
          const who = ADMIN_TOKEN;
          try {
            await window.EagleFeatures.load('adminCleanup');
            if (who === ADMIN_TOKEN && document.getElementById('cleanupPane').classList.contains('active')) window.AdminCleanup.open();
          } catch (error) { document.getElementById('cleanupStatus').textContent = 'Could not load cleanup controls. Reopen this tab to retry.'; }
        }
      });
    });

    async function updateAdminBackground(kind, { file = null, reset = false } = {}) {
      const status = document.querySelector(`[data-background-status="${CSS.escape(kind)}"]`);
      if (!ADMIN_TOKEN) return;
      if (!reset && !file) {
        if (status) status.textContent = 'Choose an image first.';
        return;
      }
      if (status) status.textContent = reset ? 'Restoring default…' : 'Uploading…';
      try {
        const options = {
          method: reset ? 'DELETE' : 'POST',
          headers: { 'X-Admin-Token': ADMIN_TOKEN },
        };
        if (!reset) {
          const form = new FormData();
          form.append('image', file);
          options.body = form;
        }
        const response = await fetch(`/api/admin/backgrounds/${encodeURIComponent(kind)}`, options);
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not update the background.');
        currentConfig = { ...(currentConfig || {}), ...(result.data || {}) };
        applyConfig(currentConfig);
        if (status) status.textContent = reset ? 'Default restored.' : 'Background applied for everyone.';
      } catch (error) {
        if (status) status.textContent = error?.message || 'Could not update the background.';
      }
    }

    document.querySelectorAll('[data-background-upload]').forEach(button => {
      button.addEventListener('click', () => {
        const input = document.getElementById(button.dataset.backgroundInput || '');
        updateAdminBackground(button.dataset.backgroundUpload, { file: input?.files?.[0] || null });
      });
    });
    document.querySelectorAll('[data-background-reset]').forEach(button => {
      button.addEventListener('click', () => updateAdminBackground(button.dataset.backgroundReset, { reset: true }));
    });

    document.getElementById('teacherShellDebugMessages')?.addEventListener('change', event => {
      setShellDebugMessages(!!event.currentTarget.checked);
    });
    document.getElementById('adminShellDebugMessages')?.addEventListener('change', event => {
      setShellDebugMessages(!!event.currentTarget.checked);
    });

    document.getElementById('aiTestBtn')?.addEventListener('click', async () => {
      if (!ADMIN_TOKEN) return;
      const button = document.getElementById('aiTestBtn');
      const status = document.getElementById('aiTestStatus');
      const payload = {
        ai_ollama_url: document.getElementById('aiUrlInputModal').value.trim(),
        ai_model: document.getElementById('aiModelInputModal').value.trim(),
        ai_request_timeout_seconds: parseInt(document.getElementById('aiTimeoutInputModal').value, 10) || 120,
      };
      button.disabled = true;
      if (status) {
        status.className = '';
        status.textContent = 'Loading and testing the selected model…';
      }
      try {
        const response = await fetch('/api/admin/ai/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
          body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result?.ok) throw new Error(result?.error || 'AI test failed.');
        if (status) {
          status.className = 'success';
          status.textContent = result.message || 'The selected AI provider and model are ready.';
        }
      } catch (error) {
        if (status) {
          status.className = 'error';
          status.textContent = error?.message || 'Could not test the AI service.';
        }
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById('pythonRuntimeRefreshBtn')?.addEventListener('click', loadPythonRuntimeAdmin);

    document.getElementById('settingsOpenWikiManagerBtn')?.addEventListener('click', () => {
      document.getElementById('adminSettingsModal').style.display = 'none';
      window.WikiAdmin?.openManager?.();
    });
    document.getElementById('settingsOpenWikiHomeBtn')?.addEventListener('click', () => {
      document.getElementById('adminSettingsModal').style.display = 'none';
      window.WikiReader?.showHome?.();
    });
    document.getElementById('settingsOpenUsersBtn')?.addEventListener('click', () => {
      document.getElementById('adminSettingsModal').style.display = 'none';
      document.getElementById('adminUsersBtn')?.click();
    });

    document.getElementById('settingsCancelBtn').addEventListener('click', () => {
      window.AdminCleanup?.pause?.();
      document.getElementById('adminSettingsModal').style.display = 'none';
    });

    // ── Teacher Dashboard ──────────────────────────────────────────
    let teacherDashListenersAttached = false;

    function activateReportsRosterPane() {
      const modal = document.getElementById('teacherDashboardModal');
      if (!modal) return;
      modal.querySelectorAll('#dash-reports .mastery-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.pane === 'class-roster-pane'));
      modal.querySelectorAll('#dash-reports .mastery-pane').forEach(p => p.classList.toggle('active', p.id === 'class-roster-pane'));
    }

    function stopTeacherDashboardRosterPolling() {
      if (teacherDashboardRosterPoll) {
        clearInterval(teacherDashboardRosterPoll);
        teacherDashboardRosterPoll = null;
      }
    }

    function isRosterPollingTargetActive() {
      const modal = document.getElementById('teacherDashboardModal');
      if (!modal || modal.style.display === 'none' || !TEACHER_TOKEN || !currentTeacherClassId || document.hidden) return false;
      const reportsActive = modal.querySelector('.teacher-dash-view.active')?.id === 'dash-reports';
      const rosterActive = modal.querySelector('#dash-reports .mastery-pane.active')?.id === 'class-roster-pane';
      return (reportsActive && rosterActive) || modal.querySelector('.teacher-dash-view.active')?.id === 'dash-classes';
    }

    function startTeacherDashboardRosterPolling() {
      stopTeacherDashboardRosterPolling();
      if (!isRosterPollingTargetActive()) return;
      teacherDashboardRosterPoll = setInterval(async () => {
        if (!isRosterPollingTargetActive()) {
          stopTeacherDashboardRosterPolling();
          return;
        }
        await refreshActiveStudentsForClass(currentTeacherClassId);
      }, 30000);
    }

    function ensureTeacherDashboardRosterPolling() {
      if (isRosterPollingTargetActive()) startTeacherDashboardRosterPolling();
      else stopTeacherDashboardRosterPolling();
    }

    function openTeacherDashboard(view, preserveAssignmentVisit = false) {
      const modal = document.getElementById('teacherDashboardModal');
      if (!modal) return;
      window.AssignmentWorkflow?.pauseEditorDevelopment?.();
      const minimizedBar = document.getElementById('teacherDashMinimizedBar');
      if (minimizedBar) minimizedBar.hidden = true;
      modal.style.display = 'flex';
      const dashboardNav = modal.querySelectorAll('.teacher-dash-navbtn');
      const selectView = viewId => {
        dashboardNav.forEach(button => {
          const selected = button.dataset.view === viewId;
          button.classList.toggle('active', selected);
          if (selected) button.setAttribute('aria-current', 'page');
          else button.removeAttribute('aria-current');
        });
        modal.querySelectorAll('.teacher-dash-view').forEach(pane => pane.classList.toggle('active', pane.id === viewId));
      };
      if (!teacherDashListenersAttached) {
        teacherDashListenersAttached = true;

        const closeTeacherDashboard = () => {
          modal.style.display = 'none';
          const minimizedBar = document.getElementById('teacherDashMinimizedBar');
          if (minimizedBar) minimizedBar.hidden = !activeSubmissionContext;
          stopTeacherDashboardRosterPolling();
          syncAssignmentAiPolling();
        };
        document.getElementById('teacherDashCloseBtn')?.addEventListener('click', closeTeacherDashboard);
        document.getElementById('teacherDashMobileCloseBtn')?.addEventListener('click', closeTeacherDashboard);
        modal.addEventListener('click', (e) => {
          if (e.target === modal) {
            closeTeacherDashboard();
          }
        });

        // Sidebar nav tab switching
        modal.querySelectorAll('.teacher-dash-navbtn').forEach(btn => {
          btn.addEventListener('click', async () => {
            if (btn.dataset.view === 'dash-assignments' && !btn.classList.contains('active')) window.TeacherAssignments?.beginVisit();
            selectView(btn.dataset.view);
            if (btn.dataset.view === 'dash-reports') {
              window.AssignmentWorkflow?.refreshNotifications?.();
              activateReportsRosterPane();
              populateTeacherReportsClassSelect();
              await refreshActiveStudentsForClass(currentTeacherClassId);
              renderClassReports().catch(() => {});
              ensureTeacherDashboardRosterPolling();
            } else if (btn.dataset.view === 'dash-skills') {
              stopTeacherDashboardRosterPolling();
              await loadTeacherSkills();
              renderTeacherSkillsPage();
            } else if (btn.dataset.view === 'dash-classes') {
              startTeacherDashboardRosterPolling();
              renderTeacherClassManagement();
              window.ClassroomSignals?.loadTeacherSignals?.();
            } else if (btn.dataset.view === 'dash-notebook') {
              stopTeacherDashboardRosterPolling();
              window.StudentNotebook?.onTeacherDashboardOpen?.();
            } else if (btn.dataset.view === 'dash-eagle-lab') {
              stopTeacherDashboardRosterPolling();
              try {
                await window.EagleFeatures?.load?.('eagleLab');
                await window.EagleLab?.openTeacherPanel?.();
              } catch (error) {
                console.error('The Lab failed to load:', error);
                alert('The Lab could not be loaded. Refresh the page and try again.');
              }
            } else {
              stopTeacherDashboardRosterPolling();
            }
          });
        });

        // Reports – mastery tab buttons
        modal.querySelectorAll('#dash-reports .mastery-tab-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            modal.querySelectorAll('#dash-reports .mastery-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
            modal.querySelectorAll('#dash-reports .mastery-pane').forEach(p => p.classList.remove('active'));
            const pane = document.getElementById(btn.dataset.pane);
            if (pane) pane.classList.add('active');
            ensureTeacherDashboardRosterPolling();
            if (btn.dataset.pane === 'skills-mastery-pane') {
              requestAnimationFrame(() => renderMasteryCharts());
            }
          });
        });

        // Reports – class selector change
        document.getElementById('teacherReportsClassSelect')?.addEventListener('change', async (e) => {
          if (!selectTeacherClass(e.target.value)) return;
          renderClassSelector();
          await refreshActiveStudentsForClass(currentTeacherClassId);
          await renderClassReports();
          ensureTeacherDashboardRosterPolling();
        });
        document.getElementById('teacherAssignmentsClassSelect')?.addEventListener('change', async (e) => {
          if (!selectTeacherClass(e.target.value)) return;
          renderClassSelector();
          await refreshActiveStudentsForClass(currentTeacherClassId);
          renderAdminAssignments();
          syncAssignmentAiPolling();
          ensureTeacherDashboardRosterPolling();
        });
        document.getElementById('teacherClassesActiveSelect')?.addEventListener('change', async (e) => {
          if (!selectTeacherClass(e.target.value)) return;
          renderClassSelector();
          await refreshActiveStudentsForClass(currentTeacherClassId);
          renderTeacherClassManagement();
          renderAdminAssignments();
          await renderClassReports();
          ensureTeacherDashboardRosterPolling();
        });
        document.getElementById('refreshSkillsBtn')?.addEventListener('click', async () => {
          await loadTeacherSkills();
          renderTeacherSkillsPage();
        });
        document.getElementById('saveSkillBtn')?.addEventListener('click', saveTeacherSkillFromForm);
        document.getElementById('clearSkillFormBtn')?.addEventListener('click', resetSkillForm);
        document.getElementById('teacherSkillSelectAll')?.addEventListener('change', (event) => {
          selectedTeacherSkillIds.clear();
          if (event.target.checked) {
            teacherSkills.forEach(skill => selectedTeacherSkillIds.add(skill.id));
          }
          renderTeacherSkillsPage();
        });
        document.getElementById('bulkSkillClassChecklist')?.addEventListener('change', syncTeacherSkillBulkControls);
        document.getElementById('bulkAssignSkillsBtn')?.addEventListener('click', bulkAssignTeacherSkills);
        document.getElementById('bulkDeleteSkillsBtn')?.addEventListener('click', bulkDeleteTeacherSkills);
      }

      // Switch to requested view
      const co=isCoTeacher();
      modal.querySelectorAll('.teacher-dash-navbtn').forEach(button=>{button.hidden=co && !['dash-reports','dash-classes','dash-assignments','dash-notebook','dash-lesson-plans','dash-account'].includes(button.dataset.view);});
      const classCreation = document.getElementById('createClassBtn')?.closest('.teacher-dash-view-actions');
      if (classCreation) classCreation.hidden = co;
      document.getElementById('createClassBtn') && (document.getElementById('createClassBtn').hidden=co);
      document.getElementById('teacherPasswordSection').hidden=co;
      const targetView = co && ['dash-skills','dash-eagle-lab'].includes(view) ? 'dash-reports' : (view || 'dash-reports');
      if (targetView === 'dash-assignments' && !preserveAssignmentVisit) window.TeacherAssignments?.beginVisit();
      if (targetView) {
        const viewEl = document.getElementById(targetView);
        const navBtn = modal.querySelector(`.teacher-dash-navbtn[data-view="${targetView}"]`);
        if (viewEl && navBtn) selectView(targetView);
      }

      if (targetView === 'dash-reports') {
        window.AssignmentWorkflow?.setNotificationAccess?.(!co && !!TEACHER_TOKEN);
        window.AssignmentWorkflow?.refreshNotifications?.();
      }
      if (targetView === 'dash-assignments' && preserveAssignmentVisit) {
        syncAssignmentAiPolling();
        return;
      }

      // Initialize data
      loadTeacherClasses().then(async () => {
        renderTeacherClassManagement();
        window.ClassroomSignals?.loadTeacherSignals?.();
        await loadTeacherSkills();
        if (!isCoTeacher()) renderTeacherSkillsPage();
        populateTeacherReportsClassSelect();
        populateTeacherAssignmentsClassSelect();
        syncTeacherDashboardClassSelectors();
        await refreshActiveStudentsForClass(currentTeacherClassId);
        activateReportsRosterPane();
        renderClassReports().catch(() => {});
        await loadAssignments();
        renderAdminAssignments();
        if (targetView === 'dash-notebook') window.StudentNotebook?.onTeacherDashboardOpen?.();
        if (targetView === 'dash-eagle-lab') {
          try {
            await window.EagleFeatures?.load?.('eagleLab');
            window.EagleLab?.openTeacherPanel?.();
          } catch (error) {
            console.error('The Lab failed to load:', error);
            alert('The Lab could not be loaded. Refresh the page and try again.');
          }
        }
      });
      startTeacherDashboardRosterPolling();
      document.getElementById('teacherPasswordStatus').textContent = '';
      document.getElementById('teacherCurrentPassword').value = '';
      document.getElementById('teacherNewPassword').value = '';
      syncShellDebugSettings();
    }

    function populateTeacherReportsClassSelect() {
      const sel = document.getElementById('teacherReportsClassSelect');
      if (!sel) return;
      sel.innerHTML = teacherClasses.map(c => `<option value="${escapeHtml(c.id)}" ${c.id === currentTeacherClassId ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.join_code)})</option>`).join('');
    }

    function populateTeacherAssignmentsClassSelect() {
      const sel = document.getElementById('teacherAssignmentsClassSelect');
      if (!sel) return;
      if (!teacherClasses.length) {
        sel.innerHTML = '';
        activeAssignmentsClassId = null;
        return;
      }
      sel.innerHTML = teacherClasses.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.join_code)})</option>`).join('');
      if (!activeAssignmentsClassId || !teacherClasses.some(c => c.id === activeAssignmentsClassId)) {
        activeAssignmentsClassId = currentTeacherClassId || teacherClasses[0]?.id || null;
      }
      if (activeAssignmentsClassId) sel.value = activeAssignmentsClassId;
    }

    function syncTeacherDashboardClassSelectors() {
      if (!currentTeacherClassId || !teacherClasses.some(c => c.id === currentTeacherClassId)) {
        currentTeacherClassId = teacherClasses[0]?.id || null;
      }
      activeAssignmentsClassId = currentTeacherClassId;
      const reportSel = document.getElementById('teacherReportsClassSelect');
      if (reportSel && currentTeacherClassId) reportSel.value = currentTeacherClassId;
      const classesSel = document.getElementById('teacherClassesActiveSelect');
      if (classesSel && currentTeacherClassId) classesSel.value = currentTeacherClassId;
      const assignmentSel = document.getElementById('teacherAssignmentsClassSelect');
      if (assignmentSel && activeAssignmentsClassId) assignmentSel.value = activeAssignmentsClassId;
    }

    let activeStudentsRefreshPromise = null;
    let activeStudentsRefreshClassId = null;
    const openFilesByClass = {};

    async function refreshActiveStudentsForClass(classId) {
      const classKey = classId || currentTeacherClassId;
      if (!TEACHER_TOKEN || !classKey) return;
      if (activeStudentsRefreshPromise && activeStudentsRefreshClassId === classKey) {
        return activeStudentsRefreshPromise;
      }
      activeStudentsRefreshClassId = classKey;
      activeStudentsRefreshPromise = (async () => {
        const res = await fetch(`/api/teacher/classes/${encodeURIComponent(classKey)}/active-students`, {
          headers: { 'X-Teacher-Token': TEACHER_TOKEN }
        });
        const data = await res.json().catch(() => ({}));
        if (!data?.ok) return;
        activeStudentsByClass[classKey] = new Set((data.activeStudents || []).map(e => String(e || '').toLowerCase()));
        inQuizStudentsByClass[classKey] = new Set((data.inQuizStudents || []).map(e => String(e || '').toLowerCase()));
        lastSignInByClass[classKey] = data.lastSignInByEmail || {};
        openFilesByClass[classKey] = data.openFilesByEmail || {};
        updateRosterCells(classKey);
      })().catch(() => {});
      try {
        return await activeStudentsRefreshPromise;
      } finally {
        if (activeStudentsRefreshClassId === classKey) {
          activeStudentsRefreshClassId = null;
          activeStudentsRefreshPromise = null;
        }
      }
    }

    function updateRosterCells(classId) {
      const classKey = classId || currentTeacherClassId;
      if (!classKey) return;
      if (classKey === currentTeacherClassId) document.querySelectorAll('[data-class-student]').forEach(row => {
        const email = row.dataset.classStudent.toLowerCase();
        const online = activeStudentsByClass[classKey]?.has(email);
        row.querySelector('[data-presence]').textContent = online ? 'Signed in' : 'Offline';
        row.querySelector('[data-open-file]').textContent = online ? (openFilesByClass[classKey]?.[email] || '—') : '—';
        row.classList.toggle('student-is-online', !!online);
      });
      if (!currentMasteryData) return;
      const rosterPane = document.getElementById('class-roster-pane');
      if (!rosterPane) return;
      const students = currentMasteryData.students || [];
      const activeStudents = activeStudentsByClass[classKey] || new Set();
      const inQuizStudents = inQuizStudentsByClass[classKey] || new Set();
      const lastSignInMap = lastSignInByClass[classKey] || {};
      // Build a map of email -> element once to avoid repeated DOM queries
      const emailToEl = new Map();
      rosterPane.querySelectorAll('[data-roster-email]').forEach(el => {
        emailToEl.set(el.dataset.rosterEmail, el);
      });
      students.forEach(s => {
        const email = (s.email || '').toLowerCase();
        const el = emailToEl.get(email);
        if (!el) return;
        const isInQuiz = inQuizStudents.has(email);
        const isOnline = activeStudents.has(email);
        // Remove all state classes first, then apply exactly one
        el.classList.remove('teacher-roster-row-in-assignment', 'teacher-roster-row-online', 'teacher-roster-row-offline');
        if (isInQuiz) {
          el.classList.add('teacher-roster-row-in-assignment');
        } else if (isOnline) {
          el.classList.add('teacher-roster-row-online');
        } else {
          el.classList.add('teacher-roster-row-offline');
        }
        const lastSignInEl = el.querySelector('[data-last-sign-in]');
        if (lastSignInEl) {
          const raw = String(lastSignInMap[email] || '').trim();
          let text = 'Never';
          if (raw) {
            const parsed = new Date(raw);
            text = Number.isNaN(parsed.getTime()) ? raw : parsed.toLocaleString();
          }
          lastSignInEl.textContent = text;
        }
      });
    }

    document.getElementById('teacherDashboardBtn')?.addEventListener('click', () => {
      openTeacherDashboard('dash-reports');
    });
    document.getElementById('teacherDashRestoreBtn')?.addEventListener('click', returnToSubmissionDashboard);


    document.getElementById('settingsSaveBtn').addEventListener('click', async () => {
      if (document.getElementById('cleanupPane')?.classList?.contains('active')) {
        await window.AdminCleanup?.save?.();
        return;
      }
      // Page settings
      const page_title = document.getElementById('pageTitleInput').value.trim();
      const topbar_color = document.getElementById('topBarColorInput').value.trim();
      const ide_solid_background_enabled = document.getElementById('ideSolidBackgroundEnabled').checked;
      const ide_solid_background_color = document.getElementById('ideSolidBackgroundColor').value;
      
      // AI settings
      const ai_explainer_enabled = document.getElementById('aiEnabledModal').checked;
      const ai_notebook_feedback_enabled = document.getElementById('aiNotebookFeedbackEnabledModal').checked;
      const ai_ollama_url = document.getElementById('aiUrlInputModal').value.trim();
      const ai_model = document.getElementById('aiModelInputModal').value.trim();
      const ai_request_timeout_seconds = parseInt(document.getElementById('aiTimeoutInputModal').value, 10) || 120;
      const ai_rubric_context_tokens = Number(document.getElementById('aiRubricContextInputModal').value);
      const ai_assistant_preprompt = document.getElementById('assistantPromptInputModal').value.trim();

      // HTML runtime settings
      const html_runtime_enabled = document.getElementById('htmlRuntimeEnabledModal').checked;
      const html_runtime_timeout_seconds = parseInt(document.getElementById('htmlRuntimeTimeoutModal').value, 10) || 30;
      const html_runtime_allow_external_internet = document.getElementById('htmlAllowExternalModal').checked;
      const html_runtime_allow_popups = document.getElementById('htmlAllowPopupsModal').checked;
      const html_runtime_allow_navigation = document.getElementById('htmlAllowNavigationModal').checked;
      const html_runtime_max_fps = parseInt(document.getElementById('htmlMaxFpsModal').value, 10) || 30;
      const html_runtime_memory_limit_mb = parseInt(document.getElementById('htmlMemoryLimitModal').value, 10) || 128;
      const html_runtime_max_dom_nodes = parseInt(document.getElementById('htmlMaxDomNodesModal').value, 10) || 3000;
      const html_runtime_max_popups = parseInt(document.getElementById('htmlMaxPopupSpawnModal').value, 10) || 2;
      const python_memory_limit_mb = parseInt(document.getElementById('pythonMemoryLimitModal').value, 10) || 750;
      const python_max_concurrent_runs = parseInt(document.getElementById('pythonConcurrencyLimitModal').value, 10) || 8;
      const python_execution_timeout_seconds = Number(document.getElementById('pythonExecutionTimeoutModal').value);
      const python_module_access = collectPythonModuleAccess();
      
      const registration_enabled = document.getElementById('registrationEnabledModal').checked;
      const guest_ide_access_enabled = document.getElementById('guestIdeAccessEnabledModal').checked;
      const infra_sim_enabled = document.getElementById('infraSimEnabledModal').checked;
      const eagle_lab_enabled = document.getElementById('eagleLabEnabledModal').checked;
      const status = document.getElementById('adminSettingsStatus');
      if (status) status.textContent = 'Saving…';
      const settingsResult = await saveConfig({
        page_title, 
        topbar_color, 
        ide_solid_background_enabled,
        ide_solid_background_color,
        ai_explainer_enabled, 
        ai_notebook_feedback_enabled,
        ai_thinking: Object.fromEntries([...document.querySelectorAll('[data-ai-thinking-feature]')].map(el=>[el.dataset.aiThinkingFeature,el.checked])),
        ai_ollama_url, 
        ai_model, 
        ai_request_timeout_seconds,
        ai_rubric_context_tokens,
        ai_assistant_preprompt,
        html_runtime_enabled,
        html_runtime_timeout_seconds,
        html_runtime_allow_external_internet,
        html_runtime_allow_popups,
        html_runtime_allow_navigation,
        html_runtime_max_fps,
        html_runtime_memory_limit_mb,
        html_runtime_max_dom_nodes,
        html_runtime_max_popups,
        python_memory_limit_mb,
        python_max_concurrent_runs,
        python_module_access,
        python_execution_timeout_seconds,
        infra_sim_enabled,
        eagle_lab_enabled,
        guest_ide_access_enabled
      });
      if (!settingsResult?.ok) {
        if (status) status.textContent = settingsResult?.error || 'Could not save system settings.';
        return;
      }
      const registrationResponse = await fetch('/api/admin/registration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ enabled: registration_enabled })
      });
      const registrationResult = await registrationResponse.json().catch(() => ({}));
      if (!registrationResult?.ok) {
        if (status) status.textContent = registrationResult?.error || 'Could not save registration setting.';
        return;
      }
      currentConfig.registration_enabled = registration_enabled;

      applyConfig(currentConfig);
      if (status) status.textContent = 'Settings saved.';
      loadPythonRuntimeAdmin();
    });

    // ---- Admin Users Management ----
    document.getElementById('createTeacherBtn')?.addEventListener('click', createTeacherAccount);
    document.getElementById('createClassBtn').addEventListener('click', async () => {
      if (!TEACHER_TOKEN) return alert('Teacher login required.');
      const name = document.getElementById('newClassNameInput').value.trim();
      if (!name) return alert('Class name is required.');
      const res = await fetch('/api/teacher/classes/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
        body: JSON.stringify({ name })
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) return alert(j?.error || 'Failed to create class');
      document.getElementById('newClassNameInput').value = '';
      await loadTeacherClasses();
      populateTeacherReportsClassSelect();
      populateTeacherAssignmentsClassSelect();
      syncTeacherDashboardClassSelectors();
      renderTeacherClassManagement();
      renderClassSelector();
      await refreshActiveStudentsForClass(currentTeacherClassId);
      await renderClassReports();
      await loadAssignments();
    });

    document.getElementById('teacherChangePasswordBtn').addEventListener('click', async () => {
      if (!TEACHER_TOKEN) return;
      const currentPassword = document.getElementById('teacherCurrentPassword').value;
      const newPassword = document.getElementById('teacherNewPassword').value;
      const statusEl = document.getElementById('teacherPasswordStatus');
      statusEl.textContent = '';
      statusEl.style.color = '';
      if (!currentPassword || !newPassword) {
        statusEl.textContent = 'Enter current and new password.';
        statusEl.style.color = '#ef5350';
        return;
      }
      try {
        const res = await fetch('/api/teacher/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ currentPassword, newPassword })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) {
          statusEl.textContent = j?.error || 'Could not update password.';
          statusEl.style.color = '#ef5350';
          return;
        }
        document.getElementById('teacherCurrentPassword').value = '';
        document.getElementById('teacherNewPassword').value = '';
        statusEl.textContent = 'Password updated.';
        statusEl.style.color = '#4caf50';
      } catch {
        statusEl.textContent = 'Network error.';
        statusEl.style.color = '#ef5350';
      }
    });

    async function adminResetPassword(email) {
      if (!confirm(`Reset password for ${email}?`)) return;
      const res = await fetch('/api/admin/users/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ email })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) {
        const pwd = j.temp_password;
        const msg = document.createElement('div');
        msg.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);background:#1e1e2e;border:1px solid #444;border-radius:12px;padding:24px;z-index:9999;min-width:320px;text-align:center;box-shadow:0 8px 32px rgba(0,0,0,.5)';
        const safeEmail = document.createElement('b');
        safeEmail.textContent = email;
        const codeEl = document.createElement('code');
        codeEl.style.cssText = 'display:block;background:#111;padding:10px 16px;border-radius:6px;font-size:1.1em;letter-spacing:.05em;margin:8px 0;user-select:all;overflow-wrap:anywhere';
        codeEl.textContent = pwd;
        const note = document.createElement('p');
        note.style.cssText = 'color:#f59e0b;font-size:.82em;margin:8px 0 16px';
        note.textContent = 'Instruct the student to change this password immediately.';
        const copyBtn = document.createElement('button');
        copyBtn.style.cssText = 'margin-right:8px;padding:6px 14px;border-radius:6px;border:none;background:#3b82f6;color:#fff;cursor:pointer';
        copyBtn.textContent = 'Copy';
        copyBtn.addEventListener('click', () => { navigator.clipboard?.writeText(pwd); copyBtn.textContent = 'Copied!'; });
        const closeBtn = document.createElement('button');
        closeBtn.style.cssText = 'padding:6px 14px;border-radius:6px;border:none;background:#444;color:#fff;cursor:pointer';
        closeBtn.textContent = 'Close';
        closeBtn.addEventListener('click', () => msg.remove());
        const header = document.createElement('p');
        header.style.cssText = 'margin:0 0 8px;color:#ccc';
        header.append('Temporary password for ', safeEmail, ':');
        msg.append(header, codeEl, note, copyBtn, closeBtn);
        document.body.appendChild(msg);
      } else {
        alert(j.error || 'Failed');
      }
    }

    async function createTeacherAccount() {
      if (!ADMIN_TOKEN) return;
      const name = document.getElementById('newTeacherName').value.trim();
      const email = document.getElementById('newTeacherEmail').value.trim();
      const password = document.getElementById('newTeacherPassword').value.trim();
      if (!name || !email || !password) return alert('Name, email, and password are required.');
      const role = document.getElementById('newStaffRole').value;
      const res = await fetch(role === 'wiki_manager' ? '/api/admin/wiki-managers/create' : '/api/admin/teachers/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ name, email, password })
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) return alert(j?.error || 'Failed to create staff account');
      document.getElementById('newTeacherName').value = '';
      document.getElementById('newTeacherEmail').value = '';
      document.getElementById('newTeacherPassword').value = '';
      await loadAdminUsersModal();
      alert(role === 'wiki_manager' ? 'Wiki manager account created.' : 'Teacher account created.');
    }

    // ---- Admin Users Management Modal ----
    let _adminUsersData = [];
    let _adminSelectedEmails = new Set();

    function _formatBytes(bytes) {
      if (bytes == null || isNaN(bytes)) return '—';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    function _updateAdminBulkButtons() {
      const count = _adminSelectedEmails.size;
      const selCountEl = document.getElementById('adminUsersSelCount');
      if (selCountEl) selCountEl.textContent = count === 0 ? '0 selected' : `${count} selected`;
      const show = count > 0;
      ['adminBulkEnableBtn','adminBulkDisableBtn','adminBulkClearFilesBtn','adminBulkDeleteBtn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = show ? '' : 'none';
      });
    }

    function filterAdminUsersTable() {
      const q = (document.getElementById('adminUsersSearch')?.value || '').toLowerCase();
      const roleFilter = document.getElementById('adminUsersRoleFilter')?.value || 'all';
      const rows = document.querySelectorAll('#adminUsersStatsBody tr[data-email]');
      let vis = 0;
      rows.forEach(tr => {
        const email = (tr.dataset.email || '').toLowerCase();
        const name = (tr.dataset.name || '').toLowerCase();
        const searchable = (tr.dataset.search || `${name} ${email}`).toLowerCase();
        const roleMatch = roleFilter === 'all'
          || (roleFilter === 'disabled' ? tr.dataset.enabled === 'false' : tr.dataset.role === roleFilter);
        const match = roleMatch && (!q || searchable.includes(q));
        tr.style.display = match ? '' : 'none';
        if (match) vis++;
      });
      const summary = document.getElementById('adminUsersSummary');
      if (summary) summary.textContent = `Showing ${vis} of ${_adminUsersData.length} users`;
    }

    async function loadAdminUsersModal() {
      if (!ADMIN_TOKEN) return;
      const tbody = document.getElementById('adminUsersStatsBody');
      if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="admin-users-empty">Loading accounts…</td></tr>';
      const res = await fetch('/api/admin/users', { headers: { 'X-Admin-Token': ADMIN_TOKEN } });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) {
        if (tbody) tbody.innerHTML = '<tr><td colspan="8" class="admin-users-empty error">Failed to load users</td></tr>';
        return;
      }
      _adminUsersData = j.users || [];
      const students = _adminUsersData.filter(user => (user.role || 'student') === 'student').length;
      const teachers = _adminUsersData.filter(user => user.role === 'teacher').length;
      const disabled = _adminUsersData.filter(user => !user.enabled).length;
      const stats = {
        adminUsersTotalStat: _adminUsersData.length,
        adminUsersStudentStat: students,
        adminUsersTeacherStat: teachers,
        adminUsersManagerStat: _adminUsersData.filter(user => user.role === 'wiki_manager').length,
        adminUsersDisabledStat: disabled,
      };
      Object.entries(stats).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) element.textContent = String(value);
      });
      _adminSelectedEmails.clear();
      _updateAdminBulkButtons();

      if (!tbody) return;
      if (!_adminUsersData.length) {
        tbody.innerHTML = '<tr><td colspan="8" class="admin-users-empty">No users registered yet.</td></tr>';
        const summary = document.getElementById('adminUsersSummary');
        if (summary) summary.textContent = '0 users';
        return;
      }

      tbody.innerHTML = '';
      const ADMIN_USERS_RENDER_LIMIT = 100;
      const usersToRender = _adminUsersData.length > ADMIN_USERS_RENDER_LIMIT
        ? _adminUsersData.slice(0, ADMIN_USERS_RENDER_LIMIT)
        : _adminUsersData;
      const appendAdminUserRow = (u) => {
        const tr = document.createElement('tr');
        tr.dataset.email = u.email || '';
        tr.dataset.name = u.name || '';
        tr.dataset.role = u.role || 'student';
        tr.dataset.enabled = u.enabled ? 'true' : 'false';
        tr.dataset.search = [u.name, u.email, u.role, ...(u.class_names || []), u.class_name].filter(Boolean).join(' ');
        if (!u.enabled) tr.classList.add('disabled-row');
        if (_adminSelectedEmails.has(u.email)) tr.classList.add('selected-row');

        const chkTd = document.createElement('td');
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = _adminSelectedEmails.has(u.email);
        chk.addEventListener('change', () => {
          if (chk.checked) {
            _adminSelectedEmails.add(u.email);
            tr.classList.add('selected-row');
          } else {
            _adminSelectedEmails.delete(u.email);
            tr.classList.remove('selected-row');
          }
          _updateAdminBulkButtons();
          const selectAllChk = document.getElementById('adminSelectAllChk');
          if (selectAllChk) {
            const visRows = [...document.querySelectorAll('#adminUsersStatsBody tr[data-email]')].filter(r => r.style.display !== 'none');
            selectAllChk.checked = visRows.length > 0 && visRows.every(r => _adminSelectedEmails.has(r.dataset.email));
            selectAllChk.indeterminate = !selectAllChk.checked && _adminSelectedEmails.size > 0;
          }
        });
        chkTd.appendChild(chk);
        tr.appendChild(chkTd);

        const classNames = Array.isArray(u.class_names) ? u.class_names : (u.class_name ? [u.class_name] : []);
        const cells = [
          `<div class="admin-user-identity"><strong>${escapeHtml(u.name || 'Unnamed user')}</strong><span>${escapeHtml(u.email || '')}</span></div>`,
          `<span class="admin-role-badge admin-role-badge--${escapeHtml(u.role === 'wiki_manager' ? 'Wiki manager' : (u.role || 'student'))}">${escapeHtml(u.role === 'wiki_manager' ? 'Wiki manager' : (u.role || 'student'))}</span>`,
          `<div class="admin-class-list">${classNames.length ? classNames.map(name => `<span>${escapeHtml(name)}</span>`).join('') : '<em>None</em>'}</div>`,
          `<div class="admin-user-activity"><span><strong>Last sign-in</strong> ${escapeHtml(u.last_sign_in || 'Never')}</span><span><strong>Registered</strong> ${escapeHtml(u.created_at || '—')}</span><span class="stat-ip">${escapeHtml(u.last_ip || 'No IP recorded')}</span></div>`,
          `<div class="admin-user-storage"><strong>${_formatBytes(u.storage_bytes)}</strong><span>${String(u.file_count ?? 0)} file${Number(u.file_count || 0) === 1 ? '' : 's'}</span></div>`,
          `<span class="admin-status-badge ${u.enabled ? 'is-active' : 'is-disabled'}">${u.enabled ? 'Active' : 'Disabled'}</span>`,
        ];
        cells.forEach(html => {
          const td = document.createElement('td');
          td.innerHTML = html;
          tr.appendChild(td);
        });

        // Actions cell
        const actTd = document.createElement('td');
        actTd.className = 'admin-user-actions';
        const resetBtn = document.createElement('button');
        resetBtn.className = 'btn secondary';
        resetBtn.textContent = 'Reset PW';
        resetBtn.addEventListener('click', () => adminResetPassword(u.email));

        const toggleBtn = document.createElement('button');
        toggleBtn.className = 'btn secondary';
        toggleBtn.textContent = u.enabled ? 'Disable' : 'Enable';
        toggleBtn.addEventListener('click', () => adminToggleUserAndReload(u.email, !u.enabled));

        const clearBtn = document.createElement('button');
        clearBtn.className = 'btn secondary';
        clearBtn.title = 'Delete all files for this user without viewing them';
        clearBtn.textContent = 'Clear Files';
        clearBtn.addEventListener('click', () => adminClearUserFiles(u.email));

        const delBtn = document.createElement('button');
        delBtn.className = 'btn secondary';
        delBtn.classList.add('admin-danger-action');
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', () => adminDeleteUserAndReload(u.email));

        actTd.append(resetBtn, toggleBtn, clearBtn, delBtn);
        tr.appendChild(actTd);
        tbody.appendChild(tr);
      };
      usersToRender.forEach(appendAdminUserRow);
      if (_adminUsersData.length > ADMIN_USERS_RENDER_LIMIT) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 8;
        td.style.textAlign = 'center';
        td.style.padding = '12px';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn secondary';
        btn.textContent = `Show all ${_adminUsersData.length} users (${_adminUsersData.length - ADMIN_USERS_RENDER_LIMIT} hidden)`;
        btn.addEventListener('click', () => {
          tbody.innerHTML = '';
          _adminUsersData.forEach(appendAdminUserRow);
        });
        td.appendChild(btn);
        tr.appendChild(td);
        tbody.appendChild(tr);
      }

      const summary = document.getElementById('adminUsersSummary');
      if (summary) summary.textContent = `${_adminUsersData.length} user(s) total`;
      filterAdminUsersTable();

      const selectAllChk = document.getElementById('adminSelectAllChk');
      if (selectAllChk) {
        selectAllChk.checked = false;
        selectAllChk.indeterminate = false;
      }
    }

    async function adminToggleUserAndReload(email, enable) {
      const res = await fetch('/api/admin/users/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ email, enabled: enable })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) await loadAdminUsersModal();
      else alert(j?.error || 'Failed');
    }

    async function adminClearUserFiles(email) {
      if (!confirm(`Delete ALL files for ${email}? This cannot be undone. The account itself will remain.`)) return;
      const res = await fetch('/api/admin/users/clear-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ email })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { await loadAdminUsersModal(); alert('Files cleared.'); }
      else alert(j?.error || 'Failed');
    }

    async function adminDeleteUserAndReload(email) {
      if (!confirm(`Permanently delete ${email} and ALL their files? This cannot be undone.`)) return;
      const res = await fetch('/api/admin/users/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ email })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { _adminSelectedEmails.delete(email); await loadAdminUsersModal(); }
      else alert(j?.error || 'Failed');
    }

    // Wire up admin users modal buttons
    document.getElementById('adminUsersBtn')?.addEventListener('click', () => {
      document.getElementById('adminUsersModal').style.display = 'flex';
      loadAdminUsersModal();
    });
    document.getElementById('adminUsersCloseBtn')?.addEventListener('click', () => {
      document.getElementById('adminUsersModal').style.display = 'none';
    });
    document.getElementById('adminUsersRefreshBtn')?.addEventListener('click', loadAdminUsersModal);
    document.getElementById('adminUsersSearch')?.addEventListener('input', filterAdminUsersTable);
    document.getElementById('adminUsersRoleFilter')?.addEventListener('change', filterAdminUsersTable);
    document.getElementById('serverHealthBtn')?.addEventListener('click', () => {
      document.getElementById('serverHealthModal').style.display = 'flex';
      loadServerHealth();
      startAdminExecutionPolling();
    });
    document.getElementById('serverHealthCloseBtn')?.addEventListener('click', () => {
      document.getElementById('serverHealthModal').style.display = 'none';
      stopAdminExecutionPolling();
    });
    document.getElementById('serverHealthRefreshBtn')?.addEventListener('click', loadServerHealth);
    document.getElementById('adminExecutionList')?.addEventListener('click', event => {
      const button = event.target.closest?.('[data-execution-kill]');
      if (!button) return;
      killAdminExecution(button.dataset.executionKill, button.dataset.executionName, button);
    });

    document.getElementById('adminSelectAllChk')?.addEventListener('change', (e) => {
      const checked = e.target.checked;
      const rows = [...document.querySelectorAll('#adminUsersStatsBody tr[data-email]')].filter(r => r.style.display !== 'none');
      rows.forEach(tr => {
        const chk = tr.querySelector('input[type=checkbox]');
        if (chk) chk.checked = checked;
        if (checked) {
          _adminSelectedEmails.add(tr.dataset.email);
          tr.classList.add('selected-row');
        } else {
          _adminSelectedEmails.delete(tr.dataset.email);
          tr.classList.remove('selected-row');
        }
      });
      _updateAdminBulkButtons();
    });

    document.getElementById('adminBulkEnableBtn')?.addEventListener('click', async () => {
      const emails = [..._adminSelectedEmails];
      if (!emails.length) return;
      if (!confirm(`Enable ${emails.length} account(s)?`)) return;
      const res = await fetch('/api/admin/users/bulk-toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ emails, enabled: true })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { _adminSelectedEmails.clear(); await loadAdminUsersModal(); }
      else alert(j?.error || 'Failed');
    });

    document.getElementById('adminBulkDisableBtn')?.addEventListener('click', async () => {
      const emails = [..._adminSelectedEmails];
      if (!emails.length) return;
      if (!confirm(`Disable ${emails.length} account(s)?`)) return;
      const res = await fetch('/api/admin/users/bulk-toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ emails, enabled: false })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { _adminSelectedEmails.clear(); await loadAdminUsersModal(); }
      else alert(j?.error || 'Failed');
    });

    document.getElementById('adminBulkClearFilesBtn')?.addEventListener('click', async () => {
      const emails = [..._adminSelectedEmails];
      if (!emails.length) return;
      if (!confirm(`Delete ALL files for ${emails.length} selected account(s)? Accounts remain active. This cannot be undone.`)) return;
      const res = await fetch('/api/admin/users/bulk-clear-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ emails })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { _adminSelectedEmails.clear(); await loadAdminUsersModal(); alert(`Files cleared for ${j.cleared?.length ?? 0} account(s).`); }
      else alert(j?.error || 'Failed');
    });

    document.getElementById('adminBulkDeleteBtn')?.addEventListener('click', async () => {
      const emails = [..._adminSelectedEmails];
      if (!emails.length) return;
      if (!confirm(`Permanently DELETE ${emails.length} account(s) and ALL their files? This cannot be undone.`)) return;
      const res = await fetch('/api/admin/users/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
        body: JSON.stringify({ emails })
      });
      const j = await res.json().catch(() => ({}));
      if (j?.ok) { _adminSelectedEmails.clear(); await loadAdminUsersModal(); }
      else alert(j?.error || 'Failed');
    });

    function teacherStudentActionsHtml(classId, student) {
      return `
        <div class="teacher-dash-student-actions">
          <button type="button" class="btn secondary cls-edit-name-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}" data-name="${escapeHtml(student.name || '')}">Edit profile</button>
          <button type="button" class="btn secondary cls-audit-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}" data-name="${escapeHtml(student.name || student.email)}">Browse files</button>
          <button type="button" class="btn secondary cls-reset-examples-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}" data-name="${escapeHtml(student.name || student.email)}">Reset examples</button>
          <button type="button" class="btn secondary cls-reset-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}">Reset PW</button>
          <button type="button" class="btn secondary cls-toggle-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}" data-enable="${!student.enabled}">${student.enabled ? 'Lock' : 'Unlock'}</button>
          <button type="button" class="btn stop cls-remove-btn" data-class="${escapeHtml(classId)}" data-email="${escapeHtml(student.email)}">Remove</button>
        </div>`;
    }

    function studentNameCells(student, pasted = false) {
      return `<td>${escapeHtml(student.first_name ?? student.name ?? '')}${pasted ? ' <span class="assignment-paste-flag" title="Pasted text in this submission" aria-label="Pasted text">⚑</span>' : ''}</td><td>${escapeHtml(student.last_name || '')}</td>`;
    }
    function studentNameSort(a, b) {
      return String(a.last_name || '').localeCompare(String(b.last_name || ''), undefined, {sensitivity:'base'})
        || String(a.first_name ?? a.name ?? a.email ?? '').localeCompare(String(b.first_name ?? b.name ?? b.email ?? ''), undefined, {sensitivity:'base'});
    }
    function renderTeacherClassManagement() {
      const wrap = document.getElementById('teacherClassList');
      const activeSelect = document.getElementById('teacherClassesActiveSelect');
      if (!wrap) return;
      const canShowAiToggle = !!currentConfig?.ai_explainer_enabled;
      if (!teacherClasses.length) {
        if (activeSelect) {
          activeSelect.replaceChildren();
          activeSelect.disabled = true;
        }
        wrap.innerHTML = isCoTeacher() ? '<p class="meta">No classes are available.</p>'
          : '<p class="meta">Create a class to get a join code and manage your roster.</p>';
        return;
      }
      if (activeSelect) {
        activeSelect.disabled = false;
        activeSelect.innerHTML = teacherClasses.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.join_code)})</option>`).join('');
      }
      const selectedClassId = currentTeacherClassId || teacherClasses[0]?.id;
      const activeClass = teacherClasses.find(c => c.id === selectedClassId) || teacherClasses[0];
      currentTeacherClassId = activeClass?.id || null;
      syncTeacherDashboardClassSelectors();
      const aiToggleTemplate = (cls) => canShowAiToggle
        ? `<label class="choice-item"><input type="checkbox" class="cls-ai" data-class="${escapeHtml(cls.id)}" ${cls.settings?.ai_enabled ? 'checked' : ''}><span class="choice-text">AI enabled</span></label>`
        : '';
      wrap.innerHTML = activeClass ? `
        <div class="teacher-dash-class-card">
          <div class="teacher-dash-class-card-header">
            <div>
              <div class="teacher-dash-class-name">${escapeHtml(activeClass.name)}</div>
              <div class="teacher-dash-class-code">
                <span>Join code <strong>${escapeHtml(activeClass.join_code)}</strong></span>
                <button class="btn secondary show-class-code-btn" type="button">Show large</button>
                <button class="btn secondary copy-class-code-btn" type="button" data-code="${escapeHtml(activeClass.join_code)}">Copy code</button>
              </div>
            </div>
            <button class="btn stop delete-class-btn" type="button" data-class="${escapeHtml(activeClass.id)}" data-name="${escapeHtml(activeClass.name)}">Delete class</button>
          </div>
          <div class="teacher-dash-classroom-settings">
            <div class="teacher-dash-classroom-settings-title">Classroom features</div>
            <div class="choice-grid teacher-dash-feature-grid">
              ${aiToggleTemplate(activeClass)}
              <label class="choice-item"><input type="checkbox" class="cls-student-ide" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.student_ide_access_enabled !== false ? 'checked' : ''}><span class="choice-text">Student IDE access</span></label>
              <label class="choice-item"><input type="checkbox" class="cls-challenges" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.challenges_enabled !== false ? 'checked' : ''}><span class="choice-text">Student challenges</span></label>
              <label class="choice-item"><input type="checkbox" class="cls-raise-hand" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.raise_hand_enabled !== false ? 'checked' : ''}><span class="choice-text">Raise hand &amp; questions</span></label>
              <label class="choice-item"><input type="checkbox" class="cls-teacher-send" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.teacher_file_send_enabled !== false ? 'checked' : ''}><span class="choice-text">Teacher can send files</span></label>
              <label class="choice-item"><input type="checkbox" class="cls-student-send" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.student_send_to_teacher_enabled !== false ? 'checked' : ''}><span class="choice-text">Students send to teacher</span></label>
              <label class="choice-item"><input type="checkbox" class="cls-peer-share" data-class="${escapeHtml(activeClass.id)}" ${activeClass.settings?.student_peer_sharing_enabled ? 'checked' : ''}><span class="choice-text">Student peer sharing</span></label>
            </div>
            <label>Editor copy and paste
              <select class="cls-editor-clipboard">
                <option value="allow" ${(activeClass.settings?.editor_clipboard || 'allow') === 'allow' ? 'selected' : ''}>Allow copy and paste</option>
                <option value="block" ${activeClass.settings?.editor_clipboard === 'block' ? 'selected' : ''}>Always block copy and paste</option>
                <option value="outstanding" ${activeClass.settings?.editor_clipboard === 'outstanding' ? 'selected' : ''}>Block while an outstanding assignment accepts submissions</option>
              </select>
            </label><p class="option-help">Applies to student code editors, including cut and text dropping. An outstanding assignment has files or questions still to submit. Restrictions follow enrolled students across class switches; teacher views are exempt.</p>
            <button class="btn secondary cls-group-projects" type="button">Group Projects <span class="group-settings-state">${activeClass.settings?.group_projects_enabled ? 'On' : 'Off'}</span></button>
            <button class="btn secondary save-class-settings-btn" data-class="${escapeHtml(activeClass.id)}" style="font-size:12px; margin-bottom:10px;">Save classroom settings</button>
          </div>
          <div style="margin-bottom:10px;">
            <label style="font-size:12px; margin:0 0 4px; display:block;">AI Grading Rigor: <span class="cls-rigor-label" data-class="${escapeHtml(activeClass.id)}">${rigorLevelLabel(activeClass.settings?.ai_grading_rigor || 5)}</span> (${activeClass.settings?.ai_grading_rigor || 5}/10)</label>
            <input type="range" min="1" max="10" value="${activeClass.settings?.ai_grading_rigor || 5}" class="cls-rigor" data-class="${escapeHtml(activeClass.id)}" style="width:100%;">
          </div>
          <section class="teacher-class-wiki-card" aria-label="Home background for ${escapeHtml(activeClass.name)}">
            <div class="teacher-class-wiki-copy"><span class="teacher-class-wiki-kicker">Student Home</span><strong>Custom class background</strong><p>Students in this class see this image on the home page. The site default is used when no class image is set.</p><span class="teacher-class-background-status" data-class-background-status="${escapeHtml(activeClass.id)}">${activeClass.settings?.home_background_asset ? 'Custom image active' : 'Using site default'}</span></div>
            <div class="teacher-class-wiki-actions">
              <input class="teacher-class-background-input" data-class-background-input="${escapeHtml(activeClass.id)}" type="file" accept="image/jpeg,image/png,image/webp">
              <button class="btn secondary upload-class-background-btn" data-class="${escapeHtml(activeClass.id)}" type="button">Upload image</button>
              <button class="btn secondary reset-class-background-btn" data-class="${escapeHtml(activeClass.id)}" type="button" ${activeClass.settings?.home_background_asset ? '' : 'disabled'}>Use site default</button>
            </div>
          </section>
          <section class="teacher-class-wiki-card" aria-label="Wiki material for ${escapeHtml(activeClass.name)}">
            <div class="teacher-class-wiki-copy"><span class="teacher-class-wiki-kicker">Coding Wiki</span><strong>Class material lives in the shared wiki</strong><p>Open a page or folder and choose <b>Feature for class</b> to place it on this class home. The class is selected before the action is saved.</p></div>
            <div class="teacher-class-wiki-actions">
              <button class="btn run open-class-wiki-btn" type="button">Open Wiki</button>
            </div>
          </section>
          <h3 class="teacher-class-roster-title">Students (${activeClass.students?.length || 0})</h3>
          ${activeClass.canManageClass !== false ? window.AssignmentWorkflow.windowForm(activeClass) : ''}
          <div class="class-students-scroll"><table class="scores-table class-students-table"><thead><tr><th>First name</th><th>Last name</th><th>Student ID</th><th>Presence</th><th>Open file</th><th>Accommodations</th><th>Actions</th></tr></thead><tbody>
          ${[...(activeClass.students || [])].sort(studentNameSort).map(student => `
            <tr data-class-student="${escapeHtml(student.email)}">
              ${studentNameCells(student)}<td>${escapeHtml(student.student_id || '')}${student.is_coteacher ? '<span class="skill-chip">CoTeacher</span>' : ''}</td>
              <td data-presence>Offline</td><td data-open-file>—</td>
              <td>${escapeHtml(window.AssignmentWorkflow.accommodationLabel(student))}${activeClass.canManageClass !== false ? `<button type="button" class="btn secondary assignment-accommodation-edit" data-email="${escapeHtml(student.email)}">Edit accommodations</button>` : ''}</td>
              <td><button type="button" class="btn secondary cls-notebook-check" data-email="${escapeHtml(student.email)}">View notebook</button>${activeClass.canManageClass !== false ? teacherStudentActionsHtml(activeClass.id, student) + `<button type="button" class="btn secondary cls-coteacher-btn" data-email="${escapeHtml(student.email)}" data-enabled="${student.is_coteacher ? 'true' : 'false'}">${student.is_coteacher ? 'Remove CoTeacher' : 'Make CoTeacher'}</button>` : ''}</td>
            </tr>`).join('') || '<tr><td colspan="7">No students enrolled.</td></tr>'}
          </tbody></table></div>
        </div>
      ` : '';
      if (activeClass?.canManageClass === false) {
        wrap.querySelectorAll('.teacher-dash-classroom-settings, .teacher-class-wiki-card, .delete-class-btn, .cls-rigor').forEach(node => node.hidden = true);
        wrap.querySelectorAll('.cls-rigor-label').forEach(node => node.parentElement.hidden = true);
      }
      refreshActiveStudentsForClass(activeClass?.id);
      wrap.querySelectorAll('.cls-notebook-check').forEach(button => button.addEventListener('click', () => window.StudentNotebook?.openStudentNotebook(activeClass.id, button.dataset.email)));
      if (activeClass && activeClass.canManageClass !== false) window.AssignmentWorkflow.bindClass(wrap, activeClass);
      if (activeClass && activeClass.canManageClass !== false) window.ExternalTools?.bindClass?.(wrap, activeClass);
      wrap.querySelector('.cls-group-projects')?.addEventListener('click', () => {
        window.GroupProjectUI?.teacherDashboard(activeClass, cls => applyClassSettingsPatch(cls.id, cls.settings));
      });
      wrap.querySelectorAll('.cls-coteacher-btn').forEach(btn => btn.onclick = async () => {
        const res = await fetch('/api/teacher/classes/coteacher', {method:'POST', headers:{'Content-Type':'application/json', 'X-Teacher-Token':TEACHER_TOKEN}, body:JSON.stringify({classId:activeClass.id, email:btn.dataset.email, enabled:btn.dataset.enabled !== 'true'})});
        const data = await res.json();
        if (!data.ok) return alert(data.error);
        await loadTeacherClasses(); renderTeacherClassManagement();
      });
      const showJoinCode = () => {
        const dialog = document.getElementById('teacherJoinCodeDialog');
        document.getElementById('teacherJoinCodeTitle').textContent = activeClass.name;
        document.getElementById('teacherJoinCodeDisplay').textContent = activeClass.join_code;
        if (!dialog.open) dialog.showModal();
      };
      wrap.querySelector('.show-class-code-btn')?.addEventListener('click', showJoinCode);
      wrap.querySelectorAll('.copy-class-code-btn').forEach(btn => btn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.code || '');
          const previous = btn.textContent;
          btn.textContent = 'Copied';
          setTimeout(() => { btn.textContent = previous; }, 1400);
        } catch {
          showJoinCode();
        }
      }));
      wrap.querySelectorAll('.open-class-wiki-btn').forEach(btn => btn.addEventListener('click', async () => {
        document.getElementById('teacherDashboardModal').style.display = 'none';
        if (window.WikiReader?.selectClass) await window.WikiReader.selectClass(currentTeacherClassId, { show: true }).catch(() => {});
        else window.WikiReader?.showHome?.();
      }));
      wrap.querySelectorAll('.upload-class-background-btn').forEach(btn => btn.addEventListener('click', async () => {
        const classId = btn.dataset.class;
        const input = wrap.querySelector(`[data-class-background-input="${CSS.escape(classId)}"]`);
        const status = wrap.querySelector(`[data-class-background-status="${CSS.escape(classId)}"]`);
        const file = input?.files?.[0];
        if (!file) { if (status) status.textContent = 'Choose an image first.'; return; }
        btn.disabled = true;
        if (status) status.textContent = 'Uploading…';
        try {
          const form = new FormData();
          form.append('image', file);
          const response = await fetch(`/api/teacher/classes/${encodeURIComponent(classId)}/home-background`, {
            method: 'POST', headers: { 'X-Teacher-Token': TEACHER_TOKEN }, body: form,
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || 'Could not upload the class background.');
          await loadTeacherClasses();
          renderTeacherClassManagement();
          window.WikiReader?.loadHome?.({ quiet: true }).catch(() => {});
        } catch (error) {
          if (status) status.textContent = error?.message || 'Could not upload the class background.';
          btn.disabled = false;
        }
      }));
      wrap.querySelectorAll('.reset-class-background-btn').forEach(btn => btn.addEventListener('click', async () => {
        const classId = btn.dataset.class;
        const status = wrap.querySelector(`[data-class-background-status="${CSS.escape(classId)}"]`);
        btn.disabled = true;
        if (status) status.textContent = 'Restoring site default…';
        try {
          const response = await fetch(`/api/teacher/classes/${encodeURIComponent(classId)}/home-background`, {
            method: 'DELETE', headers: { 'X-Teacher-Token': TEACHER_TOKEN },
          });
          const result = await response.json().catch(() => ({}));
          if (!response.ok || !result.ok) throw new Error(result.error || 'Could not reset the class background.');
          await loadTeacherClasses();
          renderTeacherClassManagement();
          window.WikiReader?.loadHome?.({ quiet: true }).catch(() => {});
        } catch (error) {
          if (status) status.textContent = error?.message || 'Could not reset the class background.';
          btn.disabled = false;
        }
      }));
      wrap.querySelectorAll('.delete-class-btn').forEach(btn => btn.addEventListener('click', async () => {
        const classId = btn.dataset.class;
        const className = btn.dataset.name || 'this class';
        if (!confirm(`Delete class "${className}"? Students in this class will become unassigned.`)) return;
        const res = await fetch('/api/teacher/classes/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ classId })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to delete class');
        await loadTeacherClasses();
        syncTeacherDashboardClassSelectors();
        renderTeacherClassManagement();
        renderClassSelector();
        await loadAssignments();
      }));
      wrap.querySelectorAll('.save-class-settings-btn').forEach(btn => btn.addEventListener('click', async () => {
        const classId = btn.dataset.class;
        const ai = canShowAiToggle ? wrap.querySelector(`.cls-ai[data-class="${CSS.escape(classId)}"]`)?.checked : undefined;
        const rigor = parseInt(wrap.querySelector(`.cls-rigor[data-class="${CSS.escape(classId)}"]`)?.value || '5', 10) || 5;
        const settingsPayload = {
          editor_clipboard: wrap.querySelector('.cls-editor-clipboard')?.value || 'allow',
          ai_grading_rigor: rigor,
          student_ide_access_enabled: !!wrap.querySelector(`.cls-student-ide[data-class="${CSS.escape(classId)}"]`)?.checked,
          challenges_enabled: !!wrap.querySelector(`.cls-challenges[data-class="${CSS.escape(classId)}"]`)?.checked,
          raise_hand_enabled: !!wrap.querySelector(`.cls-raise-hand[data-class="${CSS.escape(classId)}"]`)?.checked,
          teacher_file_send_enabled: !!wrap.querySelector(`.cls-teacher-send[data-class="${CSS.escape(classId)}"]`)?.checked,
          student_send_to_teacher_enabled: !!wrap.querySelector(`.cls-student-send[data-class="${CSS.escape(classId)}"]`)?.checked,
          student_peer_sharing_enabled: !!wrap.querySelector(`.cls-peer-share[data-class="${CSS.escape(classId)}"]`)?.checked,
        };
        if (canShowAiToggle) settingsPayload.ai_enabled = !!ai;
        const res = await fetch('/api/teacher/classes/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ classId, settings: settingsPayload })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to save class settings');
        await loadTeacherClasses();
        syncTeacherDashboardClassSelectors();
        renderTeacherClassManagement();
        renderClassSelector();
      }));
      wrap.querySelectorAll('.cls-rigor').forEach(slider => slider.addEventListener('input', () => {
        const classId = slider.dataset.class;
        const label = wrap.querySelector(`.cls-rigor-label[data-class="${CSS.escape(classId)}"]`);
        if (label) label.textContent = rigorLevelLabel(slider.value);
      }));
      wrap.querySelectorAll('.cls-remove-btn').forEach(btn => btn.addEventListener('click', async () => {
        const res = await fetch('/api/teacher/classes/remove-student', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ classId: btn.dataset.class, studentEmail: btn.dataset.email })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to remove student');
        await loadTeacherClasses();
        syncTeacherDashboardClassSelectors();
        renderTeacherClassManagement();
      }));
      wrap.querySelectorAll('.cls-reset-btn').forEach(btn => btn.addEventListener('click', async () => {
        const res = await fetch('/api/teacher/students/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ email: btn.dataset.email })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to reset password');
        alert(`Temporary password for ${btn.dataset.email}: ${j.temp_password}`);
      }));
      wrap.querySelectorAll('.cls-toggle-btn').forEach(btn => btn.addEventListener('click', async () => {
        const res = await fetch('/api/teacher/students/toggle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ email: btn.dataset.email, enabled: btn.dataset.enable === 'true' })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to update student account');
        await loadTeacherClasses();
        syncTeacherDashboardClassSelectors();
        renderTeacherClassManagement();
      }));
      wrap.querySelectorAll('.cls-edit-name-btn').forEach(btn => btn.onclick = () => {
        const student = activeClass.students.find(s => s.email === btn.dataset.email);
        openProfileEditor(student, '/api/teacher/students/update', {'X-Teacher-Token':TEACHER_TOKEN}, async () => { await loadTeacherClasses(); renderTeacherClassManagement(); });
      });
      wrap.querySelectorAll('.cls-audit-btn').forEach(btn => btn.addEventListener('click', () => {
        if (window.ClassroomFiles?.openAuditModal) {
          window.ClassroomFiles.openAuditModal(btn.dataset.class, btn.dataset.email, btn.dataset.name);
        } else {
          alert('File audit is unavailable. Please hard-refresh the page (Ctrl+F5).');
        }
      }));
      wrap.querySelectorAll('.cls-reset-examples-btn').forEach(btn => btn.addEventListener('click', () => {
        window.ClassroomFiles?.resetStudentExamples?.(btn.dataset.class, btn.dataset.email, btn.dataset.name);
      }));
      window.ClassroomSignals?.loadTeacherSignals?.();
    }

    function renderSkillClassChecklist(selected = []) {
      const wrap = document.getElementById('skillClassChecklist');
      if (!wrap) return;
      if (!teacherClasses.length) {
        wrap.innerHTML = '<div style="color:#888; font-size:12px;">Create a class first.</div>';
        return;
      }
      wrap.innerHTML = teacherClasses.map(c => `
        <label class="choice-item">
          <input type="checkbox" class="skill-class-check" value="${escapeHtml(c.id)}" ${selected.includes(c.id) ? 'checked' : ''}>
          <span class="choice-text">${escapeHtml(c.name)} <span style="color:var(--theme-text-dim);">(${escapeHtml(c.join_code)})</span></span>
        </label>
      `).join('');
    }

    function selectedSkillClassIds() {
      return [...document.querySelectorAll('#skillClassChecklist .skill-class-check:checked')]
        .map(cb => cb.value)
        .filter(Boolean);
    }

    function selectedBulkSkillClassIds() {
      return [...document.querySelectorAll('#bulkSkillClassChecklist .bulk-skill-class-check:checked')]
        .map(cb => cb.value)
        .filter(Boolean);
    }

    function renderBulkSkillClassChecklist() {
      const wrap = document.getElementById('bulkSkillClassChecklist');
      if (!wrap) return;
      const selectedClassIds = new Set(selectedBulkSkillClassIds());
      if (!teacherClasses.length) {
        wrap.innerHTML = '<div class="teacher-skill-bulk-empty">Create a class first.</div>';
        return;
      }
      wrap.innerHTML = teacherClasses.map(cls => `
        <label class="choice-item">
          <input type="checkbox" class="bulk-skill-class-check" value="${escapeHtml(cls.id)}" ${selectedClassIds.has(cls.id) ? 'checked' : ''}>
          <span class="choice-text">${escapeHtml(cls.name)} <span>(${escapeHtml(cls.join_code)})</span></span>
        </label>
      `).join('');
    }

    function setTeacherSkillBulkStatus(message = '', isError = false) {
      const status = document.getElementById('teacherSkillBulkStatus');
      if (!status) return;
      status.textContent = message;
      status.classList.toggle('is-error', !!isError);
    }

    function syncTeacherSkillBulkControls() {
      const selectedCount = selectedTeacherSkillIds.size;
      const totalCount = teacherSkills.length;
      const selectAll = document.getElementById('teacherSkillSelectAll');
      if (selectAll) {
        selectAll.disabled = totalCount === 0;
        selectAll.checked = totalCount > 0 && selectedCount === totalCount;
        selectAll.indeterminate = selectedCount > 0 && selectedCount < totalCount;
      }
      const summary = document.getElementById('teacherSkillSelectionSummary');
      if (summary) summary.textContent = `${selectedCount} selected${totalCount ? ` of ${totalCount}` : ''}`;
      const assignBtn = document.getElementById('bulkAssignSkillsBtn');
      const deleteBtn = document.getElementById('bulkDeleteSkillsBtn');
      if (assignBtn) assignBtn.disabled = selectedCount === 0 || selectedBulkSkillClassIds().length === 0;
      if (deleteBtn) deleteBtn.disabled = selectedCount === 0;
    }

    async function bulkAssignTeacherSkills() {
      const skillIds = [...selectedTeacherSkillIds];
      const classIds = selectedBulkSkillClassIds();
      if (!skillIds.length || !classIds.length) return;
      setTeacherSkillBulkStatus('Assigning selected skill tags...');
      try {
        const res = await fetch('/api/teacher/skills/bulk-assign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ skillIds, classIds })
        });
        const data = await res.json().catch(() => ({}));
        if (!data?.ok) {
          setTeacherSkillBulkStatus(data?.error || 'Failed to assign selected skills.', true);
          return;
        }
        selectedTeacherSkillIds.clear();
        await loadTeacherSkills();
        renderTeacherSkillsPage();
        setTeacherSkillBulkStatus(
          data.updatedCount
            ? `Assigned ${skillIds.length} skill tag${skillIds.length === 1 ? '' : 's'} to the selected classes.`
            : 'Those skill tags were already assigned to the selected classes.'
        );
      } catch {
        setTeacherSkillBulkStatus('Could not reach the server. Try again.', true);
      }
    }

    async function bulkDeleteTeacherSkills() {
      const skillIds = [...selectedTeacherSkillIds];
      if (!skillIds.length) return;
      const noun = skillIds.length === 1 ? 'skill tag' : 'skill tags';
      if (!confirm(`Delete ${skillIds.length} selected ${noun}? This cannot be undone.`)) return;
      setTeacherSkillBulkStatus(`Deleting ${skillIds.length} ${noun}...`);
      try {
        const res = await fetch('/api/teacher/skills/bulk-delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ skillIds })
        });
        const data = await res.json().catch(() => ({}));
        if (!data?.ok) {
          setTeacherSkillBulkStatus(data?.error || 'Failed to delete selected skills.', true);
          return;
        }
        if (editingSkillId && selectedTeacherSkillIds.has(editingSkillId)) resetSkillForm();
        selectedTeacherSkillIds.clear();
        await loadTeacherSkills();
        renderTeacherSkillsPage();
        setTeacherSkillBulkStatus(`Deleted ${data.deletedCount || skillIds.length} ${noun}.`);
      } catch {
        setTeacherSkillBulkStatus('Could not reach the server. Try again.', true);
      }
    }

    function resetSkillForm() {
      editingSkillId = null;
      const saveBtn = document.getElementById('saveSkillBtn');
      if (saveBtn) saveBtn.textContent = 'Save Skill';
      const nameInput = document.getElementById('skillNameInput');
      const descInput = document.getElementById('skillDescriptionInput');
      if (nameInput) nameInput.value = '';
      if (descInput) descInput.value = '';
      renderSkillClassChecklist([]);
    }

    function editSkill(skillId) {
      const skill = teacherSkills.find(s => s.id === skillId);
      if (!skill) return;
      editingSkillId = skill.id;
      const saveBtn = document.getElementById('saveSkillBtn');
      if (saveBtn) saveBtn.textContent = 'Update Skill';
      const nameInput = document.getElementById('skillNameInput');
      const descInput = document.getElementById('skillDescriptionInput');
      if (nameInput) nameInput.value = skill.name || '';
      if (descInput) descInput.value = skill.description || '';
      renderSkillClassChecklist(skill.class_ids || []);
    }

    async function persistTeacherSkillOrder() {
      if (!TEACHER_TOKEN) return false;
      const orderedSkillIds = teacherSkills.map(skill => skill.id).filter(Boolean);
      if (!orderedSkillIds.length) return true;
      const res = await fetch('/api/teacher/skills/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
        body: JSON.stringify({ orderedSkillIds })
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) {
        alert(j?.error || 'Failed to save skill order');
        return false;
      }
      return true;
    }

    async function renderTeacherSkillsPage() {
      const list = document.getElementById('teacherSkillList');
      if (!list) return;
      const editingSkill = editingSkillId ? teacherSkills.find(s => s.id === editingSkillId) : null;
      const selectedClassIds = editingSkill?.class_ids || [];
      renderSkillClassChecklist(selectedClassIds);
      renderBulkSkillClassChecklist();
      if (!teacherSkills.length) {
        list.innerHTML = '<div style="color:#888; font-size:12px;">No skill tags created yet.</div>';
        syncTeacherSkillBulkControls();
        return;
      }
      list.innerHTML = teacherSkills.map(skill => `
        <div class="skill-card ${selectedTeacherSkillIds.has(skill.id) ? 'is-selected' : ''}" data-skill-id="${escapeHtml(skill.id)}" draggable="true">
          <div class="skill-card-heading">
            <label class="skill-card-selector" title="Select ${escapeHtml(skill.name || 'skill tag')}">
              <input type="checkbox" class="skill-select-check" data-id="${escapeHtml(skill.id)}" ${selectedTeacherSkillIds.has(skill.id) ? 'checked' : ''} aria-label="Select ${escapeHtml(skill.name || 'skill tag')}">
            </label>
            <span class="skill-card-handle" title="Drag to reorder">↕</span>
            <h4 style="margin:0;">${escapeHtml(skill.name || '')}</h4>
          </div>
          <div style="font-size:12px; color:var(--theme-text); white-space:pre-wrap;">${escapeHtml(skill.description || 'No description provided.')}</div>
          <div class="skill-class-pills">
            ${(skill.class_names || []).map(name => `<span class="skill-chip">${escapeHtml(name)}</span>`).join('') || '<span style="font-size:11px; color:var(--theme-text-dim);">Not assigned to classes</span>'}
          </div>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="btn secondary skill-edit-btn" data-id="${escapeHtml(skill.id)}" style="font-size:12px;">Edit</button>
            <button class="btn stop skill-delete-btn" data-id="${escapeHtml(skill.id)}" style="font-size:12px;">Delete</button>
          </div>
        </div>
      `).join('');
      const cards = [...list.querySelectorAll('.skill-card')];
      let draggedId = null;
      cards.forEach(card => {
        const skillId = card.dataset.skillId;
        card.addEventListener('dragstart', (e) => {
          draggedId = skillId;
          card.classList.add('dragging');
          if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', skillId || '');
          }
        });
        card.addEventListener('dragend', () => {
          card.classList.remove('dragging');
          cards.forEach(c => c.classList.remove('drag-over'));
        });
        card.addEventListener('dragover', (e) => {
          e.preventDefault();
          if (!draggedId || draggedId === skillId) return;
          card.classList.add('drag-over');
        });
        card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
        card.addEventListener('drop', async (e) => {
          e.preventDefault();
          card.classList.remove('drag-over');
          if (!draggedId || draggedId === skillId) return;
          const fromIndex = teacherSkills.findIndex(s => s.id === draggedId);
          const toIndex = teacherSkills.findIndex(s => s.id === skillId);
          if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
          const [moved] = teacherSkills.splice(fromIndex, 1);
          teacherSkills.splice(toIndex, 0, moved);
          const saved = await persistTeacherSkillOrder();
          if (!saved) {
            await loadTeacherSkills();
          }
          renderTeacherSkillsPage();
          setAssignmentStatus('Skill order updated');
        });
      });
      list.querySelectorAll('.skill-select-check').forEach(checkbox => checkbox.addEventListener('change', () => {
        const skillId = checkbox.dataset.id;
        if (checkbox.checked) selectedTeacherSkillIds.add(skillId);
        else selectedTeacherSkillIds.delete(skillId);
        checkbox.closest('.skill-card')?.classList.toggle('is-selected', checkbox.checked);
        syncTeacherSkillBulkControls();
      }));
      list.querySelectorAll('.skill-edit-btn').forEach(btn => btn.addEventListener('click', () => editSkill(btn.dataset.id)));
      list.querySelectorAll('.skill-delete-btn').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm('Delete this skill tag?')) return;
        const res = await fetch('/api/teacher/skills/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ skillId: btn.dataset.id })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) return alert(j?.error || 'Failed to delete skill');
        await loadTeacherSkills();
        resetSkillForm();
        renderTeacherSkillsPage();
      }));
      syncTeacherSkillBulkControls();
    }

    async function saveTeacherSkillFromForm() {
      if (!TEACHER_TOKEN) return;
      const wasEditing = !!editingSkillId;
      const name = (document.getElementById('skillNameInput')?.value || '').trim();
      const description = (document.getElementById('skillDescriptionInput')?.value || '').trim();
      const classIds = selectedSkillClassIds();
      if (!name) return alert('Skill name is required.');
      const url = editingSkillId ? '/api/teacher/skills/update' : '/api/teacher/skills/create';
      const payload = editingSkillId
        ? { skillId: editingSkillId, name, description, classIds }
        : { name, description, classIds };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
        body: JSON.stringify(payload)
      });
      const j = await res.json().catch(() => ({}));
      if (!j?.ok) return alert(j?.error || 'Failed to save skill');
      await loadTeacherSkills();
      resetSkillForm();
      renderTeacherSkillsPage();
      setAssignmentStatus(wasEditing ? 'Skill updated' : 'Skill created');
    }

    async function renderClassReports() {
      const rosterPane = document.getElementById('class-roster-pane');
      const scorePane = document.getElementById('score-overview-pane');
      const skillsPane = document.getElementById('skills-mastery-pane');
      if (!rosterPane || !scorePane || !skillsPane) return;
      if (!currentTeacherClassId) {
        rosterPane.innerHTML = '<div style="color:#888;">Select a class to view reports.</div>';
        scorePane.innerHTML = '';
        skillsPane.innerHTML = '';
        return;
      }
      rosterPane.innerHTML = '<div style="color:#888;">Loading class report…</div>';
      const res = await fetch(`/api/teacher/classes/${encodeURIComponent(currentTeacherClassId)}/mastery`, {
        headers: { 'X-Teacher-Token': TEACHER_TOKEN }
      });
      const data = await res.json().catch(() => ({}));
      if (!data.ok) {
        rosterPane.innerHTML = `<div style="color:#ef5350;">${escapeHtml(data.error || 'Failed to load class report.')}</div>`;
        scorePane.innerHTML = '';
        skillsPane.innerHTML = '';
        return;
      }
      currentMasteryData = data.report;
      const assignments = currentMasteryData.assignments || [];
      const students = currentMasteryData.students || [];
      const tags = currentMasteryData.skillTags || [];
      const skillDescriptions = currentMasteryData.skillDescriptions || {};
      const classMeta = currentMasteryData.class || {};
      const classSettings = (teacherClasses.find(c => c.id === classMeta.id)?.settings) || {};
      const activeStudents = activeStudentsByClass[currentTeacherClassId] || new Set();
      const inQuizStudents = inQuizStudentsByClass[currentTeacherClassId] || new Set();
      const lastSignInMap = lastSignInByClass[currentTeacherClassId] || {};

      rosterPane.innerHTML = `
        <div class="teacher-split-layout">
          <div class="teacher-panel-card">
            <h4>Class Snapshot</h4>
            <div style="font-size:12px; color:var(--theme-text); margin-bottom:8px;">${escapeHtml(classMeta.name || 'Class')}</div>
            <div style="font-size:12px; color:var(--theme-text); margin-bottom:6px;">AI enabled: ${classSettings.ai_enabled ? 'Yes' : 'No'}</div>
            <div style="font-size:12px; color:var(--theme-text); margin-bottom:6px;">Wiki enabled: ${classSettings.wiki_enabled ? 'Yes' : 'No'}</div>
            <div style="font-size:12px; color:var(--theme-text);">Skills tracked: ${escapeHtml(tags.join(', ') || 'None')}</div>
          </div>
          <div class="teacher-panel-card">
            <h4>Student Roster</h4>
            <div class="student-list-compact">
              ${students.map(s => {
                const email = (s.email || '').toLowerCase();
                const isInQuiz = inQuizStudents.has(email);
                const isOnline = activeStudents.has(email);
                const rowClass = isInQuiz ? 'teacher-roster-row-in-assignment' : (isOnline ? 'teacher-roster-row-online' : 'teacher-roster-row-offline');
                const rawLastSignIn = String(lastSignInMap[email] || '').trim();
                const lastSignInLabel = rawLastSignIn
                  ? (() => {
                    const parsed = new Date(rawLastSignIn);
                    return Number.isNaN(parsed.getTime()) ? rawLastSignIn : parsed.toLocaleString();
                  })()
                  : 'Never';
                return `
                <div class="${rowClass}" data-roster-email="${escapeHtml(email)}" style="border:1px solid; border-radius:8px; padding:8px;">
                  <div class="notebook-name-columns"><span>First name: <strong>${escapeHtml(s.first_name ?? s.name ?? '')}</strong></span><span>Last name: <strong>${escapeHtml(s.last_name || '')}</strong></span></div>
                  <div style="font-size:12px; color:var(--theme-text-dim);">${escapeHtml(s.email || '')}</div>
                  <div style="font-size:11px; color:var(--theme-text-dim); margin-top:4px;">Last Sign In: <span data-last-sign-in>${escapeHtml(lastSignInLabel)}</span></div>
                </div>`;
              }).join('') || '<div style="color:#888;">No students enrolled.</div>'}
            </div>
          </div>
        </div>
      `;

      scorePane.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:8px; flex-wrap:wrap;">
          <div style="font-size:12px; color:var(--theme-text);">Students and assignment score percentages for selected class.</div>
          <div style="display:flex; gap:8px;">
            <button class="btn secondary" id="masteryExportCsvBtn">Export CSV</button>
            <button class="btn secondary" id="masteryAllPdfBtn">All Skills PDF</button>
          </div>
        </div>
        <div class="mastery-grid">
          <table>
            <thead><tr><th>First name</th><th>Last name</th>${assignments.map(a => `<th>${escapeHtml(a.name)}</th>`).join('')}</tr></thead>
            <tbody>
              ${students.map(s => `
                <tr>
                  ${studentNameCells(s)}
                  ${assignments.map(a => {
                    const score = s.assignmentScores?.[a.name]?.percent;
                    return `<td class="${masteryBandClass(score)}">${score === null || score === undefined ? 'Untested' : `${Math.round(score)}%`}</td>`;
                  }).join('')}
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      scorePane.querySelector('#masteryExportCsvBtn')?.addEventListener('click', exportMasteryCsv);
      scorePane.querySelector('#masteryAllPdfBtn')?.addEventListener('click', () => openMasteryPdfReport('all'));

      skillsPane.innerHTML = `
        <div class="mastery-skills-layout">
          <div>
            <div class="teacher-panel-card">
              <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
                <label style="margin:0;">Skill</label>
                <select id="masteryAnalyticsTagSelect" style="min-width:220px; padding:8px; background:var(--theme-input-bg); color:var(--theme-text); border:1px solid var(--theme-border-mid); border-radius:8px;">
                  ${tags.length ? tags.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join('') : '<option value="">No skills</option>'}
                </select>
                <button class="btn secondary" id="masterySkillPdfBtn">Selected Skill PDF</button>
              </div>
              <div id="masterySkillDescription" class="skill-description-panel"></div>
              <div style="font-weight:700; margin-bottom:8px; color:var(--columbia-blue);">Selected Skill Distribution</div>
              <div class="chart-canvas-wrap"><canvas id="masteryTagChart"></canvas></div>
              <div class="chart-empty-note" id="masteryTagChartEmpty" style="display:none;">No scored data for this skill yet.</div>
              <div class="mastery-chart-legend" id="masteryTagLegendNote" aria-label="Mastery level legend"></div>
            </div>
            <div class="teacher-panel-card" style="margin-top:10px;">
              <div style="font-weight:700; margin-bottom:8px; color:var(--columbia-blue);">All Skills Overview (Average Mastery)</div>
              <div class="chart-canvas-wrap"><canvas id="masterySummaryChart"></canvas></div>
              <div class="chart-empty-note" id="masterySummaryChartEmpty" style="display:none;">No mastery scores recorded yet.</div>
              <div class="mastery-chart-legend" id="masterySummaryLegendNote" aria-label="Mastery level legend"></div>
              <div id="masteryAverageText" style="margin-top:10px; font-size:12px; color:var(--theme-text);"></div>
            </div>
          </div>
          <div>
            <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
              <label style="margin:0;">Feedback Scope</label>
              <select id="masteryFeedbackScopeSelect" style="min-width:180px; padding:8px; background:var(--theme-input-bg); color:var(--theme-text); border:1px solid var(--theme-border-mid); border-radius:8px;">
                <option value="all">All skills</option>
                <option value="tag">Specific skill</option>
              </select>
              <button class="btn secondary" id="masteryAiFeedbackBtn">AI Feedback</button>
              <button class="btn secondary" id="masteryAiFeedbackCopyBtn">Copy Feedback</button>
              <button class="btn secondary" id="masteryAiFeedbackSaveBtn">Save to Reports</button>
            </div>
            <div class="mastery-grid">
              <table>
                <thead><tr><th>First name</th><th>Last name</th>${tags.map(t => `<th>${escapeHtml(t)}</th>`).join('')}</tr></thead>
                <tbody>
                  ${students.map(s => `
                    <tr>
                      ${studentNameCells(s)}
                      ${tags.map(t => {
                        const score = s.skillScores?.[t];
                        return `<td class="${masteryBandClass(score)}">${score === null || score === undefined ? 'Untested' : `${Math.round(score)}%`}</td>`;
                      }).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
            <div id="masteryAiFeedbackOutput" style="margin-top:10px; color:#ddd; border:1px solid var(--theme-border-mid); border-radius:8px; background:var(--theme-input-bg); padding:12px; min-height:110px;"></div>
          </div>
        </div>
      `;
      skillsPane.querySelector('#masteryAnalyticsTagSelect')?.addEventListener('change', () => renderMasteryCharts());
      skillsPane.querySelector('#masterySkillPdfBtn')?.addEventListener('click', () => openMasteryPdfReport('tag'));
      skillsPane.querySelector('#masteryFeedbackScopeSelect')?.addEventListener('change', () => {
        const scope = skillsPane.querySelector('#masteryFeedbackScopeSelect')?.value || 'all';
        const tagSelect = skillsPane.querySelector('#masteryAnalyticsTagSelect');
        if (tagSelect) tagSelect.disabled = scope !== 'tag';
      });
      skillsPane.querySelector('#masteryAiFeedbackBtn')?.addEventListener('click', requestMasteryFeedback);
      skillsPane.querySelector('#masteryAiFeedbackCopyBtn')?.addEventListener('click', async () => {
        const text = document.getElementById('masteryAiFeedbackOutput')?.innerText || '';
        if (!text.trim()) return;
        try { await navigator.clipboard.writeText(text); } catch {}
      });
      skillsPane.querySelector('#masteryAiFeedbackSaveBtn')?.addEventListener('click', saveMasteryFeedbackToReportFile);
      const descriptionEl = skillsPane.querySelector('#masterySkillDescription');
      if (descriptionEl) {
        const firstTag = tags[0] || '';
        descriptionEl.textContent = firstTag
          ? (skillDescriptions[firstTag] || 'No description provided for this skill.')
          : 'No skill selected.';
      }
      if (document.getElementById('skills-mastery-pane')?.classList.contains('active')) {
        requestAnimationFrame(() => renderMasteryCharts());
      }
    }

    async function prepareMasteryChartsForExport() {
      const skillsPane = document.getElementById('skills-mastery-pane');
      const reportsView = document.getElementById('dash-reports');
      if (!skillsPane || !reportsView) return false;
      const wasActive = skillsPane.classList.contains('active');
      const prevPaneStyle = {
        display: skillsPane.style.display,
        visibility: skillsPane.style.visibility,
        position: skillsPane.style.position,
        pointerEvents: skillsPane.style.pointerEvents,
      };
      if (!wasActive) {
        skillsPane.classList.add('active');
        skillsPane.style.display = 'block';
        skillsPane.style.visibility = 'hidden';
        skillsPane.style.position = 'absolute';
        skillsPane.style.left = '-10000px';
        skillsPane.style.pointerEvents = 'none';
      }
      await renderMasteryCharts();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (!wasActive) {
        skillsPane.classList.remove('active');
        skillsPane.style.display = prevPaneStyle.display;
        skillsPane.style.visibility = prevPaneStyle.visibility;
        skillsPane.style.position = prevPaneStyle.position;
        skillsPane.style.pointerEvents = prevPaneStyle.pointerEvents;
        skillsPane.style.left = '';
      }
      return true;
    }

    async function renderMasteryCharts() {
      if (!window.EagleIDE?.ensureChart) {
        console.warn('Chart.js loader unavailable');
        return;
      }
      try { await window.EagleIDE.ensureChart(); } catch (e) { console.warn('Chart.js unavailable', e); return; }
      const tagSelect = document.getElementById('masteryAnalyticsTagSelect');
      const selectedTag = tagSelect?.value;
      const tagData = currentMasteryData?.analytics?.tags?.[selectedTag] || {};
      const summary = currentMasteryData?.analytics?.summary || {};
      const skillDescriptions = currentMasteryData?.skillDescriptions || {};
      const descriptionEl = document.getElementById('masterySkillDescription');
      if (descriptionEl) {
        descriptionEl.textContent = selectedTag
          ? (skillDescriptions[selectedTag] || 'No description provided for this skill.')
          : 'No skill selected.';
      }
      const averageText = document.getElementById('masteryAverageText');
      if (averageText) {
        const values = [];
        (currentMasteryData?.students || []).forEach(student => {
          Object.values(student?.skillScores || {}).forEach(val => {
            if (val !== null && val !== undefined) values.push(Number(val));
          });
        });
        const avg = values.length ? (values.reduce((sum, n) => sum + n, 0) / values.length) : null;
        averageText.textContent = `Average mastery across all skills: ${avg === null ? 'No scored data yet' : `${avg.toFixed(1)}%`}`;
      }
      const setChartEmpty = (elementId, isEmpty) => {
        const note = document.getElementById(elementId);
        if (note) note.style.display = isEmpty ? '' : 'none';
      };
      const createPie = (canvasId, payload, includeUntested = true, existingChartRef = null, emptyNoteId = '') => {
        const canvas = document.getElementById(canvasId);
        const ctx = canvas?.getContext('2d');
        if (!ctx || !window.Chart) return existingChartRef;
        if (existingChartRef) existingChartRef.destroy();
        const labels = includeUntested ? ['Red', 'Bronze', 'Silver', 'Gold', 'Untested'] : ['Red', 'Bronze', 'Silver', 'Gold'];
        const values = includeUntested
          ? [payload.red || 0, payload.bronze || 0, payload.silver || 0, payload.gold || 0, payload.untested || 0]
          : [payload.red || 0, payload.bronze || 0, payload.silver || 0, payload.gold || 0];
        const colors = includeUntested
          ? MASTERY_LEGEND_ITEMS.map((item) => item.chartColor)
          : MASTERY_LEGEND_ITEMS.filter((item) => item.key !== 'untested').map((item) => item.chartColor);
        const total = values.reduce((sum, n) => sum + Number(n || 0), 0);
        if (emptyNoteId) setChartEmpty(emptyNoteId, total <= 0);
        if (total <= 0) return null;
        return new Chart(ctx, {
          type: 'pie',
          data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)' }] },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: (item) => {
                    const count = item.raw || 0;
                    const pct = total ? Math.round((count / total) * 100) : 0;
                    return `${item.label}: ${count} (${pct}%)`;
                  },
                },
              },
            },
          },
        });
      };
      setMasteryLegend('masteryTagLegendNote', true);
      setMasteryLegend('masterySummaryLegendNote', false);
      masteryTagChart = createPie('masteryTagChart', tagData, true, masteryTagChart, 'masteryTagChartEmpty');
      masterySummaryChart = createPie('masterySummaryChart', summary, false, masterySummaryChart, 'masterySummaryChartEmpty');
    }

    async function openMasteryPdfReport(scope = 'all') {
      if (!currentMasteryData) {
        alert('Load class reports before exporting a PDF.');
        return;
      }
      if (!window.EagleIDE?.ensureJsPDF) {
        alert('PDF export is unavailable. Please refresh the page.');
        return;
      }
      try { await window.EagleIDE.ensureJsPDF(); } catch (e) {
        console.warn('jsPDF unavailable', e);
        alert('Could not load the PDF library. Check your network connection and try again.');
        return;
      }
      if (!window.jspdf?.jsPDF) {
        alert('PDF export failed to initialize.');
        return;
      }
      await prepareMasteryChartsForExport();
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: 'pt', format: 'letter' });
      const legendItems = [
        { label: 'Red', color: [211, 47, 47] },
        { label: 'Bronze', color: [205, 127, 50] },
        { label: 'Silver', color: [160, 160, 160] },
        { label: 'Gold', color: [255, 215, 0] },
        { label: 'Untested', color: [85, 85, 85] }
      ];
      const margin = 42;
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const contentWidth = pageWidth - (margin * 2);
      const className = currentMasteryData?.class?.name || 'Class';
      const tag = document.getElementById('masteryAnalyticsTagSelect')?.value || '';
      const skillDescriptions = currentMasteryData?.skillDescriptions || {};
      const students = currentMasteryData?.students || [];
      const addFooter = () => {
        const totalPages = doc.getNumberOfPages();
        for (let i = 1; i <= totalPages; i++) {
          doc.setPage(i);
          doc.setFontSize(9);
          doc.setTextColor(110);
          doc.text(`Page ${i} of ${totalPages}`, pageWidth - margin, pageHeight - 16, { align: 'right' });
        }
      };
      let y = margin;
      const lineHeight = 16;
      const ensureSpace = (need = lineHeight) => {
        if (y + need > pageHeight - 36) {
          doc.addPage();
          y = margin;
        }
      };
      const addTitle = (title, subtitle = '') => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(20);
        doc.setTextColor(22, 46, 82);
        doc.text(title, margin, y);
        y += 24;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(60);
        doc.text(`Class: ${className}`, margin, y);
        y += 14;
        doc.text(`Generated: ${new Date().toLocaleString()}`, margin, y);
        if (subtitle) {
          y += 14;
          doc.text(subtitle, margin, y);
        }
        y += 16;
      };
      const drawChartImage = (canvasId, width = 230, height = 170) => {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        ensureSpace(height + 10);
        try {
          const dataUrl = canvas.toDataURL('image/png');
          if (!dataUrl || dataUrl === 'data:,') return;
          doc.addImage(dataUrl, 'PNG', margin, y, width, height);
          y += height + 12;
        } catch (err) {
          console.warn('Failed to add chart image to PDF report.', err);
        }
      };
      const drawLegend = (includeUntested = true) => {
        const items = includeUntested ? legendItems : legendItems.filter(item => item.label !== 'Untested');
        ensureSpace(22 + (Math.ceil(items.length / 2) * 16));
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(30);
        doc.text('Legend', margin, y);
        y += 12;
        items.forEach((item, index) => {
          const col = index % 2;
          const row = Math.floor(index / 2);
          const baseX = margin + (col * 170);
          const baseY = y + (row * 16);
          doc.setFillColor(...item.color);
          doc.rect(baseX, baseY - 8, 10, 10, 'F');
          doc.setTextColor(30);
          doc.setFont('helvetica', 'normal');
          doc.text(item.label, baseX + 16, baseY);
        });
        y += (Math.ceil(items.length / 2) * 16) + 8;
      };
      const drawTableHeader = (headers) => {
        ensureSpace(24);
        doc.setFillColor(230, 238, 248);
        doc.rect(margin, y - 12, contentWidth, 20, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        const colWidth = contentWidth / headers.length;
        headers.forEach((header, i) => {
          doc.text(header, margin + (colWidth * i) + 4, y + 2);
        });
        y += 16;
      };
      const drawTableRow = (cells) => {
        ensureSpace(16);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(30);
        const colWidth = contentWidth / cells.length;
        cells.forEach((cell, i) => {
          doc.text(String(cell), margin + (colWidth * i) + 4, y);
        });
        y += 14;
      };

      if (scope === 'tag') {
        addTitle(`Skill Report: ${tag || 'Selected Skill'}`);
        const description = tag ? (skillDescriptions[tag] || 'No description provided for this skill.') : 'No skill selected.';
        doc.setFillColor(240, 245, 252);
        doc.rect(margin, y - 10, contentWidth, 66, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.text(tag || 'Skill', margin + 8, y + 8);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const descriptionLines = doc.splitTextToSize(`Description: ${description}`, contentWidth - 16);
        doc.text(descriptionLines, margin + 8, y + 24);
        y += 76;
        drawChartImage('masteryTagChart', 250, 190);
        drawLegend(true);
        drawTableHeader(['Student', 'Mastery Score']);
        students.forEach(student => {
          const score = student?.skillScores?.[tag];
          drawTableRow([student?.name || student?.email || 'Student', score === null || score === undefined ? 'Untested' : `${Math.round(score)}%`]);
        });
      } else {
        addTitle('All Skills Mastery Report', 'Includes roster and average mastery across tracked skills.');
        const values = [];
        students.forEach(student => {
          Object.values(student?.skillScores || {}).forEach(v => {
            if (v !== null && v !== undefined) values.push(Number(v));
          });
        });
        const avg = values.length ? `${(values.reduce((sum, n) => sum + n, 0) / values.length).toFixed(1)}%` : 'No scored data';
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.text(`Average Mastery: ${avg}`, margin, y);
        y += 18;
        drawChartImage('masterySummaryChart', 250, 190);
        drawLegend(false);
        drawTableHeader(['Student', 'Average Skill Mastery']);
        students.forEach(student => {
          const skillVals = Object.values(student?.skillScores || {}).filter(v => v !== null && v !== undefined).map(Number);
          const score = skillVals.length ? `${(skillVals.reduce((sum, n) => sum + n, 0) / skillVals.length).toFixed(1)}%` : 'Untested';
          drawTableRow([student?.name || student?.email || 'Student', score]);
        });
      }
      addFooter();
      const blob = doc.output('blob');
      const url = URL.createObjectURL(blob);
      const safeName = String(className).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'class';
      const filename = scope === 'tag'
        ? `${safeName}_${String(tag || 'skill').replace(/[^\w.-]+/g, '_')}_mastery.pdf`
        : `${safeName}_all_skills_mastery.pdf`;
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      const popup = window.open(url, '_blank', 'noopener');
      if (!popup) {
        // Download already triggered; popup may be blocked by the browser.
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }

    function exportMasteryCsv() {
      if (!currentMasteryData) return;
      const tags = currentMasteryData.skillTags || [];
      const rows = [['Student', ...tags]];
      (currentMasteryData.students || []).forEach(student => {
        rows.push([
          student.name || student.email || '',
          ...tags.map(tag => {
            const score = student.skillScores?.[tag];
            return score === null || score === undefined ? 'Untested' : `${Math.round(score)}%`;
          })
        ]);
      });
      const csv = rows.map(row => row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = String(currentMasteryData.class?.name || 'class').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '');
      a.download = `${safeName || 'class'}_skill_mastery.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 500);
    }

    async function requestMasteryFeedback() {
      const out = document.getElementById('masteryAiFeedbackOutput');
      const tag = document.getElementById('masteryAnalyticsTagSelect')?.value || '';
      const scope = document.getElementById('masteryFeedbackScopeSelect')?.value || 'all';
      if (!out) return;
      out.textContent = 'Generating AI feedback…';
      try {
        const res = await fetch(`/api/teacher/classes/${encodeURIComponent(currentTeacherClassId)}/mastery-feedback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ scope, tag, ...buildAiContext() })
        });
        const data = await res.json().catch(() => ({}));
        if (!data.ok) {
          out.textContent = data.error || 'Failed to generate AI feedback.';
          return;
        }
        renderMarkdownTo(out, data.feedback || '(No feedback returned.)', 'python');
      } catch {
        out.textContent = 'Network error while generating feedback.';
      }
    }

    async function saveMasteryFeedbackToReportFile() {
      const out = document.getElementById('masteryAiFeedbackOutput');
      const text = out?.innerText || '';
      if (!text.trim()) {
        alert('Generate feedback first.');
        return;
      }
      try {
        const res = await fetch(`/api/teacher/classes/${encodeURIComponent(currentTeacherClassId)}/mastery-feedback/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Teacher-Token': TEACHER_TOKEN },
          body: JSON.stringify({ feedback: text, ...buildAiContext() })
        });
        const data = await res.json().catch(() => ({}));
        if (!data.ok) {
          alert(data.error || 'Failed to save feedback report.');
          return;
        }
        alert(`Saved to ${data.path || data.fileName || 'Reports folder'}.`);
        loadFileTree();
      } catch {
        alert('Network error while saving feedback.');
      }
    }

    // ---- File Browser ----
    let _currentFolderPath = ''; // '' = root (file browser)
    let _shellCwd = '';          // '' = home (virtual shell)
    let _allFileTree = [];       // full flat tree from server
    let _selectedFileItems = new Set();
    function setWorkspaceTab(tabName) {
      window.EagleEditorEditMenu?.reset?.();
      window.EagleEditorAnnotations?.close();
      const switchBtn = document.getElementById('workspaceSwitchBtn');
      const switchLabel = document.getElementById('workspaceSwitchLabel');
      const editorContentStack = document.getElementById('editorContentStack');
      const isLoggedIn = isAuthenticated() && !guestWorkspace();
      _workspaceTab = tabName === WORKSPACE_TAB_FILES && isLoggedIn ? WORKSPACE_TAB_FILES : WORKSPACE_TAB_EDITOR;
      if (editorContentStack) editorContentStack.classList.toggle('file-browser-active', _workspaceTab === WORKSPACE_TAB_FILES);
      if (switchBtn) {
        const filesActive = _workspaceTab === WORKSPACE_TAB_FILES;
        switchBtn.setAttribute('aria-pressed', filesActive ? 'true' : 'false');
        switchBtn.setAttribute('aria-controls', filesActive ? 'editorContentStack' : 'fileBrowserTabPane');
        switchBtn.title = filesActive ? 'Return to code editor' : 'Open file browser';
        const icon = switchBtn.querySelector('[aria-hidden="true"]');
        if (icon) icon.textContent = filesActive ? '⌨️' : '📁';
        if (switchLabel) switchLabel.textContent = filesActive ? 'Editor' : 'Files';
      }
      if (_workspaceTab === WORKSPACE_TAB_FILES) {
        window.AssignmentWorkflow?.pauseEditorDevelopment?.();
        if (auditPreviewActive) closeAuditPreview();
        window.GroupProjects?.refresh();
        loadFileTree();
      } else {
        requestAnimationFrame(() => {
          try { window.eagleEditor?.refresh?.(); } catch {}
          try { teacherEditor?.refresh?.(); } catch {}
          if (teacherPaneOpen) flushPendingTeacherStream();
          window.EagleEditorAnnotations?.refresh();
        });
      }
      window.EagleWorkspaceMarkdown?.sync();
    }

    document.getElementById('workspaceSwitchBtn')?.addEventListener('click', () => {
      setWorkspaceTab(_workspaceTab === WORKSPACE_TAB_FILES ? WORKSPACE_TAB_EDITOR : WORKSPACE_TAB_FILES);
    });

    async function showFileBrowser() {
      if (guestWorkspace() || !canCurrentUserAccessIDE()) {
        hideFileBrowser();
        return;
      }
      setWorkspaceTab(WORKSPACE_TAB_FILES);
      try {
        await loadFileTree();
      } catch (err) {
        console.warn('Failed to load file tree after auth.', err);
      }
    }

    function hideFileBrowser() {
      setWorkspaceTab(WORKSPACE_TAB_EDITOR);
    }

    function _normalizeTreePath(path) {
      return String(path || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    }

    function _isTrashTreePath(path) {
      const normalized = _normalizeTreePath(path);
      return normalized === 'Trash' || normalized.startsWith('Trash/');
    }

    function setFileItemSelected(path, selected) {
      const normalized = _normalizeTreePath(path);
      if (!normalized || normalized === 'Trash') return false;
      if (selected) _selectedFileItems.add(normalized);
      else _selectedFileItems.delete(normalized);
      return _selectedFileItems.has(normalized);
    }

    function applyFilePathChange(oldPath, newPath) {
      const old = _normalizeTreePath(oldPath);
      const next = newPath == null ? null : _normalizeTreePath(newPath);
      const matches = (path) => path === old || path.startsWith(old + '/');
      const remap = (path) => next + path.slice(old.length);
      const parent = old.includes('/') ? old.slice(0, old.lastIndexOf('/')) : '';
      if (currentOpenFile?.path && !currentOpenFile.audit && !currentOpenFile.notebook && matches(_normalizeTreePath(currentOpenFile.path))) {
        if (next != null) {
          const path = remap(_normalizeTreePath(currentOpenFile.path));
          currentOpenFile = { ...currentOpenFile, path, name: path.split('/').pop() };
          if (csvEditorActive) window.WorkspaceData?.updateFile(currentOpenFile);
        } else {
          clearTimeout(_autosaveTimer);
          clearTimeout(csvAutosaveTimer);
          currentOpenFile = null;
          clearFileArtifactPreview();
          setCsvMode(false);
          editor.setValue('');
          currentBufferDirty = false;
        }
        updateActiveFileName();
        updateEditorOverlay();
      }
      if (matches(_normalizeTreePath(_currentFolderPath))) _currentFolderPath = next == null ? parent : remap(_normalizeTreePath(_currentFolderPath));
      if (matches(_normalizeTreePath(_shellCwd))) _shellCwd = next == null ? parent : remap(_normalizeTreePath(_shellCwd));
      _selectedFileItems = new Set(Array.from(_selectedFileItems).flatMap(path => matches(path) ? (next == null ? [] : [remap(path)]) : [path]));
    }

    function updateFileActionButtons() {
      if (window.EagleIDE?.connection?.isLost()) {
        document.querySelectorAll('#fileBrowserTabPane button, #fileBrowserTabPane input').forEach(control => { control.disabled = true; });
        return;
      }
      document.querySelectorAll('#fileBrowserTabPane button, #fileBrowserTabPane input').forEach(control => { control.disabled = false; });
      const selected = getSelectedTreeItems();
      const hasTrashItems = selected.some(item => item.in_trash);
      const allTrashItems = selected.length > 0 && selected.every(item => item.in_trash);
      for (const id of ['duplicateSelectedBtn', 'deleteSelectedBtn', 'moveSelectedBtn']) {
        const button = document.getElementById(id);
        if (button) button.disabled = selected.length === 0 || (id !== 'deleteSelectedBtn' && hasTrashItems);
      }
      const rename = document.getElementById('renameSelectedBtn');
      if (rename) rename.disabled = selected.length !== 1 || hasTrashItems;
      const download = document.getElementById('downloadSelectedBtn');
      if (download) download.disabled = selected.length !== 1 || selected[0]?.type !== 'file';
      const restore = document.getElementById('restoreSelectedBtn');
      if (restore) {
        restore.hidden = !(_isTrashTreePath(_currentFolderPath) || hasTrashItems);
        restore.disabled = !selected.some(item => item.restorable);
      }
      const remove = document.getElementById('deleteSelectedBtn');
      if (remove) {
        remove.textContent = allTrashItems ? '🗑️ Delete Forever' : '🗑️ Delete';
        remove.title = allTrashItems ? 'Permanently delete selected trash items' : 'Move selected files and folders to Trash';
      }
      for (const id of ['newFileBtn', 'newFolderBtn', 'uploadFileBtn']) {
        const button = document.getElementById(id);
        if (button) button.hidden = _isTrashTreePath(_currentFolderPath);
      }
      const status = document.getElementById('fileSelectionStats');
      if (status) status.textContent = `${selected.length} selected`;
      const items = _getItemsAtPath(_allFileTree, _currentFolderPath).filter(item => !item.system);
      const selectAll = document.getElementById('selectAllFilesBtn');
      if (selectAll) {
        selectAll.disabled = items.length === 0;
        selectAll.textContent = items.length && items.every(item => _selectedFileItems.has(item.path)) ? '☐ Clear Selection' : '☑ Select All';
      }
    }

    function _findItemByPath(items, path) {
      const want = _normalizeTreePath(path);
      for (const item of (items || [])) {
        if (_normalizeTreePath(item.path) === want) return item;
        if (item.type === 'folder' && item.children) {
          const found = _findItemByPath(item.children, path);
          if (found) return found;
        }
      }
      return null;
    }

    function _getItemsAtPath(tree, folderPath) {
      const normalized = _normalizeTreePath(folderPath);
      if (!normalized) return tree;
      const folder = _findItemByPath(tree, normalized);
      return folder ? (folder.children || []) : [];
    }

    function _collectTreePaths(items, out = new Set()) {
      for (const item of (items || [])) {
        if (!item?.path) continue;
        out.add(item.path);
        if (item.type === 'folder' && Array.isArray(item.children)) _collectTreePaths(item.children, out);
      }
      return out;
    }

    function _getAllFolders(items, depth = 0, out = []) {
      for (const item of (items || [])) {
        if (item?.type !== 'folder') continue;
        out.push({ path: item.path, name: item.name, depth });
        if (Array.isArray(item.children)) _getAllFolders(item.children, depth + 1, out);
      }
      return out;
    }

    function setFileStorageStats(usedBytes, limitBytes) {
      const statsEl = document.getElementById('fileStorageStats');
      if (!statsEl) return;
      const used = Number(usedBytes || 0);
      const limit = Number(limitBytes || 0);
      const remaining = Math.max(0, limit - used);
      statsEl.textContent = `Used ${_formatBytes(used)} • Remaining ${_formatBytes(remaining)}`;
    }

    async function refreshFileStorageStats() {
      const statsEl = document.getElementById('fileStorageStats');
      if (!statsEl) return;
      if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) {
        statsEl.textContent = 'Storage: —';
        return;
      }
      try {
        const res = await fetchWithDeadline('/api/files/storage', { headers: fileAuthHeaders() });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) throw new Error(j?.error || 'Storage request failed');
        setFileStorageStats(j.used_bytes, j.limit_bytes);
      } catch {
        statsEl.textContent = 'Storage: unavailable';
      }
    }

    let _fileTreeLoadPromise = null;
    let _fileTreeLoadContext = null;

    async function fetchFileTreeData() {
      if (window.EagleIDE?.connection?.isLost()) return false;
      if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) return false;
      if (!canCurrentUserAccessIDE()) return false;
      const requestContext = JSON.stringify(fileAuthHeaders());
      const res = await fetchWithDeadline('/api/files/list', { headers: fileAuthHeaders() });
      const j = await res.json().catch(() => ({}));
      if (requestContext !== JSON.stringify(fileAuthHeaders())) return false;
      if (!j.ok) return false;
      _allFileTree = j.files || [];
      // Stale folders after a delete, rename, or a different account sign-in
      // must not become invisible targets for subsequent New File actions.
      while (_currentFolderPath && !_findItemByPath(_allFileTree, _currentFolderPath)) {
        _currentFolderPath = _currentFolderPath.includes('/') ? _currentFolderPath.slice(0, _currentFolderPath.lastIndexOf('/')) : '';
      }
      if (_shellCwd && !_findItemByPath(_allFileTree, _shellCwd)) _shellCwd = _currentFolderPath;
      const existingPaths = _collectTreePaths(_allFileTree);
      for (const path of _selectedFileItems) {
        if (!existingPaths.has(path)) _selectedFileItems.delete(path);
      }
      if (j.used_bytes !== undefined && j.limit_bytes !== undefined) setFileStorageStats(j.used_bytes, j.limit_bytes);
      else refreshFileStorageStats();
      return true;
    }

    async function loadFileTree() {
      if(guestWorkspace()){hideFileBrowser();return;}
      if (window.EagleIDE?.connection?.isLost()) return;
      if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) return;
      const requestContext = JSON.stringify(fileAuthHeaders());
      if (_fileTreeLoadPromise) {
        if (_fileTreeLoadContext === requestContext) return _fileTreeLoadPromise;
        await _fileTreeLoadPromise.catch(() => {});
        return loadFileTree();
      }
      _fileTreeLoadContext = requestContext;
      const treeEl = document.getElementById('fileTree');
      // Keep the current folder visible while a slow refresh is pending.
      if (treeEl && !treeEl.firstChild) treeEl.innerHTML = '<div class="skeleton file-tree-skeleton" aria-hidden="true"></div>';
      _fileTreeLoadPromise = (async () => {
        const ok = await fetchFileTreeData();
        if (requestContext !== JSON.stringify(fileAuthHeaders())) return;
        if (!ok) {
          if (treeEl) {
            treeEl.innerHTML = '<div style="padding:12px;color:#ef5350;">Error loading files</div>';
          }
          return;
        }
        if (treeEl) renderCurrentFolder();
      })();
      try {
        await _fileTreeLoadPromise;
      } catch (error) {
        if (treeEl && requestContext === JSON.stringify(fileAuthHeaders()) && !window.EagleIDE?.connection?.isLost()) treeEl.innerHTML = '<div class="file-tree-empty" role="alert">Could not load files. Check your connection and choose Refresh.</div>';
      } finally {
        _fileTreeLoadPromise = null;
      }
    }

    function initShellCommands() {
      if (!window.ShellCommands?.init) return;
      window.ShellCommands.init({
        appendOut,
        getAuthHeaders: fileAuthHeaders,
        getJsonHeaders: fileJsonHeaders,
        isAuthenticated,
        getFileTree: () => _allFileTree,
        getCwd: () => _shellCwd,
        setCwd: (path) => {
          _shellCwd = _normalizeTreePath(path);
          _currentFolderPath = _shellCwd;
          if (document.getElementById('fileTree')) renderCurrentFolder();
        },
        getItemsAtPath: _getItemsAtPath,
        findItemByPath: (path) => _findItemByPath(_allFileTree, path),
        ensureFileTree: async () => {
          if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) return false;
          if (_fileTreeLoadPromise) {
            await _fileTreeLoadPromise;
            return true;
          }
          return fetchFileTreeData();
        },
        loadFileTree,
        openFile,
        runFile: runFileFromShell,
        onItemDeleted: handleShellItemDeleted,
        clearShell: clearShellOutput,
        getCurrentUser: () => currentUser || currentTeacher || (ADMIN_TOKEN ? { name: 'Admin', email: 'admin' } : null),
      });
      window.ShellCommands.bindStdin?.(stdinEl, () => ({
        isProgramRunning,
        waitingForUserInput,
      }));
    }

    initShellCommands();
    window.ServerPerformance.configure(() => ADMIN_TOKEN);
    window.WorkspaceData.configure({
      request: fetchWithDeadline, headers: fileAuthHeaders, save: saveCurrentFile,
      editor: () => { syncEditorBridge(); return editor; },
      dirty: () => { currentBufferDirty = true; },
    });
    window.eagleEditor?.on?.('change', () => window.WorkspaceData.changed());
    window.FileProvenance.configure({
      file: () => currentOpenFile,
      enabled: () => !!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN && !!currentOpenFile
        && !currentOpenFile.audit && !currentOpenFile.submission && !currentOpenFile.notebook && !csvEditorActive,
    });
    window.AssignmentDevelopment.configure({
      request: fetchWithDeadline, headers: fileAuthHeaders,
      student: () => USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN ? currentUser : null,
      classes: () => studentClasses || [], file: () => currentOpenFile,
      content: () => {syncEditorBridge(); return editor.getValue();},
    });
    window.EagleEditorEditMenu?.configure({
      canDuplicate: canDuplicateEditorFile,
      duplicate: duplicateEditorFile,
      language: () => (getManualLanguageInfo() || getLanguageInfoForFileName(currentOpenFile?.name)).mode,
    });
    const workspaceSourceVisible = () => _workspaceTab === WORKSPACE_TAB_EDITOR &&
      !document.body.matches('.wiki-mode, .external-tool-mode, .eagle-lab-mode');
    window.EagleWorkspaceMarkdown?.configure({file:() => currentOpenFile, visible:workspaceSourceVisible});
    window.EagleEditorAnnotations?.configure({
      file:() => currentOpenFile, scope:() => JSON.stringify([fileAuthHeaders(), currentTeacherClassId]), headers:fileAuthHeaders,
      account:() => JSON.stringify([USER_TOKEN, TEACHER_TOKEN, ADMIN_TOKEN, WIKI_MANAGER_TOKEN]),
      request:fetchWithDeadline, save:saveCurrentFile, visible:workspaceSourceVisible,
      excluded:file => _isTrashTreePath(file.path || ''),
    });
    window.WorkspaceHistory.configure({
      request: fetchWithDeadline, headers: fileAuthHeaders, file: () => currentOpenFile,
      account: () => USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN ? currentUser?.email : '',
      content: () => editor.getValue(),
    });
    window.AssignmentWorkflow.configure({
      request: fetchWithDeadline, assignment: getAssignmentByName,
      studentHeaders: () => ({'X-User-Token': USER_TOKEN}), managerHeaders: assignmentManagerHeaders,
      files: () => flattenFiles(_allFileTree || []), openFile: () => currentOpenFile, save: saveCurrentFile,
      reloadAssignments: loadAssignments, renderStudent: renderStudentAssignments,
      questions: assignmentReference => {
        const assignment = getAssignmentByName(assignmentReference);
        if (['lab_report','exam'].includes(assignment?.assignmentType)) {
          return window.EagleFeatures?.openLabReport?.(assignment.id || assignmentReference, assignment);
        }
        return openQuestions(assignmentReference);
      }, scoreReport: openStudentScoreReport,
      roster: classId => teacherClasses.find(c => c.id === classId)?.students || [],
      reviewSubmission: openAssignmentSubmission,
      maxScore: assignmentTotalMaxScore, feedback: renderAssignmentAiFeedback, markdown: renderMarkdownTo,
      reloadClasses: async () => {await loadTeacherClasses(); renderTeacherClassManagement();},
      openPath: async path => {await loadFileTree(); await openFile({path, name:path.split('/').pop(), type:'file'});},
    });
    window.GroupProjects?.configure({
      context: () => window.EagleIDE.getContext(), request: fetchWithDeadline, save: saveCurrentFile,
      content: () => editor.getValue(), currentFile: () => currentOpenFile,
      visible: () => !document.hidden && !document.body.matches('.wiki-mode, .external-tool-mode, .eagle-lab-mode')
        && !document.getElementById('editorContentStack')?.classList.contains('file-browser-active'),
      open(project, file, teacher) {
        fileOpenRequestId++;
        if (teacher && teacherStreamingEnabled) setTeacherStreamingEnabled(false);
        closeAuditPreview();
        clearFileArtifactPreview();
        setCsvMode(false);
        window.WorkspaceData?.jsonMode(false);
        currentOpenFile = {
          path: '', name:file.path.split('/').at(-1), kind:file.kind === 'text' ? 'text' : 'group-asset',
          groupProjectId:project.id, groupFileId:file.id, groupTeacher:teacher, readOnly:file.kind !== 'text' || !window.eagleEditor,
        };
        editor.setValue(file.kind === 'text' ? file.content : 'Use Download file to open this shared asset.');
        currentBufferDirty = false;
        updateActiveFileName();
        updateEditorOverlay();
        setWorkspaceTab('editor');
        updateSendFileButtonVisibility();
      },
      close(id) {
        if (currentOpenFile?.groupFileId !== id) return;
        currentOpenFile = null;
        editor.setValue('');
        currentBufferDirty = false;
        updateActiveFileName();
        updateEditorOverlay();
      },
      readOnly(id, value) {
        if (currentOpenFile?.groupFileId !== id) return;
        const next = value || !window.eagleEditor;
        if (currentOpenFile.readOnly === next) return;
        currentOpenFile.readOnly = next;
        updateEditorOverlay();
        window.EagleWorkspaceMarkdown?.sync();
        if (!next) window.EagleEditorAnnotations?.refresh();
      },
      conceal(id) {
        if (currentOpenFile?.groupFileId === id) {
          window.EagleEditorAnnotations?.clear();
          editor.setValue('');
          window.EagleWorkspaceMarkdown?.refresh();
        }
      },
      restore(id, content) {
        if (currentOpenFile?.groupFileId === id) {
          editor.setValue(content);
          window.EagleEditorAnnotations?.opened();
          window.EagleWorkspaceMarkdown?.refresh();
        }
      },
      rename(id, path) {
        if (currentOpenFile?.groupFileId !== id) return;
        currentOpenFile.name = path.split('/').at(-1);
        updateActiveFileName();
      },
    });
    window.GroupProjects?.bindSocket(socket);
    document.getElementById('editor')?.addEventListener('input', () => window.WorkspaceData.changed());

    const FILE_TREE_VIRTUAL_LIMIT = 100;

    function renderCurrentFolder() {
      const treeEl = document.getElementById('fileTree');
      if (!treeEl) return;
      treeEl.innerHTML = '';
      const items = _getItemsAtPath(_allFileTree, _currentFolderPath);
      updateBreadcrumb();
      updateFileActionButtons();
      if (!items.length) {
        treeEl.innerHTML = `<div class="file-tree-empty">${_isTrashTreePath(_currentFolderPath) ? 'Trash is empty.' : 'No files here. Create one!'}</div>`;
        updateSendFileButtonVisibility();
        return;
      }
      const visible = items.length > FILE_TREE_VIRTUAL_LIMIT ? items.slice(0, FILE_TREE_VIRTUAL_LIMIT) : items;
      treeEl.appendChild(renderFileTree(visible, 0));
      if (items.length > FILE_TREE_VIRTUAL_LIMIT) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'btn secondary file-tree-more-btn';
        more.textContent = `Show all ${items.length} items (${items.length - FILE_TREE_VIRTUAL_LIMIT} hidden)`;
        more.addEventListener('click', () => {
          treeEl.innerHTML = '';
          treeEl.appendChild(renderFileTree(items, 0));
        });
        treeEl.appendChild(more);
      }
      updateSendFileButtonVisibility();
    }

    function updateBreadcrumb() {
      const bc = document.getElementById('fileBreadcrumb');
      bc.innerHTML = '';

      // Home crumb
      const home = document.createElement('button');
      home.type = 'button';
      home.className = 'crumb';
      home.dataset.path = '';
      home.textContent = '🏠 Home';
      home.title = 'Go to root';
      home.addEventListener('click', () => {
        _selectedFileItems.clear();
        _currentFolderPath = '';
        _shellCwd = '';
        renderCurrentFolder();
      });
      bc.appendChild(home);

      if (_currentFolderPath) {
        const parts = _currentFolderPath.split('/');
        let built = '';
        parts.forEach((part, idx) => {
          built = built ? built + '/' + part : part;
          const sep = document.createTextNode(' › ');
          bc.appendChild(sep);
          const crumb = document.createElement('button');
          crumb.type = 'button';
          crumb.className = 'crumb';
          const pathSnap = built;
          crumb.textContent = part;
          crumb.title = pathSnap;
          crumb.addEventListener('click', () => {
            _selectedFileItems.clear();
            _currentFolderPath = pathSnap;
            _shellCwd = _normalizeTreePath(pathSnap);
            renderCurrentFolder();
          });
          bc.appendChild(crumb);
        });
      }
    }

    function renderFileTree(items, depth) {
      const ul = document.createElement('div');
      items.forEach(item => {
        const row = document.createElement('div');
        const isSelected = !item.system && _selectedFileItems.has(item.path);
        row.className = 'file-tree-item' + (currentOpenFile?.path === item.path ? ' active' : '') + (isSelected ? ' selected' : '');
        row.style.paddingLeft = (12 + depth * 14) + 'px';
        row.draggable = !item.system && !item.in_trash;
        row.dataset.path = item.path;
        row.dataset.type = item.type;
        row.dataset.name = item.name;
        if (item.system) row.dataset.system = item.system;
        if (item.in_trash) row.classList.add('in-trash');
        row.dataset.selected = isSelected ? '1' : '0';
        row.tabIndex = 0;
        row.setAttribute('aria-label', `${item.type === 'folder' ? 'Folder' : 'File'}: ${item.name}`);

        const icon = document.createElement('span');
        icon.className = 'icon';
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'file-select-checkbox';
        checkbox.checked = isSelected;
        checkbox.hidden = !!item.system;
        checkbox.disabled = !!item.system;
        checkbox.setAttribute('aria-label', `Select ${item.name}`);
        const fname = document.createElement('span');
        fname.className = 'fname';
        fname.title = item.name;
        fname.textContent = item.name;
        if (item.in_trash && item.expires_at) {
          fname.title = `${item.name} — permanently deleted after ${new Date(item.expires_at * 1000).toLocaleDateString()}`;
        }

        if (item.type === 'folder') {
          icon.textContent = item.system === 'trash' ? '🗑️' : '📂';
          const arrow = document.createElement('span');
          arrow.style.cssText = 'font-size:10px; color:#888; margin-right:2px;';
          arrow.textContent = '▶';
          row.appendChild(arrow);
        } else {
          icon.textContent =
            item.kind === 'image' ? '🖼️' :
            item.kind === 'database' ? '🗄️' :
            item.name.toLowerCase().endsWith('.py') ? '🐍' :
            item.name.toLowerCase().endsWith('.js') ? '⚡' :
            item.name.toLowerCase().endsWith('.html') ? '🌐' :
            item.name.toLowerCase().endsWith('.css') ? '🎨' :
            item.name.toLowerCase().endsWith('.csv') ? '📊' :
            item.name.toLowerCase().endsWith('.json') ? '🔧' :
            item.name.toLowerCase().endsWith('.md') ? '📝' : '📄';
        }

        row.appendChild(checkbox);
        row.appendChild(icon);
        row.appendChild(fname);
        if (item.type === 'file') {
          const size=document.createElement('span');size.className='file-size-label';size.textContent=_formatBytes(item.size || 0);row.appendChild(size);
        }
        const actions = document.createElement('button');
        actions.type = 'button';
        actions.className = 'file-item-actions';
        actions.textContent = '⋯';
        actions.setAttribute('aria-label', `Actions for ${item.name}`);
        actions.setAttribute('aria-haspopup', 'menu');
        actions.addEventListener('click', (event) => {
          event.stopPropagation();
          const rect = actions.getBoundingClientRect();
          showCtxMenu(rect.right, rect.bottom, item);
        });
        row.appendChild(actions);

        checkbox.addEventListener('click', (e) => e.stopPropagation());
        checkbox.addEventListener('change', () => {
          if (item.system) return;
          const selected = setFileItemSelected(item.path, checkbox.checked);
          row.classList.toggle('selected', selected);
          row.dataset.selected = selected ? '1' : '0';
          updateFileActionButtons();
          updateSendFileButtonVisibility();
        });

        // Click: open file or enter folder
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          if (item.type === 'folder') {
            _selectedFileItems.clear();
            _currentFolderPath = _normalizeTreePath(item.path);
            _shellCwd = _currentFolderPath;
            renderCurrentFolder();
          } else {
            openFile(item);
          }
        });
        row.addEventListener('keydown', (event) => {
          if (event.target !== row || !['Enter', ' '].includes(event.key)) return;
          event.preventDefault();
          row.click();
        });

        // Context menu
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          showCtxMenu(e.clientX, e.clientY, item);
        });

        // --- Drag source ---
        row.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/plain', item.path);
          e.dataTransfer.effectAllowed = 'move';
          row.style.opacity = '0.5';
        });
        row.addEventListener('dragend', () => { row.style.opacity = ''; });

        // --- Drop target (folders only) ---
        if (item.type === 'folder' && !item.system && !item.in_trash) {
          row.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            row.classList.add('drag-over');
          });
          row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
          row.addEventListener('drop', async (e) => {
            e.preventDefault();
            row.classList.remove('drag-over');
            const srcPath = e.dataTransfer.getData('text/plain');
            if (!srcPath || srcPath === item.path) return;
            // Prevent dropping parent into child - use proper path prefix check with separator
            if (item.path === srcPath || item.path.startsWith(srcPath + '/')) {
              alert('Cannot move a folder into one of its subfolders.');
              return;
            }
            await moveItem(srcPath, item.path);
          });
        }

        ul.appendChild(row);

        // Show children of sub-folders when rendering nested (depth > 0)
        // At depth 0, folder navigation is via click-to-enter; children aren't shown inline
        if (item.type === 'folder' && item.children && depth > 0) {
          const childDiv = document.createElement('div');
          childDiv.className = 'file-tree-children';
          childDiv.appendChild(renderFileTree(item.children, depth + 1));
          ul.appendChild(childDiv);
        }
      });
      return ul;
    }

    async function moveItem(srcPath, destFolderPath) {
      if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) return;
      const res = await fetchWithDeadline('/api/files/move', {
        method: 'POST',
        headers: fileJsonHeaders(),
        body: JSON.stringify({ src: srcPath, dest: destFolderPath })
      });
      const j = await res.json().catch(() => ({}));
      if (j.ok) {
        applyFilePathChange(srcPath, j.new_path);
        loadFileTree();
      } else {
        alert(j.error || 'Move failed');
      }
    }

    function getSelectedTreeItems() {
      const items = [];
      for (const path of _selectedFileItems) {
        const found = _findItemByPath(_allFileTree, path);
        if (found && !found.system) items.push(found);
      }
      // Selecting a folder already includes descendants; do not mutate a
      // child again after its parent was moved/deleted/duplicated.
      return items.filter(item => !items.some(parent => parent.type === 'folder' && item.path.startsWith(parent.path + '/')));
    }

    async function duplicateSelectedItems() {
      const selected = getSelectedTreeItems();
      if (!selected.length) {
        alert('Select at least one file or folder to duplicate.');
        return;
      }
      const failures = [];
      for (const item of selected) {
        try {
          const res = await fetchWithDeadline('/api/files/duplicate', {
            method: 'POST',
            headers: fileJsonHeaders(),
            body: JSON.stringify({ src: item.path })
          });
          const j = await res.json().catch(() => ({}));
          if (!j?.ok) failures.push(`${item.name}: ${j?.error || 'Duplicate failed'}`);
        } catch {
          failures.push(`${item.name}: Network error`);
        }
      }
      await loadFileTree();
      if (failures.length) alert(`Some items could not be duplicated:\n\n${failures.join('\n')}`);
    }

    async function deleteSelectedItems() {
      const selected = getSelectedTreeItems();
      if (!selected.length) {
        alert('Select at least one file or folder to delete.');
        return;
      }
      const allInTrash = selected.every(item => item.in_trash);
      const someInTrash = selected.some(item => item.in_trash);
      const message = allInTrash
        ? `Permanently delete ${selected.length} selected item(s)? This cannot be undone.`
        : someInTrash
          ? `Move active items to Trash and permanently delete selected trash items? Permanent deletion cannot be undone.`
          : `Move ${selected.length} selected item(s) to Trash?`;
      if (!confirm(message)) return;
      const failures = [];
      for (const item of selected) {
        try {
          const res = await fetchWithDeadline('/api/files/delete', {
            method: 'DELETE',
            headers: fileJsonHeaders(),
            body: JSON.stringify({ path: item.path })
          });
          const j = await res.json().catch(() => ({}));
          if (!j?.ok) failures.push(`${item.name}: ${j?.error || 'Delete failed'}`);
          else applyFilePathChange(item.path, null);
        } catch {
          failures.push(`${item.name}: Network error`);
        }
      }
      _selectedFileItems.clear();
      await loadFileTree();
      if (failures.length) alert(`Some items could not be deleted:\n\n${failures.join('\n')}`);
    }

    async function restoreItems(items) {
      const restorable = (items || []).filter(item => item.restorable);
      if (!restorable.length) {
        alert('Select one or more top-level items in Trash to restore.');
        return;
      }
      const failures = [];
      for (const item of restorable) {
        try {
          const res = await fetchWithDeadline('/api/files/restore', {
            method: 'POST',
            headers: fileJsonHeaders(),
            body: JSON.stringify({ path: item.path })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) failures.push(`${item.name}: ${data.error || 'Restore failed'}`);
          else applyFilePathChange(item.path, data.new_path);
        } catch {
          failures.push(`${item.name}: Network error`);
        }
      }
      _selectedFileItems.clear();
      await loadFileTree();
      if (failures.length) alert(`Some items could not be restored:\n\n${failures.join('\n')}`);
    }

    async function restoreSelectedItems() {
      await restoreItems(getSelectedTreeItems());
    }

    function pickMoveDestination(folders, excludedPaths) {
      return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.className = 'modal glass-modal';
        modal.style.display = 'flex';
        const options = folders
          .filter(f => !Array.from(excludedPaths).some(path => f.path === path || f.path.startsWith(path + '/')))
          .map(f => `<option value="${escapeHtml(f.path)}">${escapeHtml(`${'↳ '.repeat(Math.max(0, f.depth))}${f.path || '/'}`)}</option>`)
          .join('');
        modal.innerHTML = `
          <div class="modal-content" style="max-width:560px;">
            <h3 style="margin-top:0;">Move selected items</h3>
            <p style="margin:0 0 10px; color:var(--theme-text-dim); font-size:13px;">Choose a destination folder.</p>
            <select id="moveItemsTargetFolder" style="width:100%; padding:10px; background:var(--theme-input-bg); color:var(--theme-text); border:1px solid var(--theme-border-mid); border-radius:8px;">
              <option value="">/</option>
              ${options}
            </select>
            <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:12px;">
              <button class="btn secondary" id="moveItemsCancelBtn">Cancel</button>
              <button class="btn run" id="moveItemsConfirmBtn">Move</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        const cleanup = (value) => {
          modal.remove();
          resolve(value);
        };
        modal.addEventListener('click', (e) => { if (e.target === modal) cleanup(null); });
        modal.querySelector('#moveItemsCancelBtn')?.addEventListener('click', () => cleanup(null));
        modal.querySelector('#moveItemsConfirmBtn')?.addEventListener('click', () => {
          const val = modal.querySelector('#moveItemsTargetFolder')?.value ?? null;
          cleanup(val);
        });
      });
    }

    async function moveSelectedItems() {
      const selected = getSelectedTreeItems();
      if (!selected.length) {
        alert('Select at least one file or folder to move.');
        return;
      }
      const folders = _getAllFolders(_allFileTree).filter(folder => !_isTrashTreePath(folder.path));
      const selectedFolders = new Set(selected.filter(item => item.type === 'folder').map(item => item.path));
      const destination = await pickMoveDestination(folders, selectedFolders);
      if (destination == null) return;

      const selectedPaths = selected.map(item => item.path);
      const pathDepth = new Map(selectedPaths.map(path => [path, path.split('/').length]));
      // Process parents before children to avoid cascading path conflicts after parent moves.
      selectedPaths.sort((a, b) => (pathDepth.get(a) || 0) - (pathDepth.get(b) || 0));

      const failures = [];
      for (const srcPath of selectedPaths) {
        if (destination && (srcPath === destination || destination.startsWith(srcPath + '/'))) {
          failures.push(`${srcPath}: Cannot move a folder into itself or a subfolder.`);
          continue;
        }
        try {
          const res = await fetchWithDeadline('/api/files/move', {
            method: 'POST',
            headers: fileJsonHeaders(),
            body: JSON.stringify({ src: srcPath, dest: destination || '' })
          });
          const j = await res.json().catch(() => ({}));
          if (!j?.ok) failures.push(`${srcPath}: ${j?.error || 'Move failed'}`);
          else applyFilePathChange(srcPath, j.new_path);
        } catch {
          failures.push(`${srcPath}: Network error`);
        }
      }
      _selectedFileItems.clear();
      await loadFileTree();
      if (failures.length) alert(`Some items could not be moved:\n\n${failures.join('\n')}`);
    }

    // Save generated Python to a new Home file while preserving existing contents.
    async function createDiagramPython(source, title) {
      if (!canCurrentUserAccessIDE()) throw Error('Your class does not currently allow the IDE.');
      if (typeof source !== 'string' || source.length > 64000) throw Error('The Python program is too large.');
      if(guestWorkspace()){
        if(!await setEditorSnapshot({code:source,language:'python',fileName:(title||'Diagram')+'.py',source:'simulator'}))throw Error('The code was not opened.');
        return '';
      }
      const original = JSON.stringify(fileAuthHeaders()),
        headers = fileJsonHeaders();
      const current = () => {
        if (original !== JSON.stringify(fileAuthHeaders())) throw Error('Account changed. Reopen the diagram.');
      };
      if ((await saveCurrentFile()) === false)
        throw Error('Save your current IDE file before opening this program.');
      current();
      const stem =
        String(title || 'Diagram')
          .normalize('NFKC')
          .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
          .replace(/\.py$/i, '')
          .replace(/^\.+|[. ]+$/g, '')
          .trim()
          .slice(0, 80) || 'Diagram';
      for (let index = 0; index < 40; index++) {
        current();
        const name = stem + (index ? ' (' + (index + 1) + ')' : '') + '.py';
        const existing = await fetchWithDeadline('/api/files/read?path=' + encodeURIComponent(name), {
          headers: fileAuthHeaders()
        });
        current();
        if (existing.ok) {
          const data = await existing.json();
          current();
          if (data.content === source) return name;
          continue;
        }
        if (existing.status !== 404) throw Error('Could not check the Home file. Try again when connected.');
        const created = await fetchWithDeadline('/api/files/create', {
          method: 'POST',
          headers,
          body: JSON.stringify({ name, type: 'file', parent: '' })
        });
        const result = await created.json();
        current();
        if (created.status === 409) continue;
        if (!created.ok || !result.ok) throw Error(result.error || 'Could not create the Python file.');
        const path = result.path || name;
        const written = await fetchWithDeadline('/api/files/write', {
          method: 'POST',
          headers,
          body: JSON.stringify({ path, content: source, require_existing: true })
        });
        const saved = await written.json();
        current();
        if (!written.ok || !saved.ok)
          throw Error(saved.error || 'The new file could not save. Your diagram is retained.');
        return path;
      }
      throw Error('Choose a different diagram name; several Home files use this name.');
    }

    // Save the currently open file (if any).
    // Returns true on success (or if nothing to save), false on error.
    async function saveCurrentFile() {
      if(guestWorkspace())return true;
      if (currentOpenFile?.groupFileId) return window.GroupProjects.flush({navigation:true});
      window.WorkspaceHistory?.sample();
      if (currentOpenFile?.development?.recording) window.AssignmentDevelopment?.flush();
      // Serialize writes so an older slow request cannot overwrite a newer save.
      while (fileSavePromise) {
        if (!await fileSavePromise) return false;
      }
      const pending = writeCurrentFile();
      fileSavePromise = pending;
      try { return await pending; }
      finally { if (fileSavePromise === pending) fileSavePromise = null; }
    }

    async function writeCurrentFile() {
      if (auditPreviewActive || currentOpenFile?.audit) return true;
      if (currentOpenFile?.historyPlayback || currentOpenFile?.readOnly) return true;
      if (currentOpenFile?.submission && isCoTeacher()) return true;
      if (currentOpenFile?.notebook) return true;
      if (currentOpenFile?.draft) return true;
      if (csvEditorActive) {
        if (window.EagleIDE?.connection?.isLost()) return false;
        const saved = await window.WorkspaceData.saveCsv();
        currentBufferDirty = window.WorkspaceData.csvDirty();
        return saved;
      }
      if (fileArtifactPreviewActive || (currentOpenFile?.kind && currentOpenFile.kind !== 'text')) return true;
      if (!currentOpenFile || (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN)) return true;
      if (!currentBufferDirty) return true;
      if (window.EagleIDE?.connection?.isLost()) return false;
      syncEditorBridge();
      const content = csvEditorActive ? csvBufferContent() : editor.getValue();
      const savedFile = currentOpenFile;
      const savedContext = JSON.stringify(fileAuthHeaders());
      const annotationSave = window.EagleEditorAnnotations?.saveInfo(savedFile);
      try {
        const res = await fetchWithDeadline('/api/files/write', {
          method: 'POST',
          headers: fileJsonHeaders(),
          body: JSON.stringify({ path: savedFile.path, content, require_existing: true, ...annotationSave?.payload,
            ...(USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN ? {pasteRanges:savedFile.pasteRanges || [],
              workspaceHistorySampled:window.WorkspaceHistory?.tracking(savedFile)} : {}) })
        }, 10000);
        if (!res.ok) return false;
        const j = await res.json().catch(() => ({}));
        if (j.ok) window.EagleEditorAnnotations?.saved(savedFile, annotationSave, j.annotationDigest);
        if (j.recordingWarning && document.getElementById('developmentRecordingStatus')) document.getElementById('developmentRecordingStatus').textContent = j.recordingWarning;
        if (j.ok && Number.isInteger(j.developmentVersion)) window.AssignmentDevelopment?.saved(savedFile,content,j.developmentVersion);
        if (j.ok && currentOpenFile === savedFile && savedContext === JSON.stringify(fileAuthHeaders())
            && content === (csvEditorActive ? csvBufferContent() : editor.getValue())) currentBufferDirty = false;
        return !!j.ok;
      } catch (e) {
        return false;
      }
    }

    function workspacePresenceFileName() {
      return currentOpenFile && !currentOpenFile.audit && !currentOpenFile.submission && !currentOpenFile.groupFileId
        ? currentOpenFile.name : '';
    }

    // Update the editor header to show the active filename
    function updateActiveFileName() {
      window.GroupProjects?.guard();
      window.EagleEditorEditMenu?.reset?.();
      document.getElementById('editorContentStack')?.classList?.toggle('stream-no-file', !currentOpenFile);
      window.EagleWorkspaceMarkdown?.opened();
      window.EagleEditorAnnotations?.opened();
      window.WorkspaceHistory?.opened();
      window.AssignmentWorkflow?.syncEditorDevelopment?.(currentOpenFile);
      const el = document.getElementById('activeFileName');
      if (el) el.textContent = currentOpenFile ? currentOpenFile.name : '';
      if (activeSubmissionContext && !currentOpenFile?.submission) hideSubmissionScoringPanel();
      if (typeof socket !== 'undefined' && socket?.connected) socket.emit('workspace_file_opened', {name: workspacePresenceFileName()});
      if (!currentOpenFile || !currentOpenFile.name?.toLowerCase().endsWith('.json')) window.WorkspaceData?.jsonMode(false);
      const saveDraftBtn = document.getElementById('saveDraftBtn');
      if (saveDraftBtn) saveDraftBtn.style.display = currentOpenFile?.draft && isAuthenticated() ? '' : 'none';
      if (!csvEditorActive && !fileArtifactPreviewActive) syncEditorLanguage();
    }

    function canDuplicateEditorFile() {
      const file = currentOpenFile;
      return isAuthenticated() && file?.path && !file.audit && !file.submission &&
        !file.notebook && !file.draft && !file.readOnly && !file.historyPlayback &&
        !csvEditorActive && !fileArtifactPreviewActive && (!file.kind || file.kind === 'text') &&
        !/^trash(?:\/|$)/i.test(file.path) && !window.EagleIDE?.connection?.isLost();
    }

    async function duplicateEditorFile() {
      if (!canDuplicateEditorFile()) return null;
      const file = currentOpenFile;
      const headers = fileJsonHeaders();
      const stillCurrent = () => currentOpenFile === file && JSON.stringify(headers) === JSON.stringify(fileJsonHeaders());
      syncEditorBridge();
      try {
        const res = await fetchWithDeadline('/api/files/duplicate', {
          method: 'POST', headers,
          body: JSON.stringify({ src: file.path, content: editor.getValue(), pasteRanges: file.pasteRanges || [] }),
        });
        const result = await res.json().catch(() => ({}));
        if (!stillCurrent()) return null;
        if (!res.ok || !result.ok) throw new Error(result.error || 'Could not duplicate the file.');
        await loadFileTree();
        return stillCurrent() ? result.new_path : null;
      } catch (error) {
        if (stillCurrent()) throw error;
        return null;
      }
    }

    async function saveDraftAsFile() {
      if (window.EagleIDE?.connection?.isLost()) return false;
      if (!currentOpenFile?.draft) return true;
      if (!isAuthenticated()) {
        document.getElementById('loginBtn')?.click();
        return false;
      }
      const requested = window.prompt('Save this copy as a file in your workspace:', currentOpenFile.name || 'example.py');
      if (requested === null) return false;
      const fileName = String(requested || '').trim().split(/[\\/]/).pop();
      if (!fileName) { window.alert('A file name is required.'); return false; }
      const draft = currentOpenFile;
      const savedAuth = JSON.stringify(fileAuthHeaders());
      const validDraft = () => savedAuth === JSON.stringify(fileAuthHeaders()) && currentOpenFile === draft;
      try {
        const existing = await fetchWithDeadline('/api/files/read?path=' + encodeURIComponent(fileName), { headers: fileAuthHeaders() });
        if (!validDraft()) return false;
        if (existing.ok) {
          window.alert('A file with that name already exists. Choose a different name.');
          return false;
        }
        const created = await fetchWithDeadline('/api/files/create', {
          method: 'POST',
          headers: fileJsonHeaders(),
          body: JSON.stringify({ name: fileName, type: 'file', parent: '' }),
        });
        const createdJson = await created.json().catch(() => ({}));
        if (!validDraft()) return false;
        if (!created.ok || !createdJson.ok) throw new Error(createdJson.error || 'Could not create file');
        syncEditorBridge();
        const content = editor.getValue();
        const savedRanges = draft?.pasteRanges || [];
        const written = await fetchWithDeadline('/api/files/write', {
          method: 'POST',
          headers: fileJsonHeaders(),
          body: JSON.stringify({ path: createdJson.path || fileName, content, ...(USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN ? {pasteRanges:savedRanges} : {}) }),
        });
        const writtenJson = await written.json().catch(() => ({}));
        if (!written.ok || !writtenJson.ok) throw new Error(writtenJson.error || 'Could not save file');
        if (savedAuth !== JSON.stringify(fileAuthHeaders()) || currentOpenFile !== draft) return false;
        currentOpenFile = { path: createdJson.path || fileName, name: fileName, pasteRanges:draft?.pasteRanges || [] };
        currentBufferDirty = content !== editor.getValue();
        if (currentBufferDirty) scheduleAutosave();
        updateActiveFileName();
        await loadFileTree();
        return true;
      } catch (error) {
        window.alert(error.message || 'Could not save this draft.');
        return false;
      }
    }

    document.getElementById('saveDraftBtn')?.addEventListener('click', saveDraftAsFile);

    // Autosave: save current file 1.5 s after the last edit
    let _autosaveTimer = null;
    function scheduleAutosave() {
      if (window.EagleIDE?.connection?.isLost()) return;
      if (csvEditorActive) return;
      if (currentOpenFile?.notebook || currentOpenFile?.groupFileId) return;
      if (currentOpenFile?.draft) return;
      if (!currentOpenFile || (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN)) return;
      if (_autosaveTimer) clearTimeout(_autosaveTimer);
      _autosaveTimer = setTimeout(async () => {
        _autosaveTimer = null;
        if (!currentBufferDirty) return;
        const ok = await saveCurrentFile().catch((err) => {
          console.warn('Autosave failed:', err);
          return false;
        });
        if (!ok) console.warn('Autosave: server returned failure for', currentOpenFile?.name);
      }, 1500);
    }

    // Hook autosave into CodeMirror's change event.
    // initEditor() runs in an earlier <script> block and sets window.eagleEditor synchronously,
    // so it is always defined by the time this block executes.
    if (window.eagleEditor) {
      window.eagleEditor.on('change', () => {
        if (currentOpenFile?.groupFileId) return;
        currentBufferDirty = true;
        scheduleAutosave();
      });
    } else {
      // Fallback: textarea change
      document.getElementById('editor').addEventListener('input', () => {
        currentBufferDirty = true;
        scheduleAutosave();
      });
    }

    window.addEventListener('beforeunload', (event) => {
      if (!currentBufferDirty && !window.GroupProjects?.unsaved() && !window.StudentNotebook?.hasUnsavedChanges?.()) return;
      event.preventDefault();
      event.returnValue = '';
    });

    window.addEventListener('keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && currentOpenFile?.draft) {
        event.preventDefault();
        saveDraftAsFile();
      }
    });

    window.EagleIDE?.connection?.subscribe(lost => {
      clearTimeout(_autosaveTimer);
      clearTimeout(csvAutosaveTimer);
      clearTimeout(teacherBroadcastFlushTimer);
      if (lost) _ctxMenu?.remove();
      setRunButtonState(isProgramRunning);
      updateFileActionButtons();
      // Suspend completion menus so Enter/arrows always edit during an outage.
      window.eagleCompletionEngine?.setSuspended?.(lost);
      if (!lost) {
        rejoinClassRooms();
        if (bootFilesPending && !bootSessionPending) {
          bootFilesPending = false;
          updateAuthUI({ refreshClasses: false });
          if (isAuthenticated()) showFileBrowser();
          return;
        }
        // Save the retained buffer after the connection controller restores the session.
        if (!currentOpenFile?.recovered && (currentBufferDirty || currentOpenFile?.groupFileId)) {
          saveCurrentFile().then(ok => {
            if (!ok) appendOut('[Save failed after reconnecting. Keep this tab open and try saving again.]\n');
            else if (currentBufferDirty) scheduleAutosave();
            else if (currentOpenFile) appendOut('[Connection restored. Your current file is saved.]\n');
          });
        }
        if (_workspaceTab === WORKSPACE_TAB_FILES) loadFileTree();
        scheduleTeacherBroadcastFlush(true);
      }
    });

    function closeAuditPreview() {
      if (!auditPreviewActive) return;
      auditPreviewActive = false;
      syncEditorBridge();
      setMainEditorReadOnly(false);
      if (auditEditorBackup) {
        currentOpenFile = auditEditorBackup.currentOpenFile;
        if (auditEditorBackup.csvActive) {
          setCsvMode(true, auditEditorBackup.csvContent || '');
          editor.setValue('');
        } else {
          setCsvMode(false);
          editor.setValue(auditEditorBackup.editorContent || '');
        }
        auditEditorBackup = null;
      } else {
        currentOpenFile = null;
        clearFileArtifactPreview();
        setCsvMode(false);
        editor.setValue('');
      }
      auditPreviewMeta = null;
      const banner = document.getElementById('classroomAuditBanner');
      if (banner) banner.hidden = true;
      updateActiveFileName();
      updateEditorOverlay();
    }

    async function openAuditPreview(path, content, studentEmail, auditClassId, annotationDigest) {
      if (!TEACHER_TOKEN) return;
      syncEditorBridge();
      if (!auditPreviewActive) {
        const scope = JSON.stringify([TEACHER_TOKEN, currentTeacherClassId]);
        if (!await saveCurrentFile() || scope !== JSON.stringify([TEACHER_TOKEN, currentTeacherClassId])) return;
        auditEditorBackup = {
          currentOpenFile: currentOpenFile ? { ...currentOpenFile } : null,
          editorContent: editor.getValue(),
          csvActive: csvEditorActive,
          csvContent: csvEditorActive ? window.WorkspaceData.snapshot() : null,
        };
      }
      if (teacherStreamingEnabled) setTeacherStreamingEnabled(false);
      auditPreviewActive = true;
      auditPreviewMeta = { path, studentEmail };
      const name = String(path || '').split('/').pop() || 'file';
      currentOpenFile = { path, name, audit: true, studentEmail, auditClassId, annotationDigest };
      setCsvMode(false);
      editor.setValue(content || '');
      setMainEditorReadOnly(true);
      const banner = document.getElementById('classroomAuditBanner');
      const bannerText = document.getElementById('classroomAuditBannerText');
      if (banner) banner.hidden = false;
      if (bannerText) bannerText.textContent = `Audit view: ${studentEmail} — ${path} (read-only)`;
      updateActiveFileName();
      updateEditorOverlay();
      setWorkspaceTab(WORKSPACE_TAB_EDITOR);
    }

    function canTeacherSendOpenFile(item) {
      if (!item || item.type !== 'file' || item.in_trash || _isTrashTreePath(item.path) || !TEACHER_TOKEN) return false;
      return !!getCurrentClassContext();
    }

    function canSendOpenFile(item) {
      if (!item || item.type !== 'file' || item.in_trash || _isTrashTreePath(item.path)) return false;
      if (window.ClassroomFiles?.canSendFile) return window.ClassroomFiles.canSendFile(item);
      if (TEACHER_TOKEN) return canTeacherSendOpenFile(item);
      const classCtx = getCurrentClassContext();
      if (!classCtx || !USER_TOKEN || ADMIN_TOKEN) return false;
      const settings = classCtx.settings || {};
      return settings.student_send_to_teacher_enabled !== false || settings.student_peer_sharing_enabled === true;
    }

    function resolveSendFileItems() {
      const selectedItems = getSelectedTreeItems();
      const selectedFiles = selectedItems.filter(item => item.type === 'file' && !item.in_trash && !_isTrashTreePath(item.path));
      if (selectedItems.length) return selectedFiles.length === selectedItems.length ? selectedFiles : [];
      if (currentOpenFile?.path && !_isTrashTreePath(currentOpenFile.path) && !currentOpenFile.audit && !currentOpenFile.notebook) {
        return [{ type: 'file', path: currentOpenFile.path, name: currentOpenFile.name }];
      }
      return [];
    }

    function updateSendFileButtonVisibility() {
      const btn = document.getElementById('sendFileBtn');
      if (!btn) return;
      if (isCoTeacher()) { btn.style.display = 'none'; return; }
      const isStudent = USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN;
      if (isStudent) {
        const canUseSend = window.ClassroomFiles?.studentCanUseSendFeature?.() ?? canSendOpenFile({ type: 'file' });
        if (!canUseSend) {
          btn.style.display = 'none';
          btn.disabled = true;
          return;
        }
        btn.style.display = '';
        const selectedItems = getSelectedTreeItems();
        const items = resolveSendFileItems();
        const ready = items.length > 0 && items.every(canSendOpenFile);
        btn.disabled = !ready;
        btn.title = ready
          ? `Send ${items.length === 1 ? 'selected file' : `${items.length} selected files`} to teacher or classmate`
          : (selectedItems.some(item => item.type !== 'file') ? 'Only files can be sent; uncheck selected folders' : 'Check one or more files to send');
        return;
      }
      if (!TEACHER_TOKEN) {
        btn.style.display = 'none';
        return;
      }
      const items = resolveSendFileItems();
      const show = items.length > 0 && items.every(canSendOpenFile);
      btn.style.display = show ? '' : 'none';
      btn.disabled = false;
      btn.title = items.length > 1 ? `Send ${items.length} selected files to students` : 'Send selected file to students';
    }

    async function openFile(item) {
      if (window.EagleIDE?.connection?.isLost()) return;
      if (!USER_TOKEN && !TEACHER_TOKEN && !ADMIN_TOKEN && !WIKI_MANAGER_TOKEN) return;
      if (currentOpenFile?.recovered) {
        alert('Save a copy of your recovered edits before opening another file.');
        return;
      }
      const requestId = ++fileOpenRequestId;
      const requestContext = JSON.stringify(fileAuthHeaders());
      if (auditPreviewActive) closeAuditPreview();
      syncEditorBridge();
      // Save the currently open file before switching
      if (!await saveCurrentFile() || (currentBufferDirty && currentOpenFile && !currentOpenFile.draft && !currentOpenFile.notebook && !currentOpenFile.audit)) {
        alert('Your current file could not be saved. Check your connection before opening another file.');
        return;
      }
      if (requestId !== fileOpenRequestId || requestContext !== JSON.stringify(fileAuthHeaders())) return;
      const previousFile = currentOpenFile;
      const previousContent = csvEditorActive ? csvBufferContent() : editor.getValue();
      // The page endpoint already validates ownership and file type. Fetch it
      // directly instead of waiting for CSV metadata before a second request.
      const isCsv = String(item.path || item.name || '').toLowerCase().endsWith('.csv');
      const endpoint = isCsv ? '/api/files/csv-page' : '/api/files/read';
      let res;
      try {
        res = await fetchWithDeadline(endpoint + '?path=' + encodeURIComponent(item.path), { headers: fileAuthHeaders() });
      } catch (error) {
        alert(error?.message || 'Could not reach the server to open this file.');
        return;
      }
      let j = await res.json().catch(() => ({}));
      if (requestId !== fileOpenRequestId || requestContext !== JSON.stringify(fileAuthHeaders()) || currentOpenFile !== previousFile
          || previousContent !== (csvEditorActive ? csvBufferContent() : editor.getValue()) || window.EagleIDE?.connection?.isLost()) return;
      if (!res.ok || !j.ok) { alert(j.error || 'Cannot open file'); return; }
      const kind = j.kind || item.kind || 'text';
      currentOpenFile = { path: item.path, name: item.name, kind, development:j.development,
        workspaceHistory:j.workspaceHistory, pasteRanges:j.pasteRanges || [], annotationDigest:j.annotationDigest };
      setMainEditorReadOnly(false);
      clearFileArtifactPreview();
      if (kind === 'image' || kind === 'database') {
        setCsvMode(false);
        window.WorkspaceData.jsonMode(false);
        editor.setValue('');
        currentBufferDirty = false;
        await showFileArtifactPreview(kind, item, j);
        updateActiveFileName();
        updateEditorOverlay();
        setWorkspaceTab('editor');
        renderCurrentFolder();
        updateSendFileButtonVisibility();
        return;
      }
      if (isCsv) {
        setCsvMode(true, j);
        editor.setValue('');
      } else {
        setCsvMode(false);
        editor.setValue(j.content || '');
      }
      currentBufferDirty = false;
      window.WorkspaceData.jsonMode(String(item.name || '').toLowerCase().endsWith('.json'));
      window.AssignmentDevelopment?.opened();
      updateActiveFileName();
      updateEditorOverlay();
      setWorkspaceTab('editor');
      renderCurrentFolder();
      syncSubmissionScoringForOpenFile(item.path);
      updateSendFileButtonVisibility();
    }

    // Context menu
    let _ctxMenu = null;
    async function downloadFileItem(item) {
      try {
        const response = await fetchWithDeadline('/api/files/download?path=' + encodeURIComponent(item.path), { headers: fileAuthHeaders() });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || 'Download failed');
        }
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = item.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } catch (error) {
        alert(error.message || 'Download failed. Check your connection.');
      }
    }

    function showCtxMenu(x, y, item) {
      if (_ctxMenu) _ctxMenu.remove();
      _ctxMenu = document.createElement('div');
      _ctxMenu.className = 'ctx-menu file-context-menu';
      _ctxMenu.setAttribute('role', 'menu');
      _ctxMenu.style.left = x + 'px';
      _ctxMenu.style.top = y + 'px';
      if (item.type === 'file') {
        const openBtn = document.createElement('button');
        openBtn.textContent = '📂 Open';
        openBtn.onclick = () => { openFile(item); _ctxMenu.remove(); };
        _ctxMenu.appendChild(openBtn);

        // Download button
        const dlBtn = document.createElement('button');
        dlBtn.textContent = '⬇️ Download';
        dlBtn.onclick = () => {
          _ctxMenu.remove();
          downloadFileItem(item);
        };
        _ctxMenu.appendChild(dlBtn);
        if (!item.in_trash && window.ClassroomFiles?.addCtxMenuItems) {
          window.ClassroomFiles.addCtxMenuItems(_ctxMenu, item, () => {
            if (_ctxMenu) { _ctxMenu.remove(); _ctxMenu = null; }
          });
        } else if (!item.in_trash && canTeacherSendOpenFile(item)) {
          const sendBtn = document.createElement('button');
          sendBtn.textContent = '📤 Send to class…';
          sendBtn.onclick = () => {
            if (_ctxMenu) { _ctxMenu.remove(); _ctxMenu = null; }
            window.ClassroomFiles?.openSendModal?.(item);
          };
          _ctxMenu.appendChild(sendBtn);
        }
      }
      window.GroupProjectUI?.addCtxMenu(_ctxMenu, item, () => { _ctxMenu?.remove(); _ctxMenu = null; });
      if (item.system === 'trash') {
        const openTrashBtn = document.createElement('button');
        openTrashBtn.textContent = '🗑️ Open Trash';
        openTrashBtn.onclick = () => {
          _ctxMenu.remove();
          _currentFolderPath = item.path;
          _shellCwd = item.path;
          renderCurrentFolder();
        };
        _ctxMenu.appendChild(openTrashBtn);
      } else if (item.in_trash) {
        if (item.restorable) {
          const restoreBtn = document.createElement('button');
          restoreBtn.textContent = '↩ Restore';
          restoreBtn.onclick = () => { _ctxMenu.remove(); restoreItems([item]); };
          _ctxMenu.appendChild(restoreBtn);
        }
        const permanentBtn = document.createElement('button');
        permanentBtn.textContent = '🗑️ Delete Forever';
        permanentBtn.className = 'danger';
        permanentBtn.onclick = () => { _ctxMenu.remove(); deleteItem(item); };
        _ctxMenu.appendChild(permanentBtn);
      } else {
        const renameBtn = document.createElement('button');
        renameBtn.textContent = '✏️ Rename';
        renameBtn.onclick = () => { _ctxMenu.remove(); renameItem(item); };
        _ctxMenu.appendChild(renameBtn);

        const duplicateBtn = document.createElement('button');
        duplicateBtn.textContent = '📑 Duplicate';
        duplicateBtn.onclick = async () => {
          _ctxMenu.remove();
          const res = await fetchWithDeadline('/api/files/duplicate', {
            method: 'POST', headers: fileJsonHeaders(), body: JSON.stringify({ src: item.path })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) alert(data.error || 'Duplicate failed');
          await loadFileTree();
        };
        _ctxMenu.appendChild(duplicateBtn);

        const moveBtn = document.createElement('button');
        moveBtn.textContent = '📦 Move';
        moveBtn.onclick = async () => {
          _ctxMenu.remove();
          const folders = _getAllFolders(_allFileTree).filter(folder => !_isTrashTreePath(folder.path));
          const destination = await pickMoveDestination(folders, new Set(item.type === 'folder' ? [item.path] : []));
          if (destination != null) await moveItem(item.path, destination);
        };
        _ctxMenu.appendChild(moveBtn);

        const delBtn = document.createElement('button');
        delBtn.textContent = '🗑️ Delete';
        delBtn.className = 'danger';
        delBtn.onclick = () => { _ctxMenu.remove(); deleteItem(item); };
        _ctxMenu.appendChild(delBtn);
      }
      document.body.appendChild(_ctxMenu);
      const menu = _ctxMenu;
      const view = window.visualViewport;
      const left = view?.offsetLeft || 0;
      const top = view?.offsetTop || 0;
      menu.style.left = Math.max(left + 8, Math.min(x, left + (view?.width || innerWidth) - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(top + 8, Math.min(y, top + (view?.height || innerHeight) - menu.offsetHeight - 8)) + 'px';
      menu.querySelectorAll('button').forEach(button => button.setAttribute('role', 'menuitem'));
      menu.addEventListener('keydown', event => { if (event.key === 'Escape') menu.remove(); });
      // Do not let the same tap that opened this menu immediately close it.
      setTimeout(() => document.addEventListener('click', () => {
        menu.remove();
        if (_ctxMenu === menu) _ctxMenu = null;
      }, { once: true }), 0);
    }

    function showFileNameDialog({ title, initialName = '', submitLabel, hint, onSubmit }) {
      const previousFocus = document.activeElement;
      const overlay = document.createElement('div');
      overlay.className = 'modal glass-modal file-name-dialog';
      overlay.style.display = 'flex';
      overlay.innerHTML = `<form class="modal-content" role="dialog" aria-modal="true" aria-labelledby="fileNameDialogTitle">
        <h3 id="fileNameDialogTitle"></h3>
        <p class="file-name-hint"></p>
        <label for="fileNameInput">Name</label>
        <input id="fileNameInput" name="file-name" type="text" required maxlength="255" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
        <p class="file-name-error" role="alert"></p>
        <div class="modal-actions"><button type="button" class="btn secondary">Cancel</button><button type="submit" class="btn run"></button></div>
      </form>`;
      const form = overlay.querySelector('form');
      const input = overlay.querySelector('input');
      const cancel = overlay.querySelector('button[type="button"]');
      const submit = overlay.querySelector('button[type="submit"]');
      const error = overlay.querySelector('.file-name-error');
      overlay.querySelector('h3').textContent = title;
      overlay.querySelector('.file-name-hint').textContent = hint || '';
      input.value = initialName;
      submit.textContent = submitLabel;
      let pending = false;
      const close = () => {
        if (pending) return;
        overlay.remove();
        previousFocus?.focus?.({ preventScroll: true });
      };
      cancel.addEventListener('click', close);
      overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
      overlay.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); }
        if (event.key === 'Tab') {
          const controls = [input, cancel, submit].filter(control => !control.disabled);
          if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); }
          else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); }
        }
      });
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (pending) return;
        const name = input.value.trim();
        if (!name) { error.textContent = 'Enter a name.'; input.focus(); return; }
        if (/[\\/<>:"|?*\x00-\x1f]/.test(name) || ['.', '..', '.eagleide'].includes(name.toLowerCase())) {
          error.textContent = 'Use a name without slashes or special characters.';
          return;
        }
        pending = true;
        submit.disabled = true;
        cancel.disabled = true;
        error.textContent = '';
        try {
          await onSubmit(name);
          pending = false;
          close();
        } catch (failure) {
          error.textContent = failure.message || 'Could not save. Check your connection and try again.';
        } finally {
          pending = false;
          submit.disabled = false;
          cancel.disabled = false;
        }
      });
      document.body.appendChild(overlay);
      input.focus();
      input.select();
    }

    function renameItem(item) {
      showFileNameDialog({
        title: 'Rename ' + (item.type === 'folder' ? 'folder' : 'file'),
        initialName: item.name,
        submitLabel: 'Rename',
        hint: item.type === 'file' ? 'Keep a supported extension such as .py, .js, .html, or .txt.' : '',
        onSubmit: async newName => {
          if (newName === item.name) return;
          if (!await saveCurrentFile()) throw new Error('Save your open file before renaming. Check your connection.');
          const res = await fetchWithDeadline('/api/files/rename', {
            method: 'POST', headers: fileJsonHeaders(),
            body: JSON.stringify({ old_path: item.path, new_name: newName })
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || !j.ok) throw new Error(j.error || 'Rename failed');
          applyFilePathChange(item.path, j.new_path);
          if (item.type === 'file' && currentOpenFile?.path === j.new_path) {
            const file = {...currentOpenFile};
            if (csvEditorActive && !String(newName).toLowerCase().endsWith('.csv')) {
              setCsvMode(false); currentOpenFile = null; editor.setValue('');
            }
            await openFile(file);
          }
          await loadFileTree();
        }
      });
    }

    async function deleteItem(item) {
      if (window.EagleIDE?.connection?.isLost()) return;
      const message = item.in_trash
        ? `Permanently delete "${item.name}"? This cannot be undone.`
        : `Move "${item.name}" to Trash?`;
      if (!confirm(message)) return;
      try {
        const res = await fetchWithDeadline('/api/files/delete', {
          method: 'DELETE',
          headers: fileJsonHeaders(),
          body: JSON.stringify({ path: item.path })
        });
        const j = await res.json().catch(() => ({}));
        if (j.ok) {
          applyFilePathChange(item.path, null);
          loadFileTree();
        } else alert(j.error || 'Delete failed');
      } catch (error) { alert(error.message || 'Delete failed. Check your connection.'); }
    }

    function createWorkspaceItem(type) {
      if (!isAuthenticated()) { alert('Sign in to create files and folders.'); return; }
      const parent = _normalizeTreePath(_currentFolderPath);
      showFileNameDialog({
        title: type === 'folder' ? 'New Folder' : 'New File',
        submitLabel: 'Create',
        hint: `Location: ${parent || 'Home'}. ` + (type === 'file' ? 'Examples: main.py, script.js, index.html, styles.css, data.csv, data.json, notes.md. No extension adds .py.' : ''),
        onSubmit: async name => {
          if (type === 'file' && !name.includes('.')) name += '.py';
          const res = await fetchWithDeadline('/api/files/create', {
            method: 'POST', headers: fileJsonHeaders(),
            body: JSON.stringify({ name, type, parent })
          });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || !j.ok) throw new Error(j.error || 'Could not create item');
          _currentFolderPath = parent;
          await loadFileTree();
          if (type === 'file') await openFile({path:j.path, name:j.name || name, type:'file'});
        }
      });
    }
    document.getElementById('newFileBtn').addEventListener('click', () => createWorkspaceItem('file'));
    document.getElementById('newFolderBtn').addEventListener('click', () => createWorkspaceItem('folder'));

    document.getElementById('uploadFileBtn').addEventListener('click', () => {
      document.getElementById('sidebarFileInput').click();
    });

    document.getElementById('sidebarFileInput').addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (window.EagleIDE?.connection?.isLost()) { e.target.value = ''; return; }
      try {
        const formData = new FormData();
        formData.append('file', file);
        if (_currentFolderPath) formData.append('parent', _currentFolderPath);
        const res = await fetchWithDeadline('/api/files/upload', {
          method: 'POST',
          headers: fileAuthHeaders(),
          body: formData
        });
        const j = await res.json().catch(() => ({}));
        e.target.value = '';
        if (j.ok) loadFileTree();
        else alert(j.error || 'Upload failed');
      } catch (error) { alert(error.message || 'Upload failed. Check your connection.'); }
      finally { e.target.value = ''; }
    });

    document.getElementById('refreshFilesBtn').addEventListener('click', loadFileTree);
    document.getElementById('deleteSelectedBtn')?.addEventListener('click', deleteSelectedItems);
    document.getElementById('restoreSelectedBtn')?.addEventListener('click', restoreSelectedItems);
    document.getElementById('duplicateSelectedBtn')?.addEventListener('click', duplicateSelectedItems);
    document.getElementById('moveSelectedBtn')?.addEventListener('click', moveSelectedItems);
    document.getElementById('renameSelectedBtn')?.addEventListener('click', () => {
      const selected = getSelectedTreeItems();
      if (selected.length === 1) renameItem(selected[0]);
    });
    document.getElementById('downloadSelectedBtn')?.addEventListener('click', () => {
      const selected = getSelectedTreeItems();
      if (selected.length === 1 && selected[0].type === 'file') downloadFileItem(selected[0]);
    });
    document.getElementById('selectAllFilesBtn')?.addEventListener('click', () => {
      const items = _getItemsAtPath(_allFileTree, _currentFolderPath).filter(item => !item.system);
      const allSelected = items.every(item => _selectedFileItems.has(item.path));
      _selectedFileItems.clear();
      if (!allSelected) items.forEach(item => setFileItemSelected(item.path, true));
      renderCurrentFolder();
    });

    // Home controls (admin)
    document.getElementById('notesEditBtn').addEventListener('click', () => {
      const notesView = document.getElementById('notesView');
      const notesEdit = document.getElementById('notesEdit');
      // Get current Markdown from config or fallback to text content
      notesEdit.value = currentConfig?.notes_markdown || notesView.textContent || '';
      notesView.style.display = 'none';
      notesEdit.style.display = 'block';
      notesEdit.focus();
    });
    document.getElementById('notesSaveBtn').addEventListener('click', async () => {
      if (!ADMIN_TOKEN) return alert('Enter Admin Mode first.');
      const notesEdit = document.getElementById('notesEdit');
      const notesView = document.getElementById('notesView');
      
      const markdown = notesEdit.value;
      const html = DOMPurify.sanitize(marked.parse(markdown));
      
      // Save both Markdown source and rendered HTML
      await saveConfig({notes_markdown: markdown, notes_html: html}); 
      
      renderHomeContent(html);
      notesEdit.style.display = 'none';
      notesView.style.display = 'block';
    });
    // AI toolbar controls (admin)
    document.getElementById('aiSaveBtn').addEventListener('click', async () => {
      if (!ADMIN_TOKEN) return alert('Enter Admin Mode first.');
      const ai_explainer_enabled = document.getElementById('aiEnabled').checked;
      const ai_ollama_url = document.getElementById('aiUrlInput').value.trim();
      const ai_model = document.getElementById('aiModelInput').value.trim();
      const ai_assistant_preprompt = document.getElementById('assistantPromptInput').value.trim();
      const result = await saveConfig({ ai_explainer_enabled, ai_ollama_url, ai_model, ai_assistant_preprompt });
      if (result?.ok) applyConfig(currentConfig);
    });

    // === AI Explain with cooldown (renders Markdown) ===
    let explainCooldownUntil = 0, explainTimer = null;
    function startExplainCooldown(seconds){
      const btn = document.getElementById('aiExplainBtn');
      const cd = document.getElementById('aiCooldown');
      if(!(Number(seconds)>0)){explainCooldownUntil=0;clearInterval(explainTimer);explainTimer=null;cd.textContent='';btn.disabled=false;return;}
      const now = Math.floor(Date.now()/1000);
      explainCooldownUntil = now + Math.max(1, seconds|0);
      btn.disabled = true;
      if (explainTimer) clearInterval(explainTimer);
      const tick = () => {
        const t = Math.max(0, explainCooldownUntil - Math.floor(Date.now()/1000));
        cd.textContent = t > 0 ? `Cooldown: ${t}s` : '';
        if (t <= 0){ clearInterval(explainTimer); explainTimer = null; btn.disabled = false; }
      };
      tick(); explainTimer = setInterval(tick, 1000);
    }
    document.getElementById('aiExplainBtn').addEventListener('click', async () => {
      const status = document.getElementById('aiStatus');
      const out = document.getElementById('aiOutput');
      const btn = document.getElementById('aiExplainBtn');
      const langInfo = getActiveLanguageInfo();

      const tnow = Math.floor(Date.now()/1000);
      if (tnow < explainCooldownUntil) return;

      // Show thinking indicator
      status.innerHTML = '<span class="ai-thinking">Thinking</span>';
      out.textContent = ''; 
      btn.disabled = true;

      const code = editor.getValue();
      try {
        const res = await fetch('/api/explain', {
          method:'POST',
          headers: aiRequestHeaders(),
          body: JSON.stringify(buildAiContext({ code, sid: (mySid || window.mySid || '') }))
        });
        const j = await res.json().catch(()=>({}));
        if (j?.ok){
          const txt = j.text || '(No response)';
          renderMarkdownTo(out, txt, langInfo.highlight);
          status.textContent = 'Done';
          startExplainCooldown(j.cooldown ?? 45);
        } else {
          out.textContent = '';
          status.textContent = (j?.error ? 'Error: ' + j.error : 'Error');
          const retryAfter = Number(j?.cooldown || 0);
          if (retryAfter > 0) startExplainCooldown(retryAfter);
          else btn.disabled = false;
        }
      } catch (e) {
        out.textContent = '';
        status.textContent = 'Network error while contacting the AI service.';
        btn.disabled = false;
      }
    });

    const MAX_ASSISTANT_MESSAGES = 16;
    const MAX_ASSISTANT_CODE_CHARS = 12000;
    let assistantMessages = [];
    let assistantCooldownUntil = 0;
    let assistantTimer = null;

    function ensureAssistantSid() {
      if (window.mySid) return window.mySid;
      try {
        const key = 'eagleide-assistant-sid';
        let sid = sessionStorage.getItem(key);
        if (!sid) {
          sid = `local-${Math.random().toString(36).slice(2)}`;
          sessionStorage.setItem(key, sid);
        }
        window.mySid = sid;
        return sid;
      } catch {
        return `local-${Math.random().toString(36).slice(2)}`;
      }
    }

    function renderAssistantMessages() {
      const chat = document.getElementById('assistantChat');
      const langInfo = getActiveLanguageInfo();
      chat.innerHTML = '';
      assistantMessages.forEach(message => {
        const bubble = document.createElement('div');
        bubble.className = `msg ${message.role === 'user' ? 'user' : 'bot'}`;
        if (message.role === 'assistant') {
          renderMarkdownTo(bubble, message.content || '', langInfo.highlight);
        } else {
          bubble.textContent = message.content || '';
        }
        chat.appendChild(bubble);
      });
      chat.scrollTop = chat.scrollHeight;
    }

    function startAssistantCooldown(seconds) {
      const badge = document.getElementById('assistantCooldown');
      const sendBtn = document.getElementById('assistantSend');
      if(!(Number(seconds)>0)){assistantCooldownUntil=0;clearInterval(assistantTimer);assistantTimer=null;badge.textContent='';sendBtn.disabled=false;return;}
      assistantCooldownUntil = Math.floor(Date.now() / 1000) + Math.max(1, seconds | 0);
      sendBtn.disabled = true;
      if (assistantTimer) clearInterval(assistantTimer);
      const tick = () => {
        const remaining = Math.max(0, assistantCooldownUntil - Math.floor(Date.now() / 1000));
        badge.textContent = remaining > 0 ? `Cooldown: ${remaining}s` : '';
        if (remaining <= 0) {
          clearInterval(assistantTimer);
          assistantTimer = null;
          sendBtn.disabled = false;
        }
      };
      tick();
      assistantTimer = setInterval(tick, 1000);
    }

    async function sendAssistantMessage() {
      const input = document.getElementById('assistantInput');
      const sendBtn = document.getElementById('assistantSend');
      const text = input.value.trim();
      if (!text || Math.floor(Date.now() / 1000) < assistantCooldownUntil) return;
      assistantMessages.push({ role: 'user', content: text });
      assistantMessages = assistantMessages.slice(-MAX_ASSISTANT_MESSAGES);
      input.value = '';
      renderAssistantMessages();
      sendBtn.disabled = true;
      try {
        const response = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: aiRequestHeaders(),
          body: JSON.stringify(buildAiContext({
            sid: ensureAssistantSid(),
            code: editor.getValue().slice(0, MAX_ASSISTANT_CODE_CHARS),
            messages: assistantMessages
          }))
        });
        const result = await response.json().catch(() => ({}));
        if (!result?.ok) {
          if (Number(result?.cooldown || 0) > 0) startAssistantCooldown(result.cooldown);
          assistantMessages.push({ role: 'assistant', content: result?.error || 'Assistant error.' });
        } else {
          assistantMessages.push({ role: 'assistant', content: result.reply || '(No response)' });
          startAssistantCooldown(result.cooldown ?? 15);
        }
      } catch (error) {
        assistantMessages.push({ role: 'assistant', content: 'Network error.' });
      } finally {
        assistantMessages = assistantMessages.slice(-MAX_ASSISTANT_MESSAGES);
        renderAssistantMessages();
        if (Math.floor(Date.now() / 1000) >= assistantCooldownUntil) sendBtn.disabled = false;
      }
    }

    document.getElementById('assistantSend').addEventListener('click', sendAssistantMessage);
    document.getElementById('assistantInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendAssistantMessage();
      }
    });

    // === Challenge scoring and leaderboard ===
    let currentChallenge = { id: '', text: '', difficulty: 1, points: 3 };
    let lastScore = null;

    function challengeHeaders(json = false) {
      const headers = json ? { 'Content-Type': 'application/json' } : {};
      if (USER_TOKEN) headers['X-User-Token'] = USER_TOKEN;
      else if (TEACHER_TOKEN) headers['X-Teacher-Token'] = TEACHER_TOKEN;
      else if (ADMIN_TOKEN) headers['X-Admin-Token'] = ADMIN_TOKEN;
      return headers;
    }

    function renderChallengeLeaderboard(rows) {
      const tb = document.querySelector('#lbTable tbody');
      if (!tb) return;
      tb.innerHTML = '';
      const items = rows || [];
      if (!items.length) {
        tb.innerHTML = '<tr><td colspan="2" style="color:#888;">No student accounts yet.</td></tr>';
        return;
      }
      items.forEach(row => {
        const tr = document.createElement('tr');
        const td1 = document.createElement('td'); td1.textContent = row.name || row.email || 'Unknown';
        const td2 = document.createElement('td'); td2.textContent = row.score ?? 0;
        tr.appendChild(td1);
        tr.appendChild(td2);
        tb.appendChild(tr);
      });
    }

    async function refreshLeaderboard() {
      try {
        const classId = getCurrentClassContext()?.id || '';
        const r = await fetch(`/api/challenge/leaderboard?classId=${encodeURIComponent(classId)}`, { headers: challengeHeaders() });
        const j = await r.json().catch(() => ({}));
        if (j?.ok) renderChallengeLeaderboard(j.leaderboard || j.top || []);
      } catch {}
    }

    function refreshChallengeAuthState() {
      const label = document.getElementById('challengeAccountStatus');
      const scoreBtn = document.getElementById('scoreBtn');
      const saveBtn = document.getElementById('saveScoreBtn');
      const classChallengesEnabled = getCurrentClassContext()?.settings?.challenges_enabled !== false;
      const canSubmit = !!USER_TOKEN && !!currentUser && classChallengesEnabled;
      if (label) {
        if (USER_TOKEN && currentUser && !classChallengesEnabled) label.textContent = 'Challenges are disabled for this class.';
        else if (canSubmit) label.textContent = `Signed in as ${currentUser.name || currentUser.email}`;
        else if (TEACHER_TOKEN || ADMIN_TOKEN) label.textContent = 'Preview mode. Student scoring is unavailable.';
        else label.textContent = 'Sign in with a student account to submit challenge scores.';
      }
      if (scoreBtn) scoreBtn.disabled = !canSubmit || !currentChallenge.text;
      if (saveBtn) saveBtn.disabled = !canSubmit || lastScore == null;
    }

    async function newChallenge(diff) {
      const chStatus = document.getElementById('chStatus');
      const out = document.getElementById('challengeOutput');
      chStatus.textContent = 'Loading…';
      out.textContent = '';
      try {
        const r = await fetch('/api/challenge/random', {
          method: 'POST',
          headers: challengeHeaders(true),
          body: JSON.stringify({ difficulty: parseInt(diff, 10), classId: getCurrentClassContext()?.id || '' })
        });
        const j = await r.json().catch(() => ({}));
        if (j?.ok) {
          currentChallenge = { id: j.challengeId || '', text: j.challenge || '', difficulty: j.difficulty, points: j.points };
          out.textContent = currentChallenge.text + `

(Difficulty: ${currentChallenge.difficulty} • ${currentChallenge.points} pts)`;
          chStatus.textContent = 'Ready';
          lastScore = null;
          document.getElementById('scoreStatus').textContent = '';
          refreshChallengeAuthState();
        } else {
          chStatus.textContent = j?.error || 'Error';
        }
      } catch (e) {
        chStatus.textContent = 'Network error';
      }
    }

    document.getElementById('btnD1').addEventListener('click', () => newChallenge(1));
    document.getElementById('btnD2').addEventListener('click', () => newChallenge(2));
    document.getElementById('btnD3').addEventListener('click', () => newChallenge(3));
    document.getElementById('btnD4').addEventListener('click', () => newChallenge(4));
    document.getElementById('btnD5').addEventListener('click', () => newChallenge(5));

    document.getElementById('scoreBtn').addEventListener('click', async () => {
      if (!USER_TOKEN || !currentUser) {
        alert('Please sign in with a student account first.');
        return;
      }
      if (!currentChallenge.text) {
        alert('Load a challenge first.');
        return;
      }
      const status = document.getElementById('scoreStatus');
      status.textContent = 'Scoring…';
      lastScore = null;
      refreshChallengeAuthState();
      try {
        const r = await fetch('/api/challenge/score', {
          method: 'POST',
          headers: challengeHeaders(true),
          body: JSON.stringify(buildAiContext({ code: editor.getValue(), challenge: currentChallenge.text, points: currentChallenge.points }))
        });
        const j = await r.json().catch(() => ({}));
        if (j?.ok) {
          lastScore = j.score;
          status.textContent = `Score: ${j.score} / ${j.max}`;
          refreshChallengeAuthState();
        } else {
          status.textContent = j?.error || 'Error';
        }
      } catch (e) {
        status.textContent = 'Network error';
      }
    });

    document.getElementById('saveScoreBtn').addEventListener('click', async () => {
      if (!USER_TOKEN || !currentUser) {
        alert('Please sign in with a student account first.');
        return;
      }
      if (!currentChallenge.id) {
        alert('Load a challenge first.');
        return;
      }
      if (lastScore == null) {
        alert('Run the AI score first.');
        return;
      }
      const status = document.getElementById('scoreStatus');
      try {
        const r = await fetch('/api/challenge/submit', {
          method: 'POST',
          headers: challengeHeaders(true),
          body: JSON.stringify({ challengeId: currentChallenge.id, score: lastScore, classId: getCurrentClassContext()?.id || '' })
        });
        const j = await r.json().catch(() => ({}));
        if (j?.ok) {
          status.textContent = `Saved latest score: ${lastScore}`;
          lastScore = null;
          refreshChallengeAuthState();
          renderChallengeLeaderboard(j.leaderboard || j.top || []);
        } else {
          status.textContent = j?.error || 'Save failed';
        }
      } catch (e) {
        status.textContent = 'Network error';
      }
    });

    refreshChallengeAuthState();

    // Kick off leaderboard load once
    (async () => { try { await refreshLeaderboard(); } catch {} })();

    // =============================================
    // Assignment System
    // =============================================
    let currentAssignments = [];
    let assignmentGradingCriteria = [];
    let isAdmin = false;
    let currentAdminAssignmentName = null; // Stable assignment ID; legacy name fallback is accepted.
    let activeSubmissionContext = null;
    let assignmentAiPollTimer = null;
    let assignmentsLoadPromise = null;
    let assignmentsReloadQueued = null;
    let assignmentDeadlineTimer = null;
    let activeQuizSession = null;
    const quizDrafts = new Map();
    let currentMasteryData = null;
    let masteryTagChart = null;
    let masterySummaryChart = null;

    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text ?? '';
      return div.innerHTML;
    }

    function normalizeCodeLanguage(lang) {
      const value = String(lang || '').trim().toLowerCase();
      if (value === 'javascript' || value === 'js') return 'javascript';
      if (value === 'html' || value === 'xml') return 'html';
      return 'python';
    }

    function renderCodeSnippetBlock(code, lang = 'python') {
      const src = String(code || '');
      const language = normalizeCodeLanguage(lang);
      if (!src.trim()) return '<div style="color:#7e8a97; font-size:12px;">No code snippet.</div>';
      let highlighted = escapeHtml(src);
      try {
        if (window.hljs) {
          const hlLang = language === 'html' ? 'xml' : language;
          highlighted = hljs.highlight(src, { language: hlLang }).value;
        }
      } catch {}
      const lines = highlighted.split('\n');
      return `<div class="code-read-block">${lines.map((line, idx) => `
        <div class="code-read-line">
          <span class="code-read-line-num">${idx + 1}</span>
          <span class="code-read-line-code">${line || '&nbsp;'}</span>
        </div>
      `).join('')}</div>`;
    }

    function rigorLevelLabel(level) {
      const v = Math.max(1, Math.min(10, parseInt(level, 10) || 5));
      if (v <= 2) return 'Elementary';
      if (v <= 4) return 'Middle School';
      if (v <= 6) return 'High School';
      if (v <= 7) return 'Honors';
      if (v <= 8) return 'AP/Advanced';
      if (v <= 9) return 'College Prep';
      return 'College';
    }

    function assignmentRigorSummary(level) {
      const value = Math.max(1, Math.min(10, parseInt(level, 10) || 6));
      if (value <= 2) return 'Good-faith effort and the core skill; ignore incidental errors.';
      if (value <= 4) return 'Core skill plus some stated objectives; ignore incidental errors.';
      if (value <= 6) return 'Core skill, most objectives, and working intended behavior.';
      if (value <= 8) return 'All key objectives and no evident execution blocker; minor practice deductions capped at 2 points.';
      return 'All objectives, no evident errors, and sound practices; incidental deductions capped at 2 points.';
    }

    function masteryBandClass(score) {
      if (score === null || score === undefined) return 'mastery-cell-untested';
      if (score < 70) return 'mastery-cell-red';
      if (score < 80) return 'mastery-cell-bronze';
      if (score < 90) return 'mastery-cell-silver';
      return 'mastery-cell-gold';
    }

    const MASTERY_LEGEND_ITEMS = [
      { key: 'red', label: 'Red', range: 'Below 70%', chartColor: '#d32f2f' },
      { key: 'bronze', label: 'Bronze', range: '70% – 79%', chartColor: '#cd7f32' },
      { key: 'silver', label: 'Silver', range: '80% – 89%', chartColor: '#b0bec5' },
      { key: 'gold', label: 'Gold', range: '90% and above', chartColor: '#ffd700' },
      { key: 'untested', label: 'Untested', range: 'No score yet', chartColor: '#666666' },
    ];

    function renderMasteryLegendHtml(includeUntested = true) {
      const items = includeUntested
        ? MASTERY_LEGEND_ITEMS
        : MASTERY_LEGEND_ITEMS.filter((item) => item.key !== 'untested');
      return `
        <div class="mastery-chart-legend-title">Mastery levels</div>
        <ul class="mastery-chart-legend-list">
          ${items.map((item) => `
            <li class="mastery-chart-legend-entry">
              <span class="mastery-chart-legend-swatch mastery-chart-legend-swatch--${item.key}" style="background:${item.chartColor};" aria-hidden="true"></span>
              <span class="mastery-chart-legend-copy">
                <span class="mastery-chart-legend-label">${escapeHtml(item.label)}</span>
                <span class="mastery-chart-legend-range">${escapeHtml(item.range)}</span>
              </span>
            </li>
          `).join('')}
        </ul>
      `;
    }

    function setMasteryLegend(elementId, includeUntested = true) {
      const legendEl = document.getElementById(elementId);
      if (!legendEl) return;
      legendEl.innerHTML = renderMasteryLegendHtml(includeUntested);
    }

    function assignmentScoreValue(submission) {
      if (!submission) return null;
      if (submission.totalScore !== null && submission.totalScore !== undefined) return submission.totalScore;
      if (submission.codeScore !== null && submission.codeScore !== undefined) return submission.codeScore;
      if (submission.score !== null && submission.score !== undefined) return submission.score;
      return null;
    }

    function assignmentTotalMaxScore(assignment) {
      if (!assignment) return 0;
      const codeMax = assignment.allowFileSubmission === false ? 0 : (parseInt(assignment.maxScore, 10) || 0);
      const quizMax = parseInt(assignment.quiz?.totalPoints, 10) || 0;
      return Math.max(0, codeMax + quizMax);
    }

    function assignmentPercentValue(submission, assignment) {
      const total = assignmentScoreValue(submission);
      const max = assignmentTotalMaxScore(assignment);
      if (total === null || total === undefined || !max) return null;
      const pct = Math.max(0, Math.min(100, (Number(total) / Number(max)) * 100));
      return `${Math.round(pct)}%`;
    }

    function hasSubmissionSummary(summary) {
      if (!summary) return false;
      return !!(
        summary.submittedAt ||
        summary.totalScore !== null && summary.totalScore !== undefined ||
        summary.codeScore !== null && summary.codeScore !== undefined ||
        summary.quizScore !== null && summary.quizScore !== undefined
      );
    }

    function assignmentDueLabel(value) {
      if (!value) return '';
      const due = new Date(value);
      if (Number.isNaN(due.getTime())) return '';
      return due.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    }

    function assignmentDueInputValue(value) {
      if (!value) return '';
      const due = new Date(value);
      if (Number.isNaN(due.getTime())) return '';
      const pad = number => String(number).padStart(2, '0');
      return `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}T${pad(due.getHours())}:${pad(due.getMinutes())}`;
    }

    function scheduleAssignmentDeadlineRefresh(assignments) {
      if (assignmentDeadlineTimer) clearTimeout(assignmentDeadlineTimer);
      assignmentDeadlineTimer = null;
      const now = Date.now();
      const nextDue = (assignments || [])
        .flatMap(assignment => [assignment.active && !assignment.dueExpired ? assignment.dueAt : '', assignment.nextWindowChangeAt])
        .filter(Boolean)
        .map(value => new Date(value).getTime())
        .filter(timestamp => Number.isFinite(timestamp) && timestamp > now)
        .sort((a, b) => a - b)[0];
      if (!nextDue) return;
      assignmentDeadlineTimer = setTimeout(() => loadAssignments(), Math.min(2147483000, Math.max(250, nextDue - now + 250)));
    }

    function renderAssignmentMarkdown(root) {
      if (!root?.querySelectorAll) return;
      root.querySelectorAll('[data-assignment-markdown]').forEach(element => {
        const assignment = getAssignmentByName(element.dataset.assignmentMarkdown);
        const text = assignment?.task || '(No task description)';
        if (typeof renderMarkdownTo === 'function') renderMarkdownTo(element, text, 'python');
        else element.textContent = text;
      });
    }

    function flattenFiles(items, output = []) {
      (items || []).forEach(item => {
        if (item.type === 'file') output.push(item);
        if (item.type === 'folder' && item.children) flattenFiles(item.children, output);
      });
      return output;
    }

    function setAssignmentStatus(message, isError = false) {
      const el = document.getElementById('assignmentStatus');
      if (!el) return;
      el.textContent = message || '';
      el.style.color = isError ? '#ef5350' : '';
      if (message) {
        setTimeout(() => {
          if (el.textContent === message) el.textContent = '';
        }, 3000);
      }
    }

    function hideSubmissionScoringPanel() {
      window.AssignmentWorkflow?.disposeEditorDevelopment?.();
      activeSubmissionContext?.disposeFiles?.();
      const minimizedBar = document.getElementById('teacherDashMinimizedBar');
      if (minimizedBar) minimizedBar.hidden = true;
      activeSubmissionContext = null;
      const panel = document.getElementById('submissionScoringPanel');
      if (panel) panel.hidden = true;
      const input = document.getElementById('submissionScoreInput');
      if (input) input.value = '';
      const status = document.getElementById('submissionScoreSaveStatus');
      if (status) status.textContent = '';
    }

    function getAssignmentByName(reference) {
      const exactId = currentAssignments.find(a => a.id === reference);
      if (exactId) return exactId;
      const classId = activeAssignmentsClassId || currentTeacherClassId || getSelectedStudentClassId();
      return currentAssignments.find(a => a.name === reference && (!classId || a.targetClassId === classId)) || null;
    }

    function getSubmissionForAssignment(assignmentReference, email) {
      const assignment = getAssignmentByName(assignmentReference);
      if (!assignment) return { assignment: null, submission: null };
      const submission = (assignment.submissions || []).find(s => (s.email || '').toLowerCase() === (email || '').toLowerCase());
      return { assignment, submission };
    }

    function assignmentRoster(assignment) {
      const submissionsByEmail = new Map((assignment.submissions || []).map(sub => [String(sub.email || '').toLowerCase(), sub]));
      const roster = [...(teacherClasses.find(c => c.id === assignment.targetClassId)?.students || [])];
      const enrolled = new Set(roster.map(student => String(student.email || '').toLowerCase()));
      for (const [email, sub] of submissionsByEmail) {
        if (!enrolled.has(email)) roster.push({ email: sub.email, name: sub.name || sub.email });
      }
      roster.sort(studentNameSort);
      return { roster, submissionsByEmail };
    }

    function assignmentReviewSubmissions(assignment) {
      const { roster, submissionsByEmail } = assignmentRoster(assignment);
      return roster.map(student => submissionsByEmail.get(String(student.email || '').toLowerCase())).filter(Boolean);
    }

    function assignmentRequestPayload(assignment, extra = {}) {
      return {
        assignmentId: assignment?.id || undefined,
        assignmentName: assignment?.name || undefined,
        classId: assignment?.targetClassId || undefined,
        ...extra,
      };
    }

    function syncAssignmentAiPolling() {
      if (assignmentAiPollTimer) {
        clearInterval(assignmentAiPollTimer);
        assignmentAiPollTimer = null;
      }
      const dashboard = document.getElementById('teacherDashboardModal');
      const classId = activeAssignmentsClassId || currentTeacherClassId;
      const pending = TEACHER_TOKEN ? (currentAssignments || []).filter(a =>
        (a.targetClassId === classId || a.id === activeSubmissionContext?.assignmentId)
        && (a.submissions || []).some(s => ['queued', 'running'].includes(s.aiGradingStatus))).map(a => a.id) : [];
      if (!pending.length || (!activeSubmissionContext && dashboard?.style.display !== 'flex')) return;
      assignmentAiPollTimer = setInterval(() => loadAssignments(pending.slice(0, 40)), 3000);
    }

    function findSubmissionByAdminPath(filePath) {
      const target = (filePath || '').trim();
      if (!target) return { assignment: null, submission: null };
      for (const assignment of currentAssignments || []) {
        for (const submission of assignment.submissions || []) {
          if ((submission.adminFilePath || '').trim() === target) {
            return { assignment, submission };
          }
        }
      }
      return { assignment: null, submission: null };
    }

    function syncSubmissionScoringForOpenFile(filePath) {
      if (!isAdmin) return;
      const { assignment, submission } = findSubmissionByAdminPath(filePath);
      if (!assignment || !submission) {
        hideSubmissionScoringPanel();
        return;
      }
      currentAdminAssignmentName = assignment.id || assignment.name;
      populateSubmissionScoringPanel(assignment, submission, submission.revisionId ?? null);
      renderAdminAssignments();
      minimizeTeacherDashboardForSubmission(assignment, submission);
    }

    async function loadAssignments(references = []) {
      const ids = Array.isArray(references) ? [...new Set(references)].filter(id => /^[a-f0-9]{32}$/.test(id)) : [];
      if (assignmentsLoadPromise) {
        const combined = [...new Set([...(assignmentsReloadQueued || []), ...ids])];
        assignmentsReloadQueued = !ids.length || assignmentsReloadQueued?.length === 0 || combined.length > 40 ? [] : combined;
        return assignmentsLoadPromise;
      }
      assignmentsLoadPromise = (async () => {
      try {
        const teacherToken = TEACHER_TOKEN, userToken = USER_TOKEN;
        const headers = teacherToken
          ? { 'X-Teacher-Token': teacherToken }
          : (userToken ? { 'X-User-Token': userToken } : {});
        const query = new URLSearchParams(ids.map(id => ['assignmentId', id]));
        const resp = await fetchWithDeadline('/api/assignments' + (ids.length ? '?' + query : ''), { headers }, 10000);
        const data = await resp.json().catch(() => ({}));
        if (teacherToken !== TEACHER_TOKEN || userToken !== USER_TOKEN) return;
        if (!data.ok) {
          if (ids.length || resp.status >= 500) return;
          currentAssignments = [];
          isAdmin = false;
          renderAssignments();
          hideSubmissionScoringPanel();
          return;
        }
        const refreshed = data.assignments || [];
        currentAssignments = ids.length
          ? [...currentAssignments.filter(a => !ids.includes(a.id)), ...refreshed]
          : refreshed;
        window.AssignmentDevelopment?.assignmentsChanged(currentAssignments);
        window.dispatchEvent(new CustomEvent('eagle-assignments-updated'));
        if (USER_TOKEN && currentAssignments.some(a => a.fileControl && a.controlledFilePath)) loadFileTree().catch(() => {});
        scheduleAssignmentDeadlineRefresh(currentAssignments);
        assignmentGradingCriteria = Array.isArray(data.gradingCriteria) ? data.gradingCriteria : [];
        isAdmin = data.canManage || data.isAdmin || false;
        if (isAdmin) {
          populateTeacherAssignmentsClassSelect();
          syncTeacherDashboardClassSelectors();
        }
        if (!isAdmin) {
          currentAdminAssignmentName = null;
        }
        if (!ids.length || !isAdmin || document.getElementById('teacherDashboardModal')?.style.display === 'flex') renderAssignments();
        if (activeSubmissionContext && isAdmin) {
          const { assignment, submission } = getSubmissionForAssignment(activeSubmissionContext.assignmentId || activeSubmissionContext.assignmentName, activeSubmissionContext.studentEmail);
          if (assignment && submission) {
            populateSubmissionScoringPanel(assignment, submission);
            if (assignment.gradingCompletedAt) window.AssignmentWorkflow?.disposeEditorDevelopment?.();
          } else {
            hideSubmissionScoringPanel();
          }
        } else if (!isAdmin) {
          hideSubmissionScoringPanel();
        }
        syncAssignmentAiPolling();
      } catch (e) {
        console.error('Failed to load assignments:', e);
      } finally {
        assignmentsLoadPromise = null;
        if (assignmentsReloadQueued) {
          const queued = assignmentsReloadQueued;
          assignmentsReloadQueued = null;
          loadAssignments(queued);
        }
      }
      })();
      return assignmentsLoadPromise;
    }

    function renderAssignments() {
      const studentView = document.getElementById('assignmentStudentView');
      const teacherNotice = document.getElementById('assignmentTeacherNotice');
      if (isAdmin) {
        if (studentView) studentView.style.display = 'none';
        if (teacherNotice) teacherNotice.style.display = '';
        renderAdminAssignments();
        renderTeacherReferenceAssignments();
      } else {
        if (studentView) studentView.style.display = 'block';
        if (teacherNotice) teacherNotice.style.display = 'none';
        renderStudentAssignments();
      }
    }

    function sortAssignmentsChronologically(assignments) {
      return [...assignments].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        || String(a.id || a.name || '').localeCompare(String(b.id || b.name || '')));
    }

    function parseAssignmentAiFeedback(value) {
      const headingKeys = {
        'academic integrity note': 'integrity',
        'what worked': 'strengths',
        'criterion evidence': 'criteria',
        'rubric gaps': 'gaps',
        'missing requirements': 'gaps',
        'points deducted': 'deductions',
        'feedback': 'notes',
      };
      const parsed = { score: '', beta: false, external: false, sections: [] };
      let current = { key: 'notes', lines: [] };
      const flush = () => {
        if (current.lines.some(line => line.trim())) parsed.sections.push(current);
        current = { key: 'notes', lines: [] };
      };
      String(value || '').replace(/\r/g, '').split('\n').forEach(rawLine => {
        const line = rawLine.trim();
        if (/^score\s*:/i.test(line)) {
          parsed.score = line.replace(/^score\s*:\s*/i, '');
          return;
        }
        if (line.toLowerCase() === 'rubric beta') {
          parsed.beta = true;
          return;
        }
        if (line.toLowerCase() === 'external grading') {
          parsed.external = true;
          return;
        }
        const key = headingKeys[line.toLowerCase()];
        if (key) {
          flush();
          current = { key, lines: [] };
          return;
        }
        if (line) current.lines.push(line);
      });
      flush();
      return parsed;
    }

    function renderAssignmentAiFeedback(value, options = {}) {
      const audience = options.audience === 'student' ? 'student' : 'teacher';
      const parsed = parseAssignmentAiFeedback(value);
      const titles = audience === 'student' ? {
        strengths: 'What you did well', criteria: 'How your work was scored', gaps: 'Next steps',
        deductions: 'Points to improve', notes: 'Feedback',
      } : {
        integrity: 'Academic integrity review', strengths: 'What worked', criteria: 'Criterion breakdown',
        gaps: 'Rubric gaps', deductions: 'Deductions', notes: 'Notes',
      };
      const visibleSections = parsed.sections.filter(section => audience !== 'student' || section.key !== 'integrity');
      const renderLines = (section) => {
        const items = section.lines.map(line => line.replace(/^[•*-]\s*/, '').trim()).filter(Boolean);
        if (!items.length) return '';
        if (section.key === 'criteria') {
          return `<ul class="assignment-feedback-criteria">${items.map(item => {
            const match = item.match(/^(.*?)\s+—\s+([^:]+):\s*(.*)$/);
            if (!match) return `<li>${escapeHtml(item)}</li>`;
            return `<li><div><strong>${escapeHtml(match[1])}</strong><span>${escapeHtml(match[2])}</span></div><p>${escapeHtml(match[3])}</p></li>`;
          }).join('')}</ul>`;
        }
        if (items.length > 1 || section.lines.some(line => /^[•*-]\s*/.test(line))) {
          return `<ul>${items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
        }
        return `<p>${escapeHtml(items[0])}</p>`;
      };
      const sections = visibleSections.map(section => `
        <section class="assignment-feedback-section is-${escapeHtml(section.key)}">
          <h5>${escapeHtml(titles[section.key] || titles.notes)}</h5>
          ${renderLines(section)}
        </section>`).join('');
      if (!parsed.score && !sections) return '';
      return `<div class="assignment-feedback-view ${audience === 'student' ? 'is-student' : 'is-teacher'}">
        <header>${parsed.score ? `<span class="assignment-feedback-score">${escapeHtml(parsed.score)}</span>` : ''}
          <span>${audience === 'student' ? 'Teacher feedback' : (parsed.external ? 'External grading result' : (parsed.beta ? 'Rubric Beta suggestion' : 'AI grading suggestion'))}</span>
        </header>
        ${sections}
      </div>`;
    }
    window.EagleIDE.renderAssignmentAiFeedback = renderAssignmentAiFeedback;

    function renderAssignmentGradingCriteria(selected) {
      const groups = [
        { min: 1, max: 4, title: 'Foundation', description: 'Core objectives and course concepts' },
        { min: 5, max: 6, title: 'Working and clear code', description: 'Execution, output, and everyday coding practices' },
        { min: 7, max: 8, title: 'Robustness and maintainability', description: 'Structure, validation, and testing' },
        { min: 9, max: 10, title: 'Advanced quality', description: 'Efficiency and safe handling' },
      ];
      return groups.map(group => {
        const criteria = assignmentGradingCriteria.filter(item => {
          const level = Number(item.rigorLevel) || 4;
          return level >= group.min && level <= group.max;
        }).sort((a, b) => (Number(a.rigorLevel) || 4) - (Number(b.rigorLevel) || 4));
        if (!criteria.length) return '';
        return `<section class="assignment-criteria-group" aria-label="${group.title}">
          <h5>${group.title} <span>Rigor ${group.min}–${group.max}</span></h5>
          <p>${group.description}</p>
          ${criteria.map(criterion => `
            <label class="assignment-criterion-option">
              <input type="checkbox" class="assignment-criterion-check" value="${escapeHtml(criterion.id)}" ${selected.includes(criterion.id) ? 'checked' : ''}>
              <span><strong>${escapeHtml(criterion.label)}</strong><small>${escapeHtml(criterion.description)}</small></span>
            </label>`).join('')}
        </section>`;
      }).join('');
    }

    function renderTeacherReferenceAssignments() {
      const list = document.getElementById('teacherReferenceAssignmentList');
      const heading = document.getElementById('teacherReferenceAssignmentsTitle');
      if (!list || !heading) return;
      const activeClass = teacherClasses.find(cls => cls.id === currentTeacherClassId);
      heading.textContent = activeClass ? `Unlocked Assignments · ${activeClass.name}` : 'Unlocked Assignments';
      if (!TEACHER_TOKEN || !activeClass) {
        list.innerHTML = '<p class="teacher-reference-assignment-meta">Select a class to see its unlocked assignments.</p>';
        return;
      }
      const visible = sortAssignmentsChronologically((currentAssignments || []).filter(a => a.targetClassId === activeClass.id && a.active));
      list.innerHTML = visible.length ? visible.map(a => `
        <article class="teacher-reference-assignment-card">
          <h4>${escapeHtml(a.name)}</h4>
          <div class="teacher-reference-assignment-task assignment-markdown" data-assignment-markdown="${escapeHtml(a.id || a.name)}">${escapeHtml(a.task || '(No task description)')}</div>
          <div class="teacher-reference-assignment-meta">${escapeHtml(a.allowFileSubmission === false ? 'Quiz assignment' : 'Code assignment')}${a.quiz?.questions?.length ? ` · ${a.quiz.questions.length} quiz question(s)` : ''}${a.dueAt ? ` · Due ${escapeHtml(assignmentDueLabel(a.dueAt))}` : ''}</div>
          <button type="button" class="btn secondary assignment-present-btn" data-id="${escapeHtml(a.id)}">Present</button>
        </article>
      `).join('') : '<p class="teacher-reference-assignment-meta">No unlocked assignments for this class yet.</p>';
      if (typeof renderAssignmentMarkdown === 'function') renderAssignmentMarkdown(list);
      list.querySelectorAll('.assignment-present-btn').forEach(button => button.onclick = () => window.AssignmentWorkflow.present(button.dataset.id));
    }

    function renderAdminAssignments() {
      const list = document.getElementById('assignmentList');
      if (!list) return;
      const activeClassId = activeAssignmentsClassId || currentTeacherClassId;
      const classAssignments = sortAssignmentsChronologically((currentAssignments || []).filter(a => !activeClassId || a.targetClassId === activeClassId));
      window.TeacherAssignments?.prepare(JSON.stringify(assignmentManagerHeaders()), activeClassId);
      if (!classAssignments.length) {
        list.innerHTML = '<p style="color:#888;">No assignments yet. Create one to get started.</p>';
        currentAdminAssignmentName = null;
        window.TeacherAssignments?.clear();
        return;
      }

      if (currentAdminAssignmentName && !classAssignments.some(a => (a.id || a.name) === currentAdminAssignmentName)) {
        currentAdminAssignmentName = null;
      }
      const openDetail = document.getElementById('assignmentDetailPanel') || list.querySelector('#assignmentDetailPanel');
      if (openDetail?.dataset?.assignmentId === currentAdminAssignmentName && openDetail.dataset.aiSettingsDirty === 'true' && openDetail.dataset.forceRefresh !== 'true') return;
      list.innerHTML = classAssignments.map(a => `
        <section class="assignment-list-item" data-name="${escapeHtml(a.name).replace(/"/g, '&quot;')}" data-status="${a.gradingCompletedAt ? 'complete' : (a.examMode?a.examOpen:a.active) ? 'open' : 'locked'}">
          <button type="button" class="assignment-title-row" data-id="${escapeHtml(a.id || a.name)}" aria-expanded="${currentAdminAssignmentName === (a.id || a.name)}" aria-controls="assignmentWorkspace">
            <span class="assignment-library-card-top"><span class="assignment-state is-${a.gradingCompletedAt ? 'complete' : (a.examMode?a.examOpen:a.active) ? 'open' : 'locked'}">${a.gradingCompletedAt ? 'Complete' : (a.examMode?a.examOpen:a.active) ? 'Open' : 'Locked'}</span><span class="assignment-library-kind">${a.examMode ? 'Exam' : a.assignmentType === 'lab_report' ? 'Lab report' : a.allowFileSubmission === false ? 'Quiz' : 'Files'}${a.allowFileSubmission !== false && a.quiz?.questions?.length ? ' + quiz' : ''}</span></span>
            <strong>${escapeHtml(a.name)}</strong>
            <span class="assignment-library-card-meta">${a.examMode?(a.examDate?'Exam '+escapeHtml(a.examDate):'Manual exam access'):a.dueAt ? `Due ${escapeHtml(assignmentDueLabel(a.dueAt))}` : 'No due date'}</span>
            <span class="assignment-library-card-meta">${(a.submissions || []).filter(sub => !sub.withdrawn).length} turned in <span aria-hidden="true">·</span> ${(a.allowFileSubmission === false ? 0 : (a.maxScore || 0)) + (a.quiz?.totalPoints || 0)} points${!isCoTeacher() && a.pendingExtensionRequests ? ` · ${a.pendingExtensionRequests} extension request${a.pendingExtensionRequests === 1 ? '' : 's'}` : ''}</span>
          </button>
          ${a.examMode&&!isCoTeacher()?`<button type="button" class="assignment-exam-card-action" data-exam-card="${escapeHtml(a.id)}">▥ Exam dashboard</button>`:''}
          ${currentAdminAssignmentName === (a.id || a.name) ? '<div id="assignmentDetailPanel" class="assignment-detail-panel"></div>' : ''}
        </section>
      `).join('');

      list.querySelectorAll('.assignment-title-row').forEach(btn => btn.addEventListener('click', () => {
        currentAdminAssignmentName = currentAdminAssignmentName === btn.dataset.id ? null : btn.dataset.id;
        renderAdminAssignments();
        [...list.querySelectorAll('.assignment-title-row')].find(button => button.dataset.id === btn.dataset.id)?.focus?.({ preventScroll: true });
      }));
      list.querySelectorAll('[data-exam-card]').forEach(button=>button.addEventListener('click',()=>window.EagleFeatures.openExamDashboard(getAssignmentByName(button.dataset.examCard),button)));
      const detail = list.querySelector('#assignmentDetailPanel');
      if (!detail) { window.TeacherAssignments?.clear(); return; }
      const assignment = getAssignmentByName(currentAdminAssignmentName);
      if (!assignment) return;
      detail.dataset.assignmentId = assignment.id || assignment.name;
      detail.dataset.rubricContext = assignment.aiGradingRubricContext || '';

      const submissions = [...(assignment.submissions || [])];
      const { roster, submissionsByEmail } = assignmentRoster(assignment);
      const pendingCount = submissions.filter(sub => ['queued', 'running'].includes(sub.aiGradingStatus)).length;
      const gradingMode = ['legacy', 'rubric_beta', 'external'].includes(assignment.aiGradingMode) ? assignment.aiGradingMode : 'legacy';
      const selectedGradingCriteria = Array.isArray(assignment.aiGradingCriteria) ? assignment.aiGradingCriteria : [];
      const betaRubricReady = !!(assignment.aiGradingRubric && assignment.aiGradingRubricContext && selectedGradingCriteria.length);
      const aiGradingDisabled = gradingMode === 'rubric_beta' && !betaRubricReady;
      const usesRubric = gradingMode === 'rubric_beta' || gradingMode === 'external';
      detail.innerHTML = `
        <h4>${escapeHtml(assignment.name)}</h4>
        ${assignment.examMode?'<button class="btn run" type="button" data-assignment-exam>Exam dashboard · access, pauses and all attempts</button>':''}
        ${window.AssignmentWorkflow.teacherToolbar(assignment, !isCoTeacher())}
        <section class="assignment-development-actions assignment-finalization-card"><strong>${assignment.gradingCompletedAt ? 'Grading finalized' : 'Finalize grading'}</strong><p>${assignment.gradingCompletedAt ? (assignment.historyCleanup === 'pending' ? 'Edit history cleanup is scheduled.' : assignment.historyCleanup === 'overdue' ? 'Edit history cleanup is overdue. Contact your administrator.' : 'Edit history cleanup is complete.') : 'Close submissions and schedule edit history deletion within three days. Submitted work, grades and feedback stay available.'}</p><div>${!assignment.gradingCompletedAt && assignment.submissions?.length ? '<button type="button" class="btn secondary assignment-development-open">Browse edit histories</button>' : ''}${!isCoTeacher() && !assignment.gradingCompletedAt ? '<button type="button" class="btn secondary assignment-grading-complete">Finalize grading</button>' : ''}</div></section>
        <div class="meta assignment-markdown" data-assignment-markdown="${escapeHtml(assignment.id || assignment.name)}" style="margin-bottom:12px;">${escapeHtml(assignment.task || '(No task description)')}</div>
        <div class="meta" style="margin-bottom:12px;">Max score ${(assignment.allowFileSubmission === false ? 0 : (assignment.maxScore || 0)) + (assignment.quiz?.totalPoints || 0)}${assignment.allowFileSubmission === false ? ' (Quiz only)' : ''}${assignment.quiz?.totalPoints ? ` · Quiz ${assignment.quiz.totalPoints} pts` : ''} · Class ${escapeHtml(assignment.targetClassName || 'All')} · Quiz max submissions ${assignment.quizSettings?.maxSubmissions > 0 ? assignment.quizSettings.maxSubmissions : 'Unlimited'}${assignment.dueAt ? ` · Due ${escapeHtml(assignmentDueLabel(assignment.dueAt))}` : ' · No due date'}${assignment.dueExpired ? ' · Deadline passed' : ''}</div>
        ${(assignment.skillTags || []).length ? `<div class="skill-tags" style="margin-bottom:12px;">${(assignment.skillTags || []).map(tag => `<span class="skill-chip">${escapeHtml(tag)}</span>`).join('')}</div>` : ''}
        ${assignment.quiz?.questions?.length ? `<section class="assignment-quiz-preview"><h5>Quiz questions</h5><ol>${assignment.quiz.questions.map(question => `<li>${escapeHtml(question.question || '(Untitled question)')} <span class="meta">(${Number(question.points) || 0} pts)</span>${question.codeSnippet ? `<pre>${escapeHtml(question.codeSnippet)}</pre>` : ''}</li>`).join('')}</ol></section>` : ''}
        <div class="assignment-manage-actions">
          <button class="btn secondary edit-assignment-btn" data-id="${escapeHtml(assignment.id || assignment.name)}">Edit</button>
          <button class="btn secondary lock-assignment-btn" data-id="${escapeHtml(assignment.id || assignment.name)}" data-active="${assignment.active}" ${assignment.gradingCompletedAt ? 'disabled' : ''}>${assignment.gradingCompletedAt ? 'Grading complete' : assignment.active ? 'Lock' : 'Unlock'}</button>
          <select class="copy-assignment-class-select" data-id="${escapeHtml(assignment.id || assignment.name)}" aria-label="Copy to class">
            <option value="">Copy to class…</option>
            ${teacherClasses.filter(c => c.id !== assignment.targetClassId).map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('')}
          </select>
          <button class="btn secondary copy-assignment-btn" data-id="${escapeHtml(assignment.id || assignment.name)}">Copy</button>
          <button class="btn stop delete-assignment-btn" data-id="${escapeHtml(assignment.id || assignment.name)}">Delete</button>
        </div>
        ${assignment.allowFileSubmission === false ? '' : `
        <section class="assignment-ai-controls">
          <div class="assignment-ai-heading">
            <div><strong>Grading</strong><span class="assignment-beta-badge">Three grading options</span></div>
            <label for="assignmentAiGradingMode">Grading system</label>
            <select id="assignmentAiGradingMode">
              <option value="legacy" ${gradingMode === 'legacy' ? 'selected' : ''}>Legacy grader</option>
              <option value="rubric_beta" ${gradingMode === 'rubric_beta' ? 'selected' : ''}>Rubric grader (Beta test)</option>
              <option value="external" ${gradingMode === 'external' ? 'selected' : ''}>External AI</option>
            </select>
          </div>
          <div id="assignmentLegacyGraderPanel" class="assignment-grader-panel" ${gradingMode === 'legacy' ? '' : 'hidden'}>
            <p class="assignment-ai-rigor-help">The current grader uses the assignment, optional instructions, and a class-style rigor level.</p>
            <label for="assignmentAiInstructions">Additional grading instructions</label>
            <textarea id="assignmentAiInstructions" maxlength="4000" placeholder="Examples: prioritize correct output over style; require comments for each function…">${escapeHtml(assignment.aiGradingInstructions || '')}</textarea>
            <div class="assignment-ai-rigor">
              <label for="assignmentAiRigor">Rigor</label>
              <input id="assignmentAiRigor" type="range" min="1" max="10" step="1" value="${assignment.aiGradingRigor || 6}">
              <output id="assignmentAiRigorOutput">${assignment.aiGradingRigor || 6}/10 · ${escapeHtml(rigorLevelLabel(assignment.aiGradingRigor || 6))}</output>
            </div>
            <p id="assignmentAiRigorHelp" class="assignment-ai-rigor-help">${escapeHtml(assignmentRigorSummary(assignment.aiGradingRigor || 6))}</p>
            <button class="btn secondary" id="saveAssignmentAiSettingsBtn" type="button">Save legacy grader settings</button>
          </div>
          <div id="assignmentRubricGraderPanel" class="assignment-grader-panel assignment-rubric-beta" ${usesRubric ? '' : 'hidden'}>
            <p>${gradingMode === 'external' ? 'Choose what the external grader may consider, then review or write the point-based rubric that will travel with every submission.' : 'Choose exactly what the grader may consider. Generate a point-based rubric from the saved assignment description, review or edit it, then accept it before grading.'}</p>
            <fieldset class="assignment-criteria-fieldset">
              <legend>Grading criteria</legend>
              <p class="assignment-criteria-guidance">Ordered from foundational to advanced rigor. Groups are guidance only: nothing is selected automatically, and the selected rubric grader uses only checked criteria.</p>
              <div class="assignment-criteria-grid">
                ${renderAssignmentGradingCriteria(selectedGradingCriteria)}
              </div>
            </fieldset>
            <div class="assignment-rubric-actions">
              <button class="btn secondary" id="generateAssignmentRubricBtn" type="button">${assignment.aiGradingRubric ? 'Regenerate rubric' : 'Generate rubric'}</button>
              <span>Compact rubric: uses only the description, selected criteria, and ${assignment.maxScore || 0}-point maximum.</span>
            </div>
            <label for="assignmentAiRubric">Teacher-approved rubric</label>
            <p class="assignment-ai-rigor-help">Edit descriptions and point values. Keep each heading as Criterion name (N points), with criterion points adding up to ${assignment.maxScore || 0}, and finish with Total: ${assignment.maxScore || 0} points.</p>
            <textarea id="assignmentAiRubric" maxlength="12000" placeholder="Generate a rubric, then review and edit it here before accepting.">${escapeHtml(assignment.aiGradingRubric || '')}</textarea>
            <div class="assignment-rubric-actions">
              <button class="btn run" id="acceptAssignmentRubricBtn" type="button">${gradingMode === 'external' ? 'Save external grading rubric' : 'Accept rubric &amp; save beta grader'}</button>
              <span>${assignment.aiGradingRubricAcceptedAt ? `Accepted ${escapeHtml(assignment.aiGradingRubricAcceptedAt)}` : 'No accepted rubric yet.'}</span>
            </div>
            <div id="assignmentRubricStatus" class="meta" role="status" aria-live="polite">${betaRubricReady ? 'The accepted rubric is ready for grading.' : 'Generate and accept a rubric before grading.'}</div>
          </div>
          <div id="assignmentExternalGraderPanel" class="assignment-grader-panel assignment-external-grader" ${gradingMode === 'external' ? '' : 'hidden'}>
            <strong>Grade with another AI</strong>
            <p class="assignment-ai-rigor-help">Download one text file containing the system prompt, assignment, rubric, and all submitted code. Student identity metadata is limited to email addresses. Give the file to the external AI, then upload its completed CSV.</p>
            <div class="assignment-rubric-actions">
              <button class="btn run" id="downloadExternalGradingBtn" type="button" ${betaRubricReady ? '' : 'disabled'}>Download grading package</button>
              <button class="btn secondary" id="uploadExternalGradesBtn" type="button" ${betaRubricReady ? '' : 'disabled'}>Upload completed CSV</button>
              <input id="externalGradesFile" type="file" accept=".csv,text/csv" hidden>
            </div>
            <div id="externalGradingStatus" class="meta" role="status" aria-live="polite">${betaRubricReady ? `${submissions.filter(sub => !sub.withdrawn && (sub.hasGradableFiles ?? sub.code)).length} submitted program(s) ready to export.` : 'Save a valid external grading rubric before exporting.'}</div>
          </div>
          <label class="assignment-feedback-sharing"><input id="assignmentShareAiFeedback" type="checkbox" ${assignment.shareAiFeedback ? 'checked' : ''}> Show grading feedback to students for this assignment</label>
          <div id="assignmentInternalAiActions" class="assignment-ai-rigor" ${gradingMode === 'external' ? 'hidden' : ''}>
            <button class="btn run" id="gradeAllSubmissionsBtn" ${submissions.some(sub => !sub.withdrawn && (sub.hasGradableFiles ?? sub.code)) && !aiGradingDisabled ? '' : 'disabled'} ${aiGradingDisabled ? 'title="Accept a current beta rubric before grading"' : ''}>AI Grade All</button>
            <button class="btn secondary" id="openAssignmentAiQueueBtn" type="button">View AI Queue</button>
          </div>
          <div id="assignmentInternalAiNote" class="meta" ${gradingMode === 'external' ? 'hidden' : ''}>${pendingCount ? `${pendingCount} submission(s) currently queued or grading. You can close this dashboard; grading continues on the server.` : 'Queued grading continues on the server after you leave this page.'}</div>
        </section>`}
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px;">
          <label for="gradeExportFormat">Grade export</label>
          <select id="gradeExportFormat"><option value="points">Score number</option><option value="percent">Percent (1 decimal)</option></select>
          <button class="btn secondary" id="downloadScoresBtn">Download CSV</button>
        </div>
        <table class="scores-table">
          <thead>
            <tr><th>First name</th><th>Last name</th><th>Status</th><th>File</th><th>Score</th><th>Total</th><th>Actions</th></tr>
          </thead>
          <tbody>
            ${roster.length ? roster.map(student => {
              const sub = submissionsByEmail.get(String(student.email || '').toLowerCase());
              if (!sub) return `
              <tr>
                ${studentNameCells(student)}
                <td><span class="assignment-not-turned-in">Not turned in</span></td>
                <td>—</td><td>—</td><td>—</td><td>${!isCoTeacher() ? `<button type="button" class="btn secondary assignment-extend-student" data-email="${escapeHtml(student.email)}">Extend…</button>` : '—'}</td>
              </tr>`;
              const aiStatus = sub.aiGradingStatus || '';
              const groupNames = sub.groupMode === 'group' ? sub.groupRecipients || [] : [];
              const groupIndicator = groupNames.length ? `<details class="assignment-group-indicator">
                <summary title="${escapeHtml(groupNames.join(', '))}">Group submission</summary>
                <ul>${groupNames.map(name => `<li>${escapeHtml(name)}</li>`).join('')}</ul>
              </details>` : '';
              return `
              <tr>
                ${studentNameCells(student, sub.hasPastedText)}
                <td>${sub.withdrawn ? 'Un-submitted' : '<span class="assignment-submitted-check" aria-label="Submitted">✓</span> Turned in'}${groupIndicator}${aiStatus ? `<div><span class="assignment-ai-status ${escapeHtml(aiStatus)}">${escapeHtml(aiStatus)}</span></div>` : ''}${sub.aiGradingError ? `<div class="assignment-not-turned-in">${escapeHtml(sub.aiGradingError)}</div>` : ''}</td>
                <td>${window.AssignmentWorkflow.teacherFiles(assignment, sub)}</td>
                <td>${assignment.allowFileSubmission === false ? '—' : `<input class="assignment-grade-input" type="number" min="0" max="${assignment.maxScore || 0}" step="0.01" value="${sub.codeScore ?? sub.score ?? ''}" data-email="${escapeHtml(sub.email)}" aria-label="Score for ${escapeHtml(sub.name || sub.email)}"><div class="meta" role="status">${sub.manualScoreOverride ? 'Manual override' : (sub.aiSuggestedScore !== null && sub.aiSuggestedScore !== undefined ? `${sub.gradingSource === 'external' ? 'External' : 'AI'} ${sub.aiSuggestedScore}` : '')}</div>`}</td>
                <td>${assignmentScoreValue(sub) ?? '—'} / ${assignmentTotalMaxScore(assignment)}<div class="meta">${assignmentPercentValue(sub, assignment) ?? '—'}</div></td>
                <td><div style="display:flex; gap:6px; flex-wrap:wrap;">
                  ${!isCoTeacher() ? `<button type="button" class="btn secondary assignment-extend-student" data-email="${escapeHtml(sub.email)}">Extend…</button>` : ''}
                  ${assignment.assignmentType === 'lab_report' ? '' : `<button class="btn secondary open-submission-btn" data-email="${escapeHtml(sub.email)}">Review</button>`}
                  ${assignment.allowFileSubmission === false || gradingMode === 'external' ? '' : `<button class="btn secondary ai-grade-submission-btn" data-email="${escapeHtml(sub.email)}" ${['queued', 'running'].includes(aiStatus) || aiGradingDisabled || sub.withdrawn || !(sub.hasGradableFiles ?? sub.code) ? 'disabled' : ''} ${aiGradingDisabled ? 'title="Accept a current beta rubric before grading"' : ''}>AI Grade</button>`}
                  ${assignment.quiz?.questions?.length ? `<button class="btn secondary grade-quiz-btn" data-email="${escapeHtml(sub.email)}">${assignment.assignmentType === 'lab_report' ? 'Grade report' : 'Grade Quiz'}</button>` : ''}
                  ${assignment.quiz?.questions?.length ? `<button class="btn secondary reset-quiz-counter-btn" data-email="${escapeHtml(sub.email)}">Reset Attempts</button>` : ''}
                  <button type="button" class="btn secondary assignment-edit-feedback" data-email="${escapeHtml(sub.email)}">Edit feedback</button>
                  ${!isCoTeacher() && !sub.withdrawn && (assignment.maxFileSubmissions > 0 || assignment.quizSettings?.maxSubmissions > 0) ? `<button type="button" class="btn secondary assignment-unsubmit" data-email="${escapeHtml(sub.email)}">Un-submit</button>` : ''}
                </div><div class="meta">${escapeHtml(sub.submittedAt || '—')}</div>
                </td>
              </tr>
              ${sub.teacherFeedbackEdited || sub.aiFeedback ? `<tr class="assignment-feedback-row"><td colspan="7"><details class="assignment-feedback-details"><summary>View feedback for ${escapeHtml(sub.email)}</summary>${renderAssignmentAiFeedback(sub.teacherFeedbackEdited ? sub.teacherFeedback : sub.aiFeedback)}</details></td></tr>` : ''}
            `;}).join('') : '<tr><td colspan="7" style="color:#888;">No students are enrolled in this class.</td></tr>'}
          </tbody>
        </table>
      `;
      if (typeof renderAssignmentMarkdown === 'function') renderAssignmentMarkdown(detail);
      window.AssignmentWorkflow.bindTeacher(detail, assignment, !isCoTeacher());
      detail.querySelector('.edit-assignment-btn')?.addEventListener('click', () => showAssignmentModal(assignment));
      detail.querySelector('.lock-assignment-btn')?.addEventListener('click', (event) => toggleAssignmentActive(assignment.id, event.currentTarget.dataset.active !== 'true'));
      detail.querySelector('[data-assignment-exam]')?.addEventListener('click',event=>window.EagleFeatures.openExamDashboard(assignment,event.currentTarget));
      detail.querySelector('.delete-assignment-btn')?.addEventListener('click', () => deleteAssignment(assignment.id));
      detail.querySelector('.copy-assignment-btn')?.addEventListener('click', () => copyAssignmentToClass(assignment.id));
      detail.querySelector('#assignmentAiRigor')?.addEventListener('input', (event) => {
        const value = event.target.value;
        const output = detail.querySelector('#assignmentAiRigorOutput');
        if (output) output.textContent = `${value}/10 · ${rigorLevelLabel(value)}`;
        const help = detail.querySelector('#assignmentAiRigorHelp');
        if (help) help.textContent = assignmentRigorSummary(value);
      });
      const disableAiGradingUntilSave = () => {
        detail.dataset.aiSettingsDirty = 'true';
        const buttons = [detail.querySelector('#gradeAllSubmissionsBtn'), detail.querySelector('#downloadExternalGradingBtn'),
          detail.querySelector('#uploadExternalGradesBtn'), ...detail.querySelectorAll('.ai-grade-submission-btn')].filter(Boolean);
        buttons.forEach(button => {
          button.disabled = true;
          button.title = 'Save the selected grading system and accept its current rubric before grading';
        });
      };
      const syncGradingModePanels = () => {
        const mode = detail.querySelector('#assignmentAiGradingMode')?.value || 'legacy';
        const legacyPanel = detail.querySelector('#assignmentLegacyGraderPanel');
        const rubricPanel = detail.querySelector('#assignmentRubricGraderPanel');
        const externalPanel = detail.querySelector('#assignmentExternalGraderPanel');
        const internalActions = detail.querySelector('#assignmentInternalAiActions');
        const internalNote = detail.querySelector('#assignmentInternalAiNote');
        const acceptButton = detail.querySelector('#acceptAssignmentRubricBtn');
        const externalChanged = mode === 'external' && mode !== gradingMode;
        if (legacyPanel) legacyPanel.hidden = mode !== 'legacy';
        if (rubricPanel) rubricPanel.hidden = !['rubric_beta', 'external'].includes(mode);
        if (externalPanel) externalPanel.hidden = mode !== 'external';
        if (internalActions) internalActions.hidden = mode === 'external';
        if (internalNote) internalNote.hidden = mode === 'external';
        if (acceptButton) acceptButton.textContent = mode === 'external' ? 'Save external grading rubric' : 'Accept rubric & save beta grader';
        const downloadButton = detail.querySelector('#downloadExternalGradingBtn');
        const uploadButton = detail.querySelector('#uploadExternalGradesBtn');
        if (downloadButton) downloadButton.disabled = !betaRubricReady || externalChanged;
        if (uploadButton) uploadButton.disabled = !betaRubricReady || externalChanged;
        if (mode !== gradingMode) disableAiGradingUntilSave();
      };
      detail.querySelector('#assignmentAiGradingMode')?.addEventListener('change', syncGradingModePanels);
      detail.querySelector('#assignmentAiInstructions')?.addEventListener('input', disableAiGradingUntilSave);
      detail.querySelector('#assignmentAiRigor')?.addEventListener('input', disableAiGradingUntilSave);
      detail.querySelector('#assignmentShareAiFeedback')?.addEventListener('change', () => { detail.dataset.aiSettingsDirty = 'true'; });
      detail.querySelectorAll('.assignment-criterion-check').forEach(input => input.addEventListener('change', () => {
        const rubric = detail.querySelector('#assignmentAiRubric');
        const status = detail.querySelector('#assignmentRubricStatus');
        const generate = detail.querySelector('#generateAssignmentRubricBtn');
        if (rubric) rubric.value = '';
        detail.dataset.rubricContext = '';
        if (status) status.textContent = 'Criteria changed. Generate and accept a new rubric.';
        if (generate) generate.textContent = 'Generate rubric';
        disableAiGradingUntilSave();
      }));
      detail.querySelector('#assignmentAiRubric')?.addEventListener('input', () => {
        const status = detail.querySelector('#assignmentRubricStatus');
        if (status) status.textContent = 'Rubric edited. Accept it before grading.';
        disableAiGradingUntilSave();
      });
      detail.querySelector('#saveAssignmentAiSettingsBtn')?.addEventListener('click', () => saveAssignmentAiSettings(assignment.id, 'legacy'));
      detail.querySelector('#generateAssignmentRubricBtn')?.addEventListener('click', () => generateAssignmentRubric(assignment.id));
      detail.querySelector('#acceptAssignmentRubricBtn')?.addEventListener('click', () => saveAssignmentAiSettings(assignment.id, detail.querySelector('#assignmentAiGradingMode')?.value || 'rubric_beta'));
      detail.querySelector('#gradeAllSubmissionsBtn')?.addEventListener('click', () => queueAllAssignmentAiGrades(assignment.id));
      detail.querySelector('#openAssignmentAiQueueBtn')?.addEventListener('click', openAssignmentAiQueue);
      detail.querySelector('#downloadExternalGradingBtn')?.addEventListener('click', () => downloadExternalGradingPackage(assignment.id || assignment.name, assignment.name));
      detail.querySelector('#uploadExternalGradesBtn')?.addEventListener('click', () => detail.querySelector('#externalGradesFile')?.click());
      detail.querySelector('#externalGradesFile')?.addEventListener('change', event => uploadExternalGrades(assignment.id || assignment.name, event.target.files?.[0]));
      if (isCoTeacher()) {
        detail.querySelectorAll('.assignment-manage-actions, .reset-quiz-counter-btn, #saveAssignmentAiSettingsBtn, #generateAssignmentRubricBtn, #acceptAssignmentRubricBtn, #downloadExternalGradingBtn, #uploadExternalGradesBtn').forEach(node=>node.hidden=true);
        detail.querySelectorAll('.assignment-ai-controls input, .assignment-ai-controls select, .assignment-ai-controls textarea').forEach(node=>node.disabled=true);
      }
      detail.querySelector('#downloadScoresBtn')?.addEventListener('click', () => downloadCSV(assignment.id || assignment.name, assignment.name, detail.querySelector('#gradeExportFormat')?.value || 'points'));
      detail.querySelectorAll('.open-submission-btn').forEach(btn => btn.addEventListener('click', () => openAssignmentSubmission(assignment.id || assignment.name, btn.dataset.email)));
      detail.querySelectorAll('.ai-grade-submission-btn').forEach(btn => btn.addEventListener('click', () => queueAssignmentAiGrade(assignment.id || assignment.name, btn.dataset.email)));
      detail.querySelectorAll('.grade-quiz-btn').forEach(btn => btn.addEventListener('click', () => openQuizGradingModal(assignment.id || assignment.name, btn.dataset.email)));
      detail.querySelectorAll('.reset-quiz-counter-btn').forEach(btn => btn.addEventListener('click', () => resetQuizCounter(assignment.id || assignment.name, btn.dataset.email)));
      detail.querySelectorAll('.assignment-grade-input').forEach(input => {
        input.addEventListener('change', async () => {
          if (!input.reportValidity()) return;
          const sub = submissionsByEmail.get(input.dataset.email.toLowerCase());
          const status = input.nextElementSibling;
          input.disabled = true;
          try {
            if (await saveSubmissionScore(assignment, sub, input.value, status)) await loadAssignments([assignment.id]);
          } finally {
            input.disabled = false;
          }
        });
      });
      window.TeacherAssignments?.decorate({ list, detail, assignment, roster, owner: !isCoTeacher(), scoreOf: assignmentScoreValue });
    }

    function renderStudentAssignments() {
      const activeList = document.getElementById('studentAssignmentList');
      const notice = document.getElementById('studentAccountNotice');
      const joinPanel = document.getElementById('joinClassPanel');
      const joinPanelTitle = document.getElementById('joinClassPanelTitle');
      const joinClassBtn = document.getElementById('joinClassBtn');
      const files = flattenFiles(_allFileTree || []);
      const canSubmit = !!USER_TOKEN && !!currentUser;
      const joinedClass = !!studentClassData;
      const selectedClassId = getSelectedStudentClassId();
      notice.textContent = canSubmit
        ? (joinedClass
          ? `Signed in as ${currentUser.name || currentUser.email}. Current class: ${studentClassData.name}. Use the class selector to switch classes or add another one.`
          : `Signed in as ${currentUser.name || currentUser.email}. Join a class with a code to view class assignments.`)
        : 'Sign in with a student account to submit assignment files and view your scores.';
      if (joinPanel) joinPanel.style.display = canSubmit ? '' : 'none';
      if (joinPanelTitle) joinPanelTitle.textContent = joinedClass ? 'Add Class' : 'Join Class';
      if (joinClassBtn) joinClassBtn.textContent = joinedClass ? 'Add Class' : 'Join Class';

      const visibleAssignments = (currentAssignments || [])
        .filter(a => !selectedClassId || a.targetClassId === selectedClassId)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
          || String(b.id || b.name || '').localeCompare(String(a.id || a.name || '')));
      const selectedTab = window.AssignmentWorkflow.studentTab(currentUser?.email || '');
      const activeAssignments = visibleAssignments.filter(a => selectedTab === 'exams' ? a.examMode : !a.examMode && (a.isPast ?? !a.active) === (selectedTab === 'past'));
      activeList.setAttribute('aria-label', selectedTab === 'exams' ? 'Exams' : selectedTab === 'past' ? 'Past assignments' : 'Current assignments');
      activeList.innerHTML = activeAssignments.length
        ? activeAssignments.map(a => a.examMode ? window.ExamUI.card(a) : window.AssignmentWorkflow.card(a, canSubmit && joinedClass)).join('')
        : `<p class="assignment-empty">${joinedClass ? (selectedTab === 'exams' ? 'No exams for this class.' : selectedTab === 'past' ? 'No past assignments for this class.' : 'No current assignments for this class.') : 'Join a class to see assignments.'}</p>`;
      renderAssignmentMarkdown(activeList);
      window.AssignmentWorkflow.bindStudent(activeList);
    }

    let agendaAssignmentRequest = 0;
    async function selectAgendaClass(classId) {
      if (!USER_TOKEN || TEACHER_TOKEN || !studentClasses.some(cls => cls.id === classId)) throw new Error('Sign in as a student in this class to open the assignment.');
      if(!await selectActiveClass(classId))throw new Error('The active class could not be changed.');
    }
    async function openAgendaAssignment(assignmentId, classId) {
      await selectAgendaClass(classId);
      const token=USER_TOKEN, requestId=++agendaAssignmentRequest;
      await loadAssignments();
      if(token!==USER_TOKEN || classId!==currentStudentClassId || requestId!==agendaAssignmentRequest) return;
      const assignment=(currentAssignments || []).find(item=>item.id===assignmentId && item.targetClassId===classId);
      if(!assignment) throw new Error('This assignment is unavailable. Your teacher may not have released it yet.');
      window.AssignmentWorkflow.focusStudentAssignment(assignment, currentUser?.email || '');
      renderStudentAssignments();
      if(window.WikiReader?.showIDE(true)===false) return;
      if(document.body.classList.contains('right-collapsed')) document.getElementById('rightEdgeToggleBtn')?.click();
      setRightPaneView('both');
      document.getElementById('assignmentTabBtn')?.click();
      const card=[...document.querySelectorAll('#studentAssignmentList [data-assignment-id]')].find(el=>el.dataset.assignmentId===assignmentId);
      if(card) {card.open=true;card.setAttribute('tabindex','-1');card.focus({preventScroll:true});card.scrollIntoView({block:'nearest'});}
      if(assignment.fileControl && assignment.controlledFilePath) await openFile({path:assignment.controlledFilePath,name:assignment.controlledFilePath.split('/').pop(),type:'file'});
    }

    async function loadStudentScores() {
      const resultsDiv = document.getElementById('studentScoreResults');
      if (!resultsDiv) return;
      if (!USER_TOKEN || !currentUser) {
        resultsDiv.innerHTML = '<p style="color:#888; font-size:12px;">Sign in to see your scores.</p>';
        return;
      }
      try {
        const response = await fetch('/api/assignments/student-scores', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Token': USER_TOKEN },
          body: JSON.stringify({})
        });
        const result = await response.json().catch(() => ({}));
        if (!result.ok || !result.scores?.length) {
          resultsDiv.innerHTML = '<p style="color:#888; font-size:12px;">No submissions yet.</p>';
          return;
        }
        const renderCard = (score, closed) => `
          <div class="score-result-item" ${closed ? 'style="opacity:0.85;"' : ''}>
            <div class="assignment-name">${escapeHtml(score.assignmentName)}${closed ? ' <span style="color:#888; font-size:11px;">(Locked)</span>' : ''}</div>
            <div class="assignment-score">
              Score: ${score.totalScore ?? score.codeScore ?? score.score ?? '—'} / ${score.maxTotal ?? score.maxScore}
              ${score.quizScore !== null && score.quizScore !== undefined ? ` · Quiz ${score.quizScore}` : ''}
            </div>
            <div style="color:#666; font-size:11px; margin-top:4px;">${escapeHtml(score.submittedFileName || 'No code file yet')} · ${escapeHtml(score.submittedAt || 'Not submitted')}</div>
            <div style="margin-top:8px;">
              <button class="btn secondary view-score-report-btn" data-id="${escapeHtml(score.assignmentId || score.assignmentName)}" ${score.submittedAt ? '' : 'disabled'}>View Score Report</button>
            </div>
          </div>
        `;
        const activeScores = result.scores.filter(s => s.active);
        const pastScores = result.scores.filter(s => !s.active);
        let html = '';
        if (activeScores.length) html += '<div style="margin-bottom:16px;"><h5 style="color:var(--columbia-blue); margin:8px 0;">Active Assignments</h5>' + activeScores.map(score => renderCard(score, false)).join('') + '</div>';
        if (pastScores.length) html += '<div><h5 style="color:var(--columbia-blue); margin:8px 0;">Past Assignments</h5>' + pastScores.map(score => renderCard(score, true)).join('') + '</div>';
        resultsDiv.innerHTML = html || '<p style="color:#888; font-size:12px;">No submissions yet.</p>';
        resultsDiv.querySelectorAll('.view-score-report-btn').forEach(btn => btn.addEventListener('click', () => openStudentScoreReport(btn.dataset.id)));
      } catch (error) {
        console.error('Error loading scores:', error);
        resultsDiv.innerHTML = '<p style="color:#ff5555; font-size:12px;">Error loading scores. Please try again.</p>';
      }
    }

    function buildQuizPayload(quizQuestions) {
      if (!quizQuestions?.length) return null;
      return {
        questions: quizQuestions,
        totalPoints: quizQuestions.reduce((sum, q) => sum + (q.points || 0), 0)
      };
    }

    document.getElementById('joinClassBtn').addEventListener('click', async () => {
      if (!USER_TOKEN || !currentUser) return;
      const status = document.getElementById('joinClassStatus');
      const code = (document.getElementById('joinClassCodeInput').value || '').trim().toUpperCase();
      if (!/^(?:[A-Z0-9]{6}|[A-Z0-9]{8})$/.test(code)) {
        status.textContent = 'Enter the 6- or 8-character code from your teacher.';
        status.style.color = '#ef5350';
        return;
      }
      status.textContent = 'Joining class…';
      status.style.color = '';
      try {
        const res = await fetch('/api/classes/join', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Token': USER_TOKEN },
          body: JSON.stringify({ joinCode: code })
        });
        const j = await res.json().catch(() => ({}));
        if (!j?.ok) {
          status.textContent = j?.error || 'Failed to join class.';
          status.style.color = '#ef5350';
          return;
        }
        studentClasses = Array.isArray(j?.classList) ? j.classList : [];
        currentStudentClassId = j?.classData?.id || currentStudentClassId;
        syncStudentClassSelection();
        studentClasses.forEach(cls => {
          if (cls?.id) emitJoinClassRoom('student', USER_TOKEN, cls.id);
        });
        status.textContent = `Added ${studentClassData?.name || 'class'} successfully.`;
        status.style.color = '#4caf50';
        renderClassSelector();
        updateTeacherStreamPaneVisibility();
        updateAuthUI();
        await loadAssignments();
      } catch {
        status.textContent = 'Network error.';
        status.style.color = '#ef5350';
      }
    });

    document.getElementById('newAssignmentBtn').addEventListener('click', () => showAssignmentModal());
    document.getElementById('newExamBtn').addEventListener('click', () => window.ExamBuilder.open(null, {classId:activeAssignmentsClassId || currentTeacherClassId, onSaved:loadAssignments}));
    document.getElementById('openDashAssignmentsBtn')?.addEventListener('click', () => openTeacherDashboard('dash-assignments'));

    function showAssignmentModal(existingAssignment = null) {
      if(existingAssignment?.examMode||existingAssignment?.assignmentType==='exam')return window.ExamBuilder.open(existingAssignment,{onSaved:loadAssignments});
      const effectiveClassId = existingAssignment?.targetClassId || activeAssignmentsClassId || currentTeacherClassId;
      const availableSkills = teacherSkills || [];
      const selectedTags = existingAssignment?.skillTags || [];
      const maxQuizSubmissions = existingAssignment?.quizSettings?.maxSubmissions ?? 0;
      const modal = document.createElement('div');
      modal.className = 'modal workspace-modal glass-modal assignment-composer';
      modal.innerHTML = `
        <div class="modal-content glass-surface">
          <div class="workspace-modal-header">
            <h3 style="margin:0;">${existingAssignment ? 'Edit Assignment' : 'New Assignment'}</h3>
            <button class="btn secondary modal-exit-btn">Exit</button>
          </div>
          <div class="workspace-modal-body">
          <label>Assignment Name</label>
          <input type="text" id="modalAssignmentName" value="${escapeHtml(existingAssignment?.name || '')}" ${existingAssignment ? 'disabled' : ''} placeholder="e.g., Loops Practice 1" />
          <label>Assignment Type</label>
          <label class="lab-exam-composer" hidden><input type="checkbox" id="modalLabExamMode" ${existingAssignment?.examMode ? 'checked' : ''} ${existingAssignment?.releasedAt ? 'disabled' : ''}> Exam mode · manually opened, focus monitored</label><select id="modalAssignmentType"><option value="standard" ${existingAssignment?.assignmentType !== 'lab_report' ? 'selected' : ''}>Standard assignment</option><option value="lab_report" ${existingAssignment?.assignmentType === 'lab_report' ? 'selected' : ''}>Lab report</option></select>
          <div class="option-help" data-assignment-kind-help></div>
          <label>Task Description</label>
          <textarea id="modalAssignmentTask" placeholder="Describe what students need to do...">${escapeHtml(existingAssignment?.task || '')}</textarea>
          <div class="option-help">Markdown is supported, including headings, bold text, lists, quotes, links, and fenced code blocks.</div>
          <label for="modalAssignmentDueAt">Due Date and Time (optional)</label>
          <input type="datetime-local" id="modalAssignmentDueAt" value="${escapeHtml(assignmentDueInputValue(existingAssignment?.dueAt))}" />
          <div class="option-help">The assignment locks automatically at this time. You can unlock it again after the deadline if needed.</div>
          <label id="modalAssignmentMaxScoreLabel">Max Score (Code)</label>
          <input type="number" id="modalAssignmentMaxScore" value="${existingAssignment?.maxScore || 100}" min="1" />
          <label id="modalAssignmentOptionsLabel" style="margin-bottom:2px;">Assignment Options</label>
          <label class="choice-item"><input type="checkbox" id="modalAssignmentMultiFile" ${existingAssignment?.allowMultiFileSubmission ? 'checked' : ''}> Allow multiple files</label>
          ${existingAssignment?.fileControl ? '' : `<label class="choice-item"><input type="checkbox" id="modalAssignmentGroupSubmission" ${existingAssignment?.allowGroupSubmission ? 'checked' : ''}> Allow group submissions</label>`}
          <label for="modalAssignmentSubmissionAccess">When students can turn in work</label>
          <select id="modalAssignmentSubmissionAccess">
            ${existingAssignment && !existingAssignment.submissionAccess ? '<option value="" selected>Keep current rules</option>' : ''}
            <option value="any" ${existingAssignment?.submissionAccess === 'any' ? 'selected' : ''}>Any time</option>
            <option value="class" ${existingAssignment?.submissionAccess === 'class' ? 'selected' : ''}>In class only</option>
          </select>
          <div class="option-help">In-class submissions use the selected class’s meeting schedule. The due date applies in either mode.</div>
          <label>Maximum file submission attempts (0 = unlimited)<input type="number" id="modalAssignmentFileAttempts" min="0" max="100" step="1" value="${existingAssignment?.maxFileSubmissions || 0}"></label>
          <input type="checkbox" id="modalAssignmentAllowFileSubmission" hidden ${existingAssignment?.allowFileSubmission === false ? '' : 'checked'}>
          ${TEACHER_TOKEN ? `
          <label>Class</label>
          <select id="modalAssignmentClassId" ${existingAssignment?.fileControl ? 'disabled' : ''} style="width:100%; padding:8px; background:var(--theme-input-bg); color:var(--theme-text); border:1px solid var(--theme-border-mid); border-radius:8px;">
            ${teacherClasses.map(c => `<option value="${escapeHtml(c.id)}" ${effectiveClassId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.join_code)})</option>`).join('')}
          </select>` : ''}
          <label>Skill Tags (covered by this assignment)</label>
          <div id="modalAssignmentSkillTags" style="border:1px solid var(--theme-border-mid); border-radius:8px; padding:8px; max-height:180px; overflow:auto;">
            ${availableSkills.length ? availableSkills.map(skill => `
              <div class="assignment-option-card" style="margin-bottom:8px;">
                <label class="option-title">
                  <input type="checkbox" class="modal-skill-check" value="${escapeHtml(skill.name)}" ${selectedTags.includes(skill.name) ? 'checked' : ''}>
                  <strong>${escapeHtml(skill.name)}</strong>
                </label>
                <div class="option-help">${escapeHtml(skill.description || 'Track this skill with the assignment score.')}</div>
              </div>
            `).join('') : '<div style="color:#888; font-size:12px;">No skills created yet. Add skills in the Skills dashboard page.</div>'}
          </div>
          <label>Quiz Max Submissions (0 = unlimited)</label>
          <input type="number" id="modalAssignmentMaxQuizSubmissions" value="${maxQuizSubmissions}" min="0" max="100" />
          <div style="margin-top:20px; padding-top:20px; border-top:1px solid #333;">
            <h4 id="assignmentQuestionSectionTitle" style="color:var(--columbia-blue); margin:0 0 12px;">Quiz (Optional)</h4>
            <div id="quizBuilder">
              <div id="quizQuestionsList"></div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:10px;">
                <button type="button" class="btn secondary" id="addQuestionBtn">+ Add Question</button>
                <button type="button" class="btn secondary" id="viewQuizAsStudentBtn">View as Student</button>
              </div>
            </div>
          </div>
          <div class="modal-actions" style="margin-top:20px;">
            <button class="btn run modal-save-btn">${existingAssignment ? 'Save Changes' : 'Create Assignment'}</button>
          </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const setOptionVisible=(id,visible)=>{const field=modal.querySelector('#'+id);if(!field)return;field.hidden=!visible;field.disabled=!visible;const wrapper=field.closest('label');const label=wrapper||modal.querySelector('label[for="'+id+'"]')||(field.previousElementSibling?.tagName==='LABEL'?field.previousElementSibling:null);if(label)label.hidden=!visible;if(field.nextElementSibling?.classList.contains('option-help'))field.nextElementSibling.hidden=!visible;};
      const syncSubmissionOptions = () => {
        const labReport = modal.querySelector('#modalAssignmentType')?.value === 'lab_report';
        const examToggle=modal.querySelector('#modalLabExamMode');
        if(!labReport)examToggle.checked=false;
        examToggle.closest('label').hidden=!labReport;examToggle.disabled=!labReport||!!existingAssignment?.releasedAt;
        const exam=labReport&&examToggle.checked;
        for(const id of ['modalAssignmentMultiFile','modalAssignmentGroupSubmission','modalAssignmentFileAttempts'])setOptionVisible(id,!labReport);
        for(const id of ['modalAssignmentDueAt','modalAssignmentSubmissionAccess','modalAssignmentMaxQuizSubmissions'])setOptionVisible(id,!exam);
        modal.querySelector('#modalAssignmentOptionsLabel').hidden=labReport;
        modal.querySelector('[data-assignment-kind-help]').textContent=exam?'Exams open and close in the Exam dashboard. Students get one attempt unless you grant a retest.':labReport?'A continuous, autosaving report with written, coding, choice, checklist, and diagram questions.':'Coding assignments use files and optional quiz questions. Exam mode is available for lab reports.';
        const notice=modal.querySelector('[data-exam-rules]');if(notice)notice.hidden=!exam;
        modal.querySelector('.workspace-modal-header h3').textContent=exam?(existingAssignment?'Edit Exam':'New Exam'):labReport?(existingAssignment?'Edit Lab Report':'New Lab Report'):(existingAssignment?'Edit Assignment':'New Assignment');
        const multiple = modal.querySelector('#modalAssignmentMultiFile'), allow = modal.querySelector('#modalAssignmentAllowFileSubmission');
        multiple.disabled = labReport || existingAssignment?.allowFileSubmission === false;
        allow.checked = !labReport && (existingAssignment?.allowFileSubmission !== false || existingAssignment?.assignmentType === 'lab_report');
        modal.querySelector('#modalAssignmentMaxScoreLabel').textContent='Max Score (Code)';
        modal.querySelector('#modalAssignmentMaxScoreLabel').hidden=labReport;
        modal.querySelector('#modalAssignmentMaxScore').hidden=labReport;
        modal.querySelector('#assignmentQuestionSectionTitle').textContent=labReport?'Lab Report Sections':'Quiz (Optional)';
        modal.querySelector('#viewQuizAsStudentBtn').textContent=labReport?'Preview lab report':'View as Student';
        modal.querySelector('#addQuestionBtn').textContent=labReport?'+ Add section':'+ Add Question';

        const skillBox=modal.querySelector('#modalAssignmentSkillTags');if(skillBox){skillBox.hidden=labReport;if(skillBox.previousElementSibling)skillBox.previousElementSibling.hidden=labReport;}
      };
      modal.querySelector('#modalAssignmentType').onchange=syncSubmissionOptions;
      modal.querySelector('#modalLabExamMode').onchange=syncSubmissionOptions;
      modal.querySelector('#modalAssignmentType').disabled=!!(existingAssignment?.releasedAt||existingAssignment?.fileControl);
      syncSubmissionOptions();

      let quizQuestions = JSON.parse(JSON.stringify(existingAssignment?.quiz?.questions || []));
      let questionIdCounter = { value: quizQuestions.length };

      function renderQuizQuestions() {
        modal.labPreviewRefresh?.();
        const list = document.getElementById('quizQuestionsList');
        if (!quizQuestions.length) {
          list.innerHTML = '<p style="color:#888; font-size:12px;">No questions added yet.</p>';
          return;
        }
        list.innerHTML = quizQuestions.map((q, idx) => `
          <div class="quiz-question-item" style="background:#0c0c0c; border:1px solid #333; border-radius:6px; padding:12px; margin-bottom:10px;">
            <div style="display:flex; justify-content:space-between; align-items:start; gap:12px;">
              <div style="flex:1;">
                <strong style="color:var(--columbia-blue);">${modal.querySelector('#modalAssignmentType')?.value==='lab_report'?'Section':'Question'} ${idx + 1}</strong>
                <span style="color:#888; margin-left:10px;">(${
                  q.type === 'multiple_choice' ? 'Multiple Choice' :
                  q.type === 'multiple_choice_code' ? 'Multiple Choice (Code Reading)' :
                  q.type === 'written_code' ? 'Written Response (Code Reading)' :
                  q.type === 'fill_blank' ? 'Fill in the Blank' :
                  q.type === 'procedure' ? 'Procedure Checklist' :
                  q.type === 'diagram' ? 'Diagram instruction' : q.type === 'diagram_response' ? 'Diagram response' : q.type === 'text_box' ? 'Text box' :
                  q.type === 'image' ? 'Image' : q.type === 'video' ? 'Video' : q.type === 'image_upload' ? 'Student image upload' :
                  'Written Response'
                }${['text_box','image','video','diagram'].includes(q.type) ? '' : `, ${q.points} pts`})</span>
                <div style="color:#ddd; margin-top:8px;">${escapeHtml(modal.querySelector('#modalAssignmentType')?.value==='lab_report'&&window.LabReportEditor?window.LabReportEditor.summary(q.question):q.question)}</div>
                ${(q.type === 'multiple_choice_code' || q.type === 'written_code') ? `
                  <div class="question-code-panel" style="margin-top:10px; max-height:180px;">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div>
                ` : ''}
              </div>
              ${modal.querySelector('#modalAssignmentType')?.value==='lab_report'?`<button class="btn secondary" data-edit-report="${idx}" type="button">Edit</button><button class="btn secondary" data-move-report="${idx}" type="button" ${idx===0?'disabled':''} aria-label="Move section ${idx+1} up">↑</button>`:''}<button class="btn-delete-question" data-idx="${idx}" style="background:#d32f2f; color:#fff; border:none; padding:4px 8px; border-radius:4px; cursor:pointer; font-size:11px;">Delete</button>
            </div>
          </div>
        `).join('');
        list.querySelectorAll('[data-edit-report]').forEach(button=>button.onclick=()=>window.LabReportEditor?.open({questions:quizQuestions,onChange:renderQuizQuestions,counter:questionIdCounter,index:Number(button.dataset.editReport),assignmentId:existingAssignment?.id,classId:modal.querySelector('#modalAssignmentClassId')?.value||''}));
        list.querySelectorAll('[data-move-report]').forEach(button=>button.onclick=()=>{const i=Number(button.dataset.moveReport);if(i>0){[quizQuestions[i-1],quizQuestions[i]]=[quizQuestions[i],quizQuestions[i-1]];renderQuizQuestions();}});
        list.querySelectorAll('.btn-delete-question').forEach(btn => btn.addEventListener('click', () => {
          quizQuestions.splice(parseInt(btn.dataset.idx, 10), 1);
          renderQuizQuestions();
        }));
      }

      document.getElementById('addQuestionBtn').addEventListener('click', () => showAddQuestionModal(quizQuestions, renderQuizQuestions, questionIdCounter, modal.querySelector('#modalAssignmentType')?.value === 'lab_report'));
      document.getElementById('viewQuizAsStudentBtn')?.addEventListener('click', () => {
        const assignmentName = existingAssignment?.name || (document.getElementById('modalAssignmentName')?.value || 'Untitled Assignment');
        if(modal.querySelector('#modalAssignmentType').value==='lab_report'){modal.labPreviewRefresh?.();modal.querySelector('.lab-composer-preview')?.scrollIntoView({block:'nearest'});}else showTeacherQuizPreviewModal(assignmentName, quizQuestions);
      });
      renderQuizQuestions();
      window.TeacherAssignments?.enhanceComposer(modal);
      const examRules=document.createElement('div');examRules.dataset.examRules='';examRules.className='assignment-exam-rules';examRules.innerHTML=`<p>Manage exam access, pauses and retests in the Exam dashboard.</p><label><input type="checkbox" data-randomize-questions ${existingAssignment?.examRandomizeQuestions!==false?'checked':''}> Randomize question order within sections</label><label><input type="checkbox" data-randomize-choices ${existingAssignment?.examRandomizeChoices!==false?'checked':''}> Randomize multiple-choice response order</label><small>Orders are saved per attempt; instructions stay in place. Disable response shuffling for ordered choices such as “all of the above.”</small>`;modal.querySelector('#composer-pane-rules')?.append(examRules);syncSubmissionOptions();
      const enhanceLabComposer=async()=>{if(modal.querySelector('#modalAssignmentType').value!=='lab_report')return;await window.EagleFeatures?.load?.('eagleLab');if(modal.isConnected){window.LabReportEditor?.attachComposer(modal,()=>quizQuestions,existingAssignment?.id);renderQuizQuestions();}};
      modal.querySelector('#modalAssignmentType').addEventListener('change',enhanceLabComposer);
      enhanceLabComposer();
      modal.querySelector('.modal-exit-btn')?.addEventListener('click', () => modal.remove());
      modal.querySelector('.modal-save-btn').addEventListener('click', async () => {
        const name = existingAssignment
          ? existingAssignment.name
          : document.getElementById('modalAssignmentName').value.trim();
        const task = document.getElementById('modalAssignmentTask').value.trim();
        const dueLocal = document.getElementById('modalAssignmentDueAt')?.value || '';
        const dueAt = dueLocal ? new Date(dueLocal).toISOString() : '';
        const maxScore = parseInt(document.getElementById('modalAssignmentMaxScore').value, 10) || 100;
        const allowFileSubmission = !!document.getElementById('modalAssignmentAllowFileSubmission')?.checked;
        const classId = document.getElementById('modalAssignmentClassId')?.value || (TEACHER_TOKEN ? currentTeacherClassId : null);
        const selectedSkillTags = [...modal.querySelectorAll('.modal-skill-check:checked')].map(cb => cb.value).filter(Boolean);
        const mergedSkillTags = [...new Set(selectedSkillTags)];
        const maxQuizSubmissions = Math.max(0, Math.min(100, parseInt(document.getElementById('modalAssignmentMaxQuizSubmissions')?.value, 10) || 0));
        const assignmentType = modal.querySelector('#modalAssignmentType')?.value || 'standard';
        const exam=assignmentType==='lab_report'&&!!modal.querySelector('#modalLabExamMode')?.checked;
        if (!name) {
          modal.querySelector('#composer-tab-details')?.click();
          modal.querySelector('#modalAssignmentName')?.focus();
          alert('Please enter an assignment name.');
          return;
        }
        if(exam&&!quizQuestions.some(q=>!['text_box','image','video','diagram'].includes(q.type))){alert('Add at least one response question before making an exam.');modal.querySelector('#composer-tab-questions')?.click();return;}
        if (assignmentType === 'lab_report' && quizQuestions.some(question => !['written', 'fill_blank', 'procedure', 'text_box', 'image', 'video', 'image_upload', 'diagram', 'diagram_response', 'coding_response', 'multiple_choice'].includes(question.type))) {
          alert('Remove incompatible question types before saving this lab report.');
          return;
        }
        if (assignmentType === 'standard' && quizQuestions.some(question => ['text_box','image','video','image_upload','diagram','diagram_response','coding_response'].includes(question.type))) {
          alert('Remove report-only items before saving this as a standard assignment.');
          return;
        }
        const payload = {
          assignmentId: existingAssignment?.id || undefined,
          name,
          task,
          assignmentType,
          examMode: exam,
          examRandomizeQuestions: !!modal.querySelector('[data-randomize-questions]')?.checked,
          examRandomizeChoices: !!modal.querySelector('[data-randomize-choices]')?.checked,
          dueAt:exam?'':dueAt,
          maxScore:assignmentType==='lab_report'?0:maxScore,
          allowFileSubmission:assignmentType==='lab_report'?false:allowFileSubmission,
          allowMultiFileSubmission: assignmentType==='standard'&&!!document.getElementById('modalAssignmentMultiFile')?.checked,
          allowGroupSubmission: assignmentType==='standard'&&!!document.getElementById('modalAssignmentGroupSubmission')?.checked,
          submissionAccess: exam?'any':document.getElementById('modalAssignmentSubmissionAccess').value || undefined,
          maxFileSubmissions: assignmentType==='lab_report'?0:Number(document.getElementById('modalAssignmentFileAttempts')?.value || 0),
          classId,
          skillTags: assignmentType==='lab_report'?[]:mergedSkillTags,
          quizSettings: { maxSubmissions: exam?0:maxQuizSubmissions },
          quiz: buildQuizPayload(quizQuestions)
        };
        const url = existingAssignment ? '/api/assignments/update' : '/api/assignments/create';
        try {
          const resp = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
            body: JSON.stringify(payload)
          });
          const data = await resp.json().catch(() => ({}));
          if (!data.ok) { alert(data.error || 'Failed to save assignment'); return; }
          modal.remove();
          currentAdminAssignmentName = data.assignment?.id || existingAssignment?.id || name;
          await loadAssignments();
          setAssignmentStatus(existingAssignment ? 'Assignment updated' : 'Assignment created');
        } catch (error) {
          alert('Network error');
        }
      });
    }

    function showAddQuestionModal(quizQuestions, renderCallback, questionIdCounter, labReport = false) {
      if(labReport){window.EagleFeatures.load('eagleLab').then(()=>window.LabReportEditor.open({questions:quizQuestions,onChange:renderCallback,counter:questionIdCounter,classId:document.getElementById('modalAssignmentClassId')?.value||''}));return;}
      const questionModal = document.createElement('div');
      questionModal.className = 'modal workspace-modal glass-modal';
      questionModal.innerHTML = `
        <div class="modal-content">
          <div class="workspace-modal-header">
            <h3 style="margin:0;">Add Question</h3>
            <button class="btn secondary modal-exit-btn-q">Exit</button>
          </div>
          <div class="workspace-modal-body">
          <label>Question Type</label>
          <select id="questionType" style="width:100%; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px;">
            ${labReport ? `
              <option value="written">Written Response</option>
              <option value="fill_blank">Fill in the Blank</option>
              <option value="procedure">Procedure Checklist</option>
            ` : `
              <option value="multiple_choice">Multiple Choice</option>
              <option value="written">Written Response</option>
              <option value="multiple_choice_code">Multiple Choice (Code Reading)</option>
              <option value="written_code">Written Response (Code Reading)</option>
            `}
          </select>
          <label>Question Text</label>
          <textarea id="questionText" placeholder="Enter your question..." style="width:100%; min-height:80px; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px; font-family:inherit;"></textarea>
          <label>Points</label>
          <input type="number" id="questionPoints" value="10" min="1" style="width:100%; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px;" />
          <div id="mcOptionsSection" style="display:${labReport ? 'none' : 'block'}; margin-top:12px;">
            <label style="display:block; margin-bottom:8px; color:#aaa; font-weight:600;">Answer Options (select the correct answer)</label>
            <div id="optionsList" style="margin-bottom:12px;"></div>
            <button type="button" class="btn secondary" id="addOptionBtn" style="font-size:13px; padding:8px 16px;">+ Add Option</button>
          </div>
          <div id="codeReadingSection" style="display:none; margin-top:12px;">
            <label>Code Language</label>
            <select id="questionCodeLanguage" style="width:100%; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:8px;">
              <option value="python">Python</option>
              <option value="javascript">JavaScript</option>
              <option value="html">HTML</option>
            </select>
            <label>Code Snippet</label>
            <textarea id="questionCodeSnippet" placeholder="Paste or type code students must read..." style="width:100%; min-height:140px; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px; font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;"></textarea>
          </div>
          <div id="fillBlankSection" style="display:none; margin-top:12px;">
            <label>Accepted Answers</label>
            <textarea id="questionAcceptedAnswers" placeholder="Enter one accepted answer per line" style="width:100%; min-height:100px; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px; font-family:inherit;"></textarea>
            <div style="color:#aaa; font-size:12px;">Answers are matched case-insensitively after surrounding whitespace is removed.</div>
          </div>
          <div id="procedureSection" style="display:none; margin-top:12px;">
            <label>Procedure Steps</label>
            <textarea id="questionProcedureSteps" placeholder="Enter one checklist step per line" style="width:100%; min-height:140px; padding:8px; background:#0c0c0c; border:1px solid #333; color:#ddd; border-radius:4px; margin-bottom:12px; font-family:inherit;"></textarea>
          </div>
          <div class="modal-actions">
            <button class="btn run modal-add-btn-q">Add Question</button>
          </div>
          </div>
        </div>
      `;
      document.body.appendChild(questionModal);
      let options = ['Option 1', 'Option 2', 'Option 3', 'Option 4'];
      let correctAnswer = 0;

      function renderOptions() {
        const list = document.getElementById('optionsList');
        list.innerHTML = options.map((opt, idx) => `
          <div style="display:flex; gap:10px; margin-bottom:12px; align-items:center;">
            <input type="radio" name="correctAnswer" value="${idx}" ${idx === correctAnswer ? 'checked' : ''} style="margin:0; width:20px; height:20px; cursor:pointer; flex-shrink:0;">
            <input type="text" class="option-text-input" data-idx="${idx}" value="${escapeHtml(opt)}" placeholder="Enter option ${idx + 1} text..." style="flex:1; padding:10px 12px; background:#0c0c0c; border:1px solid #555; border-radius:6px; color:#eee; font-size:14px; min-width:0;" />
            ${options.length > 2 ? `<button class="btn-remove-option" data-idx="${idx}" style="background:#d32f2f; color:#fff; border:none; padding:8px 12px; border-radius:6px; cursor:pointer; font-size:12px; white-space:nowrap; flex-shrink:0;">Remove</button>` : ''}
          </div>
        `).join('');
        list.querySelectorAll('input[name="correctAnswer"]').forEach(radio => radio.addEventListener('change', (e) => { correctAnswer = parseInt(e.target.value, 10); }));
        list.querySelectorAll('.option-text-input').forEach(input => input.addEventListener('input', (e) => { options[parseInt(input.dataset.idx, 10)] = e.target.value; }));
        list.querySelectorAll('.btn-remove-option').forEach(btn => btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.idx, 10);
          options.splice(idx, 1);
          if (correctAnswer >= options.length) correctAnswer = options.length - 1;
          renderOptions();
        }));
      }

      document.getElementById('addOptionBtn').addEventListener('click', () => { if (options.length < 6) { options.push(`Option ${options.length + 1}`); renderOptions(); } });
      document.getElementById('questionType').addEventListener('change', (e) => {
        const type = e.target.value;
        document.getElementById('mcOptionsSection').style.display = (type === 'multiple_choice' || type === 'multiple_choice_code') ? 'block' : 'none';
        document.getElementById('codeReadingSection').style.display = (type === 'multiple_choice_code' || type === 'written_code') ? 'block' : 'none';
        document.getElementById('fillBlankSection').style.display = type === 'fill_blank' ? 'block' : 'none';
        document.getElementById('procedureSection').style.display = type === 'procedure' ? 'block' : 'none';
      });
      renderOptions();
      questionModal.querySelector('.modal-exit-btn-q')?.addEventListener('click', () => questionModal.remove());
      questionModal.querySelector('.modal-add-btn-q').addEventListener('click', () => {
        const type = document.getElementById('questionType').value;
        const textValue = document.getElementById('questionText').value.trim();
        const points = parseInt(document.getElementById('questionPoints').value, 10) || 10;
        if (!textValue) { alert('Please enter a question.'); return; }
        const question = { id: 'q' + Date.now() + '_' + (questionIdCounter.value++), type, question: textValue, points };
        if (type === 'multiple_choice' || type === 'multiple_choice_code') {
          const validOptions = options.filter(opt => opt.trim() !== '');
          if (validOptions.length < 2) { alert('Please add at least 2 non-empty options.'); return; }
          let validCorrectAnswer = 0;
          let validIdx = 0;
          for (let i = 0; i < options.length; i++) {
            if (options[i].trim() !== '') {
              if (i === correctAnswer) { validCorrectAnswer = validIdx; break; }
              validIdx++;
            }
          }
          question.options = validOptions;
          question.correctAnswer = validCorrectAnswer;
        }
        if (type === 'multiple_choice_code' || type === 'written_code') {
          const snippet = (document.getElementById('questionCodeSnippet').value || '').trim();
          if (!snippet) { alert('Code-reading questions require a code snippet.'); return; }
          question.codeLanguage = document.getElementById('questionCodeLanguage').value || 'python';
          question.codeSnippet = snippet;
        }
        if (type === 'fill_blank') {
          const acceptedAnswers = (document.getElementById('questionAcceptedAnswers').value || '')
            .split(/\r?\n/).map(answer => answer.trim()).filter(Boolean);
          if (!acceptedAnswers.length) { alert('Add at least one accepted answer.'); return; }
          question.acceptedAnswers = acceptedAnswers;
        }
        if (type === 'procedure') {
          const steps = (document.getElementById('questionProcedureSteps').value || '')
            .split(/\r?\n/).map(step => step.trim()).filter(Boolean);
          if (!steps.length) { alert('Add at least one procedure step.'); return; }
          question.steps = steps;
        }
        quizQuestions.push(question);
        questionModal.remove();
        renderCallback();
      });
    }

    function showTeacherQuizPreviewModal(assignmentName, quizQuestions) {
      if (!Array.isArray(quizQuestions) || !quizQuestions.length) {
        alert('Add at least one quiz question first.');
        return;
      }
      const previewModal = document.createElement('div');
      previewModal.className = 'modal workspace-modal glass-modal';
      const totalPoints = quizQuestions.reduce((sum, q) => sum + (parseInt(q.points, 10) || 0), 0);
      previewModal.innerHTML = `
        <div class="modal-content">
          <div class="workspace-modal-header">
            <h3 style="margin:0;">View as Student: ${escapeHtml(assignmentName || 'Assignment')}</h3>
            <button class="btn secondary preview-exit-btn">Exit</button>
          </div>
          <div class="workspace-modal-body">
            <div style="font-size:12px; color:#aaa;">Preview mode only. Responses and scores are not saved.</div>
            <div id="previewQuestionsContainer" style="margin:12px 0;">
              ${quizQuestions.map((q, idx) => (q.type === 'multiple_choice' || q.type === 'multiple_choice_code') ? `
                <div class="question-block" style="margin-bottom:24px; padding:20px; background:#0d0d0d; border:1px solid #444; border-radius:10px;">
                  <div style="color:var(--columbia-blue); font-weight:700; margin-bottom:12px;">Question ${idx + 1} (${q.points || 0} pts)</div>
                  ${q.type === 'multiple_choice_code' ? `<div class="question-split"><div class="question-code-panel">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div><div>` : ''}
                  <div style="color:#eee; margin-bottom:14px; font-size:15px; line-height:1.6;">${escapeHtml(q.question || '')}</div>
                  ${(q.options || []).map((opt, optIdx) => `
                    <label style="display:flex; align-items:center; gap:12px; margin:8px 0; padding:10px; background:#1a1a1a; border:1px solid #333; border-radius:8px; cursor:pointer;">
                      <input type="radio" name="preview_question_${q.id}" value="${optIdx}">
                      <span>${escapeHtml(opt)}</span>
                    </label>
                  `).join('')}
                  ${q.type === 'multiple_choice_code' ? '</div></div>' : ''}
                </div>
              ` : `
                <div class="question-block" style="margin-bottom:24px; padding:20px; background:#0d0d0d; border:1px solid #444; border-radius:10px;">
                  <div style="color:var(--columbia-blue); font-weight:700; margin-bottom:12px;">Question ${idx + 1} (${q.points || 0} pts)</div>
                  ${q.type === 'written_code' ? `<div class="question-split"><div class="question-code-panel">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div><div>` : ''}
                  <div style="color:#eee; margin-bottom:12px; font-size:15px; line-height:1.6;">${escapeHtml(q.question || '')}</div>
                  ${q.type === 'procedure' ? `
                    <div class="preview-procedure-steps">
                      ${(q.steps || []).map((step, stepIndex) => `
                        <label style="display:flex; align-items:flex-start; gap:10px; margin:8px 0; padding:10px; background:#1a1a1a; border:1px solid #333; border-radius:8px;">
                          <input type="checkbox" name="preview_procedure_${q.id}" value="${stepIndex}">
                          <span>${escapeHtml(step)}</span>
                        </label>
                      `).join('')}
                    </div>
                  ` : q.type === 'fill_blank' ? `
                    <input id="preview_written_answer_${q.id}" type="text" placeholder="Type your answer here..." style="width:100%; padding:14px; background:#1a1a1a; border:2px solid #444; border-radius:8px; color:#eee; font-family:inherit; font-size:15px;">
                  ` : `
                    <textarea id="preview_written_answer_${q.id}" placeholder="Type your answer here..." style="width:100%; min-height:140px; padding:14px; background:#1a1a1a; border:2px solid #444; border-radius:8px; color:#eee; font-family:inherit; resize:vertical; font-size:15px; line-height:1.5;"></textarea>
                  `}
                  ${q.type === 'written_code' ? '</div></div>' : ''}
                </div>
              `).join('')}
            </div>
            <div class="modal-actions" style="display:flex; gap:10px; justify-content:flex-end;">
              <button class="btn run preview-submit-btn">Submit Preview</button>
            </div>
            <div id="previewResultBox" style="margin-top:10px; font-size:14px; color:#ddd;"></div>
          </div>
        </div>
      `;
      document.body.appendChild(previewModal);
      previewModal.querySelector('.preview-exit-btn')?.addEventListener('click', () => previewModal.remove());
      previewModal.querySelector('.preview-submit-btn')?.addEventListener('click', () => {
        let score = 0;
        quizQuestions.forEach((q) => {
          if (q.type === 'multiple_choice' || q.type === 'multiple_choice_code') {
            const selected = previewModal.querySelector(`input[name="preview_question_${q.id}"]:checked`);
            if (selected && parseInt(selected.value, 10) === q.correctAnswer) {
              score += parseInt(q.points, 10) || 0;
            }
          } else if (q.type === 'fill_blank') {
            const answer = previewModal.querySelector(`#preview_written_answer_${CSS.escape(q.id)}`)?.value?.trim().toLocaleLowerCase() || '';
            const accepted = (q.acceptedAnswers || []).some(value => String(value).trim().toLocaleLowerCase() === answer);
            if (answer && accepted) score += parseInt(q.points, 10) || 0;
          } else if (q.type === 'procedure') {
            const checked = previewModal.querySelectorAll(`input[name="preview_procedure_${CSS.escape(q.id)}"]:checked`).length;
            if ((q.steps || []).length > 0 && checked === q.steps.length) score += parseInt(q.points, 10) || 0;
          }
        });
        const result = previewModal.querySelector('#previewResultBox');
        if (result) {
          result.innerHTML = `<strong>Preview Score:</strong> ${score} / ${totalPoints} <span style="color:#888;">(written responses are shown but require teacher grading)</span>`;
        }
      });
    }

    async function toggleAssignmentActive(reference, active) {
      const assignment = getAssignmentByName(reference);
      try {
        const resp = await fetch('/api/assignments/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment, { active }))
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) { alert(data.error || 'Failed to update assignment'); return; }
        await loadAssignments();
        setAssignmentStatus(active ? 'Assignment unlocked' : 'Assignment locked');
      } catch (error) {
        alert('Network error');
      }
    }

    async function deleteAssignment(reference) {
      const assignment = getAssignmentByName(reference);
      if (!assignment || !confirm(`Delete assignment "${assignment.name}"? This removes the stored submission folder too.`)) return;
      try {
        const resp = await fetch('/api/assignments/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment))
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) { alert(data.error || 'Failed to delete assignment'); return; }
        if (currentAdminAssignmentName === (assignment.id || assignment.name)) currentAdminAssignmentName = null;
        hideSubmissionScoringPanel();
        await loadAssignments();
        setAssignmentStatus('Assignment deleted');
      } catch (error) {
        alert('Network error');
      }
    }

    async function copyAssignmentToClass(reference) {
      const classId = document.getElementById('assignmentDetailPanel')?.querySelector(`.copy-assignment-class-select[data-id="${CSS.escape(reference)}"]`)?.value || '';
      if (!classId) {
        alert('Select a destination class first.');
        return;
      }
      const source = getAssignmentByName(reference);
      const targetClass = teacherClasses.find(c => c.id === classId);
      const defaultName = source?.name || 'Assignment';
      const newName = prompt('Name for the copied assignment:', defaultName);
      if (newName === null) return;
      const trimmedName = (newName || '').trim();
      if (!trimmedName) {
        alert('Assignment name is required.');
        return;
      }
      try {
        const resp = await fetch('/api/assignments/copy-to-class', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify({ assignmentId: source?.id, assignmentName: source?.name, classId: source?.targetClassId, targetClassId: classId, newName: trimmedName })
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) { alert(data.error || 'Failed to copy assignment'); return; }
        currentAdminAssignmentName = currentTeacherClassId===classId ? data.assignment?.id || trimmedName : source?.id || null;
        activeAssignmentsClassId = currentTeacherClassId;
        syncTeacherDashboardClassSelectors();
        renderClassSelector();
        await loadAssignments();
        setAssignmentStatus(`Copied "${source?.name || 'assignment'}" to ${targetClass?.name || 'selected class'}.`);
      } catch {
        alert('Network error');
      }
    }

    function showAssignmentSubmitModal(assignmentReference) {
      window.AssignmentWorkflow.submitDialog(assignmentReference);
    }

    function captureQuizDraft(assignmentReference, questions, modal) {
      const draft = {};
      (questions || []).forEach(question => {
        if (question.type === 'multiple_choice' || question.type === 'multiple_choice_code') {
          const selected = modal.querySelector(`input[name="question_${question.id}"]:checked`);
          if (selected) draft[question.id] = parseInt(selected.value, 10);
        } else {
          draft[question.id] = modal.querySelector(`#written_answer_${question.id}`)?.value || '';
        }
      });
      quizDrafts.set(String(assignmentReference), draft);
    }

    function closeQuestionsWindow(assignment, questions, modal) {
      if (!modal?.isConnected) return;
      captureQuizDraft(assignment?.id || assignment?.name || '', questions, modal);
      if (socket) socket.emit('quiz_close', { assignmentId: assignment?.id });
      modal.remove();
      if (activeQuizSession?.modal === modal) activeQuizSession = null;
    }

    async function openQuestions(assignmentReference) {
      if (!USER_TOKEN || !currentUser) {
        alert('Please sign in with a student account first.');
        return;
      }
      if (activeQuizSession?.modal?.isConnected) {
        activeQuizSession.modal.querySelector('textarea, input')?.focus();
        return;
      }
      const assignment = getAssignmentByName(assignmentReference);
      try {
        const resp = await fetch(`/api/quiz/${encodeURIComponent(assignment?.id || assignmentReference)}`, {
          headers: { 'X-User-Token': USER_TOKEN }
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) { alert(data.error || 'Failed to load questions'); return; }
        const quiz = data.quiz || {};
        const quizSettings = data.quizSettings || {};
        const questions = quiz.questions || [];
        if (!questions.length) { alert('This assignment has no questions.'); return; }
        const maxSubmissions = parseInt(quizSettings.maxSubmissions, 10) || 0;
        const submissionCount = parseInt(data.submissionCount, 10) || 0;
        if (maxSubmissions > 0 && submissionCount >= maxSubmissions) {
          alert('You have reached the maximum number of quiz submissions for this assignment.');
          return;
        }
        const modal = document.createElement('div');
        modal.className = 'modal workspace-modal glass-modal';
        modal.innerHTML = `
          <div class="modal-content">
            <div class="workspace-modal-header">
              <h3 style="margin:0; color:var(--columbia-blue);">Assignment Questions: ${escapeHtml(assignment?.name || 'Assignment')}</h3>
              <button class="btn secondary modal-close-questions-btn" type="button">Close</button>
            </div>
            <p style="color:#aaa; font-size:14px; margin:10px 0 20px;">Answering as <strong style="color:#eee;">${escapeHtml(currentUser.name || currentUser.email)}</strong>. You may close this window and return before submitting.</p>
            <div class="quiz-lock-note">
              ${maxSubmissions > 0 ? `Attempts used: ${submissionCount}/${maxSubmissions}. Remaining: ${Math.max(0, maxSubmissions - submissionCount)}.` : 'Unlimited resubmissions are enabled for this assignment.'}
              <div class="no-exit-text">Closing this response window does not use an attempt. Your in-progress answers are kept while this page remains open.</div>
            </div>
            <div id="questionsContainer" style="margin:20px 0;">
              ${questions.map((q, idx) => (q.type === 'multiple_choice' || q.type === 'multiple_choice_code') ? `
                <div class="question-block" style="margin-bottom:30px; padding:24px; background:#0d0d0d; border:1px solid #444; border-radius:10px;">
                  <div style="color:var(--columbia-blue); font-weight:700; margin-bottom:14px; font-size:16px;">Question ${idx + 1} <span style="color:#888; font-weight:400; font-size:14px;">(${q.points || 0} points)</span></div>
                  ${q.type === 'multiple_choice_code' ? `
                    <div class="question-split">
                      <div class="question-code-panel">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div>
                      <div>
                        <div style="color:#eee; margin-bottom:18px; font-size:15px; line-height:1.6;">${escapeHtml(q.question)}</div>
                        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
                        ${(q.options || []).map((opt, optIdx) => `
                          <label style="display:flex; align-items:center; gap:12px; margin:10px 0; padding:12px; background:#1a1a1a; border:1px solid #333; border-radius:8px; cursor:pointer;">
                            <input type="radio" name="question_${q.id}" value="${optIdx}">
                            <span>${escapeHtml(opt)}</span>
                          </label>
                        `).join('')}
                        </div>
                      </div>
                    </div>
                  ` : `
                    <div style="color:#eee; margin-bottom:18px; font-size:15px; line-height:1.6;">${escapeHtml(q.question)}</div>
                    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
                    ${(q.options || []).map((opt, optIdx) => `
                      <label style="display:flex; align-items:center; gap:12px; margin:10px 0; padding:12px; background:#1a1a1a; border:1px solid #333; border-radius:8px; cursor:pointer;">
                        <input type="radio" name="question_${q.id}" value="${optIdx}">
                        <span>${escapeHtml(opt)}</span>
                      </label>
                    `).join('')}
                    </div>
                  `}
                </div>
              ` : `
                <div class="question-block" style="margin-bottom:30px; padding:24px; background:#0d0d0d; border:1px solid #444; border-radius:10px;">
                  <div style="color:var(--columbia-blue); font-weight:700; margin-bottom:14px; font-size:16px;">Question ${idx + 1} <span style="color:#888; font-weight:400; font-size:14px;">(${q.points || 0} points)</span></div>
                  ${q.type === 'written_code' ? `
                    <div class="question-split">
                      <div class="question-code-panel">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div>
                      <div>
                        <div style="color:#eee; margin-bottom:18px; font-size:15px; line-height:1.6;">${escapeHtml(q.question)}</div>
                        <textarea id="written_answer_${q.id}" placeholder="Type your answer here..." style="width:100%; min-height:160px; padding:14px; background:#1a1a1a; border:2px solid #444; border-radius:8px; color:#eee; font-family:inherit; resize:vertical; font-size:15px; line-height:1.5;"></textarea>
                      </div>
                    </div>
                  ` : `
                    <div style="color:#eee; margin-bottom:18px; font-size:15px; line-height:1.6;">${escapeHtml(q.question)}</div>
                    <textarea id="written_answer_${q.id}" placeholder="Type your answer here..." style="width:100%; min-height:140px; padding:14px; background:#1a1a1a; border:2px solid #444; border-radius:8px; color:#eee; font-family:inherit; resize:vertical; font-size:15px; line-height:1.5;"></textarea>
                  `}
                </div>
              `).join('')}
            </div>
            <div class="modal-actions" style="display:flex; gap:12px; justify-content:flex-end; margin-top:30px; padding-top:20px; border-top:1px solid #333;">
              <button class="btn secondary modal-close-questions-btn" type="button">Close for Now</button>
              <button class="btn run modal-submit-questions-btn">Submit Answers</button>
            </div>
          </div>
        `;
        document.body.appendChild(modal);
        if (socket) socket.emit('quiz_open', { assignmentId: assignment?.id });
        activeQuizSession = { assignmentId: assignment?.id || assignmentReference, questions, modal, submitted: false };
        const saved = Object.fromEntries((data.savedResponses || []).map(response => [response.questionId, response.answer]));
        const draft = { ...saved, ...(quizDrafts.get(String(assignment?.id || assignmentReference)) || {}) };
        questions.forEach(question => {
          const answer = draft[question.id];
          if (question.type === 'multiple_choice' || question.type === 'multiple_choice_code') {
            const option = modal.querySelector(`input[name="question_${question.id}"][value="${answer}"]`);
            if (option) option.checked = true;
          } else {
            const textarea = modal.querySelector(`#written_answer_${question.id}`);
            if (textarea && answer !== undefined && answer !== null) textarea.value = String(answer);
          }
        });
        const closeWindow = () => closeQuestionsWindow(assignment, questions, modal);
        modal.querySelectorAll('.modal-close-questions-btn').forEach(button => button.addEventListener('click', closeWindow));
        modal.addEventListener('click', event => { if (event.target === modal) closeWindow(); });
        modal.querySelector('.modal-submit-questions-btn').addEventListener('click', async () => {
          await submitQuestionAnswers(assignment?.id || assignmentReference, questions, modal);
        });
      } catch (error) {
        alert('Network error loading questions');
      }
    }

    function buildQuizResponsesFromModal(questions, modal, allowPartial = false) {
      const quizResponses = [];
      const missing = [];
      questions.forEach((q, idx) => {
        if (q.type === 'multiple_choice' || q.type === 'multiple_choice_code') {
          const selected = modal.querySelector(`input[name="question_${q.id}"]:checked`);
          if (!selected) { missing.push(idx + 1); return; }
          quizResponses.push({ questionId: q.id, answer: parseInt(selected.value, 10), questionType: q.type });
        } else {
          const value = modal.querySelector(`#written_answer_${q.id}`)?.value?.trim() || '';
          if (!value) { missing.push(idx + 1); return; }
          quizResponses.push({ questionId: q.id, answer: value, questionType: q.type });
        }
      });
      if (allowPartial && missing.length) {
        questions.forEach((q) => {
          if (quizResponses.some(r => r.questionId === q.id)) return;
          quizResponses.push({ questionId: q.id, answer: (q.type.includes('multiple_choice') ? null : ''), questionType: q.type });
        });
      }
      return { responses: quizResponses, missing };
    }

    async function submitQuestionAnswers(assignmentReference, questions, modal) {
      const assignment = getAssignmentByName(assignmentReference);
      const built = buildQuizResponsesFromModal(questions, modal, false);
      const quizResponses = built.responses;
      const missing = built.missing;
      if (missing.length) {
        alert(`Please answer all questions before submitting. Missing: ${missing.join(', ')}`);
        return;
      }
      try {
        const submitResp = await fetch('/api/quiz/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-User-Token': USER_TOKEN },
          body: JSON.stringify(assignmentRequestPayload(assignment, { quizResponses, closedByStudent: false }))
        });
        const submitData = await submitResp.json().catch(() => ({}));
        if (!submitData.ok) { alert(submitData.error || 'Failed to submit answers'); return; }
        if (activeQuizSession) activeQuizSession.submitted = true;
        quizDrafts.delete(String(assignment?.id || assignmentReference));
        if (socket) socket.emit('quiz_close', { assignmentId: assignment?.id });
        modal.remove();
        activeQuizSession = null;
        alert('Your answers were submitted successfully.');
        await openStudentScoreReport(assignment?.id || assignmentReference);
        await loadAssignments();
        window.StudentDashboard?.checkAchievements?.().catch(() => {});
      } catch (error) {
        alert('Network error submitting answers');
      }
    }

    async function openStudentScoreReport(assignmentReference) {
      if (!USER_TOKEN || !currentUser) return;
      const modal = document.createElement('div');
      modal.className = 'modal glass-modal';
      modal.innerHTML = `
        <div class="modal-content" style="max-width:760px;">
          <h3>Score Report</h3>
          <div id="studentScoreReportBody" style="color:#aaa;">Loading report…</div>
          <div class="modal-actions">
            <button class="btn secondary score-report-close-btn">Close</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      modal.querySelector('.score-report-close-btn')?.addEventListener('click', () => modal.remove());
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
      try {
        const resp = await fetch(`/api/quiz/report/${encodeURIComponent(assignmentReference)}`, {
          headers: { 'X-User-Token': USER_TOKEN }
        });
        const data = await resp.json().catch(() => ({}));
        const body = modal.querySelector('#studentScoreReportBody');
        if (!body) return;
        if (!data.ok) {
          body.textContent = data.error || 'Unable to load score report.';
          return;
        }
        const report = data.report || {};
        const tags = report.skillScores || {};
        body.innerHTML = `
          <div style="font-size:13px; margin-bottom:6px;"><strong>Assignment:</strong> ${escapeHtml(report.assignmentName || getAssignmentByName(assignmentReference)?.name || 'Assignment')}</div>
          <div style="font-size:13px; margin-bottom:6px;"><strong>Submitted:</strong> ${escapeHtml(report.submittedAt || '—')}</div>
          <div style="font-size:13px; margin-bottom:10px;"><strong>Total Score:</strong> ${report.totalScore ?? '—'} / ${report.maxTotal ?? '—'}</div>
          ${report.aiFeedback ? `<div class="assignment-student-ai-feedback" style="margin-bottom:12px;">${renderAssignmentAiFeedback(report.aiFeedback, { audience: 'student' })}</div>` : ''}
          <div style="font-size:12px; color:#888; margin-bottom:10px;">Correct quiz answers are never shown.</div>
          <div class="score-report-list">
            ${Object.keys(tags).map(tag => `
              <div class="score-report-item">
                <strong>${escapeHtml(tag)}</strong>
                <div style="margin-top:4px; color:#ddd;">Achievement: ${tags[tag] === null || tags[tag] === undefined ? 'Untested' : `${Math.round(tags[tag])}%`}</div>
              </div>
            `).join('') || '<div style="color:#888;">No skill tags configured for this assignment.</div>'}
          </div>
        `;
      } catch {
        const body = modal.querySelector('#studentScoreReportBody');
        if (body) body.textContent = 'Network error loading report.';
      }
    }

    async function returnToSubmissionDashboard() {
      const review = activeSubmissionContext;
      if (!review || !await saveReviewedScore() || activeSubmissionContext !== review) return;
      ++fileOpenRequestId;
      const assignment = getAssignmentByName(review.assignmentId);
      if (assignment) {
        activeAssignmentsClassId = assignment.targetClassId || activeAssignmentsClassId;
        currentAdminAssignmentName = assignment.id || assignment.name;
      }
      syncTeacherDashboardClassSelectors();
      openTeacherDashboard('dash-assignments', true);
      renderAdminAssignments();
      const tab = document.getElementById('assignment-tab-submissions');
      tab?.click();
      tab?.focus({ preventScroll: true });
    }

    function minimizeTeacherDashboardForSubmission(assignment, submission) {
      const modal = document.getElementById('teacherDashboardModal');
      const bar = document.getElementById('teacherDashMinimizedBar');
      const label = document.getElementById('teacherDashMinimizedLabel');
      if (!modal || !bar) return;
      const wasOpen = modal.style.display === 'flex';
      modal.style.display = 'none';
      stopTeacherDashboardRosterPolling();
      bar.hidden = false;
      if (label) {
        label.textContent = `${submission.name || submission.email} · ${assignment.name}`;
        label.title = label.textContent;
      }
      if (wasOpen) document.getElementById('teacherDashRestoreBtn')?.focus({ preventScroll: true });
      syncAssignmentAiPolling();
    }

    async function openAssignmentSubmission(assignmentReference, email, fileId = '') {
      const { assignment, submission } = getSubmissionForAssignment(assignmentReference, email);
      if (!assignment || !submission) return;
      const requestId = ++fileOpenRequestId;
      const requestContext = JSON.stringify(assignmentManagerHeaders());
      window.AssignmentWorkflow?.pauseEditorDevelopment?.();
      const saved = await saveCurrentFile();
      if (requestId !== fileOpenRequestId || requestContext !== JSON.stringify(assignmentManagerHeaders())) return;
      if (!saved) {
        alert('Your current file could not be saved before opening the submission.');
        return;
      }
      const previousFile = currentOpenFile, previousContent = editor.getValue();
      const selectedFile = submission.files?.find(file => file.id === fileId);
      const sourceName = selectedFile?.name || submission.submittedFileName || submission.files?.[0]?.name
        || (submission.hasGradableFiles || submission.code ? 'submission.py' : '');
      const useEditor = !submission.groupMode && assignment.allowFileSubmission !== false && (submission.files || []).length <= 1
        && (assignment.fileControl ? /\.(py|js|html|css)$/i : /\.(py|js)$/i).test(sourceName);
      try {
        let result = { ok: true, fileName: sourceName || 'Submitted work', revisionId: submission.revisionId };
        if (useEditor) {
          const query = new URLSearchParams({ assignmentId: assignment.id || assignment.name, studentEmail: submission.email || email });
          const response = await fetch(`/api/assignments/submission?${query.toString()}`, { headers: assignmentManagerHeaders() });
          result = await response.json().catch(() => ({}));
        }
        if (requestId !== fileOpenRequestId || requestContext !== JSON.stringify(assignmentManagerHeaders())
            || currentOpenFile !== previousFile || editor.getValue() !== previousContent) return;
        if (!result.ok) {
          alert(result.error || 'Could not open submission.');
          return;
        }
        if (teacherStreamingEnabled) setTeacherStreamingEnabled(false);
        currentOpenFile = {
          name: result.fileName || sourceName,
          submission: true,
          assignmentId: assignment.id || assignment.name,
          studentEmail: submission.email || email,
          revisionId: result.revisionId,
          readOnly: true,
          pasteRanges: result.pasteRanges || [],
          kind: useEditor ? 'text' : 'submission-preview',
        };
        clearFileArtifactPreview();
        setCsvMode(false);
        editor.setValue(useEditor ? (result.content ?? submission.code ?? '') : '');
        window.AssignmentWorkflow.highlightEditor(result.pasteRanges || []);
        currentBufferDirty = false;
        syncEditorLanguage(currentOpenFile.name);
        setMainEditorReadOnly(currentOpenFile.readOnly || isCoTeacher());
        updateActiveFileName();
        updateEditorOverlay();
        setWorkspaceTab('editor');
        window.WikiReader?.showIDE?.();
      } catch {
        alert('Network error while opening submission.');
        return;
      }
      populateSubmissionScoringPanel(assignment, submission, currentOpenFile.revisionId ?? null);
      const review = activeSubmissionContext, reviewedFile = currentOpenFile;
      const canPlay = file => currentOpenFile === reviewedFile && (!file || file === reviewedFile)
        && activeSubmissionContext === review && !review.stale && !review.historyClosed;
      if (!useEditor) {
        review.disposeFiles = window.AssignmentWorkflow.mountReviewFiles(
          document.getElementById('submissionAttachmentPreview'), assignment, submission, fileId, canPlay);
      } else if (canPlay() && reviewedFile.revisionId && submission.files?.length === 1) {
        attachSubmissionDevelopment(assignment, submission, canPlay);
      }
      minimizeTeacherDashboardForSubmission(assignment, submission);
      if (activeSubmissionContext?.stale) loadAssignments();
    }

    function attachSubmissionDevelopment(assignment, submission, canPlay) {
      const reviewedFile = currentOpenFile, auth = JSON.stringify(assignmentManagerHeaders());
      let submittedContent = editor.getValue(), preparing = null;
      const valid = file => currentOpenFile === reviewedFile && (!file || file === reviewedFile)
        && auth === JSON.stringify(assignmentManagerHeaders()) && (!canPlay || canPlay(file));
      window.AssignmentWorkflow.attachEditorDevelopment(assignment, submission.email, {
        clip: () => {
          const file = submission.files?.[0];
          return file && reviewedFile.revisionId ? {
            revision: reviewedFile.revisionId, attachment: file.id, legacyFallback: !!assignment.fileControl,
          } : null;
        },
        valid,
        async prepare() {
          if (reviewedFile.historyPlayback) return;
          if (!preparing) preparing = (async () => {
            if (!await saveCurrentFile() || currentBufferDirty) throw new Error('Could not finish saving your code edits before playback. Try again or reopen the submission.');
            if (valid()) submittedContent = editor.getValue();
          })();
          try { await preparing; } finally { preparing = null; }
        },
        render(content, frame, follow) {
          if (!valid()) return;
          reviewedFile.historyPlayback = true;
          setMainEditorReadOnly(true);
          window.AssignmentWorkflow.renderEditorFrame(content, frame, follow);
          clearTimeout(_autosaveTimer);
          currentBufferDirty = false;
        },
        restore() {
          if (!valid() || !reviewedFile.historyPlayback) return;
          reviewedFile.historyPlayback = false;
          editor.setValue(submittedContent);
          window.AssignmentWorkflow.highlightEditor(reviewedFile.pasteRanges || []);
          clearTimeout(_autosaveTimer);
          currentBufferDirty = false;
          updateEditorOverlay();
        },
      });
    }

    async function resetQuizCounter(assignmentReference, email) {
      const assignment = getAssignmentByName(assignmentReference);
      if (!confirm('Reset this student\'s quiz submission counter?')) return;
      try {
        const resp = await fetch('/api/quiz/reset-counter', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment, { studentEmail: email }))
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) {
          alert(data.error || 'Failed to reset submission counter');
          return;
        }
        await loadAssignments();
      } catch {
        alert('Network error');
      }
    }

    async function openQuizGradingModal(assignmentReference, studentEmail) {
      const { assignment, submission } = getSubmissionForAssignment(assignmentReference, studentEmail);
      if (!assignment || !submission) return;
      if(assignment.examMode)return window.EagleFeatures.openExamDashboard(assignment);
      const lab = assignment.assignmentType === 'lab_report';
      const auth = JSON.stringify(assignmentManagerHeaders());
      if (lab) {
        try { await window.EagleFeatures.load('eagleLab'); }
        catch { alert('Could not open lab report grading.'); return; }
        if (auth !== JSON.stringify(assignmentManagerHeaders())) return;
      }
      const labContent = lab ? window.LabReportContent : null;
      const questionsById = new Map((assignment.quiz?.questions || []).map((q, index) => [q.id, {...q, number:index+1}]));
      const quizResponses = submission.quizResponses || [];
      const modal = document.createElement('div');
      modal.className = 'modal glass-modal';
      modal.innerHTML = `
        <div class="modal-content" style="max-width:1100px; max-height:90vh; overflow:auto;">
          <h3>${lab ? 'Grade Lab Report' : 'Grade Quiz Responses'}</h3>
          <div style="margin-bottom:10px; color:#aaa;">${escapeHtml(assignment.name)} · ${escapeHtml(submission.name || submission.email || studentEmail)}</div>
          <div id="quizGradeBody">
            ${quizResponses.map((resp, idx) => {
              const q = questionsById.get(resp.questionId) || {};
              const isWritten = (q.type === 'written' || q.type === 'written_code');
              const maxPts = q.points || 0;
              const answer = resp.answer ?? '';
              return `
                <div style="border:1px solid var(--theme-border-mid); border-radius:8px; padding:12px; margin-bottom:12px;">
                  <div style="font-weight:700; color:var(--columbia-blue); margin-bottom:6px;">${lab ? 'Section ' + (q.number ?? idx + 1) : 'Question ' + (idx + 1)} (${maxPts} pts)</div>
                  ${q.type === 'written_code' || q.type === 'multiple_choice_code' ? `<div class="question-code-panel" style="margin-bottom:10px; max-height:220px;">${renderCodeSnippetBlock(q.codeSnippet || '', q.codeLanguage || 'python')}</div>` : ''}
                  <div style="margin-bottom:8px;">${labContent ? labContent.render(q.question) : escapeHtml(q.question || 'Question')}</div>
                  <div style="margin-bottom:8px;"><strong>Student Answer:</strong> ${q.type === 'procedure' ? `<ul>${(q.steps || []).map((step, stepIndex) => `<li>${Array.isArray(answer) && answer[stepIndex] ? '☑' : '☐'} ${labContent ? labContent.render(step) : escapeHtml(step)}</li>`).join('')}</ul>` : isWritten ? `<div style="margin-top:6px; padding:8px; background:#111; border:1px solid #333; border-radius:6px; white-space:pre-wrap;">${escapeHtml(answer)}</div>` : escapeHtml(String(answer))}</div>
                  <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
                    <label style="margin:0;">Score</label>
                    <input type="number" class="quiz-manual-score" data-question-id="${escapeHtml(resp.questionId)}" data-max="${maxPts}" value="${resp.manualScore ?? resp.pointsEarned ?? ''}" min="0" max="${maxPts}" style="width:120px;">
                    ${isWritten ? `<button class="btn secondary quiz-ai-grade-btn" data-question-id="${escapeHtml(resp.questionId)}">AI Grade</button>` : ''}
                    <span class="quiz-score-save-status" data-question-id="${escapeHtml(resp.questionId)}" style="font-size:12px; color:#888;"></span>
                  </div>
                </div>
              `;
            }).join('') || '<div style="color:#888;">No responses submitted yet.</div>'}
          </div>
          <div class="modal-actions">
            <button class="btn secondary modal-close-quiz-grade">Close</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      if(labContent){
        modal.classList.add('lab-report-grading');
        const body=modal.querySelector('#quizGradeBody');body.classList.add('lab-report-document');
        body.innerHTML=`<h2>${escapeHtml(assignment.name)}</h2><div class="lab-report-description">${labContent.render(assignment.task)}</div>${labContent.sections(assignment.quiz?.questions||[],{answers:Object.fromEntries(quizResponses.map(r=>[r.questionId,r.answer])),readOnly:true,scores:Object.fromEntries(quizResponses.map(r=>[r.questionId,r])),previewId:'grading'})}`;
        const actions=modal.querySelector('.modal-actions');
        for(const blank of [false,true]){
          const button=document.createElement('button');button.type='button';button.className='btn secondary';button.textContent=blank?'Print blank report':'Print completed report';actions.prepend(button);
          button.onclick=async()=>{button.disabled=true;try{await labContent.printReport({assignment,questions:assignment.quiz?.questions||[],answers:Object.fromEntries(quizResponses.map(r=>[r.questionId,r.answer])),studentName:submission.name||studentEmail,studentEmail,blank});}catch(error){alert(error.message);}finally{button.disabled=false;}};
        }
      }
      const cleanupLabContent = labContent?.mount(modal, {assignmentId:assignment.id, classId:assignment.targetClassId,studentEmail});
      const remove = () => {
        cleanupLabContent?.();
        window.removeEventListener('eagle-context-updated', accountChanged);
        modal.remove();
      };
      const accountChanged = () => { if (auth !== JSON.stringify(assignmentManagerHeaders())) remove(); };
      window.addEventListener('eagle-context-updated', accountChanged);
      const saveManual = async (questionId, value, statusEl) => {
        if (auth !== JSON.stringify(assignmentManagerHeaders())) return;
        const max = parseInt(modal.querySelector(`.quiz-manual-score[data-question-id="${CSS.escape(questionId)}"]`)?.dataset.max || '0', 10);
        const parsed = value === '' ? null : Number(value);
        if (value !== '' && (!Number.isFinite(parsed) || parsed < 0 || parsed > max)) {
          statusEl.textContent = 'Invalid score';
          return;
        }
        statusEl.textContent = 'Saving…';
        const resp = await fetch('/api/quiz/override-score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment, { studentEmail, questionId, manualScore: parsed, revisionId: submission.revisionId }))
        });
        const data = await resp.json().catch(() => ({}));
        if (!data.ok) {
          statusEl.textContent = data.error || 'Save failed';
          return;
        }
        statusEl.textContent = 'Saved';
        await loadAssignments();
      };
      modal.querySelectorAll('.quiz-manual-score').forEach(input => {
        let timer = null;
        input.addEventListener('input', () => {
          const questionId = input.dataset.questionId;
          const statusEl = modal.querySelector(`.quiz-score-save-status[data-question-id="${CSS.escape(questionId)}"]`);
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => saveManual(questionId, input.value, statusEl), 450);
        });
      });
      modal.querySelectorAll('.quiz-ai-grade-btn').forEach(btn => btn.addEventListener('click', async () => {
        const questionId = btn.dataset.questionId;
        const statusEl = modal.querySelector(`.quiz-score-save-status[data-question-id="${CSS.escape(questionId)}"]`);
        const q = questionsById.get(questionId) || {};
        const resp = quizResponses.find(r => r.questionId === questionId) || {};
        statusEl.textContent = 'AI grading…';
        try {
          const response = await fetch('/api/quiz/grade-written', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
            body: JSON.stringify(buildAiContext({
              assignmentId: assignment.id,
              assignmentName: assignment.name,
              classId: assignment.targetClassId,
              studentEmail,
              questionId,
              answer: resp.answer || '',
              questionText: q.question || '',
              maxPoints: q.points || 0
            }))
          });
          const data = await response.json().catch(() => ({}));
          if (!data.ok) {
            statusEl.textContent = data.error || 'AI grading failed';
            return;
          }
          const input = modal.querySelector(`.quiz-manual-score[data-question-id="${CSS.escape(questionId)}"]`);
          if (input) input.value = String(data.aiScore ?? '');
          statusEl.textContent = 'AI score saved';
          await loadAssignments();
        } catch {
          statusEl.textContent = 'Network error';
        }
      }));
      modal.querySelector('.modal-close-quiz-grade')?.addEventListener('click', remove);
      modal.addEventListener('click', (e) => { if (e.target === modal) remove(); });
    }

    function populateSubmissionScoringPanel(assignment, submission, revisionId) {
      const input = document.getElementById('submissionScoreInput');
      const status = document.getElementById('submissionScoreSaveStatus');
      const panel = document.getElementById('submissionScoringPanel');
      const serverScore = String(submission.codeScore ?? submission.score ?? '');
      if (revisionId !== undefined) {
        hideSubmissionScoringPanel();
        activeSubmissionContext = {
          assignmentId: assignment.id || assignment.name, studentEmail: submission.email,
          revisionId, savedScore: serverScore,
        };
        input.value = serverScore;
        panel.querySelector('.submission-more').open = false;
      }
      const review = activeSubmissionContext;
      if (!review) return;
      panel.hidden = false;
      const stale = review.revisionId !== (submission.revisionId ?? null);
      if (stale || assignment.gradingCompletedAt) window.AssignmentWorkflow.disposeEditorDevelopment();
      review.stale = stale;
      review.historyClosed = !!assignment.gradingCompletedAt;
      if (!review.stale && !review.saving && input.value === review.savedScore && !input.validity.badInput) {
        input.value = review.savedScore = serverScore;
      }
      if (review.stale) status.textContent = 'A newer submission is available. Reopen it to grade.';
      const busy = ['queued', 'running'].includes(submission.aiGradingStatus);
      const codeScoring = assignment.allowFileSubmission !== false;
      const maxScore = assignment.maxScore ?? 0;
      document.getElementById('submissionScoreForm').hidden = !codeScoring;
      input.max = String(maxScore);
      input.disabled = review.stale || busy || !!review.saving;
      input.title = busy ? 'Wait for AI grading to finish or cancel it in the queue' : 'Leave blank and save to clear the code grade';
      document.getElementById('submissionScoreMax').textContent = '/ ' + maxScore;
      document.getElementById('submissionScoreSaveBtn').disabled = input.disabled;
      document.getElementById('submissionFeedbackBtn').disabled = review.stale;
      const quizScore = submission.quizScore;
      const total = assignmentScoreValue(submission);
      document.getElementById('submissionScoreTotals').textContent = quizScore == null
        ? (total == null ? 'Ungraded' : '')
        : 'Quiz ' + quizScore + ' / ' + (assignment.quiz?.totalPoints || 0)
          + (codeScoring ? ' · Total ' + total + ' / ' + assignmentTotalMaxScore(assignment) : '');
      const aiBtn = document.getElementById('submissionAiGradeBtn');
      aiBtn.hidden = !currentConfig?.ai_explainer_enabled || !codeScoring || assignment.aiGradingMode === 'external'
        || submission.withdrawn || !(submission.hasGradableFiles ?? submission.code);
      aiBtn.disabled = busy || review.stale || (assignment.aiGradingMode === 'rubric_beta' && !assignment.aiGradingRubricContext);
      aiBtn.textContent = submission.aiGradingStatus === 'running' ? 'AI grading…' : (busy ? 'AI queued' : 'AI Grade');
      document.getElementById('submissionQuizGradeBtn').hidden = !submission.quizResponses?.length;
      document.getElementById('submissionFilesBtn').hidden = !submission.files?.length && !submission.history?.length;
      document.getElementById('submissionTestCopyBtn').hidden = currentOpenFile?.kind !== 'text' || isCoTeacher();
      document.getElementById('submissionTestCopyBtn').disabled = review.stale;
      panel.querySelector('.submission-more').hidden = [...panel.querySelectorAll('.submission-more-actions button')].every(button => button.hidden);

      const submitted = assignmentReviewSubmissions(assignment);
      const index = submitted.indexOf(submission);
      document.getElementById('submissionReviewPosition').textContent = index < 0 ? '' : (index + 1) + ' / ' + submitted.length;
      document.getElementById('teacherDashPreviousSubmissionBtn').disabled = index <= 0;
      document.getElementById('teacherDashNextSubmissionBtn').disabled = index < 0 || index >= submitted.length - 1;
    }

    async function saveSubmissionScore(assignment, submission, rawScore, status) {
      const headers = assignmentManagerHeaders();
      const currentAccount = () => JSON.stringify(headers) === JSON.stringify(assignmentManagerHeaders());
      status.textContent = 'Saving…';
      try {
        const response = await fetchWithDeadline('/api/assignments/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify(assignmentRequestPayload(assignment, {
            studentEmail: submission.email, revisionId: submission.revisionId ?? null,
            score: rawScore === '' ? null : Number(rawScore),
          })),
        }, 10000);
        const result = await response.json().catch(() => ({}));
        if (!currentAccount()) return null;
        if (!result.ok) {
          status.textContent = result.error || 'Failed to save score.';
          return null;
        }
        status.textContent = result.score === null ? 'Code grade cleared.' : 'Score saved.';
        return result;
      } catch {
        if (currentAccount()) status.textContent = 'Network error while saving.';
        return null;
      }
    }

    async function saveReviewedScore() {
      const review = activeSubmissionContext;
      if (!review) return false;
      if (review.saving) return review.saving;
      const input = document.getElementById('submissionScoreInput');
      if (input.validity.badInput || input.value !== review.savedScore) {
        if (review.stale) return confirm('Discard the unsaved score for this older submission?');
        if (input.disabled || !input.reportValidity()) return false;
      } else {
        return true;
      }
      const { assignment, submission } = getSubmissionForAssignment(review.assignmentId, review.studentEmail);
      if (!assignment || !submission) return false;
      const status = document.getElementById('submissionScoreSaveStatus');
      input.disabled = document.getElementById('submissionScoreSaveBtn').disabled = true;
      review.saving = (async () => {
        // Keep a late response from updating the status for another student.
        const scopedStatus = { set textContent(value) { if (activeSubmissionContext === review) status.textContent = value; } };
        const result = await saveSubmissionScore(assignment, { ...submission, revisionId: review.revisionId }, input.value, scopedStatus);
        review.saving = null;
        if (activeSubmissionContext !== review) return false;
        input.disabled = document.getElementById('submissionScoreSaveBtn').disabled = review.stale;
        if (!result) return false;
        input.value = review.savedScore = String(result.score ?? '');
        await loadAssignments([assignment.id]);
        return activeSubmissionContext === review;
      })();
      return review.saving;
    }

    document.getElementById('submissionScoreForm').addEventListener('submit', event => {
      event.preventDefault();
      saveReviewedScore();
    });
    document.getElementById('submissionScoreInput').addEventListener('input', () => {
      document.getElementById('submissionScoreSaveStatus').textContent = 'Unsaved score';
    });
    document.getElementById('submissionFeedbackBtn').addEventListener('click', () => {
      const review = activeSubmissionContext;
      if (!review || review.stale) return;
      const { assignment, submission } = getSubmissionForAssignment(review.assignmentId, review.studentEmail);
      if (submission) window.AssignmentWorkflow.editFeedback(assignment, submission.email, submission);
    });

    for (const [id, open] of [
      ['submissionQuizGradeBtn', (a, s) => openQuizGradingModal(a.id || a.name, s.email)],
      ['submissionFilesBtn', (a, s) => window.AssignmentWorkflow.openFiles(a.id || a.name, s.email)],
      ['submissionTestCopyBtn', async () => {
        const review = activeSubmissionContext;
        if (!review || review.stale || isCoTeacher() || !await saveReviewedScore() || activeSubmissionContext !== review) return;
        window.AssignmentWorkflow.disposeEditorDevelopment();
        const snapshot = getEditorSnapshot();
        await setEditorSnapshot({...snapshot, source:'submission-review'});
      }],
    ]) {
      document.getElementById(id).addEventListener('click', event => {
        const review = activeSubmissionContext;
        if (!review) return;
        const { assignment, submission } = getSubmissionForAssignment(review.assignmentId, review.studentEmail);
        if (!submission) return;
        const menu = event.target.closest('details');
        menu.open = false;
        menu.querySelector('summary').focus();
        open(assignment, submission);
      });
    }

    document.getElementById('submissionAiGradeBtn').addEventListener('click', async event => {
      const review = activeSubmissionContext;
      if (!review || review.stale) return;
      const menu = event.target.closest('details');
      menu.open = false;
      menu.querySelector('summary').focus();
      if (!await saveReviewedScore() || activeSubmissionContext !== review) return;
      const { assignment, submission } = getSubmissionForAssignment(review.assignmentId, review.studentEmail);
      if (!assignment || !submission) return;
      const status = document.getElementById('submissionScoreSaveStatus');
      status.textContent = 'Adding to the AI grading queue…';
      try {
        const response = await fetch('/api/assignments/grade-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(buildAiContext(assignmentRequestPayload(assignment, { studentEmail: submission.email })))
        });
        const result = await response.json().catch(() => ({}));
        if (activeSubmissionContext !== review) return;
        if (!result.ok) {
          status.textContent = result.error || 'AI grading failed.';
          return;
        }
        status.textContent = result.queued ? 'AI grading queued.' : 'This submission is already queued.';
        await loadAssignments();
      } catch {
        if (activeSubmissionContext === review) status.textContent = 'Network error during AI grading.';
      }
    });

    async function queueAssignmentAiGrade(assignmentReference, studentEmail) {
      const assignment = getAssignmentByName(assignmentReference);
      if (!assignment) return;
      setAssignmentStatus('Adding submission to the AI grading queue…');
      try {
        const response = await fetch('/api/assignments/grade-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(buildAiContext(assignmentRequestPayload(assignment, { studentEmail }))),
        });
        const result = await response.json().catch(() => ({}));
        if (!result.ok) throw new Error(result.error || 'Could not queue AI grading.');
        setAssignmentStatus(result.queued ? 'AI grading queued. It will continue in the background.' : 'Submission is already queued.');
        await loadAssignments();
      } catch (error) {
        setAssignmentStatus(error?.message || 'Could not queue AI grading.', true);
      }
    }

    async function queueAllAssignmentAiGrades(assignmentReference) {
      const assignment = getAssignmentByName(assignmentReference);
      if (!assignment) return;
      try {
        const response = await fetch('/api/assignments/grade-all-ai', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(buildAiContext(assignmentRequestPayload(assignment))),
        });
        const result = await response.json().catch(() => ({}));
        if (!result.ok) throw new Error(result.error || 'Could not queue submissions.');
        setAssignmentStatus(`${result.queued || 0} submission(s) added to the AI grading queue.`);
        await loadAssignments();
      } catch (error) {
        setAssignmentStatus(error?.message || 'Could not queue submissions.', true);
      }
    }

    let assignmentAiQueuePollTimer = null;

    function closeAssignmentAiQueue() {
      const modal = document.getElementById('assignmentAiQueueModal');
      if (modal) modal.style.display = 'none';
      if (assignmentAiQueuePollTimer) {
        clearInterval(assignmentAiQueuePollTimer);
        assignmentAiQueuePollTimer = null;
      }
    }

    async function loadAssignmentAiQueue() {
      const list = document.getElementById('assignmentAiQueueList');
      const summary = document.getElementById('assignmentAiQueueSummary');
      if (!list || !summary || !TEACHER_TOKEN) return;
      try {
        const response = await fetch('/api/assignments/ai-queue', { headers: assignmentManagerHeaders() });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not load the AI queue.');
        const queue = result.queue || {};
        const jobs = result.jobs || [];
        summary.textContent = queue.pausedForSeconds
          ? `AI provider cooldown: ${queue.pausedForSeconds}s · ${queue.running || 0} running · ${queue.queued || 0} waiting`
          : `${queue.running || 0} running of ${queue.capacity || 0} slots · ${queue.queued || 0} waiting across all AI features`;
        list.innerHTML = jobs.length ? jobs.map(job => `
          <article class="assignment-ai-queue-item">
            <div>
              <strong>${escapeHtml(job.studentName || job.studentEmail || 'Student')}</strong>
              <span>${escapeHtml(job.assignmentName || 'Assignment')} · ${escapeHtml(job.className || 'Class')}</span>
              <small>${job.status === 'running' ? 'Grading now' : `Waiting${job.position ? ` · position ${job.position}` : ''}`}</small>
            </div>
            <button class="btn stop assignment-ai-cancel-btn" type="button" data-assignment-id="${escapeHtml(job.assignmentId)}" data-student-email="${escapeHtml(job.studentEmail)}">Cancel</button>
          </article>
        `).join('') : '<div class="assignment-ai-queue-empty">No assignment grading jobs are waiting or running.</div>';
        list.querySelectorAll('.assignment-ai-cancel-btn').forEach(button => button.addEventListener('click', async () => {
          button.disabled = true;
          await fetch('/api/assignments/ai-queue/cancel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
            body: JSON.stringify({ assignmentId: button.dataset.assignmentId, studentEmail: button.dataset.studentEmail }),
          });
          await Promise.all([loadAssignmentAiQueue(), loadAssignments()]);
        }));
      } catch (error) {
        summary.textContent = error?.message || 'Could not load the AI queue.';
        list.innerHTML = '<div class="assignment-ai-queue-empty">Queue status is temporarily unavailable.</div>';
      }
    }

    function openAssignmentAiQueue() {
      const modal = document.getElementById('assignmentAiQueueModal');
      if (!modal) return;
      modal.style.display = 'flex';
      loadAssignmentAiQueue();
      if (assignmentAiQueuePollTimer) clearInterval(assignmentAiQueuePollTimer);
      assignmentAiQueuePollTimer = setInterval(loadAssignmentAiQueue, 2000);
    }

    document.getElementById('assignmentAiQueueCloseBtn')?.addEventListener('click', closeAssignmentAiQueue);
    document.getElementById('assignmentAiQueueRefreshBtn')?.addEventListener('click', loadAssignmentAiQueue);
    document.getElementById('assignmentAiQueueCancelAllBtn')?.addEventListener('click', async () => {
      const button = document.getElementById('assignmentAiQueueCancelAllBtn');
      button.disabled = true;
      try {
        await fetch('/api/assignments/ai-queue/cancel-all', { method: 'POST', headers: assignmentManagerHeaders() });
        await Promise.all([loadAssignmentAiQueue(), loadAssignments()]);
      } finally {
        button.disabled = false;
      }
    });
    document.getElementById('assignmentAiQueueModal')?.addEventListener('click', event => {
      if (event.target.id === 'assignmentAiQueueModal') closeAssignmentAiQueue();
    });

    function selectedAssignmentGradingCriteria(detail) {
      return [...(detail?.querySelectorAll('.assignment-criterion-check:checked') || [])]
        .map(input => input.value)
        .filter(Boolean);
    }

    async function readAssignmentAiResponse(response, action, endpoint) {
      const http = `HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`;
      const contentType = response.headers?.get('content-type') || 'unspecified content type';
      let result;
      try {
        result = await response.json();
      } catch (_) {
        const hint = response.status === 404
          ? 'The endpoint may be missing. Confirm the server is updated and restarted, then reload the page.'
          : [502, 503, 504].includes(response.status)
            ? 'The server or reverse proxy may be unavailable or timing out. Ask the administrator to check its logs and AI timeout settings.'
            : 'The server returned a non-JSON or empty response. Ask the administrator to check application and reverse-proxy logs.';
        throw new Error(`${action} failed: ${http}; ${contentType}. Endpoint: POST ${endpoint}. ${hint} No changes were saved.`);
      }
      if (!response.ok || !result || result.ok !== true) {
        const details = result?.details || {};
        const context = [
          result?.errorCode ? `Code: ${result.errorCode}` : '',
          result?.requestId ? `Reference: ${result.requestId}` : '',
          ...['stage', 'model', 'timeoutSeconds', 'contextLimitTokens', 'contextTokens', 'criteriaCount', 'attempt', 'numPredict', 'promptBytes', 'requestBytes', 'maxRequestBytes', 'maxRubricChars', 'responseChars', 'finishReason', 'validationError', 'upstreamStatus', 'exceptionType']
            .filter(key => details[key] !== undefined).map(key => `${key}: ${details[key]}`),
        ].filter(Boolean).join('; ');
        throw new Error(`${action} failed: ${result?.error || 'The server did not return a successful result.'} (${http}). Endpoint: POST ${endpoint}.${context ? ` ${context}.` : ''}`);
      }
      return result;
    }

    async function generateAssignmentRubric(assignmentReference) {
      const assignment = getAssignmentByName(assignmentReference);
      const detail = document.getElementById('assignmentDetailPanel');
      if (!assignment || !detail) return;
      const criteria = selectedAssignmentGradingCriteria(detail);
      const button = detail.querySelector('#generateAssignmentRubricBtn');
      const rubric = detail.querySelector('#assignmentAiRubric');
      const status = detail.querySelector('#assignmentRubricStatus');
      if (!criteria.length) {
        if (status) status.textContent = 'Select at least one grading criterion.';
        return;
      }
      if (button) button.disabled = true;
      const previousDirty = detail.dataset.aiSettingsDirty || 'false';
      let generated = false;
      detail.dataset.aiSettingsDirty = 'true';
      const lockedControls = [rubric, detail.querySelector('#acceptAssignmentRubricBtn'), detail.querySelector('#assignmentAiGradingMode'),
        ...detail.querySelectorAll('.assignment-criterion-check')].filter(Boolean);
      lockedControls.forEach(control => { control.disabled = true; });
      const gradingControls = [detail.querySelector('#gradeAllSubmissionsBtn'), ...detail.querySelectorAll('.ai-grade-submission-btn')]
        .filter(Boolean).map(control => ({ control, disabled: control.disabled }));
      gradingControls.forEach(({ control }) => { control.disabled = true; });
      if (status) status.textContent = 'Generating a rubric with AI… This may wait for the AI queue; keep this page open.';
      const startedAt = Date.now();
      try {
        const response = await fetch('/api/assignments/generate-rubric', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment, { criteria })),
        });
        const result = await readAssignmentAiResponse(response, 'Rubric generation', '/api/assignments/generate-rubric');
        if (typeof result.rubric !== 'string' || !result.rubric.trim() || !result.rubricContext) {
          throw new Error(`Rubric generation failed: the server returned an incomplete success response (HTTP ${response.status}). Reload the page and check that the server is updated. No rubric was accepted.`);
        }
        if (!detail.isConnected) return;
        generated = true;
        if (rubric) rubric.value = result.rubric || '';
        detail.dataset.rubricContext = result.rubricContext || '';
        if (button) button.textContent = 'Regenerate rubric';
        if (status) status.textContent = 'Rubric generated. Review and edit it, then accept it to enable beta grading.';
      } catch (error) {
        const message = error?.message || 'Unknown browser error';
        const networkHint = error?.name === 'TypeError' ? ' The request or response could not be read. Check the connection and server availability.' : '';
        if (status) status.textContent = `${message}${networkHint} Elapsed: ${Math.max(0, Math.round((Date.now() - startedAt) / 1000))}s.`;
      } finally {
        if (button) button.disabled = false;
        lockedControls.forEach(control => { control.disabled = false; });
        if (!generated) {
          detail.dataset.aiSettingsDirty = previousDirty;
          gradingControls.forEach(({ control, disabled }) => { control.disabled = disabled; });
        }
      }
    }

    async function saveAssignmentAiSettings(assignmentReference, requestedMode = '') {
      const assignment = getAssignmentByName(assignmentReference);
      if (!assignment) return;
      const detail = document.getElementById('assignmentDetailPanel');
      const mode = requestedMode || detail?.querySelector('#assignmentAiGradingMode')?.value || 'legacy';
      const instructions = detail?.querySelector('#assignmentAiInstructions')?.value || '';
      const rigor = parseInt(detail?.querySelector('#assignmentAiRigor')?.value || '5', 10);
      const shareAiFeedback = !!detail?.querySelector('#assignmentShareAiFeedback')?.checked;
      const payload = { aiGradingMode: mode, shareAiFeedback };
      if (mode === 'rubric_beta' || mode === 'external') {
        payload.aiGradingCriteria = selectedAssignmentGradingCriteria(detail);
        payload.aiGradingRubric = detail?.querySelector('#assignmentAiRubric')?.value?.trim() || '';
        payload.aiGradingRubricContext = detail?.dataset.rubricContext || '';
        const status = detail?.querySelector('#assignmentRubricStatus');
        if (!payload.aiGradingCriteria.length) {
          if (status) status.textContent = 'Select at least one grading criterion.';
          return;
        }
        if (!payload.aiGradingRubric) {
          if (status) status.textContent = 'Generate or enter a rubric before saving this grader.';
          return;
        }
        if (!payload.aiGradingRubricContext && mode !== 'external') {
          if (status) status.textContent = 'Generate a rubric for the current checklist before accepting it.';
          return;
        }
      } else {
        payload.aiGradingInstructions = instructions;
        payload.aiGradingRigor = rigor;
      }
      try {
        const response = await fetch('/api/assignments/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...assignmentManagerHeaders() },
          body: JSON.stringify(assignmentRequestPayload(assignment, payload)),
        });
        await readAssignmentAiResponse(response, 'Grading settings save', '/api/assignments/update');
        setAssignmentStatus(mode === 'rubric_beta' ? 'Beta rubric accepted and grading system saved.' : (mode === 'external' ? 'External grading rubric saved.' : 'Legacy AI grading settings saved.'));
        if (detail) detail.dataset.aiSettingsDirty = 'false';
        await loadAssignments();
      } catch (error) {
        setAssignmentStatus(error?.message || 'Could not save AI settings.', true);
        const status = detail?.querySelector('#assignmentRubricStatus');
        if (status && (mode === 'rubric_beta' || mode === 'external')) status.textContent = error?.message || 'Could not save the rubric.';
      }
    }

    async function navigateAssignmentSubmission(direction) {
      const review = activeSubmissionContext;
      if (!review || review.navigating) return;
      review.navigating = true;
      try {
        if (!await saveReviewedScore() || activeSubmissionContext !== review) return;
        const { assignment, submission } = getSubmissionForAssignment(review.assignmentId, review.studentEmail);
        if (!assignment || !submission) return;
        const submitted = assignmentReviewSubmissions(assignment);
        const index = submitted.indexOf(submission);
        const target = submitted[index + direction];
        if (index >= 0 && target) await openAssignmentSubmission(assignment.id || assignment.name, target.email);
      } finally {
        review.navigating = false;
      }
    }

    document.getElementById('teacherDashPreviousSubmissionBtn')?.addEventListener('click', () => navigateAssignmentSubmission(-1));
    document.getElementById('teacherDashNextSubmissionBtn')?.addEventListener('click', () => navigateAssignmentSubmission(1));

    async function downloadExternalGradingPackage(assignmentReference, assignmentName) {
      const status = document.getElementById('assignmentDetailPanel')?.querySelector('#externalGradingStatus');
      try {
        if (status) status.textContent = 'Preparing the privacy-limited grading package…';
        const response = await fetch(`/api/assignments/${encodeURIComponent(assignmentReference)}/external-grading-package`, {
          headers: assignmentManagerHeaders(),
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || `Export failed (HTTP ${response.status}).`);
        }
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = `${assignmentName || 'assignment'}_external_grading.txt`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
        if (status) status.textContent = 'Package downloaded. Give the text file to the external AI and upload its CSV response here.';
      } catch (error) {
        if (status) status.textContent = error?.message || 'Could not download the grading package.';
      }
    }

    async function uploadExternalGrades(assignmentReference, file) {
      if (!file) return;
      const detail = document.getElementById('assignmentDetailPanel');
      const status = detail?.querySelector('#externalGradingStatus');
      const uploadButton = detail?.querySelector('#uploadExternalGradesBtn');
      if (uploadButton) uploadButton.disabled = true;
      if (status) status.textContent = 'Validating the CSV before applying any grades…';
      try {
        const form = new FormData();
        form.append('file', file, file.name || 'external_grades.csv');
        const response = await fetch(`/api/assignments/${encodeURIComponent(assignmentReference)}/external-grades`, {
          method: 'POST', headers: assignmentManagerHeaders(), body: form,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || result.ok !== true) throw new Error(result.error || `Import failed (HTTP ${response.status}).`);
        await loadAssignments();
        setAssignmentStatus(`${result.imported || 0} external grade(s) and feedback entries imported.`);
      } catch (error) {
        if (status) status.textContent = `${error?.message || 'Could not import external grades.'} No grades were changed.`;
        if (uploadButton) uploadButton.disabled = false;
      } finally {
        const input = detail?.querySelector('#externalGradesFile');
        if (input) input.value = '';
      }
    }

    async function downloadCSV(assignmentReference, assignmentName, format = 'points') {
      const url = `/api/assignments/${encodeURIComponent(assignmentReference)}/csv?format=${encodeURIComponent(format)}`;
      try {
        const resp = await fetch(url, { headers: assignmentManagerHeaders() });
        if (!resp.ok) { alert('Failed to download CSV'); return; }
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `${assignmentName}_scores.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      } catch (error) {
        alert('Network error');
      }
    }

    window.afterAuthUiUpdate = async ({ refreshClasses = true } = {}) => {
      if (refreshClasses && USER_TOKEN) await loadStudentClassData();
      if (refreshClasses && TEACHER_TOKEN) await loadTeacherClasses();
      renderClassSelector();
      refreshChallengeAuthState();
      await loadAssignments();
    };

    window.onClassroomSettingsUpdated = applyClassSettingsPatch;

    document.getElementById('sendFileBtn')?.addEventListener('click', () => {
      const items = resolveSendFileItems();
      if (!items.length) {
        const selectedItems = getSelectedTreeItems();
        if (selectedItems.some(item => item.type !== 'file')) alert('Only files can be sent. Uncheck any selected folders.');
        else alert('Check one or more files to send.');
        return;
      }
      if (window.ClassroomFiles?.openSendModal) window.ClassroomFiles.openSendModal(items);
      else alert('Send file is unavailable. Please refresh the page.');
    });
    document.getElementById('classroomAuditCloseBannerBtn')?.addEventListener('click', closeAuditPreview);
