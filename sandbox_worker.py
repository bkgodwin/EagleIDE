#!/usr/bin/env python3
from __future__ import annotations

import ast as _ast
import sys
import dis
import traceback
import json
import os
import re
import socket as _compat_socket
import subprocess as _compat_subprocess
from pathlib import Path
from typing import Any

from sandbox_containment import apply_landlock
from sandbox_policy import (
    CONTAINMENT_REQUIRED_MODULES,
    SECURITY_LOCKED_EXACT_MODULES,
    SECURITY_LOCKED_MODULES,
    is_student_module_root,
)

INPUT_TOKEN = "[[_IDE_INPUT_]]"
MAX_MEMORY_BYTES = max(32 * 1024 * 1024, int(os.environ.get("EAGLE_MAX_MEMORY_BYTES", 750 * 1024 * 1024)))
MAX_CPU_SECONDS = max(1, int(os.environ.get("EAGLE_MAX_CPU_SECONDS", 8)))
MAX_FILE_BYTES = max(1024, int(os.environ.get("EAGLE_MAX_FILE_BYTES", 10 * 1024 * 1024)))
MAX_WRITE_BYTES = max(0, int(os.environ.get("EAGLE_RUN_WRITE_BUDGET_BYTES", 10 * 1024 * 1024)))
MAX_NEW_FILES = 20
MAX_CHART_ARTIFACTS_PER_SOURCE = 20
RUNNER_TASK_HEADROOM = 32
MAX_NOFILE = 64
SYSTEM_FONT_READONLY_PATHS = (
    "/usr/share/fonts",
    "/usr/local/share/fonts",
    "/usr/X11R6/lib/X11/fonts",
    "/usr/X11/lib/X11/fonts",
    "/usr/lib/openoffice/share/fonts/truetype",
)

BLOCKED_OS_CALLS = (
    "system",
    "popen",
    "fork",
    "forkpty",
    "execv",
    "execve",
    "execvp",
    "execvpe",
    "spawnl",
    "spawnle",
    "spawnlp",
    "spawnlpe",
    "spawnv",
    "spawnve",
    "spawnvp",
    "spawnvpe",
    "chdir",
)
READ_GUARDED_OS_PATH_CALLS = ("listdir", "scandir", "walk", "readlink")
WRITE_GUARDED_OS_PATH_CALLS = ("remove", "unlink", "rmdir", "removedirs", "mkdir", "makedirs")
MAX_EDUCATIONAL_WARNINGS = 50


def _annotation_spec(node: Any) -> tuple:
    """Convert a type annotation AST into a small, non-evaluating runtime spec."""

    if node is None:
        return ("any",)
    if isinstance(node, _ast.Constant):
        if node.value is None:
            return ("type", "None")
        if isinstance(node.value, str):
            try:
                return _annotation_spec(_ast.parse(node.value, mode="eval").body)
            except (SyntaxError, ValueError):
                return ("type", node.value)
        return ("literal", (node.value,))
    if isinstance(node, _ast.Name):
        return ("type", node.id)
    if isinstance(node, _ast.Attribute):
        parts = []
        current = node
        while isinstance(current, _ast.Attribute):
            parts.append(current.attr)
            current = current.value
        if isinstance(current, _ast.Name):
            parts.append(current.id)
            return ("type", ".".join(reversed(parts)))
        return ("any",)
    if isinstance(node, _ast.BinOp) and isinstance(node.op, _ast.BitOr):
        return ("union", (_annotation_spec(node.left), _annotation_spec(node.right)))
    if isinstance(node, _ast.Subscript):
        origin_spec = _annotation_spec(node.value)
        origin = origin_spec[1] if origin_spec[0] == "type" else ""
        origin = origin.removeprefix("typing.")
        elements = list(node.slice.elts) if isinstance(node.slice, _ast.Tuple) else [node.slice]
        if origin == "Optional":
            return ("union", (_annotation_spec(elements[0]), ("type", "None")))
        if origin == "Union":
            return ("union", tuple(_annotation_spec(item) for item in elements))
        if origin == "Annotated":
            return _annotation_spec(elements[0])
        if origin == "Literal":
            values = tuple(item.value for item in elements if isinstance(item, _ast.Constant))
            return ("literal", values)
        return ("generic", origin, tuple(_annotation_spec(item) for item in elements))
    return ("any",)


def _annotation_label(node: Any) -> str:
    try:
        return _ast.unparse(node)
    except Exception:
        return "the annotated type"


def _value_matches_annotation(value: Any, spec: tuple, *, _type=type, _isinstance=isinstance) -> bool:
    kind = spec[0]
    if kind == "any":
        return True
    if kind == "union":
        return any(_value_matches_annotation(value, item) for item in spec[1])
    if kind == "literal":
        if _type(value) not in {str, int, float, bool, bytes, type(None)}:
            return True
        return any(_type(value) is _type(expected) and value == expected for expected in spec[1])
    if kind == "generic":
        origin = spec[1].split(".")[-1]
        origin_names = {
            "List": "list", "Sequence": "sequence", "MutableSequence": "list",
            "Dict": "dict", "Mapping": "mapping", "MutableMapping": "dict",
            "Set": "set", "FrozenSet": "frozenset", "Tuple": "tuple",
            "Iterable": "iterable", "Iterator": "iterable", "Generator": "iterable",
            "Collection": "collection",
        }
        normalized = origin_names.get(origin, origin)
        if normalized == "sequence" and not _isinstance(value, (str, bytes, list, tuple, range)):
            return False
        if normalized == "mapping" and not _isinstance(value, dict):
            return False
        if normalized in {"iterable", "collection"}:
            if not _isinstance(value, (str, bytes, list, tuple, set, frozenset, dict, range)):
                # Avoid invoking arbitrary student __iter__ methods just to emit
                # an advisory warning. Unknown custom iterables are accepted.
                return True
        elif normalized not in {"sequence", "mapping"} and _type(value).__name__ != normalized:
            return False
        children = spec[2]
        if not children or not _isinstance(value, (list, tuple, set, frozenset, dict)):
            return True
        if _isinstance(value, dict) and len(children) >= 2:
            return all(
                _value_matches_annotation(key, children[0]) and _value_matches_annotation(item, children[1])
                for key, item in list(value.items())[:50]
            )
        if normalized == "tuple" and len(children) > 1 and not (
            len(children) == 2 and children[1][0] == "type" and children[1][1] == "Ellipsis"
        ):
            return len(value) == len(children) and all(
                _value_matches_annotation(item, expected) for item, expected in zip(value, children)
            )
        expected = children[0]
        return all(_value_matches_annotation(item, expected) for item in list(value)[:50])
    name = str(spec[1]).removeprefix("typing.").split(".")[-1]
    if name in {"Any", "object"}:
        return True
    if name in {"None", "NoneType"}:
        return value is None
    if name == "float":
        return _isinstance(value, (int, float)) and not _isinstance(value, bool)
    if name == "complex":
        return _isinstance(value, (int, float, complex)) and not _isinstance(value, bool)
    if name == "int":
        return _isinstance(value, int) and not _isinstance(value, bool)
    builtin_names = {
        "str", "bool", "list", "dict", "tuple", "set", "frozenset", "bytes",
        "bytearray", "range", "memoryview",
    }
    if name in builtin_names:
        return _type(value).__name__ == name
    try:
        return any(base.__name__ == name for base in _type(value).__mro__)
    except (AttributeError, TypeError):
        return True


