import ast
import json
from pathlib import Path
import subprocess
import unittest

from diagram_python_import import parse_program, tab_indentation
from lab_diagrams import CATALOG, validate


class DiagramPythonTests(unittest.TestCase):
    def compile_blocks(self, source):
        parsed = parse_program(source, CATALOG)
        self.assertTrue(parsed['valid'], parsed)
        validate(dict(version=1, nodes=parsed['nodes'], wires=[]))
        result = subprocess.run(['node', '-e', '''
const fs=require('node:fs'),M=require('./static/js/diagram-model.js'),P=require('./static/js/diagram-program.js');
M.setCatalog(require('./static/diagram-catalog.json'));
const d=M.normalize({version:1,nodes:JSON.parse(fs.readFileSync(0,'utf8')).nodes,wires:[]});
process.stdout.write(JSON.stringify(P.compile(d,M.catalog())));
'''], input=json.dumps(parsed), text=True, encoding='utf-8', capture_output=True, check=True,
                                cwd=Path(__file__).resolve().parents[1])
        result = json.loads(result.stdout)
        self.assertEqual(result['errors'], [])
        return result['source']

    def test_normal_python_roundtrips_to_editable_blocks_and_tabbed_source(self):
        for source in [
            'number = int(input("number: "))\nfor i in range(3):\n    if number > i:\n        print(number + i)\n    elif number == i:\n        continue\n    else:\n        break\n',
            'def greet(name: str = "friend", *, loud=False) -> str:\n    return name.upper() if loud else name\n\nprint(greet("Ada", loud=True))\n',
            'class Counter:\n    def __init__(self, value=0):\n        self.value = value\n    def increment(self):\n        self.value += 1\n        return self.value\n\nc = Counter()\nprint(c.increment())\n',
            'class Factory:\n    @staticmethod\n    def value():\n        return 2\n    def deliberately_no_self():\n        return 3\n',
            'try:\n    x = 2\nexcept ValueError:\n    x = 3\nfinally:\n    print(x)\n',
            'values = [i * 2 for i in range(5)]\nprint(*values, sep=",", **{})\n',
            'match 2:\n    case 1:\n        print("one")\n    case _:\n        print("other")\n',
            'from math import sqrt as root\nimport math as m\nprint(root(4))\n',
            'def text():\n    value = "a\u2028b"\n    return value\n',
        ]:
            with self.subTest(source=source):
                compiled = self.compile_blocks(source)
                self.assertEqual(ast.dump(ast.parse(compiled)), ast.dump(ast.parse(source)))
                self.assertFalse(any(line.startswith(' ') for line in compiled.splitlines()))

    def test_comments_and_multiline_string_contents_survive_tab_normalization(self):
        source = '# heading\ndef sample():\n    text = """first\n    second\n    last"""\n    return text  # kept\n'
        normalized = tab_indentation(source)
        self.assertEqual(ast.dump(ast.parse(normalized)), ast.dump(ast.parse(source)))
        compiled = self.compile_blocks(source)
        self.assertIn('# heading', compiled)
        self.assertIn('# kept', compiled)
        self.assertEqual(ast.dump(ast.parse(compiled)), ast.dump(ast.parse(source)))

    def test_parser_rejects_invalid_deep_or_oversized_programs_without_execution(self):
        self.assertFalse(parse_program('if True:', CATALOG)['valid'])
        self.assertFalse(parse_program('return 3', CATALOG)['valid'])
        with self.assertRaises(ValueError):
            parse_program('x' * 64001, CATALOG)
        with self.assertRaisesRegex(ValueError, '150 blocks'):
            parse_program('\n'.join('print(1)' for _ in range(151)), CATALOG)
        with self.assertRaises(ValueError):
            parse_program('x = "' + 'a' * 2050 + '"', CATALOG)
