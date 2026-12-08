/* Editable Python, bounded AST synchronization and the IDE's shared restricted runner. */
(function (root) {
  'use strict';
  function inputDecoder(output, input) {
    const marker = '[[_IDE_INPUT_]]';
    let remainder = '',
      skipNewline = false;
    return {
      push(chunk) {
        let text = remainder + String(chunk || '');
        remainder = '';
        if (skipNewline && text) {
          if (text === '\r') {
            remainder = text;
            return;
          }
          text = text.replace(/^\r?\n/, '');
          skipNewline = false;
        }
        const at = text.indexOf(marker);
        if (at >= 0) {
          output(text.slice(0, at));
          const rest = text.slice(at + marker.length);
          skipNewline = true;
          input();
          this.push(rest);
          return;
        }
        for (let n = marker.length - 1; n > 0; n--)
          if (text.endsWith(marker.slice(0, n))) {
            remainder = text.slice(-n);
            text = text.slice(0, -n);
            break;
          }
        output(text);
      },
      finish() {
        if (remainder) output(remainder);
        remainder = '';
      }
    };
  }
  function attach(options) {
    const M = root.LabDiagramModel,
      P = root.LabDiagramProgram,
      editor = options.root;
    const identity = () => JSON.stringify(root.LabReportContent.headers(true)),
      original = identity();
    const context = () => root.EagleIDE?.getContext?.() || {};
    const runSource=options.examContext?'lab_report':'diagram';
    const stopRun=()=>options.examContext?context().stopLabReportRun?.():context().stopDiagramRun?.();
    let disposed = false,
      shown = false,
      cm,
      changing = false,
      codePending = null,
      codeTimer,
      parseTimer,
      requestId = 0,
      requestController,
      timer,
      ownRun = false,
      waiting = false,
      outputFrame,
      outputText = '',
      visibleSource = '',
      lastGraph = '',
      error = null,
      validating = false,
      validated = null,
      lineClass = null;
    const panel = document.createElement('aside');
    panel.className = 'diagram-python-view';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Python code and shell');
    panel.innerHTML = `<header><strong>Python</strong><button type="button" data-run-python>▶ Run</button><button type="button" data-stop-python disabled>■ Stop</button><button type="button" data-open-python>Open in IDE</button><button type="button" data-close-python aria-label="Close Python and shell">×</button></header><p data-python-status role="status" aria-live="polite"></p><div class="diagram-source-editor" data-python-source><textarea aria-label="Python source" spellcheck="false" maxlength="64000"></textarea></div><section class="diagram-python-shell" aria-label="Python shell"><header><strong>Shell</strong><button type="button" data-clear-shell>Clear</button></header><pre data-python-output tabindex="0" aria-label="Program output"></pre><form data-python-stdin><input aria-label="Program input" autocomplete="off" placeholder="Program input" disabled maxlength="8000"><button type="submit" disabled>Send</button></form></section>`;
    editor.querySelector('.diagram-layout').append(panel);
    const status = panel.querySelector('[data-python-status]'),
      textarea = panel.querySelector('textarea'),
      output = panel.querySelector('[data-python-output]'),
      stdin = panel.querySelector('[data-python-stdin] input');
    const readCode = () => (cm ? cm.getValue() : textarea.value);
    function writeCode(source) {
      if (readCode() === source) return;
      changing = true;
      if (cm) {
        const cursor = cm.getCursor(),
          scroll = cm.getScrollInfo();
        cm.setValue(source);
        cm.setCursor(cursor);
        cm.scrollTo(scroll.left, scroll.top);
      } else textarea.value = source;
      changing = false;
    }

    function source() {
      const d = options.document(),
        result = P.compile(d, M.catalog());
      if (codePending !== null || d.pythonDraft !== undefined) {
        result.source = codePending ?? d.pythonDraft;
        result.blocks = result.source.trim() ? 1 : 0;
        result.errors = error?.source === result.source ? [{ message: error.text }] : [];
      }
      return result;
    }
    function controls() {
      if (disposed) return;
      const c = context(),
        result = source(),
        busy = !!c.isProgramRunning;
      panel.querySelector('[data-run-python]').disabled =
        busy ||
        validating ||
        !result.blocks ||
        (!options.examContext && !c.canAccessIDE) ||
        (!!options.examContext && (!!options.readOnly || root.LabExams?.isPaused())) ||
        root.EagleIDE?.connection?.canRun?.() === false;
      panel.querySelector('[data-stop-python]').disabled = !(
        ownRun &&
        busy &&
        c.activeRunSource === runSource
      );
      panel.querySelector('[data-open-python]').disabled =
        busy || validating || !result.blocks || !c.canAccessIDE;
      stdin.disabled = !(ownRun && busy && waiting && c.activeRunSource === runSource);
      panel.querySelector('[data-python-stdin] button').disabled = stdin.disabled;
    }
    function update() {
      if (disposed) return;
      const d = options.document(),
        graph = P.signature(d),
        result = source();
      // Keep the caret and incomplete text while source is being typed.
      if (codePending === null && (graph !== lastGraph || visibleSource !== result.source))
        writeCode(result.source);
      visibleSource = result.source;
      lastGraph = graph;
      if (error && error.source !== result.source) error = null;
      status.textContent = validating
        ? 'Checking Python…'
        : error?.text ||
          (ownRun
            ? waiting
              ? 'Waiting for input'
              : 'Running…'
            : d.pythonDraft !== undefined
              ? validated?.text === result.source
                ? 'Blocks synced'
                : 'Python draft saved'
              : result.errors[0]?.message || 'Ready');
      if (cm) {
        if (lineClass !== null) cm.removeLineClass(lineClass, 'background', 'diagram-code-current');
        lineClass = result.lineBlocks.indexOf(options.selected());
        if (lineClass >= 0 && d.pythonDraft === undefined)
          cm.addLineClass(lineClass, 'background', 'diagram-code-current');
      }
      controls();
    }
    function changed() {
      clearTimeout(timer);
      timer = setTimeout(update, 80);
    }
    function commit() {
      clearTimeout(codeTimer);
      if (codePending === null || disposed) return;
      const text = codePending;
      codePending = null;
      const saved = options.mutate(
        (d) => {
          d.pythonDraft = text;
        },
        { keepSource: true }
      );
      if (saved === false) {
        codePending = text;
        error = {
          source: text,
          text: 'This diagram is full. Shorten the code or remove unused elements before closing.'
        };
      }
    }
    function merge(nodes, text) {
      return options.mutate(
        (d) => {
          const old = d.nodes.filter((n) => n.program),
            byKind = new Map(),
            map = new Map();
          for (const n of old) {
            if (!byKind.has(n.kind)) byKind.set(n.kind, []);
            byKind.get(n.kind).push(n);
          }
          const anchor = old.find((n) => !n.program.parent) || { x: 100, y: 100 };
          for (const n of nodes) {
            const previous = byKind.get(n.kind)?.shift(),
              id = previous?.id || M.id();
            map.set(n.id, id);
            n.id = id;
            n.x = anchor.x;
            n.y = anchor.y;
            if (previous) {
              n.color = previous.color;
              n.fontSize = previous.fontSize;
            }
          }
          for (const n of nodes) if (n.program.parent) n.program.parent = map.get(n.program.parent);
          const removed = new Set(old.filter((n) => !nodes.some((v) => v.id === n.id)).map((n) => n.id));
          d.nodes = [...d.nodes.filter((n) => !n.program), ...nodes];
          d.wires = d.wires.filter((w) => !removed.has(w.from.node) && !removed.has(w.to.node));
          d.pythonDraft = text;
        },
        { keepSource: true }
      );
    }
    async function parseCurrent({ apply = true } = {}) {
      clearTimeout(parseTimer);
      if (disposed || identity() !== original) return null;
      options.commitFields();
      commit();
      if (codePending !== null) {
        update();
        return null;
      }
      const text = source().source;
      if (validated?.text === text) return validated;
      const graphAtRequest = P.signature(options.document());
      const ticket = ++requestId;
      requestController?.abort();
      requestController = new AbortController();
      const controller = requestController;
      validating = true;
      update();
      const deadline = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('/api/lab-diagrams/python/parse', {
          method: 'POST',
          headers: { ...root.LabReportContent.headers(true), 'Content-Type': 'application/json' },
          body: JSON.stringify({ source: text }),
          signal: controller.signal
        });
        const data = await response.json();
        if (disposed || ticket !== requestId || identity() !== original || source().source !== text)
          return null;
        if (options.dragged?.() || P.signature(options.document()) !== graphAtRequest) return null;
        if (!response.ok || !data.ok) throw Error(data.error || 'Could not check Python');
        if (!data.data.valid) {
          error = {
            source: text,
            text: `Line ${data.data.line}: ${data.data.message}. Blocks keep the last valid program.`
          };
          return null;
        }
        const value = { text, source: data.data.source };
        if (apply && options.document().pythonDraft !== undefined && merge(data.data.nodes, text) === false) {
          error = {
            source: text,
            text: 'This diagram is full. Shorten the code or remove unused elements to sync blocks.'
          };
          return null;
        }
        validated = value;
        error = null;
        return value;
      } catch (e) {
        if (!disposed && ticket === requestId && identity() === original && e.name !== 'AbortError')
          error = { source: text, text: e.message };
        if (!disposed && ticket === requestId && e.name === 'AbortError')
          error = { source: text, text: 'Python checking timed out. Try again.' };
        return null;
      } finally {
        clearTimeout(deadline);
        if (ticket === requestId) {
          validating = false;
          update();
        }
      }
    }
    function codeEdited() {
      if (changing || disposed || options.readOnly) return;
      const text = readCode();
      if (text.length > 64000) {
        error = { source: visibleSource, text: 'Keep Python under 64000 characters' };
        writeCode(visibleSource);
        update();
        return;
      }
      codePending = text;
      visibleSource = text;
      validated = null;
      error = null;
      clearTimeout(codeTimer);
      clearTimeout(parseTimer);
      codeTimer = setTimeout(commit, 500);
      parseTimer = setTimeout(() => parseCurrent(), 650);
      controls();
      status.textContent = 'Editing Python…';
    }
    if (root.CodeMirror) {
      cm = root.CodeMirror.fromTextArea(textarea, {
        mode: 'python',
        theme: 'eagle',
        labReportDark:!!options.examContext,
        lineNumbers: true,
        indentUnit: 4,
        tabSize: 4,
        indentWithTabs: true,
        viewportMargin: 20,
        readOnly: !!options.readOnly,
        dragDrop: false,
        electricChars: false,
        extraKeys: {
          Tab: (cm) => cm.replaceSelection('\t'),
          Enter: (cm) => root.EagleEditorBehavior?.enter(cm),
          'Ctrl-Enter': () => run(),
          'Cmd-Enter': () => run()
        }
      });
      root.EagleEditorAppearance?.apply(cm);
      cm.on('change', codeEdited);
      if(options.examContext)cm.on('beforeChange',(_cm,change)=>{if(/drop/i.test(change.origin||'') || (/paste/i.test(change.origin||'') && !window.LabExams.shortPaste(change.text.join('\n'))))change.cancel();});
    } else {
      textarea.readOnly = !!options.readOnly;
      textarea.oninput = codeEdited;
      textarea.onkeydown = (e) => {
        if (e.key === 'Tab' && !textarea.readOnly) {
          e.preventDefault();
          textarea.setRangeText('\t', textarea.selectionStart, textarea.selectionEnd, 'end');
          codeEdited();
        }
      };
    }
    function show(value = true) {
      shown = value;
      panel.hidden = !value;
      editor.classList.toggle('python-view-open', value);
      for (const toggle of editor.querySelectorAll('[data-python-preview]')) toggle.checked = value;
      update();
      if (value && cm)
        requestAnimationFrame(() => {
          if (!disposed) cm.refresh();
        });
    }
    const append = (text) => {
      outputText = (outputText + text).slice(-128000);
      if (!outputFrame)
        outputFrame = requestAnimationFrame(() => {
          outputFrame = 0;
          if (!disposed) {
            output.textContent = outputText;
            output.scrollTop = output.scrollHeight;
          }
        });
    };
    let decoder;
    async function run() {
      if (ownRun || context().isProgramRunning || disposed) return;
      const result = await parseCurrent({ apply: true });
      if (!result || disposed || identity() !== original || source().source !== result.text) return;
      const c = context();
      outputText = '';
      output.textContent = '';
      waiting = false;
      ownRun = true;
      decoder = inputDecoder(append, () => {
        waiting = true;
        update();
        requestAnimationFrame(() => {
          if (!disposed && !stdin.disabled) stdin.focus({ preventScroll: true });
        });
      });
      const runCode=options.examContext?c.runLabReportCode:c.runDiagramCode;
      const ok = runCode?.({
        ...(options.examContext?{labReport:options.examContext}:{}),
        code: result.source,
        language: 'python',
        onOutput: (text) => {
          if (!disposed) decoder.push(text);
        },
        onFinished: () => {
          if (disposed) return;
          decoder.finish();
          ownRun = false;
          waiting = false;
          append('\n[Finished]\n');
          update();
        }
      });
      if (!ok) {
        ownRun = false;
        error = { source: result.text, text: 'Another program is running, or execution is unavailable.' };
      }
      update();
    }
    panel.querySelector('[data-run-python]').onclick = run;
    panel.querySelector('[data-stop-python]').onclick = () => {
      if (ownRun && identity() === original) stopRun();
    };
    panel.querySelector('[data-clear-shell]').onclick = () => {
      outputText = '';
      output.textContent = '';
    };
    panel.querySelector('[data-python-stdin]').onsubmit = (e) => {
      e.preventDefault();
      if (stdin.disabled || identity() !== original) return;
      const sendInput=options.examContext?context().sendLabReportInput:context().sendDiagramInput;
      if (sendInput?.(stdin.value)) {
        stdin.value = '';
        waiting = false;
        update();
      }
    };
    panel.querySelector('[data-close-python]').onclick = () => show(false);
    panel.querySelector('[data-open-python]').onclick = async () => {
      if(options.examContext)return;
      if (context().isProgramRunning) return;
      const result = await parseCurrent({ apply: true });
      if (!result || disposed || source().source !== result.text) return;
      try {
        await options.openIDE(result.source, result.text);
      } catch (e) {
        if (!disposed) {
          error = { source: source().source, text: e.message };
          update();
        }
      }
    };
    const protectDraft = (e) => {
      if (codePending !== null) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', protectDraft);
    const suspend = () => {
      if (!disposed && identity() === original) {
        options.commitFields();
        commit();
      }
    };
    window.addEventListener('pagehide', suspend);
    window.addEventListener('eagle-connection-changed', controls);
    window.addEventListener('eagle-run-state-change', controls);
    window.addEventListener('eagle-context-updated', controls);
    const resize = new ResizeObserver(() => {
      if (!disposed) cm?.refresh();
    });
    resize.observe(panel);
    update();
    if (options.document().pythonDraft !== undefined && !options.readOnly)
      parseTimer = setTimeout(() => parseCurrent(), 100);
    return {
      show,
      changed,
      update,
      commit,
      source: () => {
        options.commitFields();
        commit();
        return source();
      },
      hasPendingCode: () => codePending !== null,
      get shown() {
        return shown;
      },
      dispose() {
        if (ownRun && identity() === original && context().activeRunSource === runSource)
          stopRun();
        disposed = true;
        requestId++;
        requestController?.abort();
        clearTimeout(timer);
        clearTimeout(codeTimer);
        clearTimeout(parseTimer);
        cancelAnimationFrame(outputFrame);
        resize.disconnect();
        window.removeEventListener('beforeunload', protectDraft);
        window.removeEventListener('pagehide', suspend);
        window.removeEventListener('eagle-connection-changed', controls);
        window.removeEventListener('eagle-run-state-change', controls);
        window.removeEventListener('eagle-context-updated', controls);
        cm?.toTextArea();
        panel.remove();
      }
    };
  }
  root.LabDiagramCode = { attach, inputDecoder };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramCode;
})(typeof window === 'object' ? window : globalThis);