def _analyze_educational_contracts(source: str) -> tuple[list[dict[str, Any]], list[str]]:
    """Collect function contracts and conventional member-access warnings."""

    try:
        tree = _ast.parse(source)
    except SyntaxError:
        return [], []
    contracts: list[dict[str, Any]] = []
    warnings: list[str] = []
    seen_accesses: set[tuple[int, int, str]] = set()

    class Visitor(_ast.NodeVisitor):
        def __init__(self) -> None:
            self.class_depth = 0

        def visit_ClassDef(self, node: _ast.ClassDef) -> None:
            self.class_depth += 1
            self.generic_visit(node)
            self.class_depth -= 1

        def _visit_function(self, node: Any) -> None:
            parameters = []
            positional = list(node.args.posonlyargs) + list(node.args.args)
            for parameter in positional + list(node.args.kwonlyargs):
                if parameter.annotation is not None:
                    parameters.append({
                        "name": parameter.arg,
                        "kind": "value",
                        "spec": _annotation_spec(parameter.annotation),
                        "label": _annotation_label(parameter.annotation),
                    })
            if node.args.vararg and node.args.vararg.annotation is not None:
                parameters.append({
                    "name": node.args.vararg.arg,
                    "kind": "vararg",
                    "spec": _annotation_spec(node.args.vararg.annotation),
                    "label": _annotation_label(node.args.vararg.annotation),
                })
            if node.args.kwarg and node.args.kwarg.annotation is not None:
                parameters.append({
                    "name": node.args.kwarg.arg,
                    "kind": "kwarg",
                    "spec": _annotation_spec(node.args.kwarg.annotation),
                    "label": _annotation_label(node.args.kwarg.annotation),
                })
            decorator_lines = [getattr(item, "lineno", node.lineno) for item in node.decorator_list]
            contracts.append({
                "name": node.name,
                "start_line": min([node.lineno, *decorator_lines]),
                "definition_line": node.lineno,
                "parameters": parameters,
                "return_spec": _annotation_spec(node.returns) if node.returns is not None else None,
                "return_label": _annotation_label(node.returns) if node.returns is not None else "",
            })
            self.generic_visit(node)

        visit_FunctionDef = _visit_function
        visit_AsyncFunctionDef = _visit_function

        def visit_Attribute(self, node: _ast.Attribute) -> None:
            name = node.attr
            is_private = (name.startswith("__") and not name.endswith("__")) or bool(
                re.match(r"^_[A-Za-z]\w*__[^_]", name)
            )
            is_protected = name.startswith("_") and not name.startswith("__") and not is_private
            base_name = node.value.id if isinstance(node.value, _ast.Name) else ""
            is_super = isinstance(node.value, _ast.Call) and isinstance(node.value.func, _ast.Name) and node.value.func.id == "super"
            allowed_inside_class = self.class_depth > 0 and (base_name in {"self", "cls"} or is_super)
            if (is_private or is_protected) and not allowed_inside_class:
                key = (node.lineno, node.col_offset, name)
                if key not in seen_accesses and len(warnings) < MAX_EDUCATIONAL_WARNINGS:
                    seen_accesses.add(key)
                    visibility = "private" if is_private else "protected"
                    warnings.append(
                        f"[Warning] Line {node.lineno}: access to {visibility} member '{name}' outside its class.\n"
                    )
            self.generic_visit(node)

    Visitor().visit(tree)
    return contracts, warnings


def _make_contract_trace(
    contracts: list[dict[str, Any]],
    display_name: str,
    output: Any,
    *,
    disable_line_events: bool = True,
):
    by_name: dict[str, list[dict[str, Any]]] = {}
    for contract in contracts:
        by_name.setdefault(str(contract["name"]), []).append(contract)
    warned: set[tuple[Any, ...]] = set()
    unwinding: set[int] = set()

    def warn(key: tuple[Any, ...], message: str) -> None:
        if key in warned or len(warned) >= MAX_EDUCATIONAL_WARNINGS:
            return
        warned.add(key)
        output.write(f"[Warning] {message}\n")
        output.flush()

    def trace(frame: Any, event: str, arg: Any):
        if frame.f_code.co_filename != display_name:
            return None
        if disable_line_events and event == "call" and hasattr(frame, "f_trace_lines"):
            # Contract checks need call/return/exception events, not every line.
            # Disabling line callbacks keeps tight student loops inexpensive.
            frame.f_trace_lines = False
        candidates = by_name.get(frame.f_code.co_name, ())
        contract = next((item for item in candidates if item["start_line"] <= frame.f_code.co_firstlineno <= item["definition_line"]), None)
        if contract is None:
            return trace
        frame_key = id(frame)
        if event == "call":
            for parameter in contract["parameters"]:
                name = parameter["name"]
                if name not in frame.f_locals:
                    continue
                supplied = frame.f_locals[name]
                values = supplied if parameter["kind"] == "vararg" else supplied.values() if parameter["kind"] == "kwarg" else (supplied,)
                for value in values:
                    if not _value_matches_annotation(value, parameter["spec"]):
                        actual = type(value).__name__
                        caller = frame.f_back
                        call_line = (
                            caller.f_lineno
                            if caller is not None and caller.f_code.co_filename == display_name
                            else contract["definition_line"]
                        )
                        warn(
                            (contract["definition_line"], name, actual),
                            f"Line {call_line}: {contract['name']}() argument '{name}' expected {parameter['label']}, received {actual}.",
                        )
                        break
        elif event == "exception":
            unwinding.add(frame_key)
        elif event == "return":
            if frame_key in unwinding:
                unwinding.discard(frame_key)
            elif (
                not (frame.f_code.co_flags & (0x20 | 0x200))  # generator or async generator
                and contract["return_spec"] is not None
                and not _value_matches_annotation(arg, contract["return_spec"])
            ):
                actual = type(arg).__name__
                warn(
                    (contract["definition_line"], "return", actual),
                    f"Line {frame.f_lineno}: {contract['name']}() return expected {contract['return_label']}, received {actual}.",
                )
        return trace

    return trace if by_name else None


