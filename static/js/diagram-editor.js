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
    ['none', 'dot', 'arrow', 'square', 'rj45', 'fiber', 'usb', 'sata', 'power']
      .map((v) => `<option>${v}</option>`)
      .join('');
  async function open(options = {}) {
    const openingAuth = auth();
    await M.ready();
    if (openingAuth !== auth() || (options.isCurrent && !options.isCurrent())) return;
    if (active) {
      await active.done();
      if (active) return;
    }
    if (openingAuth !== auth() || (options.isCurrent && !options.isCurrent())) return;
    let doc = M.normalize(options.document || M.empty()),
      starter = M.clone(options.starter || M.empty());
    const original = auth(),
      root = document.createElement('section');
    root.className = 'lab-diagram-editor';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', options.title || 'Diagram tool');
    root.innerHTML = `<header class="diagram-header"><div><span class="lab-report-eyebrow">EAGLE LAB · DIAGRAM TOOL</span><h1>${esc(options.title || 'Untitled diagram')}</h1></div><span data-diagram-status role="status" aria-live="polite"></span><button type="button" class="btn secondary" data-export-json>Download backup</button><button type="button" class="btn secondary" data-export-svg>Export SVG</button>${options.saveCopy ? '<button type="button" class="btn secondary" data-save-copy>Save a copy</button>' : ''}<button type="button" class="btn run" data-diagram-done>Done</button></header>
      <div class="diagram-toolbar" role="toolbar" aria-label="Diagram controls"><button type="button" data-tool="select" aria-pressed="true">Select / move</button><button type="button" data-tool="pan">Pan</button><button type="button" data-tool="wire">Wire / line</button><button type="button" data-finish-wire hidden>Finish line here</button><button type="button" data-cancel-wire hidden>Cancel line</button><button type="button" data-undo>Undo</button><button type="button" data-redo>Redo</button><button type="button" data-delete>Delete</button>${options.starter ? '<button type="button" data-reset>Reset to starting diagram</button>' : ''}<button type="button" data-zoom-out aria-label="Zoom out">−</button><button type="button" data-fit>Fit diagram</button><button type="button" data-zoom-in aria-label="Zoom in">+</button><button type="button" data-toggle-palette aria-expanded="true">Symbols</button><button type="button" data-toggle-inspector aria-expanded="true">Properties</button><button type="button" data-retry>Save now</button>${!options.readOnly ? '<details class="diagram-saved-picker"><summary>My diagrams</summary><div><select data-saved-copy aria-label="Saved diagram to copy"></select><button type="button" data-load-copy>Use as copy</button><span data-copy-error role="status"></span></div></details>' : ''}</div>
      <div class="diagram-layout"><aside class="diagram-palette" aria-label="Diagram symbols"><label>Find a symbol<input type="search" data-symbol-search placeholder="CPU, rack, loop…"></label><div data-symbols></div></aside><div class="diagram-canvas" tabindex="0" role="group" aria-label="Diagram canvas. Drag shapes to move; use arrow keys to nudge. Tap two connectors to wire. Pinch or use zoom controls."></div><aside class="diagram-inspector" aria-label="Selected element properties"></aside></div><footer class="diagram-help">Drag a symbol to move it. Tap two ports to connect; use Wire / line for free lines and bends. Drag the empty canvas to pan; pinch to zoom. Delete removes the selection. Ctrl/⌘ Z undoes.</footer>`;
    document.body.append(root);
    const $ = (s) => root.querySelector(s),
      canvas = $('.diagram-canvas'),
      inspector = $('.diagram-inspector'),
      status = $('[data-diagram-status]');
    const suspended = [
      ...document.querySelectorAll(
        '.lab-report-overlay,.lab-section-editor,.lab-report-grading,.lab-diagram-library,.eagle-lab-workspace'
      )
    ].map((el) => ({ el, inert: el.inert }));
    suspended.forEach(({ el }) => (el.inert = true));
    const disposeDocument = window.LabReportContent.documentView(root);
    let selected = '',
      tool = 'select',
      draftWire = null,
      reconnect = null,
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
      pinch = null;
    let propertyTimer,
      propertyJob = null;
    function commitProperty() {
      clearTimeout(propertyTimer);
      const job = propertyJob;
      propertyJob = null;
      job?.();
    }
    const pointers = new Map(),
      readOnly = !!options.readOnly;
    const style = { color: '#2563eb', width: 2, dash: 'solid', start: 'none', end: 'arrow', label: '' };
    function message(text) {
      status.textContent = text;
    }
    function changed() {
      version++;
      options.onChange?.(M.clone(doc));
      clearTimeout(timer);
      message(readOnly ? 'Read-only diagram' : 'Unsaved');
      if (!readOnly) timer = setTimeout(flush, 650);
      render();
    }
    function mutate(fn) {
      commitProperty();
      if (readOnly) return;
      const before = JSON.stringify(doc);
      try {
        fn();
        doc = M.normalize(doc);
        if (JSON.stringify(doc) !== before) {
          history.push(before);
          if (history.length > 20) history.shift();
          future = [];
          changed();
        }
      } catch (e) {
        doc = JSON.parse(before);
        message(e.message);
        render();
      }
    }
    function flush() {
      commitProperty();
      clearTimeout(timer);
      if (readOnly || version === saved) return chain;
      const snapshot = M.clone(doc),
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
    function dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      clearTimeout(propertyTimer);
      propertyJob = null;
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
      x: Math.round(Math.max(0, Math.min(6000, p.x))),
      y: Math.round(Math.max(0, Math.min(4000, p.y)))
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
      const w = Math.max(180, Math.min(12000, view.w * factor)),
        f = w / view.w;
      view = { x: p.x - (p.x - view.x) * f, y: p.y - (p.y - view.y) * f, w, h: view.h * f };
      render();
    }
    function render() {
      const before = canvas.querySelector('svg'),
        focus = before?.contains(document.activeElement) ? document.activeElement.dataset : null;
      canvas.innerHTML = M.svg(doc, {
        interactive: true,
        grid: true,
        viewBox: `${view.x} ${view.y} ${view.w} ${view.h}`
      });
      const svg = canvas.querySelector('svg');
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
      if (w && !readOnly)
        w.bends.forEach((p, i) => {
          const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          for (const [k, v] of Object.entries({
            cx: p.x,
            cy: p.y,
            r: 8,
            fill: '#fff',
            stroke: '#0284c7',
            'stroke-width': 2,
            'data-bend': i
          }))
            c.setAttribute(k, v);
          svg.append(c);
        });
      if (draftWire) {
        const p = M.point(doc, draftWire.from),
          c = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        c.setAttribute('points', [p, ...draftWire.bends].map((p) => p.x + ',' + p.y).join(' '));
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
      else if (focus?.wire)
        svg.querySelector(`[data-wire="${CSS.escape(focus.wire)}"]`)?.focus({ preventScroll: true });
    }
    function select(identity) {
      commitProperty();
      selected = identity;
      properties();
      render();
    }
    function attachProperties() {
      inspector.querySelectorAll('[data-property]').forEach((input) => {
        const apply = (refresh = true) => {
          const key = input.dataset.property,
            value = input.type === 'number' ? Number(input.value) : input.value;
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
                  v.y =
                    n.y +
                    44 +
                    (n.rackUnits + 1 - Number(v.slot.slice(1)) - M.catalog()[v.kind].rackSize) * 40;
              } else n[key] = ['width', 'fontSize'].includes(key) ? Number(value) : value;
            } else style[key] = ['width'].includes(key) ? Number(value) : value;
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
          if (p.kind === 'rack') {
            const u = Number($('[name=mountSlot]').value);
            if (!Number.isInteger(u) || u < 1 || u > p.rackUnits + 1 - M.catalog()[n.kind].rackSize)
              throw Error('Choose a valid bottom U');
            M.move(doc, n, p.x + 44, p.y + 44 + (p.rackUnits + 1 - u - M.catalog()[n.kind].rackSize) * 40);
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
          w.bends = M.route(doc, w).slice(1, -1);
        })
      );
      inspector
        .querySelector('[data-clear-bends]')
        ?.addEventListener('click', () =>
          mutate(() => (doc.wires.find((v) => v.id === selected).bends = []))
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
              return clamp({ x: a[0], y: a[1] });
            });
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
        inspector.querySelectorAll('input,textarea,select,button').forEach((el) => (el.disabled = true));
    }
    function properties() {
      const n = doc.nodes.find((n) => n.id === selected),
        w = doc.wires.find((n) => n.id === selected),
        item = n || w || style;
      const accent =
        !n ||
        ['Flowchart', 'Programming', 'Blueprint'].includes(M.catalog()[n.kind].group) ||
        ['cloud', 'access_point'].includes(n.kind);
      const label = (name, body) => `<label>${name}${body}</label>`,
        prop = (key, value, type = 'text', extra = '') =>
          `<input data-property="${key}" type="${type}" value="${esc(value)}" ${extra}>`;
      inspector.innerHTML =
        `<h2>${n ? esc(M.catalog()[n.kind].label) : w ? 'Wire properties' : 'Line defaults'}</h2>` +
        (n || w
          ? label(
              'Label',
              `<textarea data-property="label" maxlength="${n ? 500 : 200}" rows="3">${esc(item.label)}</textarea>`
            )
          : '<p>Select an element to edit it. Add a symbol from the palette. These settings apply to new wires.</p>') +
        (accent ? label(n ? 'Accent color' : 'Line color', prop('color', item.color, 'color')) : '');
      if (n) {
        inspector.innerHTML +=
          label('Text color', prop('textColor', n.textColor, 'color')) +
          label('Text size', prop('fontSize', n.fontSize, 'number', 'min="10" max="36"')) +
          `<div class="diagram-pair">${label('X', `<input name="posX" type="number" value="${n.x}" min="0" max="6000">`)}${label('Y', `<input name="posY" type="number" value="${n.y}" min="0" max="4000">`)}</div><button type="button" data-position>Move / snap to position</button>`;
        if (n.kind === 'blueprint')
          for (const k of ['inputs', 'outputs'])
            inspector.innerHTML += label(
              k === 'inputs' ? 'Input pins · one per line' : 'Output pins · one per line',
              `<textarea data-property="${k}" rows="5">${esc(n[k].join('\n'))}</textarea>`
            );
        if (n.kind === 'rack')
          inspector.innerHTML += label(
            'Rack size',
            `<select data-property="rackUnits">${[12, 16, 24, 42].map((u) => `<option ${u === n.rackUnits ? 'selected' : ''}>${u}</option>`).join('')}</select>`
          );
        const rack = !!M.catalog()[n.kind].rackSize,
          mounts = M.catalog().motherboard.mounts.filter((m) => m.kind === n.kind),
          parents = doc.nodes.filter(
            (p) => p.id !== n.id && (rack ? p.kind === 'rack' : mounts.length && p.kind === 'motherboard')
          );
        if (parents.length)
          inspector.innerHTML +=
            label(
              rack ? 'Mount in rack' : 'Mount on motherboard',
              `<select name="mountParent">${parents.map((p) => `<option value="${esc(p.id)}">${esc(p.label || p.kind)}</option>`).join('')}</select>`
            ) +
            label(
              rack ? 'Bottom U' : 'Socket',
              rack
                ? '<input name="mountSlot" type="number" min="1" max="42" value="1">'
                : `<select name="mountSlot">${mounts.map((m) => `<option value="${m.id}">${m.id}</option>`).join('')}</select>`
            ) +
            `<button type="button" data-mount>Snap into place</button><p>${n.parent ? 'Mounted · ' + esc(n.slot) : 'Or drag close to the matching slot.'}</p>`;
      } else {
        inspector.innerHTML +=
          label(
            'Line weight',
            `<select data-property="width">${[1, 2, 3, 4, 5, 6, 7, 8].map((v) => `<option ${v === item.width ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          ) +
          label(
            'Line type',
            `<select data-property="dash">${['solid', 'dashed', 'dotted'].map((v) => `<option ${v === item.dash ? 'selected' : ''}>${v}</option>`).join('')}</select>`
          );
        for (const end of ['start', 'end'])
          inspector.innerHTML += label(
            end === 'start' ? 'Start endpoint' : 'End endpoint',
            `<select data-property="${end}">${endpointOptions().replace('<option>' + item[end] + '</option>', '<option selected>' + item[end] + '</option>')}</select>`
          );
        if (w)
          inspector.innerHTML +=
            '<button type="button" data-reconnect="from">Reconnect start</button><button type="button" data-reconnect="to">Reconnect end</button><button type="button" data-explicit-bends>Edit bends on canvas</button><button type="button" data-clear-bends>Automatic right-angle route</button>' +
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
      attachProperties();
    }
    function endpointAt(event) {
      const p = event.target.closest('[data-port]');
      return p ? { node: p.dataset.owner, port: p.dataset.port } : clamp(screenPoint(event));
    }
    function activateEndpoint(endpoint) {
      if (readOnly) return;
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
        render();
        return;
      }
      if (!draftWire) {
        draftWire = { from: endpoint, bends: [] };
        message(
          'Tap the destination connector. Tap canvas points for bends; Finish line here ends a free line.'
        );
      } else {
        const d = draftWire;
        mutate(() => {
          const w = M.connect(doc, d.from, endpoint, style);
          w.bends = d.bends;
          selected = w.id;
        });
        draftWire = null;
        properties();
      }
      render();
    }
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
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
      const node = event.target.closest('[data-node]'),
        wire = event.target.closest('[data-wire]'),
        bend = event.target.closest('[data-bend]'),
        port = event.target.closest('[data-port]');
      const p = screenPoint(event);
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        p,
        view: { ...view },
        before: JSON.stringify(doc),
        node: node?.dataset.node,
        bend: bend?.dataset.bend,
        endpoint: port ? endpointAt(event) : null,
        target: event.target,
        moved: false
      };
      if (!port && tool !== 'wire' && !reconnect) {
        if (node) select(node.dataset.node);
        else if (wire) select(wire.dataset.wire);
        else if (!bend) select('');
      }
      event.preventDefault();
      canvas.focus({ preventScroll: true });
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && pointers.size === 2) {
        const ps = [...pointers.values()],
          d = Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y),
          f = Math.max(
            180 / pinch.view.w,
            Math.min(12000 / pinch.view.w, Math.max(0.2, Math.min(5, pinch.distance / Math.max(1, d))))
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
      if (drag.endpoint || tool === 'wire' || reconnect) return;
      if (drag.node && !readOnly && tool !== 'pan') {
        doc = JSON.parse(drag.before);
        const n = doc.nodes.find((n) => n.id === drag.node),
          p = screenPoint(event);
        try {
          M.move(doc, n, n.x + p.x - drag.p.x, n.y + p.y - drag.p.y);
        } catch (e) {
          message(e.message);
        }
      } else if (drag.bend !== undefined && !readOnly) {
        const w = doc.wires.find((w) => w.id === selected);
        w.bends[Number(drag.bend)] = clamp(screenPoint(event));
      } else {
        view = {
          ...drag.view,
          x: drag.view.x - ((event.clientX - drag.x) * drag.view.w) / canvas.clientWidth,
          y: drag.view.y - ((event.clientY - drag.y) * drag.view.h) / canvas.clientHeight
        };
      }
      render();
    });
    function end(event, cancel = false) {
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
        doc = JSON.parse(d.before);
        render();
        return;
      }
      if (d.moved) {
        if (JSON.stringify(doc) !== d.before) {
          history.push(d.before);
          if (history.length > 20) history.shift();
          future = [];
          changed();
          properties();
        }
        return;
      }
      if (d.endpoint || tool === 'wire' || reconnect) {
        const ep = d.endpoint || clamp(screenPoint(event));
        if (draftWire && !d.endpoint && !reconnect) {
          if (draftWire.bends.length >= 32) message('Use at most 32 bends');
          else draftWire.bends.push(ep);
          render();
        } else activateEndpoint(ep);
      }
    }
    canvas.addEventListener('pointerup', (e) => end(e));
    canvas.addEventListener('pointercancel', (e) => end(e, true));
    canvas.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        if (event.ctrlKey || event.metaKey)
          zoom(Math.exp(Math.max(-0.5, Math.min(0.5, event.deltaY * 0.002))), screenPoint(event));
        else {
          view.x += (event.deltaX * view.w) / canvas.clientWidth;
          view.y += (event.deltaY * view.h) / canvas.clientHeight;
          render();
        }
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
        draftWire = null;
        reconnect = null;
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
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        mutate(() => M.remove(doc, selected));
        selected = '';
        properties();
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
    if (picker) {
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
    $('[data-symbol-search]').oninput = palette;
    function palette() {
      const q = $('[data-symbol-search]').value.toLowerCase(),
        groups = new Map();
      for (const [k, c] of Object.entries(M.catalog()))
        if ((c.label + ' ' + c.group).toLowerCase().includes(q)) {
          if (!groups.has(c.group)) groups.set(c.group, []);
          groups.get(c.group).push([k, c]);
        }
      $('[data-symbols]').innerHTML = [...groups]
        .map(
          ([group, items]) =>
            `<details open><summary>${esc(group)}</summary>${items.map(([k, c]) => `<button type="button" data-add="${k}" ${readOnly ? 'disabled' : ''}>${esc(c.label)}</button>`).join('')}</details>`
        )
        .join('');
      $('[data-symbols]')
        .querySelectorAll('[data-add]')
        .forEach(
          (button) =>
            (button.onclick = () => {
              mutate(() => {
                if (doc.nodes.length >= 150) throw Error('Use up to 150 elements');
                const n = M.make(
                  button.dataset.add,
                  Math.max(0, view.x + view.w * 0.35),
                  Math.max(0, view.y + view.h * 0.25)
                );
                n.x = Math.min(6000, n.x);
                n.y = Math.min(4000, n.y);
                doc.nodes.push(n);
                selected = n.id;
              });
              properties();
              if (innerWidth < 800) {
                root.classList.add('palette-collapsed');
                $('[data-toggle-palette]').setAttribute('aria-expanded', 'false');
              }
            })
        );
    }
    root.querySelectorAll('[data-tool]').forEach(
      (button) =>
        (button.onclick = () => {
          tool = button.dataset.tool;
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
      render();
    };
    $('[data-undo]').onclick = () => undo();
    $('[data-redo]').onclick = () => undo(true);
    $('[data-delete]').onclick = () => {
      mutate(() => M.remove(doc, selected));
      selected = '';
      properties();
    };
    $('[data-reset]')?.addEventListener('click', () => {
      if (
        confirm('Replace your current diagram with the teacher’s starting diagram? You can undo this reset.')
      ) {
        mutate(() => (doc = M.clone(starter)));
        select('');
        fit();
      }
    });
    $('[data-zoom-in]').onclick = () => zoom(0.8);
    $('[data-zoom-out]').onclick = () => zoom(1.25);
    $('[data-fit]').onclick = fit;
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
    $('[data-export-json]').onclick = () =>
      download(JSON.stringify(doc, null, 2), 'diagram-backup.json', 'application/json');
    $('[data-export-svg]').onclick = () => download(M.svg(doc), 'diagram.svg', 'image/svg+xml');
    $('[data-retry]').onclick = () => flush();
    $('[data-diagram-done]').onclick = done;
    const resize = new ResizeObserver(() => {
      const box = canvas.getBoundingClientRect();
      if (box.width && box.height) view.h = (view.w * box.height) / box.width;
      render();
    });
    resize.observe(canvas);
    palette();
    properties();
    fit();
    message(readOnly ? 'Read-only diagram' : options.savedMessage || 'Ready · autosave on');
    if (innerWidth < 1000) {
      root.classList.add('inspector-collapsed');
      $('[data-toggle-inspector]').setAttribute('aria-expanded', 'false');
    }
    if (readOnly) {
      root
        .querySelectorAll('[data-tool=wire],[data-reset],[data-retry]')
        .forEach((el) => (el.disabled = true));
    }
    active = { done, dispose, flush, getDocument: () => M.clone(doc) };
    canvas.focus({ preventScroll: true });
    return active;
  }
  async function openLibrary() {
    await M.ready();
    if (library?.isConnected) {
      library.querySelector('h1').focus();
      return;
    }
    const original = auth(),
      root = document.createElement('section');
    root.className = 'lab-diagram-library';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'My diagrams');
    root.innerHTML =
      '<header><div><span class="lab-report-eyebrow">EAGLE LAB</span><h1 tabindex="-1">My diagrams</h1><p>Create a diagram or continue one saved to your account.</p></div><button class="btn secondary" data-library-close type="button">Done</button></header><div class="diagram-library-actions"><label>Diagram name<input data-new-name maxlength="100" placeholder="Untitled diagram"></label><button class="btn run" data-new-diagram type="button">Create diagram</button><label>Import a backup<input data-import type="file" accept="application/json,.json"></label></div><p role="status" data-library-status></p><div data-saved-diagrams></div>';
    document.body.append(root);
    library = root;
    const disposeDocument = window.LabReportContent.documentView(root),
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
        isCurrent: () => root.isConnected && original === auth(),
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
    const suspended = [
      ...document.querySelectorAll(
        '.lab-report-overlay,.lab-section-editor,.lab-report-grading,.eagle-lab-workspace'
      )
    ].map((el) => ({ el, inert: el.inert }));
    suspended.forEach(({ el }) => (el.inert = true));
    function libraryKeys(event) {
      if (active || !root.isConnected) return;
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
    $('[data-library-close]').onclick = close;
    await load();
    $('h1').focus();
  }
  window.LabDiagram = { open, openLibrary, active: () => active };
})();
