"""Bounded Python AST to teaching blocks. Parsing and compilation never execute source."""
import ast
import bisect
import io
import tokenize
from diagram_python import check_source


def tab_indentation(source):
    """Change indentation tokens, never whitespace inside string literals."""
    lines = source.split('\n')
    stack, changed = [''], set()
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type == tokenize.INDENT:
            stack.append(token.string)
        elif token.type == tokenize.DEDENT:
            stack.pop()
        elif token.type not in (tokenize.NL, tokenize.NEWLINE, tokenize.ENDMARKER):
            row = token.start[0] - 1
            if row >= len(lines) or row in changed:
                continue
            prefix = stack[-1]
            if prefix and lines[row].startswith(prefix):
                lines[row] = '\t' * (len(stack) - 1) + lines[row][len(prefix):]
            changed.add(row)
    return '\n'.join(lines)


def parse_program(source, catalog):
    checked = check_source(source)
    if not checked['valid']:
        return checked
    tree = ast.parse(source)
    nodes = []
    source_lines = source.split('\n')
    calls = {s['code']['name']: k for k, s in catalog.items()
             if s.get('code', {}).get('op') == 'call' and s['code'].get('name')}
    operators = {ast.Add: '+', ast.Sub: '-', ast.Mult: '*', ast.Div: '/', ast.FloorDiv: '//',
                 ast.Mod: '%', ast.Pow: '**', ast.BitAnd: '&', ast.BitOr: '|', ast.BitXor: '^',
                 ast.LShift: '<<', ast.RShift: '>>', ast.MatMult: '@'}
    comments = []
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
        if token.type == tokenize.COMMENT:
            comments.append((token.start[0], token.start[1], token.string[1:].lstrip()))
    consumed = set()
    comment_rows = [item[0] for item in comments]
    comments_by_row = {}
    for index, item in enumerate(comments):
        comments_by_row.setdefault(item[0], []).append((index, item))

    def new(kind, values=None, parent=None, slot='body'):
        if len(nodes) >= 150:
            raise ValueError('This code needs more than 150 blocks. Shorten it before converting.')
        spec = catalog[kind]
        values = values or {}
        if any(len(value) > 2048 for value in values.values()):
            raise ValueError('A Python parameter exceeds 2048 characters')
        n = dict(id='parsed_' + str(len(nodes)), kind=kind, x=100, y=100,
                 label=spec.get('template', spec['label']), color=spec['accent'], fontSize=14,
                 textColor='#111111', program=dict(values=values, argCount=0, order=len(nodes)))
        if parent:
            n['program'].update(parent=parent['id'], slot=slot)
        nodes.append(n)
        return n

    program = new('py_program') if source.strip() else None

    def value(expr):
        return ast.unparse(expr) if expr is not None else ''

    def field(n, key, expr):
        n['program']['values'][key] = value(expr)
        if isinstance(expr, ast.Call) and len(expr.args) + len(expr.keywords) <= 16:
            expression(expr, n, key)
        elif isinstance(expr, ast.BinOp) and type(expr.op) in operators:
            child = new('py_math', {'operator': operators[type(expr.op)]}, n, key)
            field(child, 'left', expr.left)
            field(child, 'right', expr.right)

    def expression(expr, parent, slot='body'):
        if isinstance(expr, ast.Call) and len(expr.args) + len(expr.keywords) <= 16:
            name = value(expr.func)
            n = new(calls.get(name, 'py_call'), {} if name in calls else {'name': name}, parent, slot)
            n['program']['argCount'] = len(expr.args) + len(expr.keywords)
            for i, arg in enumerate(expr.args):
                field(n, 'arg' + str(i), arg)
            for i, kw in enumerate(expr.keywords, len(expr.args)):
                # **mapping is a positional expansion in the generated call.
                if kw.arg is None:
                    n['program']['values']['arg' + str(i)] = '**' + value(kw.value)
                else:
                    n['program']['values']['argName' + str(i)] = kw.arg
                    field(n, 'arg' + str(i), kw.value)
            return n
        return new('py_expression', {'value': value(expr)}, parent, slot)

    def raw(stmt, parent):
        # unparse preserves string values and full uncommon syntax without executing it.
        n = new('py_raw', {}, parent)
        n['program']['source'] = tab_indentation(ast.unparse(stmt))
        if len(n['program']['source']) > 16000:
            raise ValueError('A custom Python block exceeds 16000 characters')
        return n

    def standalone(start, end, parent, indent):
        for index in range(bisect.bisect_left(comment_rows, start), bisect.bisect_left(comment_rows, end)):
            row, col, text = comments[index]
            if index not in consumed and col == indent and not source_lines[row-1][:col].strip():
                new('py_comment', {'text': text or ' '}, parent)
                consumed.add(index)

    def suite(body, parent, start=1, end=None):
        if not body:
            return
        indent = body[0].col_offset
        previous = start
        for stmt in body:
            standalone(previous, stmt.lineno, parent, indent)
            statement(stmt, parent)
            previous = stmt.end_lineno + 1
        standalone(previous, end or previous, parent, indent)

    def body(n, stmt, items=None, start=None, end=None):
        suite(stmt.body if items is None else items, n, start or stmt.lineno + 1, end or stmt.end_lineno + 1)

    def statement(stmt, parent):
        n = None
        if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1:
            n = new('variable', {'target': value(stmt.targets[0])}, parent)
            field(n, 'value', stmt.value)
        elif isinstance(stmt, ast.AugAssign) and type(stmt.op) in operators:
            n = new('py_change', {'target': value(stmt.target), 'operator': operators[type(stmt.op)]}, parent)
            field(n, 'value', stmt.value)
        elif isinstance(stmt, ast.Expr):
            n = expression(stmt.value, parent)
        elif isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)) and not getattr(stmt, 'type_params', []):
            args = stmt.args
            entries = [(arg, '') for arg in args.posonlyargs + args.args]
            if args.posonlyargs:
                entries.insert(len(args.posonlyargs), (None, '/'))
            if args.vararg:
                entries.append((args.vararg, '*'))
            elif args.kwonlyargs:
                entries.append((None, '*'))
            entries += [(arg, '') for arg in args.kwonlyargs]
            if args.kwarg:
                entries.append((args.kwarg, '**'))
            if len(entries) > 16:
                n = raw(stmt, parent)
            else:
                defaults = {arg.arg: default for arg, default in zip((args.posonlyargs + args.args)[-len(args.defaults):], args.defaults)} if args.defaults else {}
                defaults.update({arg.arg: default for arg, default in zip(args.kwonlyargs, args.kw_defaults) if default})
                n = new('py_async' if isinstance(stmt, ast.AsyncFunctionDef) else 'function',
                        {'name': stmt.name, 'returns': value(stmt.returns), 'decorators': '\n'.join(map(value, stmt.decorator_list))}, parent)
                n['program']['argCount'] = len(entries)
                n['program']['values']['explicitParameters'] = 'true'
                for i, (arg, prefix) in enumerate(entries):
                    n['program']['values']['arg' + str(i)] = prefix + (arg.arg if arg else '')
                    if arg and arg.annotation:
                        n['program']['values']['type' + str(i)] = value(arg.annotation)
                    if arg and arg.arg in defaults:
                        field(n, 'default' + str(i), defaults[arg.arg])
                body(n, stmt)
        elif isinstance(stmt, ast.ClassDef) and not getattr(stmt, 'type_params', []):
            bases = [value(base) for base in stmt.bases] + [(kw.arg + '=' if kw.arg else '**') + value(kw.value) for kw in stmt.keywords]
            n = new('py_class', {'name': stmt.name, 'bases': ', '.join(bases), 'decorators': '\n'.join(map(value, stmt.decorator_list))}, parent)
            body(n, stmt)
        elif isinstance(stmt, ast.If):
            current, kind = stmt, 'py_if'
            while True:
                n = new(kind, {}, parent)
                field(n, 'condition', current.test)
                body(n, current, end=current.orelse[0].lineno if current.orelse else current.end_lineno + 1)
                if len(current.orelse) == 1 and isinstance(current.orelse[0], ast.If):
                    current, kind = current.orelse[0], 'py_elif'
                    continue
                if current.orelse:
                    other = new('py_else', {}, parent)
                    body(other, current, current.orelse, start=current.body[-1].end_lineno + 1)
                break
        elif isinstance(stmt, (ast.For, ast.While)):
            if isinstance(stmt, ast.For):
                n = new('loop', {'variable': value(stmt.target)}, parent)
                field(n, 'iterable', stmt.iter)
            else:
                n = new('py_while', {}, parent)
                field(n, 'condition', stmt.test)
            body(n, stmt, end=stmt.orelse[0].lineno if stmt.orelse else stmt.end_lineno + 1)
            if stmt.orelse:
                other = new('py_else', {}, parent)
                body(other, stmt, stmt.orelse, start=stmt.body[-1].end_lineno + 1)
        elif isinstance(stmt, (ast.Return, ast.Raise)) and not (isinstance(stmt, ast.Raise) and stmt.cause):
            n = new('py_return' if isinstance(stmt, ast.Return) else 'py_raise', {}, parent)
            field(n, 'value', stmt.value if isinstance(stmt, ast.Return) else stmt.exc)
        elif isinstance(stmt, (ast.Break, ast.Continue, ast.Pass)):
            n = new({ast.Break:'py_break', ast.Continue:'py_continue', ast.Pass:'py_pass'}[type(stmt)], {}, parent)
        elif isinstance(stmt, ast.Import):
            n = new('py_import', {'module': ', '.join(value(alias) for alias in stmt.names)}, parent)
        elif isinstance(stmt, ast.ImportFrom):
            n = new('py_from', {'module': '.' * stmt.level + (stmt.module or ''), 'names': ', '.join(value(alias) for alias in stmt.names)}, parent)
        elif isinstance(stmt, (ast.Global, ast.Nonlocal)):
            n = new('py_global' if isinstance(stmt, ast.Global) else 'py_nonlocal', {'names': ', '.join(stmt.names)}, parent)
        else:
            n = raw(stmt, parent)
        # Preserve inline comments as editable advanced fields; never interpret them.
        for index, (row, col, comment) in comments_by_row.get(stmt.lineno, []):
            if index not in consumed and source_lines[row-1][:col].strip():
                n['program']['values']['comment'] = comment
                consumed.add(index)

    if program:
        suite(tree.body, program, end=len(source_lines) + 1)
        if not tree.body:
            standalone(1, len(source_lines) + 1, program, 0)
    # Rare comments inside fallback raw blocks are already preserved in the editable draft.
    # Retain them as comment blocks as well when the graph is subsequently edited.
    for index, (_, _, comment) in enumerate(comments):
        if index not in consumed:
            new('py_comment', {'text': comment or ' '}, program)
    from diagram_python import validate_graph, clean_program
    for n in nodes:
        n['program'] = clean_program(n['program'])
    validate_graph(nodes, catalog)
    return {'valid': True, 'nodes': nodes, 'source': tab_indentation(source)}