class PathPolicy:
    __slots__ = (
        "allowed_root",
        "_cwd",
        "_abspath",
        "_commonpath",
        "_fspath",
        "_isabs",
        "_isdir",
        "_isfile",
        "_join",
        "_realpath",
    )

    def __init__(self, allowed_root: str):
        import os

        self._fspath = os.fspath
        self._isabs = os.path.isabs
        self._isdir = os.path.isdir
        self._isfile = os.path.isfile
        self._join = os.path.join
        self._abspath = os.path.abspath
        self._realpath = os.path.realpath
        self._commonpath = os.path.commonpath
        self.allowed_root = self._realpath(self._abspath(allowed_root))
        cwd = self._realpath(self._abspath(os.getcwd()))
        try:
            if self._commonpath([cwd, self.allowed_root]) == self.allowed_root:
                self._cwd = cwd
            else:
                self._cwd = self.allowed_root
        except ValueError:
            self._cwd = self.allowed_root

    def normalize(self, target: Any) -> str:
        target_path = self._fspath(target)
        if not self._isabs(target_path):
            target_path = self._join(self._cwd, target_path)
        return self._realpath(self._abspath(target_path))

    def assert_allowed(self, normalized_path: str, original: Any) -> None:
        try:
            common = self._commonpath([normalized_path, self.allowed_root])
        except (TypeError, ValueError):
            raise PermissionError(f"Access to {original!r} is not allowed in this environment")
        if common != self.allowed_root:
            raise PermissionError(f"Access to {original!r} is not allowed in this environment")

    def has_local_module(self, root: str) -> bool:
        """Return whether a top-level import resolves to student workspace code."""

        name = str(root or "").strip()
        if not name or not name.isidentifier():
            return False
        for base in (self._cwd, self.allowed_root):
            module_file = self._realpath(self._join(base, f"{name}.py"))
            package_dir = self._realpath(self._join(base, name))
            try:
                self.assert_allowed(module_file, module_file)
                self.assert_allowed(package_dir, package_dir)
            except PermissionError:
                continue
            if self._isfile(module_file) or self._isdir(package_dir):
                return True
        return False


class WriteBudget:
    __slots__ = ("remaining_bytes", "remaining_files")

    def __init__(self, remaining_bytes: int, remaining_files: int):
        self.remaining_bytes = max(0, int(remaining_bytes))
        self.remaining_files = max(0, int(remaining_files))

    def reserve_file(self) -> None:
        if self.remaining_files <= 0:
            raise OSError("Per-run file creation limit reached")
        self.remaining_files -= 1

    def consume(self, data: Any, encoding: str = "utf-8") -> None:
        if isinstance(data, str):
            amount = len(data.encode(encoding or "utf-8", errors="replace"))
        else:
            amount = len(data)
        if amount > self.remaining_bytes:
            raise OSError("Per-run file write limit reached")
        self.remaining_bytes -= amount


class BudgetedFile:
    __slots__ = ("_file", "_budget", "_encoding")

    def __init__(self, file_obj: Any, budget: WriteBudget, encoding: str):
        self._file = file_obj
        self._budget = budget
        self._encoding = encoding

    def write(self, data: Any):
        self._budget.consume(data, self._encoding)
        return self._file.write(data)

    def writelines(self, lines: Any):
        for line in lines:
            self.write(line)

    def __enter__(self):
        self._file.__enter__()
        return self

    def __exit__(self, *args: Any):
        return self._file.__exit__(*args)

    def __iter__(self):
        return iter(self._file)

    def __next__(self):
        return next(self._file)

    def __getattr__(self, name: str):
        if name in {"buffer", "raw", "fileno"}:
            raise PermissionError("Raw file descriptor access is not allowed")
        return getattr(self._file, name)


class SafeOpen:
    __slots__ = ("_normalize", "_assert_allowed", "_opener", "_budget")

    def __init__(self, policy: PathPolicy, budget: WriteBudget):
        import io

        self._normalize = policy.normalize
        self._assert_allowed = policy.assert_allowed
        self._opener = io.open
        self._budget = budget

    def __call__(self, file: Any, mode: str = "r", *args: Any, **kwargs: Any):
        if isinstance(file, int):
            raise PermissionError("File descriptor access is not allowed in this environment")
        normalized_path = self._normalize(file)
        self._assert_allowed(normalized_path, file)
        writable = any(flag in str(mode) for flag in ("w", "a", "x", "+"))
        opened = self._opener(normalized_path, mode, *args, **kwargs)
        if not writable:
            return opened
        encoding = str(kwargs.get("encoding") or getattr(opened, "encoding", None) or "utf-8")
        return BudgetedFile(opened, self._budget, encoding)


