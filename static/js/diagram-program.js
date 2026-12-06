/* Structured Python blocks: bounded data, layout and source generation. Never executes code. */
(function (root) {
  'use strict';
  const geometry = new WeakMap();
  const is = (n, c) => c[n.kind]?.shape === 'program';
  const spec = (n, c) => c[n.kind]?.code;
  function init(n, c) {
    const s = spec(n, c);
    if (!s) return;
    n.program = {
      values: Object.fromEntries((s.fields || []).filter((f) => f.options).map((f) => [f.key, f.options[0]])),
      argCount: s.args ? (s.minArgs ?? 1) : 0,
      order: 0
    };
  }
  function fields(n, c) {
    const s = spec(n, c);
    if (!s) return [];
    if (n.program?.source !== undefined)
      return [{ key: 'source', label: 'Python', multiline: true, required: true, acceptExpression: false }];
    const out = (s.fields || []).map((f) => ({
      ...f,
      acceptExpression:
        ![
          'name',
          'target',
          'variable',
          'attribute',
          'module',
          'names',
          'text',
          'returns',
          'decorators',
          'source',
          'header'
        ].includes(f.key) && !f.options
    }));
    if (s.args)
      for (let i = 0; i < (n.program?.argCount ?? s.minArgs ?? 1); i++)
        out.push({
          key: 'arg' + i,
          label: s.parameterNames?.[i] || (s.op === 'def' ? 'Parameter ' + (i + 1) : 'Value ' + (i + 1)),
          required: i < (s.requiredArgs || 0),
          placeholder: s.op === 'def' ? 'parameter name' : '"text", True, 12 or a variable',
          argument: true,
          acceptExpression: s.op !== 'def'
        });
    if (s.op === 'def')
      for (let i = 0; i < n.program.argCount; i++)
        out.push(
          {
            key: 'default' + i,
            label: 'Default ' + (i + 1),
            required: false,
            acceptExpression: true,
            advanced: true
          },
          {
            key: 'type' + i,
            label: 'Type ' + (i + 1),
            required: false,
            acceptExpression: true,
            advanced: true
          }
        );
    if (s.args && s.op !== 'def')
      for (let i = 0; i < n.program.argCount; i++)
        out.push({
          key: 'argName' + i,
          label: 'Keyword ' + (i + 1),
          required: false,
          acceptExpression: false,
          advanced: true
        });
    if (n.program?.values?.comment !== undefined || n.program?.details)
      out.push({ key: 'comment', label: 'Comment', advanced: true, acceptExpression: false });
    return out;
  }
  const children = (d, n, slot) =>
    d.nodes
      .filter((v) => v.program?.parent === n.id && (v.program.slot || 'body') === slot)
      .sort(
        (a, b) =>
          (a.program.order || 0) - (b.program.order || 0) ||
          a.y - b.y ||
          a.x - b.x ||
          a.id.localeCompare(b.id)
      );
  function descendants(d, n, seen = new Set()) {
    for (const child of d.nodes.filter((v) => v.program?.parent === n.id)) {
      if (seen.has(child)) continue;
      seen.add(child);
      descendants(d, child, seen);
    }
    return seen;
  }
  function validate(d, c) {
    const ids = new Map(d.nodes.map((n) => [n.id, n]));
    for (const n of d.nodes) {
      if (n.program === undefined) continue;
      if (!is(n, c) || !n.program || typeof n.program !== 'object' || Array.isArray(n.program))
        throw Error('Invalid Python block data');
      const p = n.program;
      if (p.details !== undefined && typeof p.details !== 'boolean') throw Error('Invalid Python options');
      if (
        !p.values ||
        typeof p.values !== 'object' ||
        Array.isArray(p.values) ||
        Object.keys(p.values).length > 96
      )
        throw Error('Use up to 96 block fields');
      for (const [k, v] of Object.entries(p.values))
        if (
          !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(k) ||
          typeof v !== 'string' ||
          v.length > 2048 ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)
        )
          throw Error('Invalid Python parameter');
      if (
        !Number.isInteger(p.argCount) ||
        p.argCount < 0 ||
        p.argCount > 16 ||
        !Number.isInteger(p.order) ||
        p.order < 0 ||
        p.order > 100000
      )
        throw Error('Invalid block ordering or argument count');
      if (p.source !== undefined && (typeof p.source !== 'string' || p.source.length > 16000))
        throw Error('Python blocks support up to 16000 source characters');
      if (p.parent) {
        const parent = ids.get(p.parent);
        if (!parent?.program || !is(parent, c) || parent === n) throw Error('Invalid Python block parent');
        if (p.slot === 'body') {
          if (!spec(parent, c)?.body) throw Error('That block cannot contain statements');
        } else if (
          !spec(n, c)?.expression ||
          !fields(parent, c).some((f) => f.key === p.slot && f.acceptExpression !== false)
        )
          throw Error('Choose an expression parameter');
        if (p.slot !== 'body' && children(d, parent, p.slot).length > 1)
          throw Error('A parameter accepts one expression block');
        let v = n,
          depth = 0;
        const seen = new Set();
        while (v.program?.parent) {
          if (seen.has(v.id) || ++depth > 24)
            throw Error('Python blocks cannot be cyclic or more than 24 levels deep');
          seen.add(v.id);
          v = ids.get(v.program.parent);
          if (!v) throw Error('Missing Python block parent');
        }
      } else if (p.slot) throw Error('A block slot requires its parent');
    }
  }
  function layout(d, c) {
    const visiting = new Set();
    function measure(n) {
      if (visiting.has(n.id)) throw Error('Cyclic Python blocks');
      visiting.add(n.id);
      const s = spec(n, c);
      if (!n.program || !s) {
        visiting.delete(n.id);
        return { w: c[n.kind].w, h: c[n.kind].h };
      }
      const fs = fields(n, c).filter(
        (f) => !f.advanced || n.program.details || n.program.values[f.key] || children(d, n, f.key).length
      );
      let w = 320,
        y = 44;
      const rows = [];
      for (const f of fs) {
        const child = children(d, n, f.key)[0],
          cs = child && measure(child),
          height = cs ? cs.h + 14 : f.multiline ? 100 : 48;
        w = Math.max(w, cs ? cs.w + 120 : 320);
        rows.push({ field: f, x: 12, y, w: 0, h: height, child });
        y += height;
      }
      let body = null;
      const nested = children(d, n, 'body');
      if (s.body) {
        let h = 58;
        for (const child of nested) {
          const cs = measure(child);
          h += cs.h + 10;
          w = Math.max(w, cs.w + 48);
        }
        body = { x: 24, y: y + 8, w: 0, h };
        y += h + 24;
      }
      const follow = suggestions(n),
        followY = y + 6;
      const g = { w, h: Math.max(70, y + (follow.length ? 46 : 12)), rows, body, follow, followY };
      for (const row of rows) row.w = w - 24;
      if (body) body.w = w - 40;
      geometry.set(n, g);
      visiting.delete(n.id);
      return g;
    }
    function place(n) {
      const g = geometry.get(n);
      if (!g) return;
      for (const row of g.rows)
        if (row.child) {
          row.child.x = n.x + 104;
          row.child.y = n.y + row.y + 6;
          place(row.child);
        }
      if (g.body) {
        let y = n.y + g.body.y + 12;
        for (const child of children(d, n, 'body')) {
          child.x = n.x + 24;
          child.y = y;
          place(child);
          y += geometry.get(child).h + 10;
        }
      }
    }
    for (const n of d.nodes.filter((n) => is(n, c) && n.program && !n.program.parent)) {
      measure(n);
      place(n);
    }
  }
  const size = (n) => geometry.get(n);
  function migrate(n, c) {
    if (n.program || !spec(n, c)) return;
    const original = n.label;
    init(n, c);
    if (original !== c[n.kind].template && original !== c[n.kind].label) n.program.source = original;
  }
  const signature = (d) =>
    JSON.stringify(
      d.nodes.filter((n) => n.program).map((n) => ({ id: n.id, kind: n.kind, program: n.program }))
    );
  function suggestions(n) {
    const map = {
      py_if: ['py_elif', 'py_else'],
      py_elif: ['py_elif', 'py_else'],
      loop: ['py_else'],
      py_while: ['py_else'],
      py_try: ['py_except', 'py_finally'],
      py_except: ['py_except', 'py_else', 'py_finally'],
      function: ['py_return'],
      py_async: ['py_return'],
      py_class: ['function'],
      variable: ['program']
    };
    return map[n.kind] || [];
  }
  function target(d, n, x, y, c, point = { x: x + 30, y: y + 15 }) {
    const excluded = new Set([n, ...descendants(d, n)]);
    const depth = (p) => {
      let count = 0;
      while (p?.program?.parent && count < 25) {
        count++;
        p = d.nodes.find((v) => v.id === p.program.parent);
      }
      return count;
    };
    let best;
    for (const parent of d.nodes) {
      if (excluded.has(parent) || !parent.program) continue;
      const g = size(parent);
      if (!g) continue;
      const candidates = [
        ...(g.body ? [{ ...g.body, slot: 'body' }] : []),
        ...g.rows
          .filter(
            (r) => (!r.child || r.child === n) && r.field.acceptExpression !== false && spec(n, c)?.expression
          )
          .map((r) => ({ ...r, x: 94, w: g.w - 106, slot: r.field.key }))
      ];
      for (const r of candidates) {
        if (
          point.x < parent.x + r.x - 12 ||
          point.x > parent.x + r.x + r.w + 12 ||
          point.y < parent.y + r.y - 10 ||
          point.y > parent.y + r.y + r.h + 10
        )
          continue;
        const siblings = children(d, parent, r.slot).filter((v) => v !== n);
        let index = siblings.findIndex((v) => point.y < v.y + (size(v)?.h || 70) / 2);
        if (index < 0) index = siblings.length;
        const score = depth(parent) * 10 + (r.slot === 'body' ? 0 : 5);
        if (!best || score > best.score)
          best = {
            parent,
            slot: r.slot,
            index,
            score,
            marker:
              r.slot === 'body'
                ? {
                    x: parent.x + r.x,
                    y: index < siblings.length ? siblings[index].y - 5 : parent.y + r.y + r.h - 36,
                    w: r.w,
                    h: 5
                  }
                : { x: parent.x + r.x, y: parent.y + r.y, w: r.w, h: r.h }
          };
      }
    }
    return best;
  }
  function float(d, n, x, y, c) {
    migrate(n, c);
    delete n.program.parent;
    delete n.program.slot;
    n.x = x;
    n.y = y;
    layout(d, c);
  }
  function attach(d, n, t, c) {
    if (t) {
      n.program.parent = t.parent.id;
      n.program.slot = t.slot;
      const siblings = children(d, t.parent, t.slot).filter((v) => v !== n);
      siblings.splice(t.index, 0, n);
      siblings.forEach((v, i) => (v.program.order = i));
    }
    validate(d, c);
    layout(d, c);
  }
  function drop(d, n, x, y, c, point) {
    migrate(n, c);
    layout(d, c);
    const t = target(d, n, x, y, c, point);
    float(d, n, x, y, c);
    attach(d, n, t, c);
    return t;
  }
  function followUp(d, anchor, kind, c, id) {
    if (d.nodes.length >= 150) throw Error('Use up to 150 blocks');
    const s = c[kind],
      n = {
        id,
        kind,
        x: anchor.x,
        y: anchor.y + (size(anchor)?.h || 80) + 12,
        label: s.template ?? s.label,
        color: s.accent,
        fontSize: 14,
        textColor: '#111111'
      };
    init(n, c);
    const inside = ['function', 'py_async', 'py_class'].includes(anchor.kind);
    const parent = inside ? anchor : d.nodes.find((v) => v.id === anchor.program.parent);
    const siblings = parent
      ? children(d, parent, 'body')
      : d.nodes.filter((v) => v.program && !v.program.parent).sort((a, b) => a.y - b.y);
    let index = inside ? siblings.length : siblings.indexOf(anchor) + 1;
    if (kind === 'py_else' && siblings.slice(index).some((v) => v.kind === 'py_else'))
      throw Error('This stack already has an Else block');
    if (kind === 'program' && anchor.kind === 'variable')
      n.program.values.arg0 = anchor.program.values.target || '';
    d.nodes.push(n);
    if (parent) attach(d, n, { parent, slot: 'body', index }, c);
    else layout(d, c);
    return n;
  }
  function nest(d, parent, key, kind, c, id) {
    if (!fields(parent, c).some((f) => f.key === key && f.acceptExpression !== false))
      throw Error('Choose a value parameter');
    if (children(d, parent, key).length) throw Error('Remove the existing expression first');
    const s = c[kind];
    if (!s?.code?.expression) throw Error('Choose a function or expression');
    if (d.nodes.length >= 150) throw Error('Use up to 150 blocks');
    const n = {
      id,
      kind,
      x: parent.x,
      y: parent.y,
      label: s.template ?? s.label,
      color: s.accent,
      fontSize: 14,
      textColor: '#111111'
    };
    init(n, c);
    n.program.parent = parent.id;
    n.program.slot = key;
    d.nodes.push(n);
    validate(d, c);
    layout(d, c);
    return n;
  }
  function compile(d, c) {
    const errors = [],
      lines = [],
      lineBlocks = [];
    let depth = 0;
    const error = (n, message) => errors.push({ id: n.id, message });
    function value(n, key, required = true) {
      const child = children(d, n, key)[0];
      if (child) return expression(child);
      const v = String(n.program?.values?.[key] || '').trim();
      if (required && !v) error(n, 'Fill in ' + (fields(n, c).find((f) => f.key === key)?.label || key));
      return v;
    }
    function args(n) {
      const s = spec(n, c),
        out = [];
      for (let i = 0; i < n.program.argCount; i++) {
        const v = value(n, 'arg' + i, i < (s.requiredArgs || 0));
        if (!v) {
          if (i < n.program.argCount - 1) error(n, 'Fill arguments from left to right');
          continue;
        }
        const name = String(n.program.values['argName' + i] || '').trim();
        out.push(name ? name + '=' + v : v);
      }
      return out.join(', ');
    }
    function expression(n) {
      if (++depth > 24) throw Error('Expression nesting exceeds 24 levels');
      let out;
      const s = spec(n, c),
        v = (k, r = true) => value(n, k, r);
      if (n.program?.source !== undefined) out = n.program.source;
      else if (!n.program) out = n.label;
      else if (s.op === 'call') out = (s.name || v('name')) + '(' + args(n) + ')';
      else if (s.op === 'format')
        out = s.format.replace(/\{(\w+)\}/g, (_, key) =>
          key === 'arguments' ? args(n) : v(key, !(s.optional || []).includes(key))
        );
      else if (s.op === 'literal') out = s.text;
      else out = v('value');
      depth--;
      return out;
    }
    const emit = (n, text, indent) => {
      for (const line of text.split('\n')) {
        lines.push('\t'.repeat(indent) + line);
        lineBlocks.push(n.id);
      }
    };
    function statement(n, indent) {
      const s = spec(n, c),
        v = (k, r = true) => value(n, k, r);
      let text;
      if (s?.op === 'group') {
        const body = children(d, n, 'body');
        if (!body.length) error(n, 'Drop blocks inside Program to start');
        const section = (v) =>
          spec(v, c)?.section ?? (spec(v, c)?.op === 'class' ? 1 : spec(v, c)?.op === 'def' ? 2 : 3);
        for (const child of [...body].sort(
          (a, b) => section(a) - section(b) || a.program.order - b.program.order
        ))
          statement(child, indent);
        return;
      }
      if (!n.program || n.program.source !== undefined) text = n.program?.source ?? n.label;
      else if (s.op === 'def') {
        const name = v('name'),
          params = Array.from(
            { length: n.program.argCount },
            (_, i) =>
              v('arg' + i) +
              (v('type' + i, false) ? ': ' + v('type' + i, false) : '') +
              (v('default' + i, false) ? ' = ' + v('default' + i, false) : '')
          ).filter(Boolean);
        const parent = d.nodes.find((p) => p.id === n.program.parent),
          decorators = v('decorators', false)
            .split('\n')
            .map((x) => x.trim().replace(/^@/, ''))
            .filter(Boolean);
        if (
          spec(parent || {}, c)?.op === 'class' &&
          n.program.values.explicitParameters !== 'true' &&
          !decorators.includes('staticmethod') &&
          !['self', 'cls'].includes((n.program.values.arg0 || '').split(/[ :]/)[0])
        )
          params.unshift(decorators.includes('classmethod') ? 'cls' : 'self');
        for (const decorator of decorators) emit(n, '@' + decorator, indent);
        text =
          (s.async ? 'async ' : '') +
          'def ' +
          name +
          '(' +
          params.join(', ') +
          ')' +
          (v('returns', false) ? ' -> ' + v('returns', false) : '') +
          ':';
      } else if (s.op === 'class') {
        for (const decorator of v('decorators', false)
          .split('\n')
          .map((x) => x.trim().replace(/^@/, ''))
          .filter(Boolean))
          emit(n, '@' + decorator, indent);
        text = 'class ' + v('name') + (v('bases', false) ? '(' + v('bases', false) + ')' : '') + ':';
      } else if (s.op === 'format')
        text = s.format.replace(/\{(\w+)\}/g, (_, key) =>
          key === 'arguments' ? args(n) : v(key, !(s.optional || []).includes(key))
        );
      else if (s.op === 'raw') text = v('source');
      else if (s.op === 'call' || s.expression) text = expression(n);
      else text = s.text || '';
      if (!text.trim()) return;
      const comment = n.program?.values?.comment;
      emit(n, text.replace(/\s+$/, '') + (comment ? '  # ' + comment.replace(/[\r\n]/g, ' ') : ''), indent);
      if (s?.body) {
        const body = children(d, n, 'body');
        if (body.length) for (const child of body) statement(child, indent + 1);
        else emit(n, 'pass', indent + 1);
      }
    }
    const flatten = (n) => (spec(n, c)?.op === 'group' ? children(d, n, 'body').flatMap(flatten) : [n]);
    const roots = d.nodes
      .filter((n) => is(n, c) && !n.program?.parent)
      .flatMap(flatten)
      .sort((a, b) => {
        const section = (n) =>
          spec(n, c)?.section ?? (spec(n, c)?.op === 'class' ? 1 : spec(n, c)?.op === 'def' ? 2 : 3);
        return section(a) - section(b) || a.y - b.y || a.x - b.x || a.id.localeCompare(b.id);
      });
    try {
      for (const n of roots) {
        if (
          lines.length &&
          [1, 2].includes(
            spec(n, c)?.section ?? (spec(n, c)?.op === 'class' ? 1 : spec(n, c)?.op === 'def' ? 2 : 3)
          )
        ) {
          lines.push('');
          lineBlocks.push(n.id);
        }
        statement(n, 0);
      }
    } catch (e) {
      errors.push({ message: e.message });
    }
    const source = lines.join('\n') + '\n';
    if (source.length > 64000) errors.push({ message: 'Keep the generated program under 64000 characters' });
    return { source, lineBlocks, errors, blocks: roots.length };
  }
  root.LabDiagramProgram = {
    is,
    spec,
    init,
    fields,
    children,
    descendants,
    validate,
    layout,
    size,
    migrate,
    drop,
    target,
    float,
    attach,
    suggestions,
    followUp,
    signature,
    nest,
    compile
  };
  if (typeof module === 'object' && module.exports) module.exports = root.LabDiagramProgram;
})(typeof window === 'object' ? window : globalThis);
