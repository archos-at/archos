#!/usr/bin/env python3

from __future__ import annotations

import ast
import subprocess
import tomllib
from collections import defaultdict
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFERRED = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)

Source = Callable[[str], str | None]


def import_roots(root: Path = ROOT) -> list[str]:
    options = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["pytest"]["ini_options"]
    return sorted(options["pythonpath"], key=len, reverse=True)


def module_name(path: str, roots: list[str]) -> str | None:
    for root in roots:
        prefix = "" if root == "." else f"{root}/"
        if path.startswith(prefix):
            return path[len(prefix) :].removesuffix(".py").replace("/", ".").removesuffix(".__init__")
    return None


def module_file(module: str, roots: list[str], root: Path = ROOT) -> str | None:
    base = module.replace(".", "/")
    places = [f"{base}.py" if at == "." else f"{at}/{base}.py" for at in roots]
    files = [file for place in places for file in (place, f"{place.removesuffix('.py')}/__init__.py")]
    return next((file for file in files if (root / file).is_file()), None)


def _prefixes(dotted: str) -> list[str]:
    parts = dotted.split(".")
    return [".".join(parts[: index + 1]) for index in range(len(parts))]


def _type_checking(node: ast.AST) -> bool:
    test = getattr(node, "test", None)
    return isinstance(node, ast.If) and getattr(test, "id", getattr(test, "attr", None)) == "TYPE_CHECKING"


def _split(tree: ast.Module) -> tuple[list[ast.AST], list[ast.AST]]:
    now: list[ast.AST] = []
    later: list[ast.AST] = []
    pending: list[ast.AST] = list(tree.body)
    while pending:
        node = pending.pop()
        if _type_checking(node):
            continue
        if isinstance(node, DEFERRED):
            later.extend(ast.walk(node))
            continue
        now.append(node)
        pending.extend(ast.iter_child_nodes(node))
    return now, later


def import_target(node: ast.ImportFrom, package: str) -> str:
    if not node.level:
        return node.module or ""
    base = package.split(".")[: len(package.split(".")) - node.level + 1] if package else []
    return ".".join([*base, node.module] if node.module else base)


def _named(node: ast.AST, package: str) -> set[str]:
    if isinstance(node, ast.Import):
        return {prefix for alias in node.names for prefix in _prefixes(alias.name)}
    if isinstance(node, ast.ImportFrom):
        target = import_target(node, package)
        return {*_prefixes(target), *(f"{target}.{alias.name}" for alias in node.names)}
    return set()


def _plugins(node: ast.AST) -> set[str]:
    if not (isinstance(node, ast.Assign) and any(getattr(t, "id", None) == "pytest_plugins" for t in node.targets)):
        return set()
    try:
        plugins = ast.literal_eval(node.value)
    except ValueError:
        return set()
    return {prefix for name in ([plugins] if isinstance(plugins, str) else plugins) for prefix in _prefixes(name)}


def imports(source: str, module: str, is_package: bool) -> tuple[set[str], set[str]]:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return set(), set()
    package = module if is_package else module.rpartition(".")[0]
    early, deferred = _split(tree)
    now = {name for node in early for name in _named(node, package) | _plugins(node)}
    later = {name for node in deferred for name in _named(node, package)}
    return now, later - now


def import_time_shape(source: str) -> str | None:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return None
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            node.body = [ast.Pass()]
    return ast.dump(tree)


def import_time_changes(changed: list[str], before: Source, sources: dict[str, str], roots: list[str]) -> set[str]:
    modules: set[str] = set()
    for path in changed:
        module = module_name(path, roots) if path.endswith(".py") else None
        if module is None:
            continue
        old, new = before(path), sources.get(path)
        if old is None or new is None or import_time_shape(old) != import_time_shape(new):
            modules.add(module)
    return modules


def _conftests(test: str, files: set[str]) -> list[str]:
    directory = Path(test).parent
    found = []
    while True:
        conftest = (directory / "conftest.py").as_posix().removeprefix("./")
        if conftest in files:
            found.append(conftest)
        if directory == Path("."):
            return found
        directory = directory.parent


def import_time_reach(changed: set[str], sources: dict[str, str], roots: list[str]) -> tuple[set[str], set[str]]:
    module_of = {path: module_name(path, roots) for path in sources}
    early: dict[str, set[str]] = defaultdict(set)
    late: dict[str, set[str]] = defaultdict(set)
    for path, source in sources.items():
        if module_of[path] is None:
            continue
        now, later = imports(source, module_of[path], path.endswith("__init__.py"))
        for name in now:
            early[name].add(path)
        for name in later:
            late[name].add(path)
    reached = {path for path, module in module_of.items() if module in changed}
    modules = set(changed)
    pending = list(modules)
    while pending:
        for path in early.get(pending.pop(), set()) - reached:
            reached.add(path)
            if module_of[path] not in modules:
                modules.add(module_of[path])
                pending.append(module_of[path])
    return reached, {path for module in modules for path in late.get(module, ())} - reached


def tests_among(files: set[str], sources: dict[str, str]) -> set[str]:
    known = set(sources)
    return {
        path
        for path in sources
        if Path(path).name.startswith("test_") and (path in files or any(c in files for c in _conftests(path, known)))
    }


def tracked_python(root: Path = ROOT) -> dict[str, str]:
    listed = subprocess.run(
        ["git", "ls-files", "--cached", "--others", "--exclude-standard", "*.py"],
        cwd=root,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    present = (path for path in listed if (root / path).is_file())
    return {path: (root / path).read_text(encoding="utf-8", errors="ignore") for path in present}
