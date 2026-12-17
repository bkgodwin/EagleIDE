/* EagleIDE autocomplete analysis and popup controller. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.EagleAutocomplete = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MAX_ANALYSIS_LENGTH = 100000;
  const MAX_SUGGESTIONS = 200;
  // Concurrent exam/notebook editors share transport, but each retains its own
  // completion state. No completed catalog or account data is cached here.
  let sharedCatalogPromise = null;
  const PYTHON_KEYWORDS = [
    'and', 'as', 'assert', 'async', 'await', 'break', 'case', 'class', 'continue',
    'def', 'del', 'elif', 'else', 'except', 'False', 'finally', 'for', 'from',
    'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'None', 'nonlocal',
    'not', 'or', 'pass', 'raise', 'return', 'True', 'try', 'while', 'with', 'yield'
  ];
  const PYTHON_BUILTINS = [
    'abs', 'aiter', 'all', 'anext', 'any', 'ascii', 'bin', 'bool', 'breakpoint',
    'bytearray', 'bytes', 'callable', 'chr', 'classmethod', 'compile', 'complex',
    'delattr', 'dict', 'dir', 'divmod', 'enumerate', 'eval', 'exec', 'filter',
    'float', 'format', 'frozenset', 'getattr', 'globals', 'hasattr', 'hash',
    'help', 'hex', 'id', 'input', 'int', 'isinstance', 'issubclass', 'iter',
    'len', 'list', 'locals', 'map', 'max', 'memoryview', 'min', 'next', 'object',
    'oct', 'open', 'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed',
    'round', 'set', 'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum',
    'super', 'tuple', 'type', 'vars', 'zip'
  ];
  const JAVASCRIPT_KEYWORDS = [
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue',
    'debugger', 'default', 'delete', 'do', 'else', 'export', 'extends', 'false',
    'finally', 'for', 'from', 'function', 'if', 'import', 'in', 'instanceof',
    'let', 'new', 'null', 'of', 'return', 'static', 'super', 'switch', 'this',
    'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while', 'yield'
  ];
  const JAVASCRIPT_BUILTINS = [
    'Array', 'Boolean', 'console', 'Date', 'document', 'fetch', 'JSON', 'Map',
    'Math', 'Number', 'Object', 'parseFloat', 'parseInt', 'Promise', 'RegExp',
    'Set', 'String', 'window'
  ];
  const JS_MEMBERS = {
    string: ['charAt', 'endsWith', 'includes', 'indexOf', 'match', 'repeat', 'replace', 'slice', 'split', 'startsWith', 'substring', 'toLowerCase', 'toUpperCase', 'trim'],
    array: ['filter', 'find', 'findIndex', 'flat', 'forEach', 'includes', 'join', 'map', 'pop', 'push', 'reduce', 'reverse', 'shift', 'slice', 'sort', 'splice', 'unshift'],
    object: ['assign', 'entries', 'hasOwnProperty', 'keys', 'toString', 'values'],
    console: ['clear', 'dir', 'error', 'info', 'log', 'table', 'warn'],
    math: ['abs', 'ceil', 'floor', 'max', 'min', 'pow', 'random', 'round', 'sqrt', 'trunc'],
    promise: ['catch', 'finally', 'then'],
    document: ['addEventListener', 'createElement', 'getElementById', 'querySelector', 'querySelectorAll'],
    window: ['addEventListener', 'removeEventListener', 'requestAnimationFrame', 'setInterval', 'setTimeout'],
    json: ['parse', 'stringify'],
    set: ['add', 'clear', 'delete', 'forEach', 'has'],
    map: ['clear', 'delete', 'forEach', 'get', 'has', 'set'],
    number: ['toFixed', 'toPrecision', 'toString'],
    boolean: ['toString', 'valueOf']
  };

  function leadingIndent(line) {
    const match = String(line || '').match(/^\s*/);
    return (match ? match[0] : '').replace(/\t/g, '    ').length;
  }

  function normalizeDocstring(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    const indents = lines.filter(line => line.trim()).map(leadingIndent);
    const trimBy = indents.length ? Math.min(...indents) : 0;
    return lines.map(line => line.slice(trimBy).trimEnd()).join('\n').trim();
  }

  function readPythonDocstring(lines, startIndex, parentIndent) {
    let index = startIndex;
    while (index < lines.length && !lines[index].trim()) index += 1;
    if (index >= lines.length || leadingIndent(lines[index]) <= parentIndent) return { text: '', end: startIndex - 1 };
    const first = lines[index].trim();
    const match = first.match(/^(?:[rRuUbBfF]{0,2})?(\"\"\"|''')(.*)$/);
    if (!match) return { text: '', end: startIndex - 1 };
    const quote = match[1];
    const rest = match[2];
    const sameLineEnd = rest.indexOf(quote);
    if (sameLineEnd >= 0) return { text: normalizeDocstring(rest.slice(0, sameLineEnd)), end: index };
    const collected = [rest];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const endAt = lines[cursor].indexOf(quote);
      if (endAt >= 0) {
        collected.push(lines[cursor].slice(0, endAt));
        return { text: normalizeDocstring(collected.join('\n')), end: cursor };
      }
      collected.push(lines[cursor]);
    }
    return { text: normalizeDocstring(collected.join('\n')), end: lines.length - 1 };
  }

  function splitPythonParams(raw) {
    const params = [];
    let current = '';
    let depth = 0;
    let quote = '';
    for (const char of String(raw || '')) {
      if (quote) {
        current += char;
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") {
        quote = char;
        current += char;
      } else if ('([{'.includes(char)) {
        depth += 1;
        current += char;
      } else if (')]}'.includes(char)) {
        depth = Math.max(0, depth - 1);
        current += char;
      } else if (char === ',' && depth === 0) {
        if (current.trim()) params.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    if (current.trim()) params.push(current.trim());
    return params;
  }

  function inferPythonType(value, annotation, classNames) {
    const hinted = String(annotation || '').trim().replace(/^['\"]|['\"]$/g, '');
    const unwrapped = hinted.replace(/typing\./g, '').replace(/^(?:Optional|Annotated|Union)\s*\[\s*/, '');
    const simpleHint = unwrapped.split(/[\[|,\]]/)[0].trim().replace(/^['"]|['"]$/g, '');
    if (/^(str|String)$/i.test(simpleHint)) return 'str';
    if (/^(list|List|Sequence|MutableSequence)$/i.test(simpleHint)) return 'list';
    if (/^(dict|Dict|Mapping)$/i.test(simpleHint)) return 'dict';
    if (/^(set|Set)$/i.test(simpleHint)) return 'set';
    if (/^(tuple|Tuple)$/i.test(simpleHint)) return 'tuple';
    if (/^(TextIO|TextIOWrapper|IO)$/i.test(simpleHint)) return 'file';
    if (/^(?:Path|pathlib\.Path)$/.test(simpleHint)) return 'pathlib.Path';
    if (/^(?:ndarray|np\.ndarray|numpy\.ndarray)$/.test(simpleHint)) return 'numpy.ndarray';
    if (/^csv\.(?:reader|DictReader|writer|DictWriter)$/.test(simpleHint)) return simpleHint;
    if (classNames.has(simpleHint)) return simpleHint;
    const expression = String(value || '').trim();
    if (/^(?:True|False)$/.test(expression)) return 'bool';
    if (/^[+-]?\d+$/.test(expression)) return 'int';
    if (/^[+-]?(?:\d+\.\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(expression)) return 'float';
    if (/^input\s*\(/.test(expression)) return 'str';
    if (/^(?:[rubf]{0,2})?["']/i.test(expression) || /^str\s*\(/.test(expression)) return 'str';
    if (/^\[/.test(expression) || /^list\s*\(/.test(expression) || /\.split\s*\(/.test(expression)) return 'list';
    if (/^dict\s*\(/.test(expression) || /^\{\s*\}/.test(expression) || /^\{[^{}]*:/.test(expression)) return 'dict';
    if (/^set\s*\(/.test(expression) || /^\{[^{}]*,/.test(expression)) return 'set';
    if (/^tuple\s*\(/.test(expression) || /^\([^)]*,/.test(expression)) return 'tuple';
    if (/^(?:open|io\.open)\s*\(/.test(expression)) return 'file';
    if (/^csv\.(?:DictReader|DictWriter|reader|writer)\s*\(/.test(expression)) {
      return `csv.${expression.match(/(?:DictReader|DictWriter|reader|writer)/)[0]}`;
    }
    if (/^(?:pathlib\.)?Path\s*\(/.test(expression)) return 'pathlib.Path';
    if (/^(?:np|numpy)\.(?:array|asarray|zeros|ones|empty|arange|linspace)\s*\(/.test(expression)) return 'numpy.ndarray';
    if (/^(?:plt|pyplot|matplotlib\.pyplot)\.figure\s*\(/.test(expression)) return 'matplotlib.figure.Figure';
    if (/^sqlite3\.connect\s*\(/.test(expression)) return 'sqlite3.Connection';
    if (/^re\.compile\s*\(/.test(expression)) return 're.Pattern';
    const constructor = expression.match(/^([A-Za-z_]\w*)\s*\(/);
    if (constructor && classNames.has(constructor[1])) return constructor[1];
    return simpleHint || '';
  }

  function inferredCallType(value, varTypes) {
    const call = String(value || '').trim().match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s*\(/);
    if (!call) return '';
    const parts = call[1].split('.');
    const canonical = [varTypes.get(parts[0]) || parts[0], ...parts.slice(1)].join('.');
    if (canonical === 'input') return 'str';
    if (/^csv\.(?:reader|DictReader|writer|DictWriter)$/.test(canonical)) return canonical;
    if (/^pathlib\.Path$/.test(canonical)) return 'pathlib.Path';
    if (/^(?:pathlib\.Path\.open|io\.(?:StringIO|BytesIO))$/.test(canonical)) return 'file';
    if (/^numpy\.(?:array|asarray|zeros|ones|empty|arange|linspace)$/.test(canonical)) return 'numpy.ndarray';
    if (/^matplotlib\.pyplot\.figure$/.test(canonical)) return 'matplotlib.figure.Figure';
    if (/^sqlite3\.connect$/.test(canonical)) return 'sqlite3.Connection';
    if (/^sqlite3\.Connection\.(?:cursor|execute)$/.test(canonical)) return 'sqlite3.Cursor';
    if (/^re\.compile$/.test(canonical)) return 're.Pattern';
    if (/^re\.Pattern\.(?:search|match|fullmatch)$/.test(canonical)) return 're.Match';
    return '';
  }

  function createSymbol(name, kind, extra) {
    return Object.assign({ name, kind, signature: '', returns: '', description: '', owner: '' }, extra || {});
  }

  // Preserve physical line indices while joining continued declarations. Strings
  // and comments cannot introduce fake scopes or unbalance a function signature.
  function pythonLogicalLines(source) {
    const lines = String(source || '').replace(/\r/g, '').split('\n');
    const joined = lines.map(() => '');
    let depth = 0, quote = '', start = 0, buffer = '', gathering = false, literal = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!gathering) { start = i; literal = /^\s*(?:[rubf]{0,2})?["']/i.test(line); }
      let code = '';
      for (let ch = 0; ch < line.length; ch++) {
        const char = line[ch];
        if (quote) {
          code += char;
          if (char === '\\') { code += line[++ch] || ''; continue; }
          if (line.slice(ch, ch + quote.length) === quote) {
            code += quote.slice(1); ch += quote.length - 1; quote = '';
          }
        } else if (char === '#') break;
        else if (char === '"' || char === "'") {
          quote = line.slice(ch, ch + 3) === char.repeat(3) ? char.repeat(3) : char;
          code += quote; ch += quote.length - 1;
        } else {
          code += char;
          if ('([{'.includes(char)) depth++;
          if (')]}'.includes(char)) depth = Math.max(0, depth - 1);
        }
      }
      // A whole string literal (including a docstring) is never a declaration.
      buffer += (buffer ? ' ' + code.trim() : code).replace(/\\\s*$/, '');
      gathering = !!(depth || quote || /\\\s*$/.test(code));
      if (!gathering) { joined[start] = literal ? '' : buffer; buffer = ''; }
    }
    if (buffer) joined[start] = buffer;
    return joined;
  }

  function pythonFunctionHeader(line) {
    const head = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/);
    if (!head) return null;
    let depth = 1, quote = '', end = head[0].length;
    for (; end < line.length; end++) {
      const char = line[end];
      if (quote) {
        if (char === '\\') { end++; continue; }
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") quote = char;
      else if (char === '(') depth++;
      else if (char === ')' && --depth === 0) break;
    }
    if (depth !== 0) return null;
    const rest = line.slice(end + 1).trim();
    if (rest.startsWith(':')) return [line, head[1], line.slice(head[0].length, end), ''];
    if (!rest.startsWith('->')) return null;
    let nested = 0;
    quote = '';
    for (let i = 2; i < rest.length; i++) {
      const char = rest[i];
      if (quote) { if (char === '\\') i++; else if (char === quote) quote = ''; }
      else if (char === '"' || char === "'") quote = char;
      else if ('([{'.includes(char)) nested++;
      else if (')]}'.includes(char)) nested--;
      else if (char === ':' && nested === 0) return [line, head[1], line.slice(head[0].length, end), rest.slice(2, i).trim()];
    }
    return null;
  }

  function analyzePython(source) {
    const text = String(source || '');
    const result = {
      functions: [], classes: [], variables: [], methods: new Map(),
      attributes: new Map(), objectAttributes: new Map(), varTypes: new Map(),
      classAtLine: [], receiverAtLine: [], bases: new Map(), tooLarge: text.length > MAX_ANALYSIS_LENGTH
    };
    if (result.tooLarge) return result;
    const lines = text.replace(/\r/g, '').split('\n');
    const logicalLines = pythonLogicalLines(text);
    const classNames = new Set();
    for (const line of logicalLines) {
      const match = line.match(/^\s*class\s+([A-Za-z_]\w*)/);
      if (match) classNames.add(match[1]);
    }
    const stack = [];
    const variableNames = new Set();
    const functionNames = new Set();
    const classSymbols = new Map();
    const dataclasses = new Map();

    for (let index = 0; index < lines.length; index += 1) {
      const line = logicalLines[index];
      const trimmed = line.trim();
      const indent = leadingIndent(line);
      if (trimmed && !trimmed.startsWith('#')) {
        while (stack.length && indent <= stack[stack.length - 1].indent) stack.pop();
      }
      const activeClass = [...stack].reverse().find(scope => scope.type === 'class');
      result.classAtLine[index] = activeClass ? activeClass.name : '';
      result.receiverAtLine[index] = [...stack].reverse().find(scope => scope.type === 'function')?.receiver || '';

      const classMatch = line.match(/^\s*class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/);
      if (classMatch) {
        const doc = readPythonDocstring(lines, index + 1, indent);
        const symbol = createSymbol(classMatch[1], 'class', {
          signature: classMatch[2] ? `(${classMatch[2].trim()})` : '()',
          returns: classMatch[1], description: doc.text || `User-defined ${classMatch[1]} class.`
        });
        result.classes.push(symbol);
        classSymbols.set(symbol.name, symbol);
        result.bases.set(symbol.name, (classMatch[2] || '').split(',').map(base => base.trim()).filter(base => classNames.has(base)));
        for (let before = index - 1; before >= 0; before--) {
          const decorator = logicalLines[before].trim();
          if (!decorator) continue;
          if (!decorator.startsWith('@')) break;
          const match = decorator.match(/^@([\w.]+)(?:\s*\((.*)\))?$/);
          if (!match) continue;
          const parts = match[1].split('.');
          const canonical = [result.varTypes.get(parts[0]) || parts[0], ...parts.slice(1)].join('.');
          if (canonical === 'dataclasses.dataclass' && !/\binit\s*=\s*False\b/.test(match[2] || '')) {
            const inherited = (classMatch[2] || '').split(',').flatMap(base => dataclasses.get(base.trim())?.fields || []);
            dataclasses.set(symbol.name, { fields: [...inherited], kwOnly: /\bkw_only\s*=\s*True\b/.test(match[2] || '') });
          }
        }
        if (!result.methods.has(symbol.name)) result.methods.set(symbol.name, []);
        if (!result.attributes.has(symbol.name)) result.attributes.set(symbol.name, []);
        stack.push({ type: 'class', name: symbol.name, indent });
        result.classAtLine[index] = symbol.name;
        continue;
      }

      const defMatch = pythonFunctionHeader(line);
      if (defMatch) {
        // A nested helper is a function, even when textually inside a method.
        const ownerScope = stack[stack.length - 1]?.type === 'class' ? stack[stack.length - 1] : null;
        const params = splitPythonParams(defMatch[2]);
        const decorators = [];
        for (let before = index - 1; before >= 0; before--) {
          const decorator = logicalLines[before].trim();
          if (!decorator) continue;
          if (!decorator.startsWith('@')) break;
          decorators.push(decorator);
        }
        const isStatic = decorators.includes('@staticmethod');
        const isProperty = decorators.includes('@property') || decorators.some(value => /^@[\w]+\.(?:setter|getter|deleter)$/.test(value));
        const receiver = ownerScope && !isStatic ? (params[0] || '').split(':')[0].trim() : '';
        const publicParams = receiver ? params.slice(1) : params;
        const doc = readPythonDocstring(lines, index + 1, indent);
        const symbol = createSymbol(defMatch[1], ownerScope ? 'method' : 'function', {
          signature: `(${publicParams.join(', ')})`,
          returns: (defMatch[3] || '').trim() || 'Any',
          description: doc.text || `User-defined ${ownerScope ? 'method' : 'function'}.`,
          owner: ownerScope ? ownerScope.name : ''
        });
        if (ownerScope && isProperty) {
          const attributes = result.attributes.get(ownerScope.name);
          if (!attributes.some(item => item.name === symbol.name)) attributes.push(createSymbol(symbol.name, 'attribute', {
            owner: ownerScope.name, returns: symbol.returns, description: doc.text || `Property on ${ownerScope.name}.`
          }));
        } else if (ownerScope) result.methods.get(ownerScope.name).push(symbol);
        else if (!functionNames.has(symbol.name)) {
          functionNames.add(symbol.name);
          result.functions.push(symbol);
        }
        if (ownerScope && symbol.name === '__init__' && classSymbols.has(ownerScope.name)) {
          classSymbols.get(ownerScope.name).signature = `(${publicParams.join(', ')})`;
        }
        publicParams.forEach(rawParam => {
          const withoutDefault = rawParam.split('=')[0].trim();
          const parts = withoutDefault.replace(/^\*{1,2}/, '').split(':');
          const paramName = (parts.shift() || '').trim();
          const annotation = parts.join(':').trim();
          if (!/^[A-Za-z_]\w*$/.test(paramName)) return;
          const typeName = inferPythonType('', annotation, classNames);
          if (typeName) result.varTypes.set(paramName, typeName);
          if (!variableNames.has(paramName)) {
            variableNames.add(paramName);
            result.variables.push(createSymbol(paramName, 'variable', {
              returns: typeName || 'Any', description: `Parameter of ${symbol.name}.`
            }));
          }
        });
        stack.push({ type: 'function', name: symbol.name, indent, owner: symbol.owner, receiver });
        continue;
      }

      const currentClass = [...stack].reverse().find(scope => scope.type === 'class');
      const currentReceiver = [...stack].reverse().find(scope => scope.type === 'function')?.receiver;
      const selfAttr = line.match(/^\s*([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*=\s*(.+)$/);
      if (selfAttr && currentClass && selfAttr[1] === currentReceiver) {
        let typeName = inferPythonType(selfAttr[4], selfAttr[3], classNames);
        if (!typeName && result.varTypes.has(selfAttr[4].trim())) typeName = result.varTypes.get(selfAttr[4].trim());
        const list = result.attributes.get(currentClass.name);
        if (!list.some(item => item.name === selfAttr[2])) {
          list.push(createSymbol(selfAttr[2], 'attribute', {
            returns: typeName || 'Any', owner: currentClass.name,
            description: `Instance attribute defined on ${currentClass.name}.`
          }));
        }
      }

      const objectAttr = line.match(/\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*=\s*(.+)$/);
      if (objectAttr && objectAttr[1] !== currentReceiver && !/^(?:self|cls)$/.test(objectAttr[1])) {
        if (!result.objectAttributes.has(objectAttr[1])) result.objectAttributes.set(objectAttr[1], []);
        const list = result.objectAttributes.get(objectAttr[1]);
        if (!list.some(item => item.name === objectAttr[2])) {
          let attributeType = inferPythonType(objectAttr[4], objectAttr[3], classNames);
          if (!attributeType && result.varTypes.has(objectAttr[4].trim())) attributeType = result.varTypes.get(objectAttr[4].trim());
          list.push(createSymbol(objectAttr[2], 'attribute', {
            returns: attributeType || 'Any',
            owner: objectAttr[1], description: `Attribute assigned on ${objectAttr[1]}.`
          }));
        }
      }

      const assignment = line.match(/^\s*([A-Za-z_]\w*)\s*(?::\s*([^=]+?))?\s*=\s*(?!=)(.+)$/)
        || line.match(/^\s*([A-Za-z_]\w*)\s*:\s*(.+?)\s*$/);
      if (assignment && !PYTHON_KEYWORDS.includes(assignment[1])) {
        const name = assignment[1];
        const value = assignment[3] || '';
        let typeName = inferPythonType(value, assignment[2], classNames);
        if (!typeName && result.varTypes.has(value.trim())) typeName = result.varTypes.get(value.trim());
        if (!typeName) typeName = inferredCallType(value, result.varTypes);
        if (!typeName) {
          const calledName = value.trim().match(/^([A-Za-z_]\w*)\s*\(/)?.[1];
          const returns = result.functions.find(item => item.name === calledName)?.returns || '';
          typeName = inferPythonType('', returns, classNames);
          if (typeName === 'Any') typeName = '';
        }
        if (typeName) result.varTypes.set(name, typeName);
        const currentFunction = [...stack].reverse().find(scope => scope.type === 'function');
        if (currentClass && !currentFunction) {
          const dataclass = dataclasses.get(currentClass.name);
          if (dataclass && assignment[2] && !/\bClassVar\s*\[/.test(assignment[2]) && !/\binit\s*=\s*False\b/.test(value)) {
            if (/\bKW_ONLY\b/.test(assignment[2])) dataclass.kwOnly = true;
            else {
              const field = { name, declaration: `${name}: ${assignment[2].trim()}${value ? ' = …' : ''}`, kwOnly: dataclass.kwOnly || /\bkw_only\s*=\s*True\b/.test(value) };
              const existing = dataclass.fields.findIndex(item => item.name === name);
              if (existing >= 0) dataclass.fields[existing] = field;
              else dataclass.fields.push(field);
            }
          }
          const classAttrs = result.attributes.get(currentClass.name);
          if (!/\b(?:InitVar\s*\[|KW_ONLY\b)/.test(assignment[2] || '') && !classAttrs.some(item => item.name === name)) {
            classAttrs.push(createSymbol(name, 'attribute', {
              returns: typeName || 'Any', owner: currentClass.name,
              description: `Class attribute defined on ${currentClass.name}.`
            }));
          }
        }
        if (!variableNames.has(name)) {
          variableNames.add(name);
          result.variables.push(createSymbol(name, 'variable', {
            returns: typeName || 'Any',
            description: typeName ? `User variable inferred as ${typeName}.` : 'User-defined variable.'
          }));
        }
      }

      const subplot = line.match(/^\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\.subplots\s*\(/);
      if (subplot && result.varTypes.get(subplot[3]) === 'matplotlib.pyplot') {
        [[subplot[1], 'matplotlib.figure.Figure'], [subplot[2], 'matplotlib.axes.Axes']].forEach(([name, typeName]) => {
          result.varTypes.set(name, typeName);
          if (!variableNames.has(name)) {
            variableNames.add(name);
            result.variables.push(createSymbol(name, 'variable', { returns: typeName, description: `Object returned by ${subplot[3]}.subplots().` }));
          }
        });
      }

      const withFile = line.match(/^\s*(?:async\s+)?with\s+(?:open|io\.open)\s*\([^)]*\)\s+as\s+([A-Za-z_]\w*)/);
      if (withFile) {
        result.varTypes.set(withFile[1], 'file');
        if (!variableNames.has(withFile[1])) {
          variableNames.add(withFile[1]);
          result.variables.push(createSymbol(withFile[1], 'variable', {
            returns: 'file', description: 'File variable opened by a context manager.'
          }));
        }
      }

      const forMatch = line.match(/^\s*(?:async\s+)?for\s+([A-Za-z_]\w*)\s+in\s+(.+?)\s*:/);
      if (forMatch) {
        const iterable = forMatch[2].trim();
        const iterableType = result.varTypes.get(iterable) || inferredCallType(iterable, result.varTypes);
        const itemType = iterableType === 'csv.DictReader' ? 'dict' : iterableType === 'csv.reader' ? 'list' : '';
        if (itemType) result.varTypes.set(forMatch[1], itemType);
        if (!variableNames.has(forMatch[1])) {
          variableNames.add(forMatch[1]);
          result.variables.push(createSymbol(forMatch[1], 'variable', { returns: itemType || 'Any', description: 'Loop variable.' }));
        }
      }
      const withObject = line.match(/^\s*with\s+([A-Za-z_]\w*\.open\s*\([^)]*\))\s+as\s+([A-Za-z_]\w*)/);
      if (withObject && inferredCallType(withObject[1], result.varTypes) === 'file') {
        result.varTypes.set(withObject[2], 'file');
        if (!variableNames.has(withObject[2])) {
          variableNames.add(withObject[2]);
          result.variables.push(createSymbol(withObject[2], 'variable', { returns: 'file', description: 'File opened from a workspace path.' }));
        }
      }
      const importMatch = line.match(/^\s*import\s+(.+)$/);
      if (importMatch) {
        importMatch[1].replace(/\s+#.*$/, '').split(',').forEach(rawImport => {
          const imported = rawImport.trim().match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)(?:\s+as\s+([A-Za-z_]\w*))?$/);
          if (!imported) return;
          const moduleName = imported[1];
          const visibleName = imported[2] || moduleName.split('.')[0];
          result.varTypes.set(visibleName, imported[2] ? moduleName : visibleName);
          if (variableNames.has(visibleName)) return;
          variableNames.add(visibleName);
          result.variables.push(createSymbol(visibleName, 'module', {
            returns: 'module', owner: moduleName,
            description: `Imported ${moduleName} module${visibleName === moduleName ? '.' : ` as ${visibleName}.`}`
          }));
        });
      } else {
        const fromImport = line.match(/^\s*from\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+import\s+(.+)$/);
        if (fromImport) splitPythonParams(fromImport[2].replace(/^\(\s*|\s*\)$/g, '')).forEach(part => {
          const member = part.match(/^([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?$/);
          const imported = member && (member[2] || member[1]);
          if (!imported || variableNames.has(imported)) return;
          result.varTypes.set(imported, `${fromImport[1]}.${member[1]}`);
          variableNames.add(imported);
          result.variables.push(createSymbol(imported, 'module', { returns: 'module', owner: fromImport[1], importedName: member[1], description: `Imported ${fromImport[1]}.${member[1]}.` }));
        });
      }
    }
    dataclasses.forEach((record, name) => {
      if ((result.methods.get(name) || []).some(item => item.name === '__init__')) return;
      const positional = record.fields.filter(field => !field.kwOnly).map(field => field.declaration);
      const keyword = record.fields.filter(field => field.kwOnly).map(field => field.declaration);
      classSymbols.get(name).signature = `(${[...positional, ...(keyword.length ? ['*', ...keyword] : [])].join(', ')})`;
    });
    return result;
  }

  function inferJavascriptType(value) {
    const expression = String(value || '').trim();
    if (/^["'`]/.test(expression) || /^String\s*\(/.test(expression)) return 'string';
    if (/^\[/.test(expression) || /^(?:new\s+)?Array\s*\(/.test(expression)) return 'array';
    if (/^\{/.test(expression) || /^(?:new\s+)?Object\s*\(/.test(expression)) return 'object';
    if (/^(?:true|false)\b/.test(expression)) return 'boolean';
    if (/^-?\d/.test(expression) || /^Number\s*\(/.test(expression)) return 'number';
    if (/^(?:new\s+)?Promise\b/.test(expression)) return 'promise';
    if (/^new\s+Set\b/.test(expression)) return 'set';
    if (/^new\s+Map\b/.test(expression)) return 'map';
    return '';
  }

  function analyzeJavascript(source) {
    const result = { functions: [], classes: [], variables: [], varTypes: new Map(), tooLarge: String(source || '').length > MAX_ANALYSIS_LENGTH };
    if (result.tooLarge) return result;
    const names = new Set();
    String(source || '').split(/\r?\n/).forEach(line => {
      const func = line.match(/^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(\([^)]*\))/);
      if (func) result.functions.push(createSymbol(func[1], 'function', { signature: func[2], returns: 'Any', description: 'User-defined JavaScript function.' }));
      const cls = line.match(/^\s*class\s+([A-Za-z_$][\w$]*)/);
      if (cls) result.classes.push(createSymbol(cls[1], 'class', { signature: '()', returns: cls[1], description: 'User-defined JavaScript class.' }));
      const variable = line.match(/^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*(.+?);?\s*)?$/);
      if (variable) {
        const typeName = inferJavascriptType(variable[2]);
        if (typeName) result.varTypes.set(variable[1], typeName);
        if (!names.has(variable[1])) {
          names.add(variable[1]);
          result.variables.push(createSymbol(variable[1], 'variable', { returns: typeName || 'Any', description: 'User-defined JavaScript variable.' }));
        }
        if (variable[2] && /(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(variable[2])) {
          result.functions.push(createSymbol(variable[1], 'function', { signature: '(…)', returns: 'Any', description: 'User-defined arrow function.' }));
        }
      }
    });
    return result;
  }

  function isInsideCommentOrString(line, cursorCh) {
    let quote = '';
    let escaped = false;
    for (let index = 0; index < cursorCh; index += 1) {
      const char = line[index];
      if (escaped) { escaped = false; continue; }
      if (char === '\\' && quote) { escaped = true; continue; }
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'" || char === '`') {
        quote = char;
      } else if (char === '#') {
        return true;
      } else if (char === '/' && line[index + 1] === '/') {
        return true;
      }
    }
    return !!quote;
  }

  function contextAt(line, cursorCh) {
    // Never offer a replacement for only the left half of an existing word.
    if (/[\w$]/.test(String(line || '')[cursorCh] || '')) return null;
    const before = String(line || '').slice(0, cursorCh);
    if (isInsideCommentOrString(String(line || ''), cursorCh)) return null;
    const decorator = before.match(/^\s*@([A-Za-z_]\w*)?$/);
    if (decorator) {
      const partial = decorator[1] || '';
      return { mode: 'decorator', object: '', partial, fromCh: cursorCh - partial.length };
    }
    const fromMember = before.match(/^\s*from\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\s+import\s+([A-Za-z_]\w*)?$/);
    if (fromMember) {
      const partial = fromMember[2] || '';
      return { mode: 'import-member', object: fromMember[1], partial, fromCh: cursorCh - partial.length };
    }
    const moduleImport = before.match(/^\s*(?:import|from)\s+([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)?$/);
    if (moduleImport) {
      const partial = moduleImport[1] || '';
      return { mode: 'module', object: '', partial, fromCh: cursorCh - partial.length };
    }
    const attr = before.match(/((?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\([^()\n]*\)|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*|(?:[rubf]{0,2})?["'][^"']*["']|\[[^\]]*\]))\.((?:[A-Za-z_$][\w$]*)?)$/i);
    if (attr) {
      return { mode: 'member', object: attr[1], partial: attr[2], fromCh: cursorCh - attr[2].length };
    }
    const token = before.match(/([A-Za-z_$][\w$]*)$/);
    if (!token) return null;
    return { mode: 'global', object: '', partial: token[1], fromCh: cursorCh - token[1].length };
  }

  function catalogIndex(entries) {
    const index = new Map();
    for (const raw of Array.isArray(entries) ? entries : []) {
      const item = createSymbol(String(raw.name || ''), String(raw.kind || 'method'), raw);
      if (!item.name) continue;
      const key = `${String(item.language || 'python').toLowerCase()}|${String(item.owner || '').toLowerCase()}|${item.name}`;
      index.set(key, item);
    }
    return index;
  }

  function detailFor(index, language, owner, name, fallback) {
    const found = index.get(`${language}|${String(owner || '').toLowerCase()}|${name}`);
    return found ? Object.assign({}, found) : Object.assign(createSymbol(name, fallback.kind, fallback), fallback);
  }

  function pythonMembers(analysis, owner, currentClass) {
    const members = new Map(), visited = new Set();
    function visit(name) {
      if (visited.has(name) || visited.size >= 64) return;
      visited.add(name);
      for (const item of [...(analysis.attributes.get(name) || []), ...(analysis.methods.get(name) || [])]) {
        // Python mangles these names in the defining class, not subclasses.
        if (item.name.startsWith('__') && !item.name.endsWith('__') && name !== currentClass) continue;
        if (!members.has(item.name)) members.set(item.name, item);
      }
      (analysis.bases?.get(name) || []).forEach(visit);
    }
    visit(owner);
    return [...members.values()];
  }

  function buildSuggestionSet(options) {
    const language = options.language === 'javascript' ? 'javascript' : 'python';
    const context = options.context;
    if (!context) return [];
    const analysis = options.analysis || (language === 'python' ? analyzePython('') : analyzeJavascript(''));
    const index = options.catalog instanceof Map ? options.catalog : catalogIndex(options.catalog);
    const partial = String(context.partial || '').toLowerCase();
    const results = [];
    const seen = new Set();
    const add = item => {
      if (!item || !item.name || seen.has(item.name) || !item.name.toLowerCase().startsWith(partial)) return;
      seen.add(item.name);
      results.push(item);
    };
    if (language !== 'python' && (context.mode === 'module' || context.mode === 'import-member')) return [];

    if (context.mode === 'decorator') {
      if (language !== 'python') return [];
      ['classmethod', 'staticmethod', 'property'].forEach(name => add(detailFor(index, language, 'builtin', name, {
        kind: 'function', description: `Python @${name} decorator.`
      })));
      analysis.functions.forEach(add);
      analysis.variables.filter(item => item.importedName).forEach(add);
    } else if (context.mode === 'module' && language === 'python') {
      (Array.isArray(options.modules) ? options.modules : []).forEach(raw => add(createSymbol(
        String(raw?.name || raw || ''), 'module', {
          returns: 'module',
          description: String(raw?.description || 'Module available in the student Python environment.'),
        }
      )));
    } else if (context.mode === 'import-member' && language === 'python') {
      for (const entry of index.values()) {
        if (entry.language === 'python' && String(entry.owner).toLowerCase() === String(context.object).toLowerCase()) {
          add(Object.assign({}, entry));
        }
      }
    } else if (context.mode === 'member') {
      if (language === 'python') {
        let owner = '';
        const objectName = context.object;
        if (/^(?:[rubf]{0,2})?["']/i.test(objectName)) owner = 'str';
        else if (/^\[/.test(objectName)) owner = 'list';
        else if (/^(?:open|io\.open)\s*\(/.test(objectName)) owner = 'file';
        else if (objectName === 'super()') owner = analysis.bases?.get(options.currentClass)?.[0] || '';
        else if (objectName === 'self' || objectName === 'cls' || objectName === options.currentReceiver) owner = options.currentClass || '';
        else if (/^[A-Za-z_]\w*\s*\(/.test(objectName)) {
          const called = objectName.match(/^([A-Za-z_]\w*)/)[1];
          owner = analysis.methods.has(called) ? called : inferredCallType(objectName, analysis.varTypes);
        }
        else if (objectName.includes('.')) {
          const parts = objectName.replace(/\([^()]*\)$/, '').split('.');
          owner = /^(self|cls)$/.test(parts[0]) || parts[0] === options.currentReceiver ? options.currentClass || '' : analysis.varTypes.get(parts[0]) || parts[0];
          for (const part of parts.slice(1)) {
            const attr = pythonMembers(analysis, owner, options.currentClass).find(item => item.name === part)
              || index.get(`python|${owner.toLowerCase()}|${part}`);
            owner = attr ? inferPythonType('', attr.returns, new Set(analysis.classes.map(item => item.name))) : `${owner}.${part}`;
          }
        } else owner = analysis.varTypes.get(objectName) || (analysis.methods.has(objectName) ? objectName : '');
        for (const entry of index.values()) {
          if (entry.language === 'python' && String(entry.owner).toLowerCase() === String(owner).toLowerCase()) add(Object.assign({}, entry));
        }
        pythonMembers(analysis, owner, options.currentClass).forEach(add);
        (analysis.objectAttributes.get(objectName) || []).forEach(add);
      } else {
        const aliases = { console: 'console', Math: 'math', document: 'document', window: 'window', JSON: 'json' };
        const owner = analysis.varTypes.get(context.object) || aliases[context.object] || '';
        (JS_MEMBERS[owner] || []).forEach(name => add(createSymbol(name, 'method', {
          signature: '(…)', returns: 'Any', owner,
          description: `JavaScript ${owner || 'object'} member.`
        })));
      }
    } else {
      analysis.functions.forEach(add);
      analysis.classes.forEach(add);
      analysis.variables.forEach(item => {
        const imported = item.importedName && index.get(`${language}|${String(item.owner).toLowerCase()}|${item.importedName}`);
        add(imported ? Object.assign({}, imported, { name: item.name }) : item);
      });
      const keywords = language === 'python' ? PYTHON_KEYWORDS : JAVASCRIPT_KEYWORDS;
      const builtins = language === 'python' ? PYTHON_BUILTINS : JAVASCRIPT_BUILTINS;
      keywords.forEach(name => add(detailFor(index, language, 'keyword', name, {
        name, kind: 'keyword', returns: '—', description: `${language === 'python' ? 'Python' : 'JavaScript'} language keyword.`
      })));
      builtins.forEach(name => add(detailFor(index, language, 'builtin', name, {
        name, kind: 'function', signature: '(…)', returns: 'Any', description: `${language === 'python' ? 'Python' : 'JavaScript'} built-in.`
      })));
    }

    return results.sort((left, right) => {
      const rank = { function: 0, method: 0, class: 1, variable: 2, attribute: 2, module: 3, keyword: 4 };
      const leftExact = left.name.toLowerCase() === partial ? 0 : 1;
      const rightExact = right.name.toLowerCase() === partial ? 0 : 1;
      if (leftExact !== rightExact) return leftExact - rightExact;
      const kindDiff = (rank[left.kind] ?? 5) - (rank[right.kind] ?? 5);
      return kindDiff || left.name.localeCompare(right.name);
    }).slice(0, MAX_SUGGESTIONS);
  }

  function iconFor(kind) {
    return ({ function: 'ƒ', method: 'M', class: 'C', variable: 'V', attribute: 'A', module: 'M', keyword: 'K' })[kind] || '•';
  }

  function popupPlacement(coords, size, viewport) {
    const left = (viewport.offsetLeft || 0) + 8, top = (viewport.offsetTop || 0) + 8;
    const right = left + Math.max(1, viewport.width - 16), bottom = top + Math.max(1, viewport.height - 16);
    const above = Math.max(0, coords.top - top - 3), below = Math.max(0, bottom - coords.bottom - 3);
    const up = size.height > below && above > below;
    const height = Math.max(1, Math.min(size.height, up ? above : below));
    const width = Math.min(size.width, right - left);
    return {left: Math.max(left, Math.min(coords.left, right - width)),
      top: Math.max(top, Math.min(up ? coords.top - height - 3 : coords.bottom + 3, bottom - height)), width, height, up};
  }

  function createEngine(cm, options) {
    const settings = options || {};
    const doc = settings.document || (typeof document !== 'undefined' ? document : null);
    const win = settings.window || (typeof window !== 'undefined' ? window : null);
    const request = settings.fetch || (win && win.fetch ? win.fetch.bind(win) : null);
    const debounceMs = Number.isFinite(settings.debounceMs) ? settings.debounceMs : 90;
    let active = settings.enabled !== false;
    let suspended = !!win?.EagleIDE?.connection?.isLost();
    let timer = null;
    let popup = null;
    let listNode = null;
    let detailsNode = null;
    let suggestions = [];
    let selectedIndex = 0;
    let visibleContext = null;
    let analysisCache = null;
    let analysisSource = null;
    let analysisLanguage = null;
    let metadata = new Map();
    let availableModules = [];
    let catalogPromise = null;

    function language() {
      return String(cm.getOption('mode') || '').toLowerCase().includes('javascript') ? 'javascript' : 'python';
    }

    function loadCatalog() {
      if (!active || suspended || metadata.size || catalogPromise || !request) return catalogPromise;
      if (!sharedCatalogPromise) {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timeout = controller ? setTimeout(() => controller.abort(), 8000) : null;
        sharedCatalogPromise = request('/api/autocomplete/catalog', controller ? { signal: controller.signal } : {})
          .then(response => response.ok ? response.json() : Promise.reject(new Error('catalog unavailable')))
          .finally(() => { clearTimeout(timeout); sharedCatalogPromise = null; });
      }
      catalogPromise = sharedCatalogPromise
        .then(payload => {
          if (!active) return;
          metadata = catalogIndex(payload.entries);
          availableModules = Array.isArray(payload.modules) ? payload.modules.slice() : [];
          schedule();
        })
        .catch(() => {})
        .finally(() => { catalogPromise = null; });
      return catalogPromise;
    }

    function ensurePopup() {
      if (popup || !doc) return;
      popup = doc.createElement('div');
      popup.className = 'eagle-completion-popup hidden';
      popup.setAttribute('role', 'presentation');
      listNode = doc.createElement('div');
      listNode.className = 'eagle-completions';
      listNode.setAttribute('role', 'listbox');
      detailsNode = doc.createElement('aside');
      detailsNode.className = 'completion-details';
      detailsNode.setAttribute('aria-live', 'polite');
      popup.appendChild(listNode);
      popup.appendChild(detailsNode);
      doc.body.appendChild(popup);
    }

    function hide() {
      if (popup) popup.classList.add('hidden');
      suggestions = [];
      selectedIndex = 0;
      visibleContext = null;
    }

    function updateDetails() {
      const item = suggestions[selectedIndex];
      if (!item || !detailsNode) return;
      detailsNode.textContent = '';
      const heading = doc.createElement('div');
      heading.className = 'completion-detail-heading';
      heading.textContent = item.owner ? `${item.owner}.${item.name}` : item.name;
      const kind = doc.createElement('div');
      kind.className = 'completion-detail-kind';
      kind.textContent = item.kind || 'completion';
      const signature = doc.createElement('code');
      signature.className = 'completion-detail-signature';
      signature.textContent = `${item.name}${item.signature || ''}`;
      const returns = doc.createElement('div');
      returns.className = 'completion-detail-returns';
      returns.textContent = `Returns: ${item.returns || 'Any'}`;
      const description = doc.createElement('div');
      description.className = 'completion-detail-description';
      description.textContent = item.description || 'No description available.';
      detailsNode.append(heading, kind, signature, returns, description);
    }

    function select(index) {
      if (!suggestions.length) return;
      selectedIndex = (index + suggestions.length) % suggestions.length;
      listNode.querySelectorAll('.completion-item').forEach((node, itemIndex) => {
        node.classList.toggle('selected', itemIndex === selectedIndex);
        node.setAttribute('aria-selected', itemIndex === selectedIndex ? 'true' : 'false');
      });
      listNode.querySelectorAll('.completion-item')[selectedIndex]?.scrollIntoView({ block: 'nearest' });
      updateDetails();
    }

    function position(coords) {
      if (!popup || !win) return;
      popup.classList.remove('details-left');
      popup.style.height = '';
      popup.style.width = '';
      popup.style.left = '0px';
      popup.style.top = '0px';
      const rect = popup.getBoundingClientRect();
      const viewport = win.visualViewport || {width: win.innerWidth, height: win.innerHeight};
      const placement = popupPlacement(coords, rect, viewport);
      if (placement.left < coords.left) popup.classList.add('details-left');
      popup.style.left = `${placement.left}px`;
      popup.style.top = `${placement.top}px`;
      popup.style.width = `${placement.width}px`;
      popup.style.height = `${placement.height}px`;
    }

    function show(items, context, cursor) {
      ensurePopup();
      if (!popup || !items.length) { hide(); return; }
      suggestions = items;
      selectedIndex = 0;
      visibleContext = { line: cursor.line, cursorCh: cursor.ch, fromCh: context.fromCh, mode: context.mode, object: context.object };
      listNode.textContent = '';
      items.forEach((item, index) => {
        const row = doc.createElement('div');
        row.className = `completion-item${index === 0 ? ' selected' : ''}`;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
        const icon = doc.createElement('span');
        icon.className = `completion-icon icon-${item.kind}`;
        icon.textContent = iconFor(item.kind);
        const label = doc.createElement('span');
        label.className = 'completion-label';
        label.textContent = item.name;
        const type = doc.createElement('span');
        type.className = 'completion-type';
        type.textContent = item.owner || item.returns || '';
        row.append(icon, label, type);
        row.addEventListener('mouseenter', () => select(index));
        row.addEventListener('mousedown', event => {
          event.preventDefault();
          apply(item);
        });
        listNode.appendChild(row);
      });
      updateDetails();
      popup.classList.remove('hidden');
      position(cm.cursorCoords(cursor, 'window'));
    }

    function currentAnalysis(source, currentLanguage) {
      if (analysisSource === source && analysisLanguage === currentLanguage && analysisCache) return analysisCache;
      analysisSource = source;
      analysisLanguage = currentLanguage;
      analysisCache = currentLanguage === 'javascript' ? analyzeJavascript(source) : analyzePython(source);
      return analysisCache;
    }

    function check() {
      if (!active || suspended) return;
      const cursor = cm.getCursor();
      if (cm.somethingSelected && cm.somethingSelected()) { hide(); return; }
      if (/(?:comment|string)/.test(cm.getTokenAt?.(cursor)?.type || '')) { hide(); return; }
      const context = contextAt(cm.getLine(cursor.line), cursor.ch);
      if (!context) { hide(); return; }
      const currentLanguage = language();
      const source = cm.getValue();
      const analysis = currentAnalysis(source, currentLanguage);
      const items = buildSuggestionSet({
        language: currentLanguage, context, analysis, catalog: metadata,
        modules: availableModules,
        currentClass: currentLanguage === 'python' ? (analysis.classAtLine[cursor.line] || '') : '',
        currentReceiver: currentLanguage === 'python' ? (analysis.receiverAtLine[cursor.line] || '') : ''
      });
      show(items, context, cursor);
    }

    function schedule() {
      if (!active || suspended) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; check(); }, debounceMs);
    }

    function apply(item) {
      if (!item || !visibleContext) return false;
      const cursor = cm.getCursor();
      const context = contextAt(cm.getLine(cursor.line), cursor.ch);
      if (!context || cursor.line !== visibleContext.line || cursor.ch !== visibleContext.cursorCh || context.fromCh !== visibleContext.fromCh || context.mode !== visibleContext.mode || context.object !== visibleContext.object) {
        hide();
        return false;
      }
      cm.replaceRange(item.name, { line: cursor.line, ch: context.fromCh }, cursor, '+autocomplete');
      hide();
      cm.focus();
      return true;
    }

    function setEnabled(enabled) {
      active = !!enabled;
      if (!active) {
        if (timer) clearTimeout(timer);
        timer = null;
        catalogPromise = null;
        analysisCache = null;
        analysisSource = null;
        hide();
      } else {
        loadCatalog();
      }
    }

    cm.on('inputRead', () => {
      if (!active || suspended) return;
      hide();
      schedule();
    });
    cm.on('change', (_instance, change) => {
      if (!active || change?.origin === '+autocomplete') return;
      analysisCache = null;
      analysisSource = null;
      hide();
    });
    cm.on('cursorActivity', () => {
      if (!active || !visibleContext) return;
      const cursor = cm.getCursor();
      const context = contextAt(cm.getLine(cursor.line), cursor.ch);
      if (!context || cursor.line !== visibleContext.line || cursor.ch !== visibleContext.cursorCh || context.fromCh !== visibleContext.fromCh || context.mode !== visibleContext.mode || context.object !== visibleContext.object) hide();
    });
    cm.on('scroll', hide);
    cm.on('blur', () => { if (visibleContext) hide(); });
    cm.on('optionChange', (_instance, option) => { if (option === 'mode') { analysisCache = null; hide(); } });
    cm.on('keydown', (_instance, event) => {
      if (!active || suspended || !suggestions.length || event.isComposing) return;
      const cursor = cm.getCursor();
      if (!visibleContext || cursor.line !== visibleContext.line || cursor.ch !== visibleContext.cursorCh) { hide(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        select(selectedIndex + (event.key === 'ArrowDown' ? 1 : -1));
      } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing) {
        // The highlighted suggestion is keyboard-ready as soon as the list opens.
        // Leave native editing alone if the cursor moved and the list is stale.
        if (apply(suggestions[selectedIndex])) event.preventDefault();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        hide();
      }
    });
    if (doc) doc.addEventListener('mousedown', event => { if (popup && !popup.contains(event.target)) hide(); });
    if (win) win.addEventListener('resize', hide);
    if (win?.visualViewport) {
      win.visualViewport.addEventListener('resize', hide);
      win.visualViewport.addEventListener('scroll', hide);
    }
    if (active) loadCatalog();

    function setSuspended(value) {
      suspended = !!value;
      if (suspended) { clearTimeout(timer); timer = null; hide(); }
      else if (active) loadCatalog();
    }
    return { setEnabled, setSuspended, check, hide, isEnabled: () => active, getSuggestions: () => suggestions.slice() };
  }

  return {
    MAX_ANALYSIS_LENGTH, PYTHON_KEYWORDS, PYTHON_BUILTINS,
    analyzePython, analyzeJavascript, pythonLogicalLines, pythonFunctionHeader, contextAt, catalogIndex,
    buildSuggestionSet, popupPlacement, createEngine
  };
});