class SafeImport:
    __slots__ = (
        "_artifact_manager",
        "_blocked_exact",
        "_blocked_roots",
        "_harden_os_module",
        "_is_allowed_module",
        "_is_local_module",
        "_orig_import",
        "_safe_open",
    )

    def __init__(
        self,
        policy: PathPolicy,
        safe_open: SafeOpen,
        blocked_roots: frozenset[str],
        blocked_exact: frozenset[str],
        artifact_manager: "ChartArtifactManager",
    ):
        self._orig_import = __import__
        self._blocked_roots = blocked_roots
        self._blocked_exact = blocked_exact
        import sys

        self._harden_os_module = _make_os_hardener(
            policy,
            (sys.base_prefix, sys.prefix, *SYSTEM_FONT_READONLY_PATHS),
        )
        self._is_allowed_module = is_student_module_root
        self._is_local_module = policy.has_local_module
        self._safe_open = safe_open
        self._artifact_manager = artifact_manager

    def __call__(
        self,
        name: str,
        globals: dict[str, Any] | None = None,
        locals: dict[str, Any] | None = None,
        fromlist: tuple[str, ...] = (),
        level: int = 0,
    ):
        root = name.split(".", 1)[0]
        if root in self._blocked_roots or name in self._blocked_exact:
            raise ImportError(f"Module {name!r} is not available in this environment")
        if level <= 0 and root and not self._is_allowed_module(root) and not self._is_local_module(root):
            raise ImportError(f"Module {name!r} is not available in this environment")
        module = self._orig_import(name, globals, locals, fromlist, level)
        if root == "os":
            self._harden_os_module(module)
        elif root == "pathlib":
            safe_open = self._safe_open

            def _path_open(path_obj: Any, mode: str = "r", buffering: int = -1, encoding=None, errors=None, newline=None):
                return safe_open(path_obj, mode, buffering, encoding, errors, newline)

            module.Path.open = _path_open
        if root == "matplotlib":
            self._artifact_manager.patch_show()
        return module


def _blocked_call(*_args: Any, **_kwargs: Any):
    raise PermissionError("This operation is not allowed in this environment")


def _make_os_hardener(policy: PathPolicy, trusted_read_roots: tuple[str, ...] = ()):
    realpath = os.path.realpath
    abspath = os.path.abspath
    commonpath = os.path.commonpath
    read_roots = tuple(realpath(abspath(root)) for root in trusted_read_roots)

    def _assert_read_allowed(path: Any) -> str:
        normalized = policy.normalize(path)
        try:
            policy.assert_allowed(normalized, path)
            return normalized
        except PermissionError:
            pass
        for root in read_roots:
            try:
                if commonpath([normalized, root]) == root:
                    return normalized
            except (TypeError, ValueError):
                continue
        raise PermissionError(f"Access to {path!r} is not allowed in this environment")

    def _guarded_os_path_call(os_fn, *, writable: bool):
        def _wrapper(path: Any = ".", *args: Any, **kwargs: Any):
            if writable:
                normalized = policy.normalize(path)
                policy.assert_allowed(normalized, path)
            else:
                normalized = _assert_read_allowed(path)
            return os_fn(normalized, *args, **kwargs)

        return _wrapper

    def _guarded_os_move(os_fn):
        def _wrapper(src: Any, dst: Any, *args: Any, **kwargs: Any):
            src_normalized = policy.normalize(src)
            dst_normalized = policy.normalize(dst)
            policy.assert_allowed(src_normalized, src)
            policy.assert_allowed(dst_normalized, dst)
            return os_fn(src_normalized, dst_normalized, *args, **kwargs)

        return _wrapper

    def _harden(module: Any) -> None:
        if getattr(module, "__sandbox_hardened__", False):
            return
        for fn_name in BLOCKED_OS_CALLS:
            if hasattr(module, fn_name):
                setattr(module, fn_name, _blocked_call)
        for fn_name in READ_GUARDED_OS_PATH_CALLS:
            if hasattr(module, fn_name):
                setattr(module, fn_name, _guarded_os_path_call(getattr(module, fn_name), writable=False))
        for fn_name in WRITE_GUARDED_OS_PATH_CALLS:
            if hasattr(module, fn_name):
                setattr(module, fn_name, _guarded_os_path_call(getattr(module, fn_name), writable=True))
        if hasattr(module, "rename"):
            setattr(module, "rename", _guarded_os_move(getattr(module, "rename")))
        if hasattr(module, "replace"):
            setattr(module, "replace", _guarded_os_move(getattr(module, "replace")))
        setattr(module, "__sandbox_hardened__", True)

    return _harden


def _safe_input(prompt: Any = "", _sys=sys) -> str:
    sys = _sys

    if prompt:
        sys.stdout.write(str(prompt))
        sys.stdout.flush()
    sys.stdout.write(f"{INPUT_TOKEN}\n")
    sys.stdout.flush()
    line = sys.stdin.readline()
    user_input = line.rstrip("\n")
    sys.stdout.write(user_input + "\n")
    sys.stdout.flush()
    return user_input


class ChartArtifactManager:
    """Turn ``plt.show()`` into bounded, uniquely indexed PNG artifacts."""

    __slots__ = ("_artifact_dir", "_counter", "_patched", "_source_stem")

    def __init__(self, workspace: str):
        source_name = str(os.environ.get("EAGLE_RUN_SOURCE_NAME") or "python-chart")
        source_stem = Path(source_name).stem or "python-chart"
        safe_stem = "".join(ch if ch.isalnum() or ch in {"-", "_"} else "-" for ch in source_stem).strip("-_")
        self._source_stem = safe_stem[:80] or "python-chart"
        workspace_path = Path(workspace).resolve()
        try:
            current_directory = Path.cwd().resolve()
            current_directory.relative_to(workspace_path)
            self._artifact_dir = current_directory
        except (OSError, ValueError):
            self._artifact_dir = workspace_path
        self._counter = max((index for index, _path in self._existing_artifacts()), default=0)
        self._patched = False

    def _existing_artifacts(self) -> list[tuple[int, Path]]:
        prefix = f"{self._source_stem}-figure-"
        artifacts: list[tuple[int, Path]] = []
        try:
            candidates = self._artifact_dir.glob(f"{prefix}*.png")
            for path in candidates:
                suffix = path.name[len(prefix):-4]
                if suffix.isdigit() and path.is_file():
                    artifacts.append((int(suffix), path))
        except OSError:
            return []
        artifacts.sort(key=lambda item: item[0])
        return artifacts

    def _reserve_target(self) -> Path:
        artifacts = self._existing_artifacts()
        while len(artifacts) >= MAX_CHART_ARTIFACTS_PER_SOURCE:
            _index, oldest = artifacts.pop(0)
            oldest.unlink()
        self._counter = max(self._counter, max((index for index, _path in artifacts), default=0)) + 1
        return self._artifact_dir / f"{self._source_stem}-figure-{self._counter}.png"

    def patch_show(self) -> None:
        if self._patched:
            return
        import sys

        pyplot = sys.modules.get("matplotlib.pyplot")
        if pyplot is None:
            return
        self._patched = True

        def save_open_figures(*_args: Any, **_kwargs: Any) -> None:
            figure_numbers = list(pyplot.get_fignums())
            if not figure_numbers:
                print("[Matplotlib: no open figures to save]")
                return
            for figure_number in figure_numbers:
                figure = pyplot.figure(figure_number)
                try:
                    target = self._reserve_target()
                    figure.savefig(target, format="png", dpi=120, bbox_inches="tight")
                except OSError:
                    print(
                        "[Matplotlib: chart history is full and an older image could not be removed. "
                        "Delete an older chart and try again.]"
                    )
                    pyplot.close(figure)
                    continue
                pyplot.close(figure)

        pyplot.show = save_open_figures


