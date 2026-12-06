/* Inline, touch-sized Python parameters and a live source viewer. */
(function (root) {
  'use strict';
  function attach(options) {
    const { canvas, root: editor } = options,
      M = root.LabDiagramModel,
      P = root.LabDiagramProgram,
      esc = M.esc;
    let pending = null,
      editTimer,
      compileTimer,
      disposed = false,
      focusJob = null,
      preview = false,
      result = { source: '', errors: [], lineBlocks: [] },
      syntaxError = null,
      launchMessage = null,
      launching = false,
      menu;
    const panel = document.createElement('aside');
    panel.className = 'diagram-python-view';
    panel.hidden = true;
    panel.setAttribute('aria-label', 'Python code viewer');
    panel.innerHTML =
      '<header><strong>Python code</strong><button type="button" data-open-python>Open in IDE</button><button type="button" data-close-python aria-label="Close Python viewer">×</button></header><p role="status" data-python-status></p><pre tabindex="0" data-python-source></pre><p class="diagram-python-note">Use quotes for strings, True/False for booleans, and brackets for lists. Opening in the IDE creates a Home file; existing files are preserved.</p>';
    editor.append(panel);
    const get = () => options.document(),
      catalog = () => M.catalog();
    function draft() {
      const d = M.clone(get());
      if (pending) apply(d, pending);
      return d;
    }
    function apply(d, edit) {
      const n = d.nodes.find((n) => n.id === edit.id);
      if (!n) return;
      P.migrate(n, catalog());
      if (edit.key === 'source' && n.program.source !== undefined) n.program.source = edit.value;
      else n.program.values[edit.key] = edit.value;
    }
    function commit() {
      clearTimeout(editTimer);
      if (!pending || disposed) return;
      const edit = pending;
      pending = null;
      const active = document.activeElement;
      if (active?.dataset.programField)
        focusJob = {
          id: active.dataset.programNode,
          key: active.dataset.programField,
          start: active.selectionStart,
          end: active.selectionEnd
        };
      options.mutate((d) => apply(d, edit));
    }
    function update() {
      if (disposed) return;
      clearTimeout(compileTimer);
      result = P.compile(draft(), catalog());
      if (syntaxError && syntaxError.source !== result.source) syntaxError = null;
      if (launchMessage && launchMessage.source !== result.source) launchMessage = null;
      panel.querySelector('[data-python-status]').textContent =
        launchMessage?.text ||
        syntaxError?.text ||
        (result.errors.length
          ? result.errors
              .map((e) => e.message)
              .slice(0, 4)
              .join(' · ')
          : result.blocks
            ? 'Ready to open in the IDE'
            : 'Add Python blocks to start');
      const pre = panel.querySelector('[data-python-source]');
      pre.replaceChildren();
      result.source.split('\n').forEach((line, i) => {
        const span = document.createElement('span');
        span.textContent = line || ' ';
        span.dataset.pythonLine = String(i + 1);
        if (result.lineBlocks[i] === options.selected()) span.className = 'is-current';
        pre.append(span);
      });
      panel.querySelector('[data-open-python]').disabled =
        launching || !!result.errors.length || !result.blocks || !!syntaxError;
    }
    const changed = () => {
      clearTimeout(compileTimer);
      compileTimer = setTimeout(update, 80);
    };
    function show(value = true) {
      preview = value;
      panel.hidden = !value;
      editor.classList.toggle('python-view-open', value);
      if (value) options.overview?.();
      for (const toggle of editor.querySelectorAll('[data-python-preview]')) toggle.checked = value;
      update();
    }
    panel.querySelector('[data-close-python]').onclick = () => show(false);
    panel.querySelector('[data-open-python]').onclick = async () => {
      if (launching) return;
      commit();
      update();
      if (result.errors.length || !result.blocks) return;
      const button = panel.querySelector('[data-open-python]');
      button.disabled = true;
      launching = true;
      launchMessage = null;
      const identity = JSON.stringify(root.LabReportContent.headers(true)),
        source = result.source;
      try {
        const response = await fetch('/api/lab-diagrams/python/check', {
          method: 'POST',
          headers: { ...root.LabReportContent.headers(true), 'Content-Type': 'application/json' },
          body: JSON.stringify({ source }),
          signal: AbortSignal.timeout(15000)
        });
        const data = await response.json();
        if (disposed || identity !== JSON.stringify(root.LabReportContent.headers(true))) return;
        if (P.compile(draft(), catalog()).source !== source)
          throw Error('Your blocks changed. Open the updated program again.');
        if (!response.ok || !data.ok) throw Error(data.error || 'The program could not be checked');
        if (!data.data.valid) {
          syntaxError = { source, text: 'Line ' + data.data.line + ': ' + data.data.message };
          panel.querySelector('[data-python-status]').textContent =
            'Line ' + data.data.line + ': ' + data.data.message;
          return;
        }
        await options.openIDE(source);
      } catch (error) {
        if (!disposed) launchMessage = { source: P.compile(draft(), catalog()).source, text: error.message };
      } finally {
        launching = false;
        if (!disposed) update();
      }
    };
    function choose(parent, key) {
      let level = options.level?.() || 'basic';
      commit();
      menu?.remove();
      menu = document.createElement('div');
      menu.className = 'diagram-expression-picker';
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-modal', 'true');
      menu.innerHTML =
        '<div><header><strong>Choose a function or expression</strong><button type="button" data-expression-close aria-label="Close function chooser">×</button></header><div class="program-palette-options"><button type="button" data-expression-level="basic">Basic</button><button type="button" data-expression-level="advanced">Advanced</button></div><input type="search" data-expression-search placeholder="input, int, variable…" aria-label="Find a function"><div data-expression-options></div></div>';
      editor.append(menu);
      const list = menu.querySelector('[data-expression-options]'),
        search = menu.querySelector('input');
      const render = () => {
        const q = search.value.toLowerCase();
        list.innerHTML = Object.entries(catalog())
          .filter(
            ([k, s]) =>
              s.code?.expression &&
              (level === 'advanced' || s.code.basic) &&
              (s.label + ' ' + k).toLowerCase().includes(q)
          )
          .map(
            ([k, s]) =>
              `<button type="button" data-expression-kind="${k}">${esc(s.code.name || s.label)}</button>`
          )
          .join('');
      };
      search.oninput = render;
      render();
      search.focus();
      menu.querySelector('[data-expression-close]').onclick = () => {
        menu.remove();
        menu = null;
      };
      menu.onkeydown = (e) => {
        if (e.key === 'Tab') {
          const controls = [...menu.querySelectorAll('button,input')];
          if (e.shiftKey && document.activeElement === controls[0]) {
            e.preventDefault();
            controls.at(-1).focus();
          } else if (!e.shiftKey && document.activeElement === controls.at(-1)) {
            e.preventDefault();
            controls[0].focus();
          }
        }
        if (e.key === 'Escape') {
          e.stopImmediatePropagation();
          menu.remove();
          menu = null;
        }
      };
      menu.onclick = (e) => {
        const filter = e.target.closest('[data-expression-level]');
        if (filter) {
          level = filter.dataset.expressionLevel;
          render();
          return;
        }
        const choice = e.target.closest('[data-expression-kind]');
        if (!choice) return;
        const kind = choice.dataset.expressionKind;
        menu.remove();
        menu = null;
        let identity;
        options.mutate((d) => {
          const n = d.nodes.find((n) => n.id === parent);
          identity = P.nest(d, n, key, kind, catalog(), M.id()).id;
        });
        if (identity) options.focusBlock(identity);
      };
    }
    function render(view) {
      canvas.querySelector('.diagram-program-fields')?.remove();
      if (disposed || !canvas.clientWidth) return;
      const layer = document.createElement('div');
      layer.className = 'diagram-program-fields';
      canvas.append(layer);
      const d = get();
      P.layout(d, catalog());
      const scale = canvas.clientWidth / view.w;
      for (const n of d.nodes.filter((n) => n.program && P.is(n, catalog()))) {
        const g = P.size(n);
        if (!g || n.x + g.w < view.x || n.y + g.h < view.y || n.x > view.x + view.w || n.y > view.y + view.h)
          continue;
        const form = document.createElement('div');
        form.className = 'diagram-program-form';
        form.dataset.programOwner = n.id;
        Object.assign(form.style, {
          left: (n.x - view.x) * scale + 'px',
          top: (n.y - view.y) * scale + 'px',
          width: g.w + 'px',
          height: g.h + 'px',
          transform: 'scale(' + scale + ')'
        });
        const readonly = options.readOnly ? 'disabled' : '';
        let html = `<div class="program-header-actions"><button type="button" data-block-code title="View this program's Python">Code</button>${catalog()[n.kind].code?.args || catalog()[n.kind].code?.fields?.some((f) => f.advanced) ? `<button type="button" data-block-details ${readonly} title="More parameters and options" aria-label="More block options">⋯</button>` : ''}${catalog()[n.kind].code?.args ? `<button type="button" data-add-argument ${readonly} aria-label="Add argument">＋</button><button type="button" data-remove-argument ${readonly} aria-label="Remove last argument">−</button>` : ''}</div>`;
        for (const row of g.rows) {
          const f = row.field,
            child = row.child;
          if (child) {
            html += `<button class="program-unplug" style="left:70px;top:${row.y + 8}px" type="button" data-unplug="${child.id}" ${readonly} title="Detach this expression">↗</button>`;
            continue;
          }
          const current =
            pending?.id === n.id && pending.key === f.key
              ? pending.value
              : f.key === 'source' && n.program.source !== undefined
                ? n.program.source
                : n.program.values[f.key] || '';
          const attrs = `data-program-field="${esc(f.key)}" data-program-node="${n.id}" aria-label="${esc((catalog()[n.kind].code?.name || catalog()[n.kind].label) + ' · ' + f.label)}" ${readonly}`;
          const style = `left:96px;top:${row.y + 4}px;width:${g.w - (f.multiline || f.options || f.acceptExpression === false ? 108 : 151)}px;height:${row.h - 10}px`;
          if (f.options)
            html += `<select class="program-inline-input" style="${style}" ${attrs}>${f.options.map((v) => `<option value="${esc(v)}" ${v === (current || f.options[0]) ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
          else if (f.multiline)
            html += `<textarea class="program-inline-input" style="${style}" ${attrs} placeholder="${esc(f.placeholder || 'Python code')}">${esc(current)}</textarea>`;
          else
            html += `<input class="program-inline-input" style="${style}" ${attrs} value="${esc(current)}" placeholder="${esc(f.placeholder || f.label)}" autocomplete="off" spellcheck="false">${f.acceptExpression === false ? '' : `<button type="button" class="program-add-function" style="left:${g.w - 49}px;top:${row.y + 5}px" data-add-function="${f.key}" ${readonly} title="Put a function or expression in this box" aria-label="Add function to ${esc(f.label)}">ƒ＋</button>`}`;
        }
        form.innerHTML = html;
        form.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          const field = e.target.closest('[data-program-field]');
          if (field && scale < 0.75) {
            e.preventDefault();
            options.focusBlock(n.id);
            canvas
              .querySelector(
                `[data-program-node="${n.id}"][data-program-field="${field.dataset.programField}"]`
              )
              ?.focus({ preventScroll: true });
          }
        });
        form.addEventListener('wheel', (e) => {
          if (
            e.target.tagName === 'TEXTAREA' &&
            e.target.scrollHeight > e.target.clientHeight &&
            !e.ctrlKey &&
            !e.metaKey
          )
            e.stopPropagation();
        });
        form.addEventListener('input', (e) => {
          const input = e.target.closest('[data-program-field]');
          if (!input) return;
          if (pending && (pending.id !== n.id || pending.key !== input.dataset.programField)) commit();
          pending = { id: n.id, key: input.dataset.programField, value: input.value };
          clearTimeout(editTimer);
          editTimer = setTimeout(commit, 650);
          changed();
        });
        form.addEventListener('focusin', (e) => {
          const field = e.target.closest('[data-program-field]');
          if (field && pending && (pending.id !== n.id || pending.key !== field.dataset.programField))
            commit();
        });
        form.addEventListener('change', (e) => {
          if (e.target.tagName === 'SELECT') commit();
        });
        form.addEventListener('click', (e) => {
          const button = e.target.closest('button');
          if (!button) return;
          if (button.hasAttribute('data-block-code')) {
            options.select(n.id);
            show();
            return;
          }
          if (button.dataset.addFunction) {
            choose(n.id, button.dataset.addFunction);
            return;
          }
          commit();
          options.mutate((doc) => {
            const node = doc.nodes.find((v) => v.id === n.id);
            if (button.hasAttribute('data-block-details')) node.program.details = !node.program.details;
            if (button.hasAttribute('data-add-argument'))
              node.program.argCount = Math.min(16, node.program.argCount + 1);
            if (button.hasAttribute('data-remove-argument')) {
              const key = 'arg' + (node.program.argCount - 1);
              const keys = [
                key,
                'default' + (node.program.argCount - 1),
                'type' + (node.program.argCount - 1),
                'argName' + (node.program.argCount - 1)
              ];
              if (keys.some((k) => P.children(doc, node, k).length))
                throw Error('Detach the expression in the last argument first');
              node.program.argCount = Math.max(0, node.program.argCount - 1);
              keys.forEach((k) => delete node.program.values[k]);
            }
            if (button.dataset.unplug) {
              const child = doc.nodes.find((v) => v.id === button.dataset.unplug);
              delete child.program.parent;
              delete child.program.slot;
              child.x = node.x + g.w + 32;
              child.y = node.y;
            }
          });
        });
        layer.append(form);
      }
      if (focusJob) {
        const job = focusJob;
        focusJob = null;
        const field = layer.querySelector(`[data-program-node="${job.id}"][data-program-field="${job.key}"]`);
        if (field) {
          field.focus({ preventScroll: true });
          try {
            field.setSelectionRange(job.start, job.end);
          } catch {}
        }
      }
      changed();
    }
    update();
    return {
      render,
      commit,
      changed,
      show,
      get shown() {
        return preview;
      },
      source: () => {
        commit();
        update();
        return result;
      },
      dispose() {
        disposed = true;
        clearTimeout(editTimer);
        clearTimeout(compileTimer);
        menu?.remove();
        panel.remove();
      }
    };
  }
  root.LabDiagramProgramUI = { attach };
})(window);
