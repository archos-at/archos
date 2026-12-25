from __future__ import annotations

import ast
import functools
import subprocess
import sys
from collections.abc import Sequence
from pathlib import Path

from repo_files import committed_text
from repo_files import deleted_files
from repo_files import named_files

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import python_imports  # noqa: E402

SHAPE = "packages/agent/src/agent/common/tool_declaration.py"
DOOR_OPERATIONS = ("packages/agent/src/agent/common/door_operations.py", "DOOR_OPERATIONS")
SHARED = (
    "ci/checks/declaration_inputs.py",
    "ci/loaded_agent.py",
    "ci/python_imports.py",
    "scripts/generate/tool_declarations.py",
    "packages/agent/src/agent/common/tool_declarations.json",
    "apps/workspace/shared/agent-tools.generated.ts",
    SHAPE,
)
PLUGINS = ("packages/*/src/*.py", "apps/agent-host/src/*.py")
ENTRY_POINTS = ("packages/*/pyproject.toml", "apps/agent-host/pyproject.toml")
DECLARATION = "ToolDeclaration"
IMPORT = (ast.Import, ast.ImportFrom)

Binding = tuple[str, str]


@functools.cache
def _roots(root: Path) -> list[str]:
    return python_imports.import_roots(root)


@functools.cache
def _text(root: Path, path: str) -> str:
    file = root / path
    return file.read_text(encoding="utf-8", errors="ignore") if file.is_file() else ""


@functools.cache
def _statements(root: Path, path: str) -> list[ast.stmt]:
    return ast.parse(_text(root, path)).body


@functools.cache
def _bindings(root: Path, path: str) -> dict[str, list[ast.stmt]]:
    bound: dict[str, list[ast.stmt]] = {}
    for statement in _statements(root, path):
        for name in _bound(statement):
            bound.setdefault(name, []).append(statement)
    return bound


def _bound(statement: ast.stmt) -> set[str]:
    if isinstance(statement, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        return {statement.name}
    nodes = list(ast.walk(statement))
    written = {_owner(node) for node in nodes if isinstance(getattr(node, "ctx", None), ast.Store)}
    called_on = {_owner(statement.value)} if isinstance(statement, ast.Expr) else set()
    defined = {node.name for node in nodes if isinstance(node, (ast.FunctionDef, ast.ClassDef))}
    imported = {_local_name(alias) for node in nodes if isinstance(node, IMPORT) for alias in node.names}
    return (written | called_on | defined | imported) - {""}


def _owner(node: ast.AST) -> str:
    while isinstance(node, (ast.Attribute, ast.Subscript, ast.Call)):
        node = node.func if isinstance(node, ast.Call) else node.value
    return node.id if isinstance(node, ast.Name) else ""


def _local_name(alias: ast.alias) -> str:
    return alias.asname or alias.name.partition(".")[0]


def _package(root: Path, path: str) -> str:
    module = python_imports.module_name(path, _roots(root)) or ""
    return module if path.endswith("__init__.py") else module.rpartition(".")[0]


def _imported(root: Path, path: str, node: ast.Import | ast.ImportFrom, alias: ast.alias) -> set[Binding]:
    source = python_imports.import_target(node, _package(root, path)) if isinstance(node, ast.ImportFrom) else ""
    module = python_imports.module_file(f"{source}.{alias.name}".lstrip("."), _roots(root), root)
    if module:
        return {(module, name) for name in _bindings(root, module)}
    file = python_imports.module_file(source, _roots(root), root)
    return {(file, alias.name)} if file else set()


def _used(root: Path, path: str, statement: ast.stmt) -> set[Binding]:
    nodes = list(ast.walk(statement))
    imports = [_imported(root, path, node, alias) for node in nodes if isinstance(node, IMPORT) for alias in node.names]
    return {(path, node.id) for node in nodes if isinstance(node, ast.Name)}.union(*imports)


def _built_with(root: Path, path: str, name: str) -> set[Binding]:
    found: set[Binding] = set()
    for statement in _bindings(root, path).get(name, []):
        if isinstance(statement, IMPORT):
            named = [alias for alias in statement.names if _local_name(alias) == name]
            found = found.union(*(_imported(root, path, statement, alias) for alias in named))
        else:
            found |= _used(root, path, statement)
    return found


def _declares(statement: ast.stmt) -> bool:
    return any(DECLARATION in (getattr(node, "id", ""), getattr(node, "attr", "")) for node in ast.walk(statement))


def declaring_files(root: Path) -> set[str]:
    listed = subprocess.run(
        ["git", "grep", "--untracked", "-l", "-z", "-F", f"{DECLARATION}(", "--", *PLUGINS],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    ).stdout
    return {path for path in listed.split("\0") if path} - {SHAPE}


def files_built_from(root: Path, declaring: set[str]) -> set[str]:
    pending = {DOOR_OPERATIONS}.union(
        *(
            _used(root, path, statement)
            for path in declaring
            for statement in _statements(root, path)
            if _declares(statement)
        )
    )
    reached: set[Binding] = set()
    while pending:
        path, name = pending.pop()
        reached.add((path, name))
        pending |= _built_with(root, path, name) - reached
    return declaring | {path for path, _ in reached}


def _loaded_with(root: Path, path: str, source: str) -> set[str]:
    module = python_imports.module_name(path, _roots(root)) or ""
    return python_imports.imports(source, module, path.endswith("__init__.py"))[0]


def _loads_a_declaration(root: Path, modules: set[str], declaring: set[str]) -> bool:
    seen: set[str] = set()
    pending = set(modules)
    while pending:
        module = pending.pop()
        seen.add(module)
        path = python_imports.module_file(module, _roots(root), root)
        if path in declaring:
            return True
        if path:
            pending |= _loaded_with(root, path, _text(root, path)) - seen
    return False


def _stopped_or_moved(root: Path, path: str, declaring: set[str]) -> bool:
    before = committed_text(root, path)
    if f"{DECLARATION}(" in before:
        return True
    relinked = _loaded_with(root, path, before) ^ _loaded_with(root, path, _text(root, path))
    return _loads_a_declaration(root, relinked, declaring)


def feeding(root: Path, named: Sequence[str]) -> list[str] | None:
    judged = named_files(root, named, SHARED, *PLUGINS, *ENTRY_POINTS)
    if judged is None:
        return None
    declaring = declaring_files(root)
    built_from = files_built_from(root, declaring)
    return [
        path
        for path in [*judged, *deleted_files(root, *PLUGINS)]
        if path.endswith(".toml") or path in built_from or _stopped_or_moved(root, path, declaring)
    ]