def _configured_disabled_modules() -> frozenset[str]:
    raw_value = str(os.environ.get("EAGLE_DISABLED_MODULES") or "[]")
    try:
        parsed = json.loads(raw_value)
    except Exception:
        parsed = []
    if not isinstance(parsed, list):
        return frozenset()
    return frozenset(
        str(value).strip()
        for value in parsed
        if str(value).strip() and str(value).strip().replace("_", "").isalnum()
    )


def _prepare_trusted_runtime_compatibility() -> None:
    """Resolve safe lazy runtime types before locked modules are purged.

    Python 3.13 exposes ``types.CapsuleType`` through ``types.__getattr__``,
    which imports the security-locked ``_socket`` extension solely to inspect
    the type of its C API capsule. Pillow imports this type annotation while
    Matplotlib starts. Cache only the inert type object during trusted worker
    bootstrap; the socket modules are still purged/blocked before student code.
    """

    import sys
    import types

    if sys.version_info >= (3, 13) and "CapsuleType" not in vars(types):
        types.CapsuleType = types.CapsuleType


def _apply_native_containment(allowed_root: str, code_path: Path) -> dict[str, Any]:
    import sys

    readonly_paths = {
        code_path,
        Path(__file__).resolve(),
        Path(sys.base_prefix).resolve(),
        Path(sys.prefix).resolve(),
    }
    # CPython extension modules commonly depend on distribution-provided
    # shared libraries outside sys.prefix (for example libsqlite3.so). These
    # locations contain executable/runtime assets rather than private server
    # data, and remain strictly read-only under Landlock.
    if sys.platform == "linux":
        readonly_paths.update(
            Path(path)
            for path in ("/lib", "/lib64", "/usr/lib", "/usr/lib64", "/usr/local/lib")
            if Path(path).exists()
        )
        readonly_paths.update(Path(path) for path in SYSTEM_FONT_READONLY_PATHS if Path(path).exists())
    return apply_landlock(allowed_root, readonly_paths=readonly_paths)


def _purge_security_modules(policy: PathPolicy, disabled_modules: frozenset[str]) -> None:
    """Remove privileged bootstrap modules before untrusted code can inspect them."""

    import sys

    blocked = set(SECURITY_LOCKED_MODULES | disabled_modules)
    # The platform backend is imported by core stdlib modules such as shutil.
    # Keep its already-loaded module object but harden it in place; direct
    # student imports are still rejected by SafeImport.
    platform_roots = {"nt", "posix"}
    for platform_root in platform_roots:
        module = sys.modules.get(platform_root)
        if module is not None:
            for call_name in BLOCKED_OS_CALLS:
                if hasattr(module, call_name):
                    setattr(module, call_name, _blocked_call)
    subprocess_module = sys.modules.get("subprocess")
    if subprocess_module is not None:
        for call_name in (
            "Popen",
            "call",
            "check_call",
            "check_output",
            "getoutput",
            "getstatusoutput",
            "run",
            "_fork_exec",
        ):
            if hasattr(subprocess_module, call_name):
                setattr(subprocess_module, call_name, _blocked_call)
        try:
            _make_os_hardener(
                policy,
                (sys.base_prefix, sys.prefix, *SYSTEM_FONT_READONLY_PATHS),
            )(subprocess_module.os)
        except Exception:
            pass
    socket_module = sys.modules.get("socket")
    if socket_module is not None:
        for call_name in (
            "SocketType",
            "create_connection",
            "create_server",
            "fromfd",
            "getaddrinfo",
            "getfqdn",
            "gethostbyaddr",
            "gethostbyname",
            "gethostbyname_ex",
            "socket",
            "socketpair",
        ):
            if hasattr(socket_module, call_name):
                setattr(socket_module, call_name, _blocked_call)
        # ``socket`` retains the imported C extension in a private module
        # attribute. Remove that reference as well as its public wrappers so a
        # student cannot recover ``_socket.socket`` through sys.modules.
        if hasattr(socket_module, "_socket"):
            setattr(socket_module, "_socket", None)
    # Reloading an already-hardened module could restore privileged process or
    # network functions without a normal import. Student programs do not need
    # runtime module reloads, so remove that bypass while retaining the rest of
    # importlib for normal standard-library dependencies.
    import importlib

    importlib.reload = _blocked_call
    blocked.add("sandbox_containment")
    for module_name in list(sys.modules):
        root = module_name.split(".", 1)[0]
        if root in platform_roots or root in {"socket", "subprocess"}:
            continue
        if module_name == "sandbox_containment" or root in blocked:
            sys.modules.pop(module_name, None)


def _apply_resource_limits() -> None:
    try:
        import resource
    except Exception:
        return
    limits = [
        (resource.RLIMIT_AS, (MAX_MEMORY_BYTES, MAX_MEMORY_BYTES)),
        (resource.RLIMIT_CPU, (MAX_CPU_SECONDS, MAX_CPU_SECONDS + 1)),
        (resource.RLIMIT_FSIZE, (MAX_FILE_BYTES, MAX_FILE_BYTES)),
        (resource.RLIMIT_NOFILE, (MAX_NOFILE, MAX_NOFILE)),
    ]
    if hasattr(resource, "RLIMIT_NPROC"):
        task_limit = _runner_task_limit()
        limits.append((resource.RLIMIT_NPROC, (task_limit, task_limit)))
    if hasattr(resource, "RLIMIT_CORE"):
        limits.append((resource.RLIMIT_CORE, (0, 0)))
    for limit_name, values in limits:
        try:
            resource.setrlimit(limit_name, values)
        except Exception:
            pass


