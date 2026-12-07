/* Fullscreen, pointer/keyboard diagram editing; the server iframe stays mounted. */
(function () {
  'use strict';
  const M = window.LabDiagramModel,
    esc = M.esc;
  let active = null,
    library = null;
  const auth = () => JSON.stringify(window.LabReportContent.headers(true));
  async function api(url, options = {}) {
    const original = auth(),
      response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
        ...options,
        headers: {
          ...window.LabReportContent.headers(true),
          ...(options.body ? { 'Content-Type': 'application/json' } : {})
        }
      });
    const result = await response.json();
    if (original !== auth()) throw Error('Account changed. Reopen the diagram menu.');
    if (!response.ok || !result.ok) {
      const e = Error(result.error || 'Diagram request failed');
      e.current = result.data;
      e.status = response.status;
      throw e;
    }
    return result.data;
  }
  function download(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const endpointOptions = () =>
    ['none', 'dot', 'arrow', 'square', 'rj45', 'fiber', 'usb', 'sata', 'power', 'atx', 'fan', 'hdmi']
      .map(
        (v) =>
          `<option value="${v}">${{ rj45: 'RJ45', fiber: 'LC fiber', usb: 'USB', sata: 'SATA', power: 'IEC power', atx: 'ATX power', fan: '4-pin fan', hdmi: 'HDMI' }[v] || v}</option>`
      )
      .join('');
  async function open(options = {}) {
    const openingAuth = auth();
    const diagramContext = window.EagleLab?.diagramContext?.() || {};
    const classId = options.classId || diagramContext.classId || '';
    let codeOnly = options.examContext ? false : !!diagramContext.codeOnly;
    if (classId && !options.examContext) {
      try {
        const settings = await api(
          '/api/eagle-lab/classes/' + encodeURIComponent(classId) + '/diagram-settings'
        );
        codeOnly = !!settings.code_only;
      } catch {}
    }
    await M.ready();
    if (openingAuth !== auth() || (options.isCurrent && !options.isCurrent())) return;
    if (active) {
      await active.done();
      if (active) return;
    }
    if (openingAuth !== auth() || (options.isCurrent && !options.isCurrent())) return;
    await M.prepare(options.document || M.empty());
    if (openingAuth !== auth() || (options.isCurrent && !options.isCurrent())) return;
    let doc = M.normalize(options.document || M.empty()),
      starter = M.clone(options.starter || M.empty());
    if (codeOnly && !doc.nodes.length && !options.readOnly) {
      doc.nodes.push(M.make('py_program', 100, 100));
      doc = M.normalize(doc);
    }
    const original = auth(),
      root = document.createElement('section');
    root.className = 'lab-diagram-editor' + (options.examContext?' diagram-exam-response':'')+(options.reviewLayer?' diagram-exam-review':'') + (codeOnly ? ' diagram-code-only' : '');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', options.title || 'Simulator');
    root.innerHTML = `<header class="diagram-header"><div><span class="lab-report-eyebrow">THE LAB · SIMULATOR</span><h1>${esc(options.title || 'Untitled diagram')}</h1></div><span data-diagram-status role="status" aria-live="polite"></span><button type="button" class="btn secondary" data-export-json>Download backup</button><button type="button" class="btn secondary" data-export-png>Save as PNG</button><button type="button" class="btn secondary" data-export-svg>Export SVG</button>${options.saveCopy ? '<button type="button" class="btn secondary" data-save-copy>Save a copy</button>' : ''}<button type="button" class="btn run" data-diagram-done>Done</button></header>
      <div class="diagram-toolbar" role="toolbar" aria-label="Diagram controls"><button type="button" data-tool="select" aria-pressed="true">Select / move</button><button type="button" data-tool="pan">Pan</button><button type="button" data-tool="wire">Wire / line</button><button type="button" data-tool="fence" title="Draw a labeled fence behind related elements (F)">Fence</button><button type="button" data-finish-wire hidden>Finish line here</button><button type="button" data-cancel-wire hidden>Cancel line</button><button type="button" data-wire-detail aria-pressed="false" title="Show individual strands in shared cable routes">Detailed wiring</button><button type="button" data-code-viewer>Code viewer</button><button type="button" data-undo>Undo</button><button type="button" data-redo>Redo</button><button type="button" data-delete>Delete</button>${options.starter ? '<button type="button" data-reset>Reset to starting diagram</button>' : ''}<button type="button" data-zoom-out aria-label="Zoom out">−</button><button type="button" data-fit>Fit diagram</button><button type="button" data-zoom-in aria-label="Zoom in">+</button><button type="button" data-toggle-palette aria-expanded="true">Symbols</button><button type="button" data-toggle-inspector aria-expanded="true">Properties</button><button type="button" data-retry>Save now</button>${!options.readOnly ? '<details class="diagram-saved-picker"><summary>My diagrams</summary><div><select data-saved-copy aria-label="Saved diagram to copy"></select><button type="button" data-load-copy>Use as copy</button><span data-copy-error role="status"></span></div></details>' : ''}</div>
      <div class="diagram-layout"><aside class="diagram-palette" aria-label="Diagram symbols"><label>Find a symbol<input type="search" data-symbol-search placeholder="CPU, rack, loop…"></label><div data-symbols></div></aside><div class="diagram-canvas" tabindex="0" role="group" aria-label="Diagram canvas. Drag shapes to move; use arrow keys to nudge. Tap two connectors to wire. Pinch or use zoom controls."></div><aside class="diagram-inspector" aria-label="Selected element properties"></aside></div><footer class="diagram-help">Drag symbols from the menu or click to add. Tap a port to start wiring. Python blocks snap into stacks. Use Wire / line for bends. Wheel to zoom; middle mouse to pan. Touch: drag empty canvas and pinch to zoom. Delete removes the selection. Ctrl/⌘ Z undoes.</footer>`;
    document.body.append(root);
    if (codeOnly) {
      root.querySelector('[data-wire-detail]').hidden = true;
      root.querySelector('[data-symbol-search]').placeholder = 'print, variable, if…';
      root.querySelector('.diagram-help').textContent =
        'Use parameter boxes or edit Python in Code viewer. Follow-up buttons add related blocks. Run and use the Shell here, or Open in IDE. Drag the canvas to pan; pinch or wheel to zoom.';
    }
    const $ = (s) => root.querySelector(s),
      canvas = $('.diagram-canvas'),
      inspector = $('.diagram-inspector'),
      status = $('[data-diagram-status]');
    const suspended = [
      ...document.querySelectorAll(
        '.lab-report-overlay,.lab-section-editor,.lab-report-grading,.lab-diagram-library,.eagle-lab-workspace,.lab-exam-dashboard'
      )
    ].map((el) => ({ el, inert: el.inert }));
    suspended.forEach(({ el }) => (el.inert = true));
    const disposeDocument = window.LabReportContent.documentView(root);
    let selected = '',
      selectedBend = null,
      tool = 'select',
      autoWiring = false,
      wireCursor = null,
      draftWire = null,
      reconnect = null,
      snapPreview = null,
      moveFrame = 0,
      queuedMove = null,
      view = { x: 0, y: 0, w: 1200, h: 800 },
      timer,
      version = 0,
      saved = 0,
      chain = Promise.resolve(),
      closing = false,
      disposed = false,
      history = [],
      future = [],
      drag = null,
      pinch = null,
      fenceDraft = null,
      lastWireTap = null,
      lastBendTime = 0,
      wireView = 'clean',
      hoverWire = '',
      traceSignature = '',
      hoverRoutes = new Map();
    let programUI,
      programLevel = 'basic',
      programReading = true;
    let releaseExamSurface;
    let propertyTimer,
      propertyJob = null;
    let patchEditor = null;
    function commitProperty() {
      if (patchEditor) commitPatchLabel();
      programUI?.commit();
      clearTimeout(propertyTimer);
      const job = propertyJob;
      propertyJob = null;
      job?.();
    }
    const pointers = new Map(),
      readOnly = !!options.readOnly;
    // WebKit can retarget the compatibility click after a canvas redraw.
    let canvasTouchClick = 0;
    root.addEventListener(
      'pointerdown',
      () => {
        canvasTouchClick = 0;
      },
      true
    );
    root.addEventListener(
      'click',
      (event) => {
        if (
          canvasTouchClick &&
          !canvas.contains(event.target) &&
          performance.now() - canvasTouchClick < 500 &&
          event.detail !== 0
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
          canvasTouchClick = 0;
        }
      },
      true
    );
    const style = {
      color: '#2563eb',
      width: 1,
      pattern: 'solid',
      color2: '#ffffff',
      dash: 'solid',
      start: 'none',
      end: 'arrow',
      label: '',
      autoColor: true
    };
    function message(text) {
      status.textContent = text;
      status.title = text;
    }
    function changed() {
      version++;
      options.onChange?.(M.clone(doc));
      clearTimeout(timer);
      message(readOnly ? 'Read-only diagram' : 'Unsaved');
      if (!readOnly) timer = setTimeout(flush, 650);
      render();
    }
    function mutate(fn, { keepSource = false } = {}) {
      commitProperty();
      if (readOnly) return;
      const before = JSON.stringify(doc),
        previousProgram = window.LabDiagramProgram.signature(doc);
      try {
        fn();
        if (!keepSource && previousProgram !== window.LabDiagramProgram.signature(doc))
          delete doc.pythonDraft;
        doc = M.normalize(doc);
        if (JSON.stringify(doc) !== before) {
          history.push(before);
          if (history.length > 20) history.shift();
          future = [];
          changed();
        }
        return true;
      } catch (e) {
        doc = JSON.parse(before);
        message(e.message);
        render();
        return false;
      }
    }
    function flush() {
      commitProperty();
      clearTimeout(timer);
      if (readOnly || version === saved) return chain;
      const snapshot = M.clone(drag?.before ? JSON.parse(drag.before) : doc),
        v = version;
      chain = chain.then(async () => {
        if (disposed || original !== auth()) return false;
        try {
          message('Saving…');
          if (options.save && (await options.save(snapshot)) === false)
            throw Error(
              'The report could not save. Your diagram is retained here; retry or download a backup.'
            );
          saved = v;
          message(saved === version ? options.savedMessage || 'Saved' : 'Unsaved');
          return true;
        } catch (e) {
          message(e.message);
          return false;
        }
      });
      return chain;
    }
    async function done() {
      if (closing) return;
      if (drag?.before) {
        doc = JSON.parse(drag.before);
        drag = null;
        snapPreview = null;
      }
      commitProperty();
      if (programUI?.hasPendingCode?.()) {
        message('Keep this view open and shorten the Python draft so it can save.');
        return;
      }
      closing = true;
      $('[data-diagram-done]').disabled = true;
      try {
        if (!readOnly) {
          if (version === 0) {
            options.onChange?.(M.clone(doc));
            version++;
          }
          const okay = await flush();
          if ((!okay || saved !== version) && !options.keepLocalOnDone) return;
        }
        const successful = readOnly || saved === version;
        dispose();
        options.onDone?.(M.clone(doc), successful);
      } finally {
        closing = false;
        if (root.isConnected) $('[data-diagram-done]').disabled = false;
      }
    }
    async function openProgramIDE(source, expectedSource = source) {
      commitProperty();
      const ctx = window.EagleIDE?.getContext?.();
      if (!ctx?.createDiagramPython || !ctx.canAccessIDE)
        throw Error('The IDE is not available for this account.');
      if (!readOnly && (await flush()) === false)
        throw Error('Save your diagram before opening its program.');
      const snapshot = M.clone(doc),
        path = await ctx.createDiagramPython(source, options.title || 'Diagram');
      if (original !== auth() || disposed) return;
      if (programUI.source().source !== expectedSource)
        throw Error('Your blocks changed while the file saved. Open the updated program again.');
      await done();
      if (root.isConnected) throw Error('The diagram is not saved yet. Retry after it saves.');
      const background = document.querySelector('.app-shell'),
        previousInert = background?.inert;
      const layers = [
        ...document.querySelectorAll(
          '.lab-report-overlay,.lab-section-editor,.lab-report-grading,.lab-diagram-library,.eagle-lab-workspace,.lab-exam-dashboard'
        )
      ].map((el) => ({ el, hidden: el.hidden, inert: el.inert }));
      const modes = ['wiki-mode', 'eagle-lab-mode', 'external-tool-mode'],
        previousModes = modes.filter((c) => document.body.classList.contains(c)),
        previousURL = location.pathname + location.search + location.hash;
      const restore = () => {
        for (const item of layers)
          if (item.el.isConnected) {
            item.el.hidden = item.hidden;
            item.el.inert = item.inert;
          }
        if (background) background.inert = previousInert;
        document.body.classList.remove(...modes);
        document.body.classList.add(...previousModes);
        window.history.pushState({}, '', previousURL);
      };
      layers.forEach(({ el }) => {
        el.hidden = true;
        el.inert = true;
      });
      if (background) background.inert = false;
      const bar = document.createElement('button');
      bar.type = 'button';
      bar.className = 'diagram-return-to-blocks';
      bar.textContent = 'Return to blocks';
      const cleanup = () => {
        bar.remove();
        window.removeEventListener('eagle-context-updated', onContext);
      };
      const onContext = () => {
        if (original !== auth()) cleanup();
      };
      try {
        if (window.WikiReader?.showIDE(true) === false) throw Error('The IDE is not currently available.');
        if(!ctx.guestWorkspace)await ctx.openWorkspacePath(path);
        if (original !== auth()) return;
        if (!ctx.guestWorkspace && ctx.getCurrentFile()?.path !== path)
          throw Error('The Python file is saved in Home but could not open. Reconnect and try again.');
        document.body.append(bar);
        window.addEventListener('eagle-context-updated', onContext);
        bar.onclick = async () => {
          bar.disabled = true;
          try {
            if ((await window.EagleIDE.getContext().saveCurrentFile()) === false)
              throw Error('Save the IDE file before returning.');
            if (original !== auth()) return;
            cleanup();
            restore();
            await open({ ...options, document: snapshot });
          } catch (e) {
            bar.disabled = false;
            bar.textContent = 'Could not return: ' + e.message;
            if (!bar.isConnected) document.body.append(bar);
          }
        };
      } catch (error) {
        cleanup();
        if (original === auth()) {
          restore();
          await open({ ...options, document: snapshot, savedMessage: error.message });
        }
        throw error;
      }
    }
    function dispose() {
      cancelPaletteDrag();
      programUI?.dispose();
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      cancelAnimationFrame(moveFrame);
      queuedMove = null;
      clearTimeout(propertyTimer);
      propertyJob = null;
      releaseExamSurface?.();
      root.remove();
      resize.disconnect();
      disposeDocument?.();
      suspended.forEach(({ el, inert }) => {
        if (el.isConnected) el.inert = inert;
      });
      window.removeEventListener('eagle-context-updated', contextChanged);
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('keydown', key, true);
      active = null;
      options.onDispose?.();
    }
    function contextChanged() {
      if (original !== auth()) dispose();
    }
    function unload(e) {
      commitProperty();
      if (version !== saved) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    window.addEventListener('eagle-context-updated', contextChanged);
    window.addEventListener('beforeunload', unload);
    const screenPoint = (e) => {
      const box = canvas.getBoundingClientRect();
      return {
        x: view.x + ((e.clientX - box.left) * view.w) / box.width,
        y: view.y + ((e.clientY - box.top) * view.h) / box.height
      };
    };
    const clamp = (p) => ({
      x: Math.round(Math.max(-M.coordinateLimit, Math.min(M.coordinateLimit, p.x))),
      y: Math.round(Math.max(-M.coordinateLimit, Math.min(M.coordinateLimit, p.y)))
    });
    function fit() {
      const b = M.bounds(doc),
        box = canvas.getBoundingClientRect();
      view = { x: b.x - 30, y: b.y - 30, w: b.w + 60, h: ((b.w + 60) * box.height) / Math.max(1, box.width) };
      if (view.h < b.h + 60) {
        view.h = b.h + 60;
        view.w = (view.h * box.width) / Math.max(1, box.height);
      }
      render();
    }
    function zoom(factor, p = { x: view.x + view.w / 2, y: view.y + view.h / 2 }) {
      const w = Math.max(180, Math.min(M.coordinateLimit * 2.1, view.w * factor)),
        f = w / view.w;
      view = { x: p.x - (p.x - view.x) * f, y: p.y - (p.y - view.y) * f, w, h: view.h * f };
      render();
    }
    function render() {
      hoverRoutes.clear();
      const before = canvas.querySelector('svg'),
        focus = before?.contains(document.activeElement)
          ? {
              ...document.activeElement.dataset,
              wire: document.activeElement.closest('[data-wire]')?.dataset.wire
            }
          : null;
      canvas.innerHTML = M.svg(doc, {
        interactive: true,
        grid: true,
        viewBox: `${view.x} ${view.y} ${view.w} ${view.h}`,
        unitsPerPixel: view.w / Math.max(1, canvas.clientWidth),
        selectedWire: selected,
        wireView
      });
      const svg = canvas.querySelector('svg');
      root.classList.toggle(
        'program-dragging',
        !!(drag?.moved && doc.nodes.find((n) => n.id === drag.node)?.program)
      );
      if (drag?.node) {
        const moving = doc.nodes.find((n) => n.id === drag.node);
        if (moving?.program)
          for (const n of [moving, ...window.LabDiagramProgram.descendants(doc, moving)]) {
            const node = svg.querySelector(`[data-node="${n.id}"]`);
            if (node) {
              node.dataset.programDragged = '';
              svg.append(node);
            }
          }
      }
      if (snapPreview?.marker) {
        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        for (const [key, value] of Object.entries({
          x: snapPreview.marker.x,
          y: snapPreview.marker.y,
          width: snapPreview.marker.w,
          height: snapPreview.marker.h,
          fill: '#28a78d',
          opacity: '.65',
          rx: 3,
          'pointer-events': 'none',
          'data-program-drop': ''
        }))
          marker.setAttribute(key, value);
        svg.append(marker);
      }
      programUI?.render(view);
      $('[data-code-viewer]').disabled = readOnly && !doc.nodes.some((n) => M.isProgram(n));
      canvas.dataset.canvasTool = tool;
      svg.setAttribute('preserveAspectRatio', 'none');
      const n = doc.nodes.find((n) => n.id === selected),
        w = doc.wires.find((w) => w.id === selected);
      if (n) {
        const s = M.size(n),
          rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        for (const [k, v] of Object.entries({
          x: n.x - 5,
          y: n.y - 5,
          width: s.w + 10,
          height: s.h + 10,
          fill: 'none',
          stroke: '#0ea5e9',
          'stroke-width': 2,
          'pointer-events': 'none'
        }))
          rect.setAttribute(k, v);
        svg.append(rect);
      }
      if (n && (n.kind === 'rack' || M.catalog()[n.kind].rackSize)) {
        const left = Math.max(
          8,
          Math.min(canvas.clientWidth - 180, ((n.x - view.x) * canvas.clientWidth) / view.w)
        );
        const top = Math.max(
          8,
          Math.min(canvas.clientHeight - 52, ((n.y - view.y) * canvas.clientHeight) / view.h - 52)
        );
        canvas.insertAdjacentHTML(
          'beforeend',
          `<div class="diagram-context-tools" style="left:${left}px;top:${top}px" role="group" aria-label="Equipment view"><button type="button" data-equipment-view="front" aria-pressed="${n.view === 'front'}">Front</button><button type="button" data-equipment-view="rear" aria-pressed="${n.view === 'rear'}">Back</button></div>`
        );
      }
      const handle = (x, y, attribute, owner, title) => {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute(attribute, owner);
        g.innerHTML = `<title>${title}</title><circle cx="${x}" cy="${y}" r="9" fill="#fff" stroke="#1283b7" stroke-width="2"/>`;
        svg.append(g);
      };
      if (n && !readOnly && n.kind === 'fence')
        handle(n.x + M.size(n).w, n.y + M.size(n).h, 'data-fence-resize', n.id, 'Drag to resize the fence');
      if (n && !readOnly && n.kind === 'text') {
        const size = M.size(n);
        handle(n.x + size.w, n.y + size.h, 'data-text-resize', n.id, 'Drag to resize text');
        handle(
          n.x + size.w / 2,
          n.y - 30,
          'data-text-rotate',
          n.id,
          'Drag to rotate text. Shift snaps to 15 degrees.'
        );
      }
      if (fenceDraft) {
        const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        for (const [k, v] of Object.entries({
          x: fenceDraft.x,
          y: fenceDraft.y,
          width: fenceDraft.w,
          height: fenceDraft.h,
          fill: '#308ac4',
          'fill-opacity': '.08',
          stroke: '#308ac4',
          'stroke-width': 2,
          'stroke-dasharray': '8 6',
          'pointer-events': 'none'
        }))
          r.setAttribute(k, v);
        svg.append(r);
      }
      if (w && !readOnly)
        w.bends.forEach((p, i) => {
          const scale = view.w / Math.max(1, canvas.clientWidth),
            g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          g.dataset.bend = i;
          g.dataset.wire = w.id;
          g.setAttribute('tabindex', '0');
          g.setAttribute('role', 'button');
          g.setAttribute('aria-label', 'Move bend ' + (i + 1));
          const chosen = selectedBend?.wire === w.id && selectedBend.index === i;
          g.setAttribute('aria-pressed', String(chosen));
          g.innerHTML = `<circle cx="${p.x}" cy="${p.y}" r="${6 * scale}" fill="${chosen ? '#ffcf78' : '#f4fbff'}" stroke="#186ba7" stroke-width="2" vector-effect="non-scaling-stroke"/><circle data-bend-hit="" cx="${p.x}" cy="${p.y}" r="${12 * scale}" fill="transparent"/>${chosen ? `<g data-delete-bend="${i}" data-wire="${w.id}" role="button" tabindex="0" aria-label="Delete bend ${i + 1}" transform="translate(${p.x + 17 * scale} ${p.y - 17 * scale}) scale(${scale})"><circle r="11" fill="#fff8f9" stroke="#ba243b" stroke-width="1.4"/><path d="M-4-4L4 4M4-4L-4 4" stroke="#c42f45" stroke-width="2.2" stroke-linecap="round"/></g>` : ''}`;
          svg.append(g);
        });
      if (draftWire) {
        const p = M.point(doc, draftWire.from),
          c = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        c.dataset.wirePreview = '';
        c.setAttribute(
          'points',
          [p, ...draftWire.bends, ...(wireCursor ? [wireCursor] : [])].map((p) => p.x + ',' + p.y).join(' ')
        );
        c.setAttribute('fill', 'none');
        c.setAttribute('stroke', '#e87924');
        c.setAttribute('stroke-width', '3');
        svg.append(c);
      }
      $('[data-finish-wire]').hidden = !draftWire?.bends.length;
      $('[data-cancel-wire]').hidden = !draftWire && !reconnect;
      $('[data-undo]').disabled = readOnly || !history.length;
      $('[data-redo]').disabled = readOnly || !future.length;
      $('[data-delete]').disabled = readOnly || !selected;
      if (focus?.node)
        svg.querySelector(`[data-node="${CSS.escape(focus.node)}"]`)?.focus({ preventScroll: true });
      else if (focus?.port)
        svg
          .querySelector(`[data-owner="${CSS.escape(focus.owner)}"][data-port="${CSS.escape(focus.port)}"]`)
          ?.focus({ preventScroll: true });
      else if (focus?.bend !== undefined)
        svg
          .querySelector(`[data-wire="${CSS.escape(focus.wire)}"][data-bend="${focus.bend}"]`)
          ?.focus({ preventScroll: true });
      else if (focus?.wireEnd)
        svg
          .querySelector(`[data-wire="${CSS.escape(focus.wire)}"] [data-wire-end="${focus.wireEnd}"]`)
          ?.focus({ preventScroll: true });
      else if (focus?.wire)
        svg.querySelector(`[data-wire="${CSS.escape(focus.wire)}"]`)?.focus({ preventScroll: true });
      else if (focus?.electricalToggle)
        svg
          .querySelector(`[data-electrical-toggle="${CSS.escape(focus.electricalToggle)}"]`)
          ?.focus({ preventScroll: true });
      traceSignature = '';
      applyTrace();
    }
    function select(identity) {
      commitProperty();
      selectedBend = null;
      hoverWire = '';
      selected = identity;
      properties();
      render();
    }
    function deleteBend(wire, index) {
      lastBendTime = performance.now();
      mutate(() =>
        M.wireTools.removeBend(
          doc.wires.find((w) => w.id === wire),
          Number(index)
        )
      );
      selectedBend = null;
      properties();
      render();
    }
    function attachProperties() {
      inspector.querySelector('[data-electrical-action]')?.addEventListener('click', () => {
        mutate(() => M.electrical.toggle(doc, selected));
        properties();
      });
      inspector.querySelectorAll('[data-property]').forEach((input) => {
        const apply = (refresh = true) => {
          const key = input.dataset.property,
            value =
              input.type === 'checkbox'
                ? input.checked
                : input.type === 'number'
                  ? Number(input.value)
                  : input.value;
          mutate(() => {
            const n = doc.nodes.find((n) => n.id === selected) || doc.wires.find((n) => n.id === selected);
            if (n) {
              if (key === 'inputs' || key === 'outputs') {
                const pins = value.split('\n').filter(Boolean);
                if (pins.length > 16 || pins.some((v) => v.length > 60))
                  throw Error('Use up to 16 pins, 60 characters each');
                n[key] = pins;
                if (refresh)
                  doc.wires = doc.wires.filter((w) =>
                    [w.from, w.to].every((e) => e.node !== n.id || M.ports(n).some((p) => p.id === e.port))
                  );
              } else if (key === 'autoColor') {
                n.autoColor = value;
                if (value) Object.assign(n, M.wireTools.autoStyle(doc, n));
              } else if (key === 'rackUnits') {
                if (
                  doc.nodes.some(
                    (v) =>
                      v.parent === n.id &&
                      Number(v.slot.slice(1)) + M.catalog()[v.kind].rackSize - 1 > Number(value)
                  )
                )
                  throw Error('Move the equipment that exceeds this rack size first');
                n.rackUnits = Number(value);
                for (const v of doc.nodes.filter((v) => v.parent === n.id))
                  v.y = M.rackPosition(n, Number(v.slot.slice(1)), M.catalog()[v.kind].rackSize).y;
              } else
                n[key] = [
                  'width',
                  'fontSize',
                  'fenceWidth',
                  'fenceHeight',
                  'labelOffsetX',
                  'labelOffsetY',
                  'labelRotation',
                  'amps',
                  'conductors',
                  'watts'
                ].includes(key)
                  ? Number(value)
                  : value;
              if (['color', 'color2', 'pattern'].includes(key) && doc.wires.includes(n)) n.autoColor = false;
            } else {
              style[key] = key === 'width' ? Number(value) : value;
              if (['color', 'color2', 'pattern'].includes(key)) style.autoColor = false;
            }
          });
          if (refresh) properties();
        };
        input.onchange = () => {
          clearTimeout(propertyTimer);
          propertyJob = null;
          apply(true);
        };
        if (input.tagName === 'TEXTAREA')
          input.oninput = () => {
            clearTimeout(propertyTimer);
            propertyJob = () => apply(false);
            message('Unsaved');
            propertyTimer = setTimeout(commitProperty, 180);
          };
      });
      inspector.querySelector('[data-position]')?.addEventListener('click', () =>
        mutate(() => {
          const n = doc.nodes.find((n) => n.id === selected);
          M.move(doc, n, Number($('[name=posX]').value), Number($('[name=posY]').value));
        })
      );
      inspector.querySelector('[data-mount]')?.addEventListener('click', () =>
        mutate(() => {
          const n = doc.nodes.find((n) => n.id === selected),
            p = doc.nodes.find((v) => v.id === $('[name=mountParent]').value);
          if (!p) throw Error('Choose a mounting target');
          if (p.kind === 'us_panel') {
            const target = M.electrical.mount(n, p, Number($('[name=mountSlot]').value));
            M.move(doc, n, target.x, target.y);
          } else if (p.kind === 'rack') {
            const u = Number($('[name=mountSlot]').value);
            if (!Number.isInteger(u) || u < 1 || u > p.rackUnits + 1 - M.catalog()[n.kind].rackSize)
              throw Error('Choose a valid bottom U');
            const pos = M.rackPosition(p, u, M.catalog()[n.kind].rackSize);
            M.move(doc, n, pos.x, pos.y);
          } else {
            const slot = M.catalog().motherboard.mounts.find(
              (v) => v.id === $('[name=mountSlot]').value && v.kind === n.kind
            );
            if (!slot) throw Error('Choose a compatible socket');
            M.move(doc, n, p.x + slot.x, p.y + slot.y);
          }
        })
      );
      inspector.querySelector('[data-explicit-bends]')?.addEventListener('click', () =>
        mutate(() => {
          const w = doc.wires.find((v) => v.id === selected);
          w.bends = M.wireTools.snapBends(M.displayRoute(doc, w).slice(1, -1));
        })
      );
      inspector
        .querySelector('[data-clear-bends]')
        ?.addEventListener('click', () =>
          mutate(() => (doc.wires.find((v) => v.id === selected).bends = []))
        );
      inspector.querySelector('[data-add-bend]')?.addEventListener('click', () =>
        mutate(() => {
          const w = doc.wires.find((w) => w.id === selected),
            ps = M.displayRoute(doc, w),
            longest = ps
              .slice(1)
              .map((p, i) => ({ i, length: Math.hypot(p.x - ps[i].x, p.y - ps[i].y) }))
              .sort((a, b) => b.length - a.length)[0];
          M.wireTools.insertBend(doc, w, {
            x: (ps[longest.i].x + ps[longest.i + 1].x) / 2,
            y: (ps[longest.i].y + ps[longest.i + 1].y) / 2
          });
          properties();
        })
      );
      inspector.querySelector('[data-set-bends]')?.addEventListener('click', () =>
        mutate(() => {
          const w = doc.wires.find((v) => v.id === selected);
          w.bends = $('[name=bends]')
            .value.split('\n')
            .filter((v) => v.trim())
            .map((v) => {
              const a = v.split(',').map(Number);
              if (a.length !== 2 || a.some((v) => !Number.isFinite(v)))
                throw Error('Use one x,y coordinate per line');
              return M.wireTools.snapPoint(clamp({ x: a[0], y: a[1] }));
            });
          w.bends = M.wireTools.snapBends(w.bends);
        })
      );
      inspector.querySelectorAll('[data-reconnect]').forEach(
        (button) =>
          (button.onclick = () => {
            reconnect = button.dataset.reconnect;
            draftWire = null;
            message('Tap a connector or the canvas for the new endpoint.');
            render();
          })
      );
      inspector.querySelector('[data-connect]')?.addEventListener('click', () =>
        mutate(() => {
          const a = $('[name=fromNode]').value,
            b = $('[name=toNode]').value;
          select(
            M.connect(
              doc,
              { node: a, port: $('[name=fromPort]').value },
              { node: b, port: $('[name=toPort]').value },
              style
            ).id
          );
        })
      );
      for (const side of ['from', 'to'])
        inspector.querySelector(`[name=${side}Node]`)?.addEventListener('change', () => {
          const n = doc.nodes.find((n) => n.id === $(`[name=${side}Node]`).value);
          $(`[name=${side}Port]`).innerHTML = n
            ? M.ports(n)
                .map((p) => `<option value="${esc(p.id)}">${esc(p.label)} · ${p.media}</option>`)
                .join('')
            : '';
        });
      if (readOnly)
        inspector
          .querySelectorAll('input,textarea,select,button')
          .forEach((el) => (el.disabled = !el.hasAttribute('data-equipment-view')));
    }
    function properties() {
      const n = doc.nodes.find((n) => n.id === selected),
        w = doc.wires.find((n) => n.id === selected),
        item = n || w || style;
      const fixedCable = w && ['ac', 'romex'].includes(M.electrical.cable(doc, w));
      const accent =
        !fixedCable &&
        (!n ||
          ['Flowchart', 'Programming', 'Blueprint', 'Networking', 'Text'].includes(
            M.catalog()[n.kind].group
          ) ||
          ['cloud', 'access_point'].includes(n.kind));
      const label = (name, body) => `<label>${name}${body}</label>`,
        prop = (key, value, type = 'text', extra = '') =>
          `<input data-property="${key}" type="${options.examContext&&type==='color'?'text':type}" value="${esc(value)}" ${options.examContext&&type==='color'?'maxlength="7" aria-label="Color as a hex value"':''} ${extra}>`;
      inspector.innerHTML =
        `<h2>${n ? esc(M.catalog()[n.kind].label) : w ? 'Wire properties' : 'Line defaults'}</h2>` +
        (n?.program
          ? '<p>Edit this block using its parameter boxes on the canvas.</p>'
          : n || w
            ? label(
                M.electrical.breaker(n) ? 'Face label' : 'Label',
                `<textarea data-property="label" maxlength="${n ? 500 : 200}" rows="3">${esc(item.label)}</textarea>`
              )
            : '<p>Select an element to edit it. Add a symbol from the palette. These settings apply to new wires.</p>') +
        (accent ? label(n ? 'Accent color' : 'Line color', prop('color', item.color, 'color')) : '') +
        (!n && !fixedCable
          ? `<label class="diagram-property-check"><input type="checkbox" data-property="autoColor" ${item.autoColor ? 'checked' : ''}>${w ? 'Automatic cable color' : 'Alternate rack cable colors'}</label>`
          : '');
      if (fixedCable)
        inspector.innerHTML += `<p>${M.electrical.cable(doc, w) === 'ac' ? 'AC cables stay black and thick. Each end is labeled with the opposite device name.' : 'NM cable jackets expose separate conductors. Connect those conductors to device terminals.'}</p>`;
      if (!n && !fixedCable)
        inspector.innerHTML +=
          label(
            'Cable pattern',
            `<select data-property="pattern">${['solid', 'striped'].map((v) => `<option value="${v}" ${v === (item.pattern || 'solid') ? 'selected' : ''}>${v === 'solid' ? 'Solid color' : 'Alternating stripes'}</option>`).join('')}</select>`
          ) +
          (item.pattern === 'striped'
            ? label('Second color', prop('color2', item.color2 || '#ffffff', 'color'))
            : '');
      if (n) {
        if (M.electrical.kind(n)) {
          const s = M.electrical.solve(doc).status.get(n.id);
          inspector.innerHTML += `<p class="diagram-electrical-help">${n.kind === 'us_panel' ? '120/240 V main service; neutral bonded to ground. Drag breakers into the 12 bays.' : 'Connect NM entries, then wire each exposed conductor to a labeled screw terminal.'} ${n.kind === 'us_three_way' ? 'Common switches between T1 and T2; neither position is inherently off.' : ''}</p>`;
          if (n.switchState !== undefined)
            inspector.innerHTML += `<button type="button" data-electrical-action>${n.kind === 'us_three_way' ? 'Connect common to traveler ' + (n.switchState === 'on' ? '2' : '1') : n.switchState === 'tripped' ? 'Tripped · reset to OFF' : n.switchState === 'on' ? 'Switch to OFF' : 'Switch to ON'}</button>`;
          if (n.kind === 'us_light')
            inspector.innerHTML += label(
              'Lamp power (watts)',
              prop('watts', n.watts, 'number', 'min="1" max="2400"')
            );
          if (M.electrical.breaker(n))
            inspector.innerHTML += label(
              'Breaker rating (A)',
              `<select data-property="amps">${[15, 20, 30, 40, 50, 60].map((v) => `<option ${v === n.amps ? 'selected' : ''}>${v}</option>`).join('')}</select>`
            );
          if (s?.fault) inspector.innerHTML += `<p role="status">${esc(s.fault)}</p>`;
          if (['us_light', 'us_duplex', 'us_240'].includes(n.kind))
            inspector.innerHTML += `<p role="status">${s.volts} V at load · ${s.grounded ? 'Ground connected' : 'Ground open'}</p>`;
        }
        if (n.kind === 'rack' || M.catalog()[n.kind].rackSize)
          inspector.innerHTML += `<div class="diagram-view-choice" role="group" aria-label="Equipment view"><button type="button" data-equipment-view="front" aria-pressed="${n.view === 'front'}">Front</button><button type="button" data-equipment-view="rear" aria-pressed="${n.view === 'rear'}">Back</button></div><p>${n.kind === 'rack' ? 'Switch all mounted equipment. ' : ''}Back shows power and rear I/O. Both views share the same wiring.</p>`;
        if (n.kind === 'fence')
          inspector.innerHTML +=
            label('Fence width', prop('fenceWidth', n.fenceWidth, 'number', 'min="120" max="3000"')) +
            label('Fence height', prop('fenceHeight', n.fenceHeight, 'number', 'min="80" max="2000"'));
        inspector.innerHTML +=
          (M.electrical.breaker(n)
            ? ''
            : label('Text size', prop('fontSize', n.fontSize, 'number', 'min="10" max="96"')) +
              label(
                'Text rotation (degrees)',
                prop('labelRotation', n.labelRotation || 0, 'number', 'min="-180" max="180"')
              ) +
              `<div class="diagram-pair">${label('Label offset X', prop('labelOffsetX', n.labelOffsetX || 0, 'number', 'min="-2000" max="2000"'))}${label('Label offset Y', prop('labelOffsetY', n.labelOffsetY || 0, 'number', 'min="-2000" max="2000"'))}</div>`) +
          `<div class="diagram-pair">${label('X', `<input name="posX" type="number" value="${n.x}" min="-${M.coordinateLimit}" max="${M.coordinateLimit}">`)}${label('Y', `<input name="posY" type="number" value="${n.y}" min="-${M.coordinateLimit}" max="${M.coordinateLimit}">`)}</div><button type="button" data-position>Move / snap to position</button>`;
        if (M.isBlueprint(n))
          for (const k of ['inputs', 'outputs'])
            inspector.innerHTML += label(
              k === 'inputs' ? 'Input pins · one per line' : 'Output pins · one per line',
              `<textarea data-property="${k}" rows="5">${esc(n[k].join('\n'))}</textarea>`
            );
        if (n.kind === 'rack')
          inspector.innerHTML += label(
            'Rack size',
            `<input data-property="rackUnits" type="number" min="1" max="60" step="1" value="${n.rackUnits}">`
          );
        if (n.kind === 'rack')
          inspector.innerHTML += ['rackTop', 'rackBottom']
            .map(
              (key) =>
                `<label class="diagram-property-check"><input type="checkbox" data-property="${key}" ${n[key] !== false ? 'checked' : ''}>${key === 'rackTop' ? 'Draw top support' : 'Draw bottom support'}</label>`
            )
            .join('');
        const rack = !!M.catalog()[n.kind].rackSize,
          electricalBreaker = M.electrical.breaker(n),
          mounts = M.catalog().motherboard.mounts.filter((m) => m.kind === n.kind),
          parents = doc.nodes.filter(
            (p) =>
              p.id !== n.id &&
              (electricalBreaker
                ? p.kind === 'us_panel'
                : rack
                  ? p.kind === 'rack'
                  : mounts.length && p.kind === 'motherboard')
          );
        if (parents.length)
          inspector.innerHTML +=
            label(
              electricalBreaker
                ? 'Install in breaker panel'
                : rack
                  ? 'Mount in rack'
                  : 'Mount on motherboard',
              `<select name="mountParent">${parents.map((p) => `<option value="${esc(p.id)}">${esc(p.label || p.kind)}</option>`).join('')}</select>`
            ) +
            label(
              electricalBreaker ? 'Breaker position' : rack ? 'Bottom U' : 'Socket',
              rack || electricalBreaker
                ? `<input name="mountSlot" type="number" min="1" max="${electricalBreaker ? 12 : 60}" value="1">`
                : `<select name="mountSlot">${mounts.map((m) => `<option value="${m.id}">${m.id}</option>`).join('')}</select>`
            ) +
            `<button type="button" data-mount>Snap into place</button><p>${n.parent ? 'Mounted · ' + esc(n.slot) : 'Or drag close to the matching slot.'}</p>`;
      } else {
        if (w && M.electrical.cable(doc, w) === 'romex')
          inspector.innerHTML += label(
            'NM cable conductors',
            `<select data-property="conductors"><option value="2" ${w.conductors === 2 ? 'selected' : ''}>2 insulated + bare ground</option><option value="3" ${w.conductors === 3 ? 'selected' : ''}>3 insulated + bare ground (red)</option></select>`
          );
        if (w)
          inspector.innerHTML +=
            label('Label text size', prop('fontSize', w.fontSize || 14, 'number', 'min="10" max="96"')) +
            label(
              'Label rotation',
              prop('labelRotation', w.labelRotation || 0, 'number', 'min="-180" max="180"')
            ) +
            label(
              'Label offset X',
              prop('labelOffsetX', w.labelOffsetX || 0, 'number', 'min="-2000" max="2000"')
            ) +
            label(
              'Label offset Y',
              prop('labelOffsetY', w.labelOffsetY || 0, 'number', 'min="-2000" max="2000"')
            );
        inspector.innerHTML +=
          label(
            'Line weight',
            `<select data-property="width">${[0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6, 7, 8].map((v) => `<option ${v === item.width ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          ) +
          label(
            'Line type',
            `<select data-property="dash">${['solid', 'dashed', 'dotted'].map((v) => `<option ${v === item.dash ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          );
        for (const end of ['start', 'end'])
          inspector.innerHTML += label(
            end === 'start' ? 'Start endpoint' : 'End endpoint',
            `<select data-property="${end}">${endpointOptions().replace('value="' + item[end] + '"', 'selected value="' + item[end] + '"')}</select>`
          );
        if (w)
          inspector.innerHTML +=
            '<button type="button" data-reconnect="from">Reconnect start</button><button type="button" data-reconnect="to">Reconnect end</button><button type="button" data-add-bend>Add bend</button><button type="button" data-explicit-bends>Edit bends on canvas</button><button type="button" data-clear-bends>Automatic right-angle route</button>' +
            label(
              'Bends · one x,y per line',
              `<textarea name="bends" rows="5">${esc(w.bends.map((p) => p.x + ',' + p.y).join('\n'))}</textarea>`
            ) +
            '<button type="button" data-set-bends>Apply bends</button>';
        const devices = doc.nodes.filter((n) => M.ports(n).length);
        if (!w && devices.length) {
          inspector.innerHTML += '<h3>Connect without precise tapping</h3>';
          for (const side of ['from', 'to'])
            inspector.innerHTML +=
              label(
                side + ' element',
                `<select name="${side}Node">${devices.map((n) => `<option value="${esc(n.id)}">${esc(n.label || n.kind)}</option>`).join('')}</select>`
              ) +
              label(
                side + ' connector',
                `<select name="${side}Port">${M.ports(devices[0])
                  .map((p) => `<option value="${esc(p.id)}">${esc(p.label)} · ${p.media}</option>`)
                  .join('')}</select>`
              );
          inspector.innerHTML += '<button type="button" data-connect>Connect ports</button>';
        }
      }
      if (n && M.catalog()[n.kind].reference)
        inspector.innerHTML += `<p>${M.isBlueprint(n) ? 'Editable UE5 diagram preset.' : 'Unfilled Python template.'} <a href="${esc(M.catalog()[n.kind].reference)}" target="_blank" rel="noopener noreferrer">${M.isBlueprint(n) ? 'Open Epic node reference' : 'Open Python reference'}</a></p>`;
      if (n && n.kind !== 'text' && !M.electrical.breaker(n))
        inspector.innerHTML += '<p>Move the label with its offsets, or Alt + drag the label.</p>';
      if (n && n.kind === 'text')
        inspector.innerHTML +=
          '<p>Drag the label to move it. The corner handle resizes the text; the top handle rotates it. Shift snaps rotation to 15 degrees.</p>';
      if (n && M.catalog()[n.kind].rackSize) {
        const hidden = doc.wires.filter((w) =>
          [w.from, w.to].some(
            (e) =>
              e.node === n.id &&
              !M.portVisible(
                n,
                M.ports(n).find((p) => p.id === e.port)
              )
          )
        ).length;
        if (hidden)
          inspector.innerHTML += `<p>${hidden} connection${hidden === 1 ? '' : 's'} on the other side.</p>`;
      }
      if (n && M.isProgram(n))
        inspector.innerHTML +=
          '<p>Fill in the Python template with your own names, arguments and values. Drag blocks close to a stack or inside a loop to snap. Pull a block away to separate it.</p>';
      attachProperties();
    }
    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-equipment-view]');
      if (!button) return;
      const contextButton = !!button.closest('.diagram-context-tools'),
        face = button.dataset.equipmentView;
      const apply = () => {
        const n = doc.nodes.find((n) => n.id === selected);
        if (!n) return;
        n.view = button.dataset.equipmentView;
        if (n.kind === 'rack')
          for (const child of doc.nodes.filter((v) => v.parent === n.id && M.catalog()[v.kind].rackSize))
            child.view = n.view;
      };
      if (readOnly) apply();
      else mutate(apply);
      properties();
      render();
      (contextButton ? canvas : inspector)
        .querySelector(`[data-equipment-view="${face}"]`)
        ?.focus({ preventScroll: true });
    });
    function nearbyPort(event) {
      if (!Number.isFinite(event.clientX)) return null;
      const p = screenPoint(event),
        owner = event.target.closest('[data-node]')?.dataset.node,
        n = owner && doc.nodes.find((n) => n.id === owner);
      // Mounting ears remain a reliable place to select densely populated equipment.
      if (n && M.catalog()[n.kind].rackSize && (p.x < n.x + 16 || p.x > n.x + M.size(n).w - 16)) return null;
      return M.hitPort(
        doc,
        p,
        ((event.pointerType === 'touch' ? 30 : 24) * view.w) / Math.max(1, canvas.clientWidth),
        owner
      );
    }
    function endpointAt(event) {
      const near = nearbyPort(event),
        p = event.target.closest('[data-port]');
      if (near) return { node: near.node, port: near.port };
      if (!Number.isFinite(event.clientX) && p) return { node: p.dataset.owner, port: p.dataset.port };
      return clamp(screenPoint(event));
    }
    function applyTrace() {
      const svg = canvas.querySelector('svg');
      if (!svg) return;
      const id = hoverWire || (doc.wires.some((w) => w.id === selected) ? selected : ''),
        w = M.visibleWires(doc).find((w) => w.id === id),
        signature = (w?.id || '') + ':' + version + ':' + wireView;
      if (signature === traceSignature) return;
      traceSignature = signature;
      svg.querySelector('[data-connection-trace]')?.remove();
      canvas.querySelector('.diagram-trace-info')?.remove();
      svg.classList.toggle('is-tracing', !!w);
      svg
        .querySelectorAll('[data-wire-body]')
        .forEach((el) => el.toggleAttribute('data-traced', el.dataset.wire === w?.id));
      svg.querySelectorAll('[data-wire-selection]').forEach((el) => {
        el.style.opacity = hoverWire && hoverWire !== selected ? '0' : '';
        el.querySelector('[data-wire-highlight]').style.opacity = w ? '0' : '';
      });
      if (!w) return;
      svg.insertAdjacentHTML('beforeend', M.traceSVG(doc, w.id, view.w / Math.max(1, canvas.clientWidth)));
      const info = document.createElement('div');
      info.className = 'diagram-trace-info';
      info.setAttribute('role', 'status');
      const text = document.createElement('span');
      text.dataset.traceLabel = '';
      text.textContent = M.connectionLabel(doc, w);
      info.append(text);
      if (selected === w.id) {
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.textContent = 'Clear';
        clear.setAttribute('aria-label', 'Clear connection trace');
        clear.onclick = () => {
          draftWire = null;
          reconnect = null;
          autoWiring = false;
          tool = 'select';
          syncTools();
          select('');
        };
        info.append(clear);
      }
      canvas.append(info);
    }
    function portHint(event) {
      const svg = canvas.querySelector('svg');
      if (!svg) return;
      if (event.target.closest('.diagram-trace-info')) return;
      if (event.target.closest('.diagram-context-tools')) {
        hoverWire = '';
        applyTrace();
        svg.querySelector('[data-port-hover]')?.remove();
        canvas.querySelector('.diagram-port-hint')?.remove();
        return;
      }
      const near = nearbyPort(event);
      if (
        event.pointerType !== 'touch' &&
        tool === 'select' &&
        !draftWire &&
        !reconnect &&
        !pointers.size &&
        !drag?.moved
      ) {
        let id = '';
        if (!event.target.closest('[data-patch-label],.diagram-trace-info')) {
          if (near)
            id =
              doc.wires.find((w) => [w.from, w.to].some((e) => e.node === near.node && e.port === near.port))
                ?.id || '';
          else if (!event.target.closest('[data-bundle]')) {
            const p = screenPoint(event),
              radius = (7 * view.w) / Math.max(1, canvas.clientWidth),
              ids = [
                ...new Set(
                  document
                    .elementsFromPoint(event.clientX, event.clientY)
                    .map((el) => el.closest('[data-wire-body]')?.dataset.wire)
                    .filter(Boolean)
                )
              ].slice(0, 32);
            id =
              ids
                .map((id) => {
                  if (!hoverRoutes.has(id)) {
                    const w = doc.wires.find((w) => w.id === id);
                    hoverRoutes.set(id, M.displayRoute(doc, w));
                  }
                  return { id, hit: M.wireTools.distanceToRoute(hoverRoutes.get(id), p) };
                })
                .filter((v) => v.hit?.distance <= radius)
                .sort((a, b) => a.hit.distance - b.hit.distance)[0]?.id || '';
          }
        }
        hoverWire = id;
        applyTrace();
      }
      svg.querySelector('[data-port-hover]')?.remove();
      canvas.querySelector('.diagram-port-hint')?.remove();
      if (!near || drag?.moved || readOnly || hoverWire) return;
      const n = doc.nodes.find((n) => n.id === near.node),
        p = M.ports(n).find((p) => p.id === near.port),
        scale = view.w / Math.max(1, canvas.clientWidth),
        ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      for (const [key, value] of Object.entries({
        cx: near.point.x,
        cy: near.point.y,
        r: 9 * scale,
        fill: 'none',
        stroke: '#e97622',
        'stroke-width': 2,
        'vector-effect': 'non-scaling-stroke',
        'pointer-events': 'none',
        'data-port-hover': ''
      }))
        ring.setAttribute(key, value);
      svg.append(ring);
      const hint = document.createElement('div');
      hint.className = 'diagram-port-hint';
      hint.textContent = M.catalog()[n.kind].label + ' · ' + p.label;
      canvas.append(hint);
    }
    function syncTools() {
      root
        .querySelectorAll('[data-tool]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === tool)));
      canvas.dataset.canvasTool = tool;
    }
    function activateEndpoint(endpoint) {
      if (readOnly) return;
      if (tool !== 'wire' && !reconnect) {
        autoWiring = true;
        tool = 'wire';
        syncTools();
      }
      wireCursor = null;
      if (reconnect) {
        mutate(() => {
          const w = doc.wires.find((w) => w.id === selected),
            old = w[reconnect];
          w[reconnect] = endpoint;
          if (JSON.stringify(w.from) === JSON.stringify(w.to)) {
            w[reconnect] = old;
            throw Error('Choose a different endpoint');
          }
        });
        reconnect = null;
        if (autoWiring) {
          tool = 'select';
          autoWiring = false;
          syncTools();
        }
        render();
        return;
      }
      if (!draftWire) {
        draftWire = { from: endpoint, bends: [] };
        selected = '';
        properties();
        message(
          'Tap the destination connector. Tap canvas points for bends; Finish line here ends a free line.'
        );
      } else {
        const d = draftWire;
        mutate(() => {
          const w = M.connect(doc, d.from, endpoint, style);
          w.bends = M.wireTools.snapBends(d.bends);
          selected = w.id;
        });
        draftWire = null;
        if (autoWiring) {
          tool = 'select';
          autoWiring = false;
          syncTools();
        }
        properties();
      }
      render();
    }
    for (const type of ['pointerdown', 'focusin', 'input'])
      root.addEventListener(type, (event) => {
        if (!event.composedPath().includes(canvas)) lastWireTap = null;
      });
    function insertWireBend(identity, p) {
      mutate(() => {
        M.wireTools.insertBend(
          doc,
          doc.wires.find((w) => w.id === identity),
          p
        );
        selected = identity;
      });
      lastBendTime = performance.now();
      properties();
    }
    function closePatchLabel() {
      patchEditor?.el.remove();
      patchEditor = null;
    }
    function commitPatchLabel() {
      const edit = patchEditor;
      if (!edit) return;
      const value = edit.input.value.trim();
      closePatchLabel();
      mutate(() => {
        const n = doc.nodes.find((n) => n.id === edit.owner);
        n.portLabels ||= {};
        if (value) n.portLabels[edit.number] = value;
        else delete n.portLabels[edit.number];
        if (!Object.keys(n.portLabels).length) delete n.portLabels;
      });
    }
    function editPatchLabel(target) {
      if (readOnly) return;
      commitProperty();
      const owner = target.dataset.owner,
        number = target.dataset.patchLabel,
        box = target.getBoundingClientRect(),
        frame = root.getBoundingClientRect(),
        n = doc.nodes.find((n) => n.id === owner);
      tool = 'select';
      draftWire = null;
      reconnect = null;
      autoWiring = false;
      syncTools();
      select(owner);
      const el = document.createElement('form');
      el.className = 'diagram-port-editor';
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', 'Edit patch port label');
      el.style.left = Math.max(8, Math.min(frame.width - 280, box.left - frame.left)) + 'px';
      el.style.top = Math.max(8, Math.min(frame.height - 180, box.bottom - frame.top + 6)) + 'px';
      el.innerHTML = `<label>Patch port ${number}<input data-patch-value maxlength="32" aria-label="Port ${number} label" placeholder="${number}"></label><small>Shown on the front and back.</small><div><button type="submit">Save</button><button type="button" data-patch-cancel>Cancel</button><button type="button" data-patch-clear>Use number</button></div>`;
      const input = el.querySelector('input');
      input.value = n.portLabels?.[number] || '';
      patchEditor = { el, input, owner, number };
      root.append(el);
      el.onsubmit = (e) => {
        e.preventDefault();
        commitPatchLabel();
        canvas.focus({ preventScroll: true });
      };
      el.querySelector('[data-patch-cancel]').onclick = () => {
        closePatchLabel();
        canvas.focus({ preventScroll: true });
      };
      el.querySelector('[data-patch-clear]').onclick = () => {
        input.value = '';
        commitPatchLabel();
        canvas.focus({ preventScroll: true });
      };
      input.focus({ preventScroll: true });
      input.select();
    }
    canvas.addEventListener('pointerdown', (event) => {
      if (event.target.closest('.diagram-trace-info')) return;
      const remove = event.target.closest('[data-delete-bend]');
      if (remove && event.button !== 1) {
        event.preventDefault();
        deleteBend(remove.dataset.wire, remove.dataset.deleteBend);
        return;
      }
      const targetOwner = event.target.closest('[data-node]');
      // Transparent connector/line targets must not cover the visible actuator at low zoom.
      const electricalControl =
        event.target.closest('[data-electrical-toggle]') ||
        (event.target.matches('[data-port-hit],[data-wire-segment],[data-wire-end-hit]') &&
          document
            .elementsFromPoint(event.clientX, event.clientY)
            .map((el) => el.closest('[data-electrical-toggle]'))
            .find(
              (el) => el && canvas.contains(el) && (!targetOwner || el.closest('[data-node]') === targetOwner)
            ));
      const operateControl =
        electricalControl && event.button !== 1 && tool === 'select' && !draftWire && !reconnect;
      hoverWire = '';
      const patch = event.target.closest('[data-patch-label]');
      if (patch && event.button !== 1) {
        event.preventDefault();
        editPatchLabel(patch);
        return;
      }
      if (event.target.closest('.diagram-context-tools')) return;
      commitProperty();
      if (event.pointerType === 'mouse' && ![0, 1].includes(event.button)) return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (event.button === 1 && event.pointerType === 'mouse') {
        drag = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          view: { ...view },
          before: JSON.stringify(doc),
          pan: true
        };
        event.preventDefault();
        canvas.focus({ preventScroll: true });
        return;
      }

      if (pointers.size === 2) {
        if (drag?.before) doc = JSON.parse(drag.before);
        drag = null;
        const ps = [...pointers.values()];
        pinch = {
          distance: Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y),
          view: { ...view },
          cx: (ps[0].x + ps[1].x) / 2,
          cy: (ps[0].y + ps[1].y) / 2
        };
        return;
      }
      const node = operateControl
          ? electricalControl.closest('[data-node]')
          : event.target.closest('[data-node]'),
        wire = operateControl ? null : event.target.closest('[data-wire]'),
        bend = event.target.closest('[data-bend]');
      const p = screenPoint(event),
        labelNode = node && doc.nodes.find((n) => n.id === node.dataset.node),
        near = nearbyPort(event);
      let port = near ? { node: near.node, port: near.port } : null,
        wireEnd = event.target.closest('[data-wire-end]')?.dataset.wireEnd,
        wireId = wire?.dataset.wire,
        bundle = event.target.closest('[data-bundle]')?.dataset.bundle;
      if (operateControl) {
        port = null;
        wireEnd = null;
        wireId = undefined;
        bundle = null;
      }
      if (
        bundle &&
        near &&
        near.distance <=
          ((event.pointerType === 'touch' ? 26 : 20) * view.w) / Math.max(1, canvas.clientWidth)
      )
        bundle = null;
      if (bundle) {
        bundle = M.wireTools.bundleAt(doc, p, (16 * view.w) / Math.max(1, canvas.clientWidth)) || bundle;
        const ids = bundle.split(',');
        wireId = ids.includes(selected) ? selected : ids[0];
      }
      if (wireEnd && port) {
        const end = doc.wires.find((w) => w.id === wireId)?.[wireEnd];
        if (end?.node && (end.node !== port.node || end.port !== port.port)) wireEnd = null;
        if (
          !readOnly &&
          !draftWire &&
          !reconnect &&
          M.electrical.canBranch(
            M.ports(doc.nodes.find((n) => n.id === port.node)).find((p) => p.id === port.port)
          )
        ) {
          wireEnd = null;
          wireId = undefined;
          bundle = null;
        }
      }
      if (bend || wireEnd || bundle || event.target.closest('[data-wire-label]')) port = null;
      if (port && tool !== 'wire' && !draftWire && !reconnect) {
        const n = doc.nodes.find((n) => n.id === port.node),
          connection = M.ports(n).find((p) => p.id === port.port);
        const existing =
          connection.media !== 'signal' &&
          (readOnly || !M.electrical.canBranch(connection)) &&
          doc.wires.find((w) => [w.from, w.to].some((e) => e.node === port.node && e.port === port.port));
        if (existing) {
          wireId = existing.id;
          port = null;
        }
      }
      const route =
          wireId &&
          M.wireTools.route(
            doc,
            doc.wires.find((w) => w.id === wireId)
          ),
        segment =
          route &&
          M.wireTools.closestSegment(
            doc,
            doc.wires.find((w) => w.id === wireId),
            p
          );
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        p,
        view: { ...view },
        before: JSON.stringify(doc),
        node: wireId ? undefined : node?.dataset.node,
        electricalToggle: operateControl ? electricalControl.dataset.electricalToggle : null,
        bend: bend?.dataset.bend,
        wireEnd,
        wire: wireId,
        bundle,
        segment:
          !port && !wireEnd && !bend && !event.target.closest('[data-wire-label]') && tool === 'select'
            ? segment?.index
            : undefined,
        route,
        previousSelection: selected,
        fenceDraw: tool === 'fence' && !readOnly,
        fenceResize:
          tool === 'select' && !readOnly
            ? event.target.closest('[data-fence-resize]')?.getAttribute('data-fence-resize')
            : null,
        textResize:
          tool === 'select' && !readOnly
            ? event.target.closest('[data-text-resize]')?.getAttribute('data-text-resize')
            : null,
        textRotate:
          tool === 'select' && !readOnly
            ? event.target.closest('[data-text-rotate]')?.getAttribute('data-text-rotate')
            : null,
        labelOwner:
          tool === 'select' &&
          !readOnly &&
          node &&
          labelNode.kind !== 'text' &&
          (event.altKey ||
            M.catalog()[labelNode.kind].group === 'Computer hardware' ||
            M.catalog()[labelNode.kind].shape === 'network_logic')
            ? event.target.closest('[data-label-owner]')?.dataset.labelOwner
            : null,
        wireLabel:
          tool === 'select' && !readOnly
            ? event.target.closest('[data-wire-label]')?.getAttribute('data-wire-label')
            : null,
        endpoint: port,
        target: event.target,
        moved: false
      };
      if (drag.fenceResize || drag.textResize || drag.textRotate)
        select(drag.fenceResize || drag.textResize || drag.textRotate);
      else if (!port && tool !== 'wire' && tool !== 'fence' && !reconnect) {
        if (bend) {
          selected = wireId;
          selectedBend = { wire: wireId, index: Number(bend.dataset.bend) };
          properties();
          render();
        } else if (wireId) select(wireId);
        else if (node) select(node.dataset.node);
        else if (!bend) select('');
      }
      event.preventDefault();
      canvas.focus({ preventScroll: true });
    });
    function movePointer(event) {
      portHint(event);
      if (draftWire && !pointers.has(event.pointerId)) {
        wireCursor = clamp(screenPoint(event));
        const p = M.point(doc, draftWire.from);
        canvas
          .querySelector('[data-wire-preview]')
          ?.setAttribute('points', [p, ...draftWire.bends, wireCursor].map((p) => p.x + ',' + p.y).join(' '));
      }
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && pointers.size === 2) {
        const ps = [...pointers.values()],
          d = Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y),
          f = Math.max(
            180 / pinch.view.w,
            Math.min(
              (M.coordinateLimit * 2.1) / pinch.view.w,
              Math.max(0.2, Math.min(5, pinch.distance / Math.max(1, d)))
            )
          ),
          box = canvas.getBoundingClientRect(),
          cx = (ps[0].x + ps[1].x) / 2,
          cy = (ps[0].y + ps[1].y) / 2;
        view = {
          w: pinch.view.w * f,
          h: pinch.view.h * f,
          x:
            pinch.view.x +
            ((pinch.cx - box.left) * pinch.view.w) / box.width -
            ((cx - box.left) * pinch.view.w * f) / box.width,
          y:
            pinch.view.y +
            ((pinch.cy - box.top) * pinch.view.h) / box.height -
            ((cy - box.top) * pinch.view.h * f) / box.height
        };
        render();
        return;
      }
      if (
        !drag ||
        drag.id !== event.pointerId ||
        Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5
      )
        return;
      drag.moved = true;
      if (drag.pan) {
        view = {
          ...drag.view,
          x: drag.view.x - ((event.clientX - drag.x) * drag.view.w) / canvas.clientWidth,
          y: drag.view.y - ((event.clientY - drag.y) * drag.view.h) / canvas.clientHeight
        };
        render();
        return;
      }

      if (drag.fenceDraw) {
        const a = clamp(drag.p),
          b = clamp(screenPoint(event));
        fenceDraft = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.max(120, Math.min(3000, Math.abs(a.x - b.x))),
          h: Math.max(80, Math.min(2000, Math.abs(a.y - b.y)))
        };
        render();
        return;
      }
      if (drag.fenceResize || drag.textResize || drag.textRotate || drag.labelOwner || drag.wireLabel) {
        doc = JSON.parse(drag.before);
        const n = [...doc.nodes, ...doc.wires].find(
            (n) =>
              n.id ===
              (drag.fenceResize || drag.textResize || drag.textRotate || drag.labelOwner || drag.wireLabel)
          ),
          p = screenPoint(event);
        if (drag.fenceResize) {
          n.fenceWidth = Math.max(120, Math.min(3000, p.x - n.x));
          n.fenceHeight = Math.max(80, Math.min(2000, p.y - n.y));
        }
        if (drag.textResize)
          n.fontSize = Math.max(
            10,
            Math.min(96, Math.round(n.fontSize * Math.max(0.2, (p.x - n.x) / M.size(n).w)))
          );
        if (drag.textRotate) {
          const l = M.labelLayout(n),
            cx = n.x + (n.labelOffsetX || 0) + l.x,
            cy = n.y + (n.labelOffsetY || 0) + l.y;
          let angle =
            (n.labelRotation || 0) +
            ((Math.atan2(p.y - cy, p.x - cx) - Math.atan2(drag.p.y - cy, drag.p.x - cx)) * 180) / Math.PI;
          angle = ((angle + 540) % 360) - 180;
          n.labelRotation = event.shiftKey ? Math.round(angle / 15) * 15 : Math.round(angle);
        }
        if (drag.labelOwner || drag.wireLabel) {
          n.labelOffsetX = Math.max(-2000, Math.min(2000, (n.labelOffsetX || 0) + p.x - drag.p.x));
          n.labelOffsetY = Math.max(-2000, Math.min(2000, (n.labelOffsetY || 0) + p.y - drag.p.y));
        }
        render();
        return;
      }
      if (drag.endpoint || drag.wireEnd || tool === 'wire' || reconnect) return;
      if (drag.node && !readOnly && tool !== 'pan') {
        doc = JSON.parse(drag.before);
        const n = doc.nodes.find((n) => n.id === drag.node),
          p = screenPoint(event);
        try {
          if (n.program) {
            const P = window.LabDiagramProgram;
            P.layout(doc, M.catalog());
            P.float(
              doc,
              n,
              clamp({ x: n.x + p.x - drag.p.x, y: n.y + p.y - drag.p.y }).x,
              clamp({ x: n.x + p.x - drag.p.x, y: n.y + p.y - drag.p.y }).y,
              M.catalog()
            );
            snapPreview = P.target(doc, n, n.x, n.y, M.catalog(), p);
          } else M.move(doc, n, n.x + p.x - drag.p.x, n.y + p.y - drag.p.y);
        } catch (e) {
          message(e.message);
        }
      } else if (drag.bend !== undefined && !readOnly) {
        doc = JSON.parse(drag.before);
        const w = doc.wires.find((w) => w.id === drag.wire);
        w.bends[Number(drag.bend)] = M.wireTools.snapPoint(clamp(screenPoint(event)));
      } else if (drag.segment !== undefined && !readOnly) {
        doc = JSON.parse(drag.before);
        const w = doc.wires.find((w) => w.id === drag.wire),
          p = screenPoint(event);
        try {
          M.wireTools.moveSegment(doc, w, drag.segment, p.x - drag.p.x, p.y - drag.p.y, drag.route);
        } catch (error) {
          message(error.message);
        }
      } else {
        view = {
          ...drag.view,
          x: drag.view.x - ((event.clientX - drag.x) * drag.view.w) / canvas.clientWidth,
          y: drag.view.y - ((event.clientY - drag.y) * drag.view.h) / canvas.clientHeight
        };
      }
      render();
    }
    canvas.addEventListener('pointermove', (event) => {
      queuedMove = event;
      if (!moveFrame)
        moveFrame = requestAnimationFrame(() => {
          moveFrame = 0;
          const latest = queuedMove;
          queuedMove = null;
          if (latest && !disposed) movePointer(latest);
        });
    });

    function end(event, cancel = false) {
      if (moveFrame) {
        cancelAnimationFrame(moveFrame);
        moveFrame = 0;
        const latest = queuedMove;
        queuedMove = null;
        if (latest && !cancel) movePointer(latest);
      }
      pointers.delete(event.pointerId);
      if (pinch) {
        if (pointers.size < 2) pinch = null;
        drag = null;
        return;
      }
      if (!drag || drag.id !== event.pointerId) return;
      const d = drag;
      drag = null;
      if (cancel) {
        snapPreview = null;
        fenceDraft = null;
        doc = JSON.parse(d.before);
        render();
        return;
      }
      if (d.pan) return;
      if (d.electricalToggle && !d.moved) {
        mutate(() => M.electrical.toggle(doc, d.electricalToggle));
        properties();
        return;
      }
      if (d.fenceDraw) {
        const box = fenceDraft || { x: clamp(d.p).x, y: clamp(d.p).y, w: 240, h: 160 };
        fenceDraft = null;
        mutate(() => {
          if (doc.nodes.length >= 150) throw Error('Use up to 150 elements');
          const n = M.make('fence', box.x, box.y);
          n.fenceWidth = box.w;
          n.fenceHeight = box.h;
          doc.nodes.push(n);
          selected = n.id;
        });
        tool = 'select';
        syncTools();
        properties();
        render();
        return;
      }
      if (d.endpoint) {
        const dest = nearbyPort(event);
        if (d.moved && dest && (dest.node !== d.endpoint.node || dest.port !== d.endpoint.port)) {
          if (!draftWire) activateEndpoint(d.endpoint);
          activateEndpoint({ node: dest.node, port: dest.port });
        } else activateEndpoint(d.endpoint);
        return;
      }
      if (d.wireEnd && d.moved) {
        selected = d.wire;
        reconnect = d.wireEnd;
        activateEndpoint(endpointAt(event));
        return;
      }
      if (d.moved) {
        const moving = doc.nodes.find((n) => n.id === d.node);
        if (moving?.program) {
          try {
            window.LabDiagramProgram.attach(doc, moving, snapPreview, M.catalog());
          } catch (error) {
            doc = JSON.parse(d.before);
            message(error.message);
          }
        }
        snapPreview = null;
        if (
          window.LabDiagramProgram.signature(doc) !== window.LabDiagramProgram.signature(JSON.parse(d.before))
        )
          delete doc.pythonDraft;
        if (JSON.stringify(doc) !== d.before) {
          try {
            doc = M.normalize(doc);
          } catch (e) {
            doc = JSON.parse(d.before);
            message(e.message);
            render();
            return;
          }
          history.push(d.before);
          if (history.length > 20) history.shift();
          future = [];
          changed();
          properties();
        }
        render();
        return;
      }
      // Pointer capture and redraws replace click targets; track double clicks/taps on the stable canvas.
      if (d.segment !== undefined && !readOnly && tool === 'select') {
        const key = d.bundle || d.wire,
          now = performance.now();
        if (
          lastWireTap?.key === key &&
          now - lastWireTap.time < 400 &&
          Math.hypot(event.clientX - lastWireTap.x, event.clientY - lastWireTap.y) < 12
        ) {
          lastWireTap = null;
          insertWireBend(d.wire, screenPoint(event));
          return;
        }
        lastWireTap = { key, time: now, x: event.clientX, y: event.clientY };
      } else lastWireTap = null;
      if (d.bundle && tool === 'select' && !draftWire && !reconnect) {
        const ids = d.bundle.split(',');
        select(ids[(ids.indexOf(d.previousSelection) + 1) % ids.length]);
        message(`${ids.length} cables share this path. Tap again to select the next cable.`);
        return;
      }
      if (d.wireEnd && !readOnly && !draftWire && !reconnect) {
        selected = d.wire;
        reconnect = d.wireEnd;
        tool = 'wire';
        autoWiring = true;
        syncTools();
        properties();
        render();
        message('Tap a connector or canvas position to reconnect this line end.');
        return;
      }
      if (d.endpoint || tool === 'wire' || reconnect) {
        const ep = d.endpoint || clamp(screenPoint(event));
        if (draftWire && !d.endpoint && !reconnect) {
          if (draftWire.bends.length >= 32) message('Use at most 32 bends');
          else draftWire.bends.push(M.wireTools.snapPoint(ep));
          render();
        } else activateEndpoint(ep);
      }
    }
    canvas.addEventListener('dblclick', (event) => {
      if (
        readOnly ||
        performance.now() - lastBendTime < 400 ||
        tool !== 'select' ||
        event.target.closest('[data-port],[data-wire-end],[data-wire-label],[data-bend],[data-patch-label]')
      )
        return;
      const owner = event.target.closest('[data-wire]'),
        p = screenPoint(event);
      const nearest = M.visibleWires(doc)
        .map((w) => ({ w, hit: M.wireTools.closestSegment(doc, w, p) }))
        .filter((v) => v.hit && v.hit.distance < (14 * view.w) / Math.max(1, canvas.clientWidth))
        .sort((a, b) => a.hit.distance - b.hit.distance || (a.w.id === selected ? -1 : 1))[0];
      if (!owner && !nearest) return;
      event.preventDefault();
      const ids = event.target.closest('[data-bundle]')?.dataset.bundle.split(','),
        id = ids ? (ids.includes(selected) ? selected : ids[0]) : owner?.dataset.wire || nearest.w.id;
      insertWireBend(id, p);
    });
    canvas.addEventListener('pointerleave', () => {
      hoverWire = '';
      applyTrace();
      canvas.querySelector('[data-port-hover]')?.remove();
      canvas.querySelector('.diagram-port-hint')?.remove();
    });
    canvas.addEventListener('auxclick', (e) => {
      if (e.button === 1) e.preventDefault();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch') canvasTouchClick = performance.now();
      end(e);
    });
    canvas.addEventListener('pointercancel', (e) => end(e, true));
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
        zoom(Math.exp(Math.max(-0.5, Math.min(0.5, event.deltaY * units * 0.002))), screenPoint(event));
      },
      { passive: false }
    );
    function undo(redo = false) {
      const from = redo ? future : history,
        to = redo ? history : future;
      if (!from.length || readOnly) return;
      to.push(JSON.stringify(doc));
      doc = JSON.parse(from.pop());
      selected = '';
      changed();
      properties();
    }
    function key(event) {
      if (disposed) return;
      const remove = event.target.closest('[data-delete-bend]');
      if (remove && ['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        deleteBend(remove.dataset.wire, remove.dataset.deleteBend);
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-electrical-toggle]')) {
        event.preventDefault();
        if (!readOnly)
          mutate(() =>
            M.electrical.toggle(
              doc,
              event.target.closest('[data-electrical-toggle]').dataset.electricalToggle
            )
          );
        properties();
        return;
      }
      if (event.target.closest('.diagram-port-editor')) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopImmediatePropagation();
          closePatchLabel();
          canvas.focus({ preventScroll: true });
        }
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-patch-label]')) {
        event.preventDefault();
        editPatchLabel(event.target.closest('[data-patch-label]'));
        return;
      }
      if (event.target.closest('.diagram-expression-picker,.diagram-python-view')) return;
      if (event.key === 'Tab') {
        const els = [...root.querySelectorAll('button,input,textarea,select,[tabindex="0"]')].filter(
          (e) => !e.disabled && e.getClientRects().length
        );
        if (event.shiftKey && document.activeElement === els[0]) {
          event.preventDefault();
          els.at(-1).focus();
        } else if (!event.shiftKey && document.activeElement === els.at(-1)) {
          event.preventDefault();
          els[0].focus();
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!draftWire && !reconnect && doc.wires.some((w) => w.id === selected)) {
          hoverWire = '';
          select('');
        }
        draftWire = null;
        reconnect = null;
        if (autoWiring) {
          tool = 'select';
          autoWiring = false;
          syncTools();
        }
        render();
        return;
      }
      if (event.target.closest('input,textarea,select')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        event.stopImmediatePropagation();
        undo(event.shiftKey);
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        event.stopImmediatePropagation();
        flush();
        return;
      }
      if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        ['v', 'h', 'w', 'f'].includes(event.key.toLowerCase())
      ) {
        event.preventDefault();
        const name = { v: 'select', h: 'pan', w: 'wire', f: 'fence' }[event.key.toLowerCase()];
        if ((!readOnly && !codeOnly) || !['wire', 'fence'].includes(name))
          root.querySelector(`button[data-tool="${name}"]`).click();
        return;
      }
      if (
        !readOnly &&
        (event.key === 'Enter' || event.key === ' ') &&
        event.target.closest('[data-wire-end]')
      ) {
        event.preventDefault();
        selected = event.target.closest('[data-wire]').dataset.wire;
        reconnect = event.target.closest('[data-wire-end]').dataset.wireEnd;
        tool = 'wire';
        autoWiring = true;
        syncTools();
        properties();
        render();
        message('Tap a connector or canvas position to reconnect this line end.');
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-bundle]')) {
        event.preventDefault();
        const ids = event.target.closest('[data-bundle]').dataset.bundle.split(',');
        select(ids[(ids.indexOf(selected) + 1) % ids.length]);
        return;
      }
      if (
        (event.key === 'Enter' || event.key === ' ') &&
        event.target.closest('[data-node]') &&
        !event.target.closest('[data-port]')
      ) {
        event.preventDefault();
        select(event.target.closest('[data-node]').dataset.node);
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-port]')) {
        event.preventDefault();
        activateEndpoint(endpointAt(event));
        return;
      }
      if ((event.key === 'Enter' || event.key === ' ') && event.target.closest('[data-wire]')) {
        event.preventDefault();
        const bend = event.target.closest('[data-bend]');
        if (bend) {
          selected = bend.dataset.wire;
          selectedBend = { wire: selected, index: Number(bend.dataset.bend) };
          properties();
          render();
          return;
        }
        select(event.target.closest('[data-wire]').dataset.wire);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        if (selectedBend && selectedBend.wire === selected) {
          event.stopImmediatePropagation();
          deleteBend(selectedBend.wire, selectedBend.index);
          return;
        }
        mutate(() => M.remove(doc, selected));
        selected = '';
        properties();
        return;
      }
      const bendTarget =
        event.target.closest('[data-bend]') ||
        (selectedBend ? { dataset: { wire: selectedBend.wire, bend: selectedBend.index } } : null);
      if (bendTarget && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
            event.key
          ],
          step = event.shiftKey ? 100 : 20;
        mutate(() => {
          const w = doc.wires.find((w) => w.id === bendTarget.dataset.wire),
            p = w.bends[Number(bendTarget.dataset.bend)];
          p.x += delta[0] * step;
          p.y += delta[1] * step;
        });
        return;
      }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (d && selected) {
        event.preventDefault();
        const step = event.shiftKey ? 50 : 10;
        mutate(() => {
          const n = doc.nodes.find((n) => n.id === selected);
          if (n) M.move(doc, n, n.x + d[0] * step, n.y + d[1] * step);
        });
      }
    }
    document.addEventListener('keydown', key, true);
    const picker = $('.diagram-saved-picker');
    if (picker && !options.examContext) {
      picker.ontoggle = async () => {
        if (!picker.open) return;
        try {
          const rows = await api('/api/lab-diagrams');
          if (disposed) return;
          $('[data-saved-copy]').innerHTML = rows
            .map((r) => `<option value="${r.id}">${esc(r.name)}</option>`)
            .join('');
          $('[data-copy-error]').textContent = rows.length ? '' : 'No personal diagrams saved yet.';
        } catch (e) {
          $('[data-copy-error]').textContent = e.message;
        }
      };
      $('[data-load-copy]').onclick = async () => {
        const identity = $('[data-saved-copy]').value;
        if (!identity) return;
        try {
          const row = await api('/api/lab-diagrams/' + identity);
          if (
            disposed ||
            !confirm('Replace this canvas with a copy of the saved diagram? You can undo this.')
          )
            return;
          mutate(() => (doc = M.normalize(row.document)));
          select('');
          fit();
          picker.open = false;
        } catch (e) {
          $('[data-copy-error]').textContent = e.message;
        }
      };
    }
    const paletteState = new Set();
    let paletteDrag = null,
      suppressPaletteClick = null;
    function insertSymbol(kind, p, automatic = false) {
      tool = 'select';
      autoWiring = false;
      draftWire = null;
      syncTools();
      mutate(() => {
        if (doc.nodes.length >= 150) throw Error('Use up to 150 elements');
        const n = M.make(kind);
        if (automatic && M.isProgram(n) && kind !== 'py_program' && !doc.nodes.some(M.isProgram)) {
          if (doc.nodes.length >= 149) throw Error('Leave room for Program and its first block.');
          doc.nodes.push(M.make('py_program', p.x, p.y));
        }
        doc.nodes.push(n);
        if (automatic && M.isProgram(n)) {
          const P = window.LabDiagramProgram;
          P.layout(doc, M.catalog());
          let anchor = doc.nodes.find((v) => v.id === selected && M.isProgram(v)),
            parent;
          const follows = {
            py_elif: ['py_if', 'py_elif'],
            py_else: ['py_if', 'py_elif', 'loop', 'py_while', 'py_try', 'py_except'],
            py_except: ['py_try', 'py_except'],
            py_finally: ['py_try', 'py_except', 'py_else']
          }[kind];
          if (follows) {
            while (anchor && !follows.includes(anchor.kind))
              anchor = doc.nodes.find((v) => v.id === anchor.program?.parent);
          }
          if (follows && anchor) {
            p = { x: anchor.x, y: anchor.y + M.size(anchor).h + 10 };
          } else if (kind !== 'py_program') {
            while (anchor && !M.catalog()[anchor.kind].code?.body)
              anchor = doc.nodes.find((v) => v.id === anchor.program?.parent);
            parent = anchor || doc.nodes.find((v) => v.kind === 'py_program' && v !== n);
            if (parent) {
              const g = P.size(parent);
              p = { x: parent.x + 24, y: parent.y + g.body.y + g.body.h - 20 };
            }
          }
        }
        M.move(
          doc,
          n,
          Math.max(-M.coordinateLimit, Math.min(M.coordinateLimit, p.x)),
          Math.max(-M.coordinateLimit, Math.min(M.coordinateLimit, p.y))
        );
        selected = n.id;
      });
      properties();

      if (innerWidth < 1000) {
        root.classList.add('palette-collapsed');
        $('[data-toggle-palette]').setAttribute('aria-expanded', 'false');
      }
    }
    function cancelPaletteDrag() {
      paletteDrag?.ghost?.remove();
      paletteDrag = null;
      canvas.classList.remove('diagram-drop-target');
    }
    function overCanvas(event) {
      const el = document.elementFromPoint(event.clientX, event.clientY);
      return el === canvas || canvas.contains(el);
    }
    const symbols = $('[data-symbols]');
    symbols.addEventListener('pointerdown', (event) => {
      suppressPaletteClick = null;
      const button = event.target.closest('[data-add],[data-drag-symbol]');
      if (
        readOnly ||
        !button ||
        event.button !== 0 ||
        (event.pointerType === 'touch' && !button.hasAttribute('data-drag-symbol'))
      )
        return;
      if (paletteDrag) cancelPaletteDrag();
      if (event.isPrimary === false) return;
      paletteDrag = {
        kind: button.dataset.add || button.dataset.dragSymbol,
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        button
      };
      button.setPointerCapture(event.pointerId);
      if (event.pointerType === 'touch') event.preventDefault();
    });
    symbols.addEventListener('pointermove', (event) => {
      const d = paletteDrag;
      if (!d || d.id !== event.pointerId) return;
      if (!d.ghost && Math.hypot(event.clientX - d.x, event.clientY - d.y) < 7) return;
      if (!d.ghost) {
        const c = M.catalog()[d.kind];
        d.ghost = document.createElement('div');
        d.ghost.className = 'diagram-symbol-ghost';
        d.ghost.textContent = c.label;
        d.ghost.style.setProperty('--symbol-color', c.accent);
        root.append(d.ghost);
      }
      d.ghost.style.left = event.clientX + 14 + 'px';
      d.ghost.style.top = event.clientY + 14 + 'px';
      canvas.classList.toggle('diagram-drop-target', overCanvas(event));
      event.preventDefault();
    });
    symbols.addEventListener('pointerup', (event) => {
      const d = paletteDrag;
      if (!d || d.id !== event.pointerId) return;
      if (d.ghost) {
        suppressPaletteClick = d.button;
        if (overCanvas(event)) {
          const p = screenPoint(event),
            s = M.size(M.make(d.kind));
          insertSymbol(d.kind, { x: p.x - s.w / 2, y: p.y - s.h / 2 });
          canvas.focus({ preventScroll: true });
        } else message('Drop the symbol on the blue canvas to place it.');
      }
      cancelPaletteDrag();
    });
    symbols.addEventListener('pointercancel', cancelPaletteDrag);
    symbols.addEventListener('lostpointercapture', cancelPaletteDrag);
    symbols.addEventListener('click', (event) => {
      const level = event.target.closest('[data-program-level]');
      if (level) {
        programLevel = level.dataset.programLevel;
        paletteState.add('Programming');
        palette();
        symbols.querySelectorAll('[data-symbol-category="Programming"] details').forEach((el) => {
          el.open = true;
          paletteState.add(el.dataset.symbolCategory);
        });
        return;
      }
      if (event.target.matches('[data-python-preview]')) {
        programUI?.show(event.target.checked);
        return;
      }
      const summary = event.target.closest('summary');
      if (summary && symbols.contains(summary)) {
        event.preventDefault();
        const category = summary.parentElement;
        category.open = !category.open;
        if (category.open) for (const child of category.querySelectorAll('details')) child.open = true;
        if (category.dataset.symbolCategory === 'Programming') syncProgramReading();
        return;
      }
      const button = event.target.closest('[data-add]');
      if (!button) return;
      if (event.detail && button === suppressPaletteClick) {
        suppressPaletteClick = null;
        return;
      }
      insertSymbol(button.dataset.add, { x: view.x + view.w * 0.35, y: view.y + view.h * 0.25 }, true);
    });
    $('[data-symbol-search]').oninput = palette;
    function syncProgramReading() {
      const category = symbols.querySelector('[data-symbol-category="Programming"]');
      const value = category ? !category.open : !paletteState.has('Programming');
      if (value === programReading && root.classList.contains('program-reading') === value) return;
      programUI?.commit();
      programReading = value;
      root.classList.toggle('program-reading', value);
      render();
    }
    function palette() {
      const q = $('[data-symbol-search]').value.trim().toLowerCase();
      const order = [
        'Programming',
        'Flowchart',
        'Text',
        'Networking',
        'Rack equipment',
        'US electrical',
        'Computer hardware',
        'Blueprint'
      ];
      const icons = {
        Flowchart: '◇',
        Text: 'T',
        Networking: '⌘',
        'Rack equipment': '▤',
        'US electrical': 'ϟ',
        'Computer hardware': '▦',
        Programming: '{ }',
        Blueprint: 'ƒ'
      };
      const tree = {};
      for (const [k, c] of Object.entries(M.catalog()).flatMap(([k, c]) => [
        [k, c],
        ...(c.aliases || []).map((a) => [k, { ...c, ...a }])
      ])) {
        if (codeOnly && c.group !== 'Programming') continue;
        if (c.group === 'Programming' && programLevel === 'basic' && !c.code?.basic) continue;
        if (!(c.label + ' ' + c.group + ' ' + c.subcategory + ' ' + k).toLowerCase().includes(q)) continue;
        const path = [c.group, ...(c.subcategory || 'General').split(' / ')];
        let branch = tree;
        for (const part of path) branch = branch[part] ||= {};
        (branch.items ||= []).push([k, c]);
      }
      function entries(branch, path = []) {
        const countItems = (b) =>
          (b.items?.length || 0) +
          Object.entries(b).reduce((sum, [k, v]) => sum + (k === 'items' ? 0 : countItems(v)), 0);
        const keys = Object.keys(branch).filter((k) => k !== 'items');
        if (path[0] === 'Programming')
          keys.sort((a, b) => Number(b === 'Start here') - Number(a === 'Start here'));
        if (!path.length) keys.sort((a, b) => order.indexOf(a) - order.indexOf(b));
        return (
          keys
            .map((name) => {
              const p = [...path, name],
                key = p.join('|'),
                b = branch[name],
                count = countItems(b);
              return `<details data-symbol-category="${esc(key)}" ${q || paletteState.has(key) ? 'open' : ''}><summary><span>${esc(name === 'Blueprint' ? 'Unreal Engine 5' : name === 'Programming' ? 'Python blocks' : name)}</span><small>${count}</small></summary>${name === 'Programming' ? `<div class="program-palette-options"><button type="button" data-program-level="basic" aria-pressed="${programLevel === 'basic'}">Basic</button><button type="button" data-program-level="advanced" aria-pressed="${programLevel === 'advanced'}">Advanced</button><label><input type="checkbox" data-python-preview ${programUI?.shown ? 'checked' : ''}> Show Python</label></div>` : ''}${entries(b, p)}</details>`;
            })
            .join('') +
          (branch.items || [])
            .map(
              ([k, c]) =>
                `<div class="diagram-symbol-row" style="--symbol-color:${c.accent}"><button type="button" data-add="${k}" title="Click to add or drag onto canvas" ${readOnly ? 'disabled' : ''}><span class="diagram-symbol-icon" aria-hidden="true">${icons[c.group]}</span><span>${esc(c.label)}</span></button><button type="button" class="diagram-symbol-grip" data-drag-symbol="${k}" tabindex="-1" aria-label="Drag ${esc(c.label)} onto canvas" title="Drag to place (mouse or touch)" ${readOnly ? 'disabled' : ''}>⠿</button></div>`
            )
            .join('')
        );
      }
      symbols.innerHTML =
        entries(tree) ||
        `<p class="diagram-empty-search">No symbols found. Try a category or a shorter name.${programLevel === 'basic' ? '<button type="button" data-program-level="advanced">Search advanced Python blocks</button>' : ''}</p>`;
      syncProgramReading();
      symbols.querySelectorAll('details').forEach((el) =>
        el.addEventListener('toggle', () => {
          if (el.dataset.symbolCategory === 'Programming') syncProgramReading();
          if (q) return;
          if (el.open) {
            paletteState.add(el.dataset.symbolCategory);
            for (const child of el.querySelectorAll('details')) {
              child.open = true;
              paletteState.add(child.dataset.symbolCategory);
            }
          } else paletteState.delete(el.dataset.symbolCategory);
        })
      );
    }
    root.querySelectorAll('[data-tool]').forEach(
      (button) =>
        (button.onclick = () => {
          tool = button.dataset.tool;
          autoWiring = false;
          wireCursor = null;
          draftWire = null;
          reconnect = null;
          root
            .querySelectorAll('[data-tool]')
            .forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
          select('');
        })
    );
    $('[data-finish-wire]').onclick = () => {
      if (draftWire?.bends.length) {
        const end = draftWire.bends.pop();
        activateEndpoint(end);
      }
    };
    $('[data-cancel-wire]').onclick = () => {
      draftWire = null;
      reconnect = null;
      if (autoWiring) {
        tool = 'select';
        autoWiring = false;
        syncTools();
      }
      render();
    };
    $('[data-undo]').onclick = () => undo();
    $('[data-redo]').onclick = () => undo(true);
    $('[data-delete]').onclick = () => {
      if (selectedBend && selectedBend.wire === selected) {
        deleteBend(selectedBend.wire, selectedBend.index);
        return;
      }
      mutate(() => M.remove(doc, selected));
      selected = '';
      properties();
    };
    $('[data-reset]')?.addEventListener('click', () => {
      if (
        (options.examContext || confirm('Replace your current diagram with the teacher’s starting diagram? You can undo this reset.'))
      ) {
        mutate(() => (doc = M.clone(starter)));
        select('');
        fit();
      }
    });
    $('[data-zoom-in]').onclick = () => zoom(0.8);
    $('[data-zoom-out]').onclick = () => zoom(1.25);
    $('[data-fit]').onclick = fit;
    $('[data-wire-detail]').onclick = () => {
      commitProperty();
      wireView = wireView === 'clean' ? 'detailed' : 'clean';
      $('[data-wire-detail]').setAttribute('aria-pressed', String(wireView === 'detailed'));
      render();
    };
    for (const part of ['palette', 'inspector'])
      $('[data-toggle-' + part + ']').onclick = () => {
        root.classList.toggle(part + '-collapsed');
        $('[data-toggle-' + part + ']').setAttribute(
          'aria-expanded',
          String(!root.classList.contains(part + '-collapsed'))
        );
      };
    $('[data-save-copy]')?.addEventListener('click', async () => {
      commitProperty();
      const button = $('[data-save-copy]');
      button.disabled = true;
      try {
        const snapshot = M.clone(doc),
          v = version;
        chain = chain.then(async () => {
          if (disposed || original !== auth()) return false;
          try {
            await options.saveCopy(snapshot);
            saved = v;
            message(saved === version ? 'Saved a new personal copy' : 'Unsaved');
            return true;
          } catch (e) {
            message(e.message);
            return false;
          }
        });
        await chain;
      } finally {
        button.disabled = false;
      }
    });
    $('[data-export-json]').onclick = () => {
      commitProperty();
      download(JSON.stringify(doc, null, 2), 'diagram-backup.json', 'application/json');
    };
    $('[data-export-svg]').onclick = async () => {
      commitProperty();
      const snapshot = M.clone(doc),
        button = $('[data-export-svg]');
      button.disabled = true;
      try {
        await M.prepare(snapshot);
        if (!disposed) download(M.svg(snapshot, { wireView }), 'diagram.svg', 'image/svg+xml');
      } catch (e) {
        if (!disposed) message(e.message);
      } finally {
        button.disabled = false;
      }
    };
    $('[data-export-png]').onclick = async () => {
      commitProperty();
      const button = $('[data-export-png]'),
        snapshot = M.normalize(doc),
        b = M.bounds(snapshot);
      const scale = Math.min(2, 8192 / b.w, 8192 / b.h, Math.sqrt(24000000 / (b.w * b.h)));
      const width = Math.max(1, Math.ceil(b.w * scale)),
        height = Math.max(1, Math.ceil(b.h * scale));
      let url;
      button.disabled = true;
      try {
        await M.prepare(snapshot);
        const source = M.svg(snapshot, { wireView }).replace(
          /width="[^"]+" height="[^"]+"/,
          `width="${width}" height="${height}"`
        );
        url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }));
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(Error('PNG export could not render. Try exporting SVG.'));
          image.src = url;
        });
        if (disposed) return;
        const output = document.createElement('canvas');
        output.width = width;
        output.height = height;
        output.getContext('2d').drawImage(image, 0, 0, width, height);
        const blob = await new Promise((resolve) => output.toBlob(resolve, 'image/png'));
        if (!blob) throw Error('PNG export could not complete. Try exporting SVG.');
        if (!disposed) {
          download(blob, 'diagram.png', 'image/png');
          message('PNG exported · transparent background · sized to your diagram');
        }
        output.width = output.height = 0;
      } catch (e) {
        if (!disposed) message(e.message);
      } finally {
        if (url) URL.revokeObjectURL(url);
        button.disabled = false;
      }
    };
    $('[data-retry]').onclick = () => {
      flush();
    };
    $('[data-diagram-done]').onclick = done;
    $('[data-code-viewer]').onclick = () => programUI.show();
    programUI = window.LabDiagramProgramUI.attach({
      root,
      canvas,
      document: () => doc,
      committedDocument: () => (drag?.moved && drag.before ? JSON.parse(drag.before) : doc),
      selected: () => selected,
      select,
      readOnly,
      examContext:options.examContext,
      mutate: (fn, config) => mutate(() => fn(doc), config),
      dragged: () => drag?.node,
      reading: () => programReading,
      openIDE: openProgramIDE,
      level: () => programLevel
    });
    if (codeOnly) {
      root.classList.add('inspector-collapsed');
      $('[data-toggle-inspector]').setAttribute('aria-expanded', 'false');
    }
    let previousCanvasWidth = canvas.clientWidth;
    const resize = new ResizeObserver(() => {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) {
        if (previousCanvasWidth) view.w *= box.width / previousCanvasWidth;
        view.h = (view.w * box.height) / box.width;
        previousCanvasWidth = box.width;
      }
      render();
    });
    resize.observe(canvas);
    palette();
    properties();
    fit();
    if(options.guest){
      root.querySelectorAll('[data-retry],.diagram-saved-picker').forEach(element=>element.hidden=true);
    }
    message(readOnly ? 'Read-only diagram' : options.savedMessage || 'Ready · autosave on');
    if (innerWidth < 1000) {
      root.classList.add('inspector-collapsed');
      $('[data-toggle-inspector]').setAttribute('aria-expanded', 'false');
    }
    if (readOnly) {
      root
        .querySelectorAll('[data-tool=wire],[data-tool=fence],[data-reset],[data-retry]')
        .forEach((el) => (el.disabled = true));
    }
    active = {
      done,
      dispose,
      flush,
      getDocument: () => M.normalize(doc),
      getPython: () => programUI.source()
    };
    if(options.examContext){
      root.querySelector('.lab-report-eyebrow').textContent='EXAM · DIAGRAM RESPONSE';
      root.querySelectorAll('[data-export-json],[data-export-png],[data-export-svg],[data-save-copy],.diagram-saved-picker,[data-open-python]').forEach(el=>{el.hidden=true;if('disabled' in el)el.disabled=true;});
      releaseExamSurface=window.LabExams.registerSurface(root,{...options.examContext,beforePause:commitProperty});
    }
    canvas.focus({ preventScroll: true });
    return active;
  }
  let guestDraft;
  function guestMode(){const c=window.EagleIDE?.getContext?.()||{};return c.guestWorkspace??!(c.USER_TOKEN||c.TEACHER_TOKEN||c.ADMIN_TOKEN||c.WIKI_MANAGER_TOKEN);}
  async function openGuestLibrary(container){
    await M.ready();
    if(library?.isConnected){if(library.dataset.guest==='true'){library.querySelector('h1').focus();return;}library.remove();library=null;}
    const key=auth();
    if(!guestDraft||guestDraft.key!==key)guestDraft={key,name:'Untitled diagram',document:M.empty()};
    const root=document.createElement('section');root.className='lab-diagram-library lab-simulator-library';root.dataset.guest='true';
    root.innerHTML='<header><div><span class="lab-report-eyebrow">THE LAB · PUBLIC WORKSPACE</span><h1 tabindex="-1">Simulator</h1><p>Build circuits, networks, and Python programs. Guest diagrams stay in memory and are not saved to an account.</p></div></header><div class="diagram-library-actions"><label>Diagram name<input data-guest-name maxlength="100"></label><button type="button" class="btn run" data-guest-diagram>Enter Simulator</button></div>';
    (container||document.body).append(root);library=root;
    root.querySelector('input').value=guestDraft.name;
    root.querySelector('[data-guest-diagram]').onclick=async()=>{
      guestDraft.name=root.querySelector('input').value.trim()||'Untitled diagram';
      await open({title:guestDraft.name,document:guestDraft.document,guest:true,
        savedMessage:'Temporary diagram · not saved to an account',
        onChange:document=>{guestDraft.document=M.clone(document);},
        onDone:document=>{guestDraft.document=M.clone(document);}});
    };
    root.querySelector('h1').focus({preventScroll:true});
  }

  async function openLibrary({container=null}={}) {
    if(guestMode())return openGuestLibrary(container);
    if(library?.dataset.guest==='true'){library.remove();library=null;}
    await M.ready();
    if (library?.isConnected) {
      library.querySelector('h1').focus();
      return;
    }
    const original = auth(),
      root = document.createElement('section');
    root.className = 'lab-diagram-library'+(container?' lab-simulator-library':'');
    root.setAttribute('role',container?'region':'dialog');
    if(!container)root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'My diagrams');
    root.innerHTML =
      '<header><div><span class="lab-report-eyebrow">THE LAB</span><h1 tabindex="-1">Simulator</h1><p>Build a circuit, map a network, or bring Python to life. Your diagrams save to your account.</p></div><button class="btn secondary" data-library-close type="button">Back to reports</button></header><div class="diagram-library-actions"><label>Diagram name<input data-new-name maxlength="100" placeholder="Untitled diagram"></label><button class="btn run" data-new-diagram type="button">Create diagram</button><button class="btn secondary" data-import-trigger type="button">Import a backup</button><input data-import type="file" accept="application/json,.json" hidden></div><p role="status" data-library-status></p><div data-saved-diagrams></div>';
    (container||document.body).append(root);
    if(!container)root.querySelector('[data-library-close]').textContent='Done';
    if(container)container.querySelector('.lab-inline-status')?.remove();
    library = root;
    const disposeDocument = container?null:window.LabReportContent.documentView(root),
      $ = (s) => root.querySelector(s),
      status = $('[data-library-status]');
    async function load() {
      status.textContent = 'Loading diagrams…';
      try {
        const rows = await api('/api/lab-diagrams');
        if (!root.isConnected || original !== auth()) return;
        $('[data-saved-diagrams]').innerHTML =
          rows
            .map(
              (r) =>
                `<article><h2>${esc(r.name)}</h2><p>Updated ${esc(new Date(r.updatedAt * 1000).toLocaleString())}</p><button type="button" class="btn secondary" data-open="${r.id}">Open diagram</button><button type="button" class="btn secondary" data-remove="${r.id}" data-revision="${r.revision}">Delete</button></article>`
            )
            .join('') || '<p>No saved diagrams yet. Create your first diagram above.</p>';
        status.textContent = '';
      } catch (e) {
        status.textContent = e.message;
      }
    }
    async function edit(row) {
      const isCurrent=()=>root.isConnected&&original===auth()&&(!container||root.getClientRects().length>0);
      if(!isCurrent())return;
      const account = window.EagleIDE?.getContext?.(),
        email = (account?.currentUser?.email || account?.currentTeacher?.email || '').toLowerCase(),
        prefix = 'eagle-diagram-recovery:' + email + ':';
      let key = prefix + row.id,
        recovery;
      try {
        recovery = JSON.parse(sessionStorage.getItem(key) || 'null');
      } catch {}
      let doc = row.document;
      if (
        recovery?.document &&
        Date.now() - recovery.time < 7 * 86400000 &&
        confirm('Recover the unsynced diagram from this tab?')
      )
        doc = M.normalize(recovery.document);
      await open({
        isCurrent,
        title: row.name,
        document: doc,
        onChange: (document) => {
          try {
            sessionStorage.setItem(key, JSON.stringify({ document, time: Date.now() }));
          } catch {
            status.textContent = 'Device recovery storage is unavailable. Keep this tab open until saved.';
          }
        },
        save: async (document) => {
          let result;
          try {
            result = await api('/api/lab-diagrams/' + row.id, {
              method: 'PUT',
              body: JSON.stringify({ revision: row.revision, name: row.name, document })
            });
          } catch (e) {
            if (e.status === 409 && M.equal(e.current?.document, document)) result = e.current;
            else throw e;
          }
          row = result;
          try {
            sessionStorage.removeItem(key);
          } catch {}
          return true;
        },
        saveCopy: async (document) => {
          const saved = await api('/api/lab-diagrams', {
            method: 'POST',
            body: JSON.stringify({ name: (row.name + ' copy').slice(0, 100), document, revision: 0 })
          });
          try {
            sessionStorage.removeItem(key);
          } catch {}
          row = saved;
          key = prefix + row.id;
        },
        onDone: () => {
          try {
            sessionStorage.removeItem(key);
          } catch {}
          load();
        }
      });
    }
    $('[data-new-diagram]').onclick = async () => {
      const button = $('[data-new-diagram]');
      button.disabled = true;
      try {
        const row = await api('/api/lab-diagrams', {
          method: 'POST',
          body: JSON.stringify({
            name: $('[data-new-name]').value.trim() || 'Untitled diagram',
            document: M.empty(),
            revision: 0
          })
        });
        await edit(row);
        if(!active)await load();
      } catch (e) {
        status.textContent = e.message;
      } finally {
        button.disabled = false;
      }
    };
    $('[data-import]').onchange = async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        if (file.size > 192000) throw Error('Import a diagram backup under 192 KB');
        const document = M.normalize(JSON.parse(await file.text()));
        if (!root.isConnected || original !== auth()) return;
        const row = await api('/api/lab-diagrams', {
          method: 'POST',
          body: JSON.stringify({
            name: $('[data-new-name]').value.trim() || file.name.replace(/\.json$/i, '').slice(0, 100),
            document,
            revision: 0
          })
        });
        await edit(row);
        if(!active)await load();
      } catch (e) {
        status.textContent = e.message;
      }
      event.target.value = '';
    };
    root.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-open],[data-remove]');
      if (!button) return;
      button.disabled = true;
      try {
        if (button.dataset.open) {
          const row = await api('/api/lab-diagrams/' + button.dataset.open);
          if (root.isConnected) await edit(row);
        } else if (
          confirm('Delete this personal diagram? Report diagrams and submissions are kept separately.')
        ) {
          await api('/api/lab-diagrams/' + button.dataset.remove, {
            method: 'DELETE',
            body: JSON.stringify({ revision: Number(button.dataset.revision) })
          });
          await load();
        }
      } catch (e) {
        status.textContent = e.message;
      } finally {
        button.disabled = false;
      }
    });
    const suspended = (container?[]:[
      ...document.querySelectorAll(
        '.lab-report-overlay,.lab-section-editor,.lab-report-grading,.eagle-lab-workspace'
      )
    ]).map((el) => ({ el, inert: el.inert }));
    suspended.forEach(({ el }) => (el.inert = true));
    function libraryKeys(event) {
      if (container || active || !root.isConnected) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = [...root.querySelectorAll('button,input,select')].filter(
        (e) => !e.disabled && e.getClientRects().length
      );
      if (event.shiftKey && document.activeElement === items[0]) {
        event.preventDefault();
        items.at(-1).focus();
      } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
        event.preventDefault();
        items[0].focus();
      }
    }
    document.addEventListener('keydown', libraryKeys, true);
    function close() {
      if (active) return;
      disposeDocument?.();
      suspended.forEach(({ el, inert }) => {
        if (el.isConnected) el.inert = inert;
      });
      root.remove();
      library = null;
      window.removeEventListener('eagle-context-updated', changed);
      document.removeEventListener('keydown', libraryKeys, true);
    }
    function changed() {
      if (original !== auth()) {
        active?.dispose();
        close();
      }
    }
    window.addEventListener('eagle-context-updated', changed);
    $('[data-library-close]').onclick = container?()=>window.EagleLab?.selectTab('reports'):close;
    $('[data-import-trigger]').onclick=()=>$('[data-import]').click();
    await load();
    $('h1').focus();
  }
  window.LabDiagram = { open, openLibrary, active: () => active };
})();