def _runner_task_limit() -> int:
    """Bound worker-created tasks without colliding with the server's UID."""

    if os.name == "nt" or not hasattr(os, "getuid"):
        return 64
    live_tasks = 0
    try:
        uid = int(os.getuid())
        for entry in Path("/proc").iterdir():
            if not entry.name.isdigit():
                continue
            try:
                status_text = (entry / "status").read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            real_uid = None
            threads = 1
            for line in status_text.splitlines():
                if line.startswith("Uid:"):
                    fields = line.split()
                    real_uid = int(fields[1]) if len(fields) > 1 else None
                elif line.startswith("Threads:"):
                    fields = line.split()
                    threads = max(1, int(fields[1])) if len(fields) > 1 else 1
            if real_uid == uid:
                live_tasks += threads
    except Exception:
        live_tasks = 0
    return max(64, live_tasks + RUNNER_TASK_HEADROOM)


def _guest_import(*_args, **_kwargs):
    raise ImportError("Imports are unavailable in guest mode. Join a class for approved modules.")


def _guest_open(*_args, **_kwargs):
    raise PermissionError("File operations are unavailable in guest mode.")


def _build_safe_builtins(
    policy: PathPolicy,
    budget: WriteBudget,
    blocked_roots: frozenset[str],
    blocked_exact: frozenset[str],
    artifact_manager: ChartArtifactManager,
    restricted_workspace: bool = False,
) -> dict[str, Any]:
    builtins_mod = __import__("builtins")
    safe = dict(builtins_mod.__dict__)
    safe_open = SafeOpen(policy, budget)
    safe["open"] = safe_open
    safe["__import__"] = SafeImport(policy, safe_open, blocked_roots, blocked_exact, artifact_manager)
    if restricted_workspace:
        original_getattr, original_setattr, original_delattr, original_vars = getattr, setattr, delattr, vars
        safe_methods = frozenset({"__init__", "__str__", "__repr__", "__len__", "__iter__", "__next__", "__getitem__", "__setitem__", "__enter__", "__exit__", "__name__"})
        frame_attributes = frozenset({"gi_frame", "cr_frame", "ag_frame", "f_globals", "f_builtins", "f_locals", "tb_frame", "mro"})
        def allowed_attribute(name):
            return isinstance(name, str) and name not in frame_attributes and (not name.startswith("__") or name in safe_methods)
        def guest_getattr(obj, name, *fallback):
            if not allowed_attribute(name):
                raise PermissionError("Runtime internals are unavailable in guest mode.")
            return original_getattr(obj, name, *fallback)
        def guest_setattr(obj, name, value):
            if not allowed_attribute(name):
                raise PermissionError("Runtime internals are unavailable in guest mode.")
            return original_setattr(obj, name, value)
        def guest_delattr(obj, name):
            if not allowed_attribute(name):
                raise PermissionError("Runtime internals are unavailable in guest mode.")
            return original_delattr(obj, name)
        def guest_vars(obj=None):
            return {} if obj is None else {key: value for key, value in original_vars(obj).items() if allowed_attribute(key)}
        safe.update(getattr=guest_getattr, setattr=guest_setattr, delattr=guest_delattr, vars=guest_vars)
        safe["open"] = _guest_open
        safe["__import__"] = _guest_import
    safe["input"] = _safe_input
    return safe


def _install_audit_hook(
    policy: PathPolicy,
    code_path: Path,
    budget: WriteBudget,
    blocked_roots: frozenset[str],
    blocked_exact: frozenset[str],
    restricted_workspace: bool = False,
) -> None:
    """Enforce the path/import/process boundary across alternate stdlib APIs."""
    import sys

    realpath = os.path.realpath
    abspath = os.path.abspath
    commonpath = os.path.commonpath
    exists = os.path.exists
    normcase = os.path.normcase
    protected_files = frozenset(normcase(realpath(abspath(path))) for path in json.loads(os.environ.get("EAGLE_CONTROLLED_FILES", "[]")))
    module_root_allowed = is_student_module_root
    trusted_read_roots = {
        realpath(abspath(sys.base_prefix)),
        realpath(abspath(sys.prefix)),
        *(realpath(abspath(path)) for path in SYSTEM_FONT_READONLY_PATHS),
    }
    code_file = realpath(abspath(str(code_path)))
    write_flags = 0
    for flag_name in ("O_WRONLY", "O_RDWR", "O_CREAT", "O_TRUNC", "O_APPEND"):
        write_flags |= int(getattr(os, flag_name, 0))

    def _within(path: str, root: str) -> bool:
        try:
            return commonpath([path, root]) == root
        except (TypeError, ValueError):
            return False

    def _normalized(raw: Any) -> str:
        if isinstance(raw, int):
            raise TypeError("File descriptor does not have a path")
        return policy.normalize(raw)

    def _assert_workspace_path(raw: Any) -> None:
        normalized = _normalized(raw)
        policy.assert_allowed(normalized, raw)
        if normcase(normalized) in protected_files:
            raise PermissionError("Edit this protected assignment file in the IDE; programs cannot replace or delete it")

    def _assert_read_path(raw: Any) -> None:
        normalized = _normalized(raw)
        try:
            policy.assert_allowed(normalized, raw)
            return
        except PermissionError:
            pass
        if normalized == code_file or any(_within(normalized, root) for root in trusted_read_roots):
            return
        raise PermissionError(f"Access to {raw!r} is not allowed in this environment")

    blocked_events = {
        "ctypes.dlopen",
        "os.exec",
        "os.fork",
        "os.forkpty",
        "os.kill",
        "os.posix_spawn",
        "os.spawn",
        "os.startfile",
        "os.system",
        "pty.spawn",
        "subprocess.Popen",
    }
    workspace_path_events = {
        "os.chdir",
        "os.chmod",
        "os.chown",
        "os.mkdir",
        "os.remove",
        "os.rmdir",
        "os.truncate",
        "os.unlink",
        "os.utime",
    }

    get_instructions = dis.get_instructions
    code_type = type((lambda: None).__code__)
    def guest_code(code):
        pending = [code]
        while pending:
            block = pending.pop()
            for op in get_instructions(block):
                if op.opname in {"IMPORT_NAME", "IMPORT_FROM"}:
                    raise ImportError("Imports are unavailable in guest mode.")
                if op.opname in {"LOAD_ATTR", "LOAD_METHOD", "STORE_ATTR", "DELETE_ATTR"}:
                    name = str(op.argval)
                    methods = {"__init__", "__str__", "__repr__", "__len__", "__iter__", "__next__", "__getitem__", "__setitem__", "__enter__", "__exit__", "__name__"}
                    if (name.startswith("__") and name not in methods) or name in {"gi_frame", "cr_frame", "ag_frame", "f_globals", "f_builtins", "f_locals", "tb_frame", "mro"}:
                        raise PermissionError("Runtime internals are unavailable in guest mode.")
            pending.extend(value for value in block.co_consts if isinstance(value, code_type))

    def audit(event: str, args: tuple[Any, ...]) -> None:
        if restricted_workspace:
            if event in {"exec", "function.__new__"} and args and isinstance(args[0], code_type):
                guest_code(args[0])
            if event == "import":
                raise ImportError("Imports are unavailable in guest mode.")
            if event == "open" or event in workspace_path_events or event in {"os.listdir", "os.scandir", "os.rename", "os.link", "os.symlink", "sqlite3.connect"}:
                raise PermissionError("File operations are unavailable in guest mode.")
        if event == "import" and args:
            name = str(args[0] or "")
            root = name.split(".", 1)[0]
            if root in blocked_roots or name in blocked_exact:
                raise ImportError(f"Module {name!r} is not available in this environment")
            if root and not module_root_allowed(root) and not policy.has_local_module(root):
                raise ImportError(f"Module {name!r} is not available in this environment")
            return
        if event == "sqlite3.connect" and args:
            database = args[0]
            if str(database) == ":memory:":
                return
            if str(database).strip().casefold().startswith("file:"):
                raise PermissionError("SQLite URI database paths are not available in this environment")
            _assert_workspace_path(database)
            return
        if event in {"sqlite3.enable_load_extension", "sqlite3.load_extension"}:
            raise PermissionError("SQLite extension loading is not available in this environment")
        if event in blocked_events or event.startswith("socket."):
            raise PermissionError("This operation is not allowed in this environment")
        if event == "open" and args:
            raw_path = args[0]
            if isinstance(raw_path, int):
                return
            mode = str(args[1] or "") if len(args) > 1 else ""
            flags = int(args[2] or 0) if len(args) > 2 and isinstance(args[2], int) else 0
            writable = any(flag in mode for flag in ("w", "a", "x", "+")) or bool(flags & write_flags)
            if writable:
                _assert_workspace_path(raw_path)
                normalized = _normalized(raw_path)
                if not exists(normalized):
                    budget.reserve_file()
            else:
                _assert_read_path(raw_path)
            return
        if event in {"os.listdir", "os.scandir"} and args and args[0] is not None:
            _assert_read_path(args[0])
            return
        if event in workspace_path_events and args:
            _assert_workspace_path(args[0])
            return
        if event in {"os.link", "os.rename", "os.replace", "os.symlink"} and len(args) >= 2:
            _assert_workspace_path(args[0])
            _assert_workspace_path(args[1])

    sys.addaudithook(audit)


def _scrub_runtime_globals(safe_builtins: dict[str, Any]) -> None:
    globals()["__builtins__"] = safe_builtins
    for name in (
        "Path",
        "Any",
        "_compat_socket",
        "_compat_subprocess",
        "apply_landlock",
        "json",
        "dis",
        "traceback",
        "os",
        "_apply_native_containment",
        "_prepare_trusted_runtime_compatibility",
        "_purge_security_modules",
        "is_student_module_root",
    ):
        globals()[name] = None


def _safe_exception_text(
    exc: BaseException,
    traceback_obj: Any,
    *,
    allowed_root: str,
    runtime_root: str,
    runtime_file: str,
    display_name: str,
    _os=os,
    _re=re,
    _traceback=traceback,
) -> str:
    """Keep educational traceback details without exposing server paths."""

    traceback = _traceback

    while traceback_obj and str(traceback_obj.tb_frame.f_code.co_filename) == runtime_file:
        traceback_obj = traceback_obj.tb_next
    rendered = "".join(traceback.format_exception(type(exc), exc, traceback_obj))

    def replace_frame(match: re.Match[str]) -> str:
        raw_name = match.group(1)
        if raw_name == display_name:
            safe_name = display_name
        else:
            try:
                relative = _os.path.relpath(raw_name, allowed_root)
                safe_name = (
                    relative.replace("\\", "/")
                    if relative != ".." and not relative.startswith("../")
                    else _os.path.basename(raw_name)
                )
            except (TypeError, ValueError, OSError):
                safe_name = _os.path.basename(raw_name)
            safe_name = safe_name or "<runtime>"
        return f'File "{safe_name}"'

    rendered = _re.sub(r'File "([^"]+)"', replace_frame, rendered)
    replacements = (
        (runtime_file, display_name),
        (runtime_root, "<runtime>"),
        (allowed_root, "<workspace>"),
    )
    for raw_path, replacement in replacements:
        if raw_path:
            rendered = rendered.replace(raw_path, replacement)
    return rendered


def main() -> int:
    import base64
    import json as trace_json
    import sys

    if len(sys.argv) != 3:
        print("Sandbox worker usage error", file=sys.stderr)
        return 2
    code_path = Path(sys.argv[1]).resolve()
    allowed_root = str(Path(sys.argv[2]).resolve())
    runtime_file = str(Path(__file__).resolve())
    runtime_root = str(Path(__file__).resolve().parent)
    display_name = Path(str(os.environ.get("EAGLE_RUN_SOURCE_NAME") or "student.py")).name or "student.py"
    # The worker itself lives beside the server, so Python would otherwise use
    # the server directory as sys.path[0]. Put the contained student workspace
    # first so ordinary sibling modules and packages import as expected.
    workspace_import_path = str(Path(os.getcwd()).resolve())
    try:
        PathPolicy(allowed_root).assert_allowed(workspace_import_path, workspace_import_path)
    except PermissionError:
        workspace_import_path = allowed_root
    for import_path in (workspace_import_path, allowed_root):
        if import_path not in sys.path:
            sys.path.insert(0, import_path)
    try:
        user_code = code_path.read_text(encoding="utf-8", errors="replace")
    except Exception:
        print("The Python program could not be prepared. Ask an administrator to check the server log.", file=sys.stderr)
        return 1
    contracts, educational_warnings = _analyze_educational_contracts(user_code)

    trace_mode = os.environ.get("EAGLE_RUN_MODE") == "trace"
    trace_token = str(os.environ.get("EAGLE_TRACE_TOKEN") or "")
    trace_recorder = None
    trace_limit_error = None
    if trace_mode:
        from trace_support import TraceLimitReached, TraceRecorder

        trace_limit_error = TraceLimitReached
        trace_recorder = TraceRecorder(user_code, display_name)

    restricted_workspace = os.environ.get("EAGLE_GUEST_WORKSPACE") == "1"
    policy = PathPolicy(allowed_root)
    _apply_resource_limits()
    containment = _apply_native_containment(allowed_root, code_path)
    if not containment.get("active") and os.environ.get("EAGLE_NATIVE_CONTAINMENT_DIAGNOSTIC") == "1":
        print("[Native containment is unavailable; protected native modules are disabled.]", file=sys.stderr)
    disabled_modules = _configured_disabled_modules()
    blocked_roots = frozenset(SECURITY_LOCKED_MODULES | disabled_modules)
    if not containment.get("active"):
        blocked_roots = frozenset(blocked_roots | CONTAINMENT_REQUIRED_MODULES)
    blocked_exact = SECURITY_LOCKED_EXACT_MODULES
    _prepare_trusted_runtime_compatibility()
    _purge_security_modules(policy, disabled_modules)

    matplotlib_cache = Path(allowed_root) / ".eagleide" / "matplotlib"
    try:
        matplotlib_cache.mkdir(parents=True, exist_ok=True)
        os.environ["MPLCONFIGDIR"] = str(matplotlib_cache)
    except OSError:
        pass

    write_budget = WriteBudget(MAX_WRITE_BYTES, MAX_NEW_FILES)
    artifact_manager = ChartArtifactManager(allowed_root)
    safe_builtins = _build_safe_builtins(
        policy,
        write_budget,
        blocked_roots,
        blocked_exact,
        artifact_manager,
        restricted_workspace=restricted_workspace,
    )
    real_stdout = sys.stdout
    real_stderr = sys.stderr
    real_settrace = getattr(sys, "settrace", None)
    for warning in educational_warnings:
        real_stderr.write(warning)
    if educational_warnings:
        real_stderr.flush()
    if trace_recorder is not None:
        safe_builtins["input"] = trace_recorder.make_input(real_stdout, sys.stdin, INPUT_TOKEN)
    _install_audit_hook(policy, code_path, write_budget, blocked_roots, blocked_exact, restricted_workspace=restricted_workspace)
    # Trusted bootstrap has consumed these values; student os.environ must not expose them.
    for key in tuple(os.environ):
        if key.startswith("EAGLE_"):
            os.environ.pop(key, None)
    _scrub_runtime_globals(safe_builtins)

    sandbox_globals: dict[str, Any] = {
        "__builtins__": safe_builtins,
        "__name__": "__main__",
        "__file__": display_name,
        "__package__": None,
    }
    contract_trace = _make_contract_trace(
        contracts,
        display_name,
        real_stderr,
        disable_line_events=trace_recorder is None,
    )
    if trace_recorder is not None:
        exit_code = 0
        try:
            sys.stdout = trace_recorder.output
            sys.stderr = trace_recorder.output
            if real_settrace:
                if contract_trace is not None:
                    def combined_trace(frame: Any, event: str, arg: Any):
                        contract_trace(frame, event, arg)
                        trace_recorder.trace(frame, event, arg)
                        return combined_trace

                    real_settrace(combined_trace)
                else:
                    real_settrace(trace_recorder.trace)
            # Student code must not inspect, replace, or disable the trusted
            # callback.  Cleanup retains the original built-in reference.
            if hasattr(sys, "gettrace"):
                sys.gettrace = _blocked_call
            if hasattr(sys, "settrace"):
                sys.settrace = _blocked_call
            exec(compile(user_code, display_name, "exec"), sandbox_globals, sandbox_globals)
        except trace_limit_error:
            trace_recorder.truncated = True
        except SystemExit as exc:
            code = getattr(exc, "code", 0)
            exit_code = int(code) if isinstance(code, int) else 0
        except BaseException as exc:
            exit_code = 1
            safe_text = _safe_exception_text(
                exc,
                exc.__traceback__,
                allowed_root=allowed_root,
                runtime_root=runtime_root,
                runtime_file=runtime_file,
                display_name=display_name,
            )
            trace_recorder.record_uncaught_exception(exc, exc.__traceback__, safe_text)
        finally:
            if real_settrace:
                real_settrace(None)
            sys.stdout = real_stdout
            sys.stderr = real_stderr
        try:
            encoded = base64.b64encode(
                trace_json.dumps(trace_recorder.result(), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
            ).decode("ascii")
            real_stdout.write(f"\n[[EAGLE_TRACE:{trace_token}:{encoded}:EAGLE_TRACE_END]]\n")
            real_stdout.flush()
        except BaseException:
            real_stderr.write("[Step Mode could not package this execution trace.]\n")
            real_stderr.flush()
            return 1
        return exit_code

    try:
        if contract_trace is not None and real_settrace:
            real_settrace(contract_trace)
            if hasattr(sys, "gettrace"):
                sys.gettrace = _blocked_call
            if hasattr(sys, "settrace"):
                sys.settrace = _blocked_call
        exec(compile(user_code, display_name, "exec"), sandbox_globals, sandbox_globals)
    except SystemExit:
        raise
    except Exception as exc:
        print(
            _safe_exception_text(
                exc,
                exc.__traceback__,
                allowed_root=allowed_root,
                runtime_root=runtime_root,
                runtime_file=runtime_file,
                display_name=display_name,
            ),
            file=sys.stderr,
            end="",
        )
        return 1
    finally:
        if contract_trace is not None and real_settrace:
            real_settrace(None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
