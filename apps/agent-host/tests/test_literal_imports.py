from __future__ import annotations

import ast
import importlib
import importlib.util
from pathlib import Path
from types import ModuleType

REPO = Path(__file__).resolve().parents[3]
SCANNED = (REPO / "apps/agent-host/src", REPO / "packages/agent/src")

ALLOWED = {
    "packages/agent/src/agent/lazy_exports.py": "PEP 562 re-exports; each package passes a literal map",
    # drop after release 2027-W02
    "packages/agent/src/agent/legacy_paths.py": "checkpoints pickled under agent.agents.piloti restore",
}


def _imports_by_value(tree: ast.AST) -> list[int]:
    lines = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call) or not node.args:
            continue
        func = node.func
        name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", None)
        if name not in {"import_module", "__import__"}:
            continue
        if not (isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str)):
            lines.append(node.lineno)
    return lines


def _found() -> dict[str, list[int]]:
    found = {}
    for root in SCANNED:
        for path in sorted(root.rglob("*.py")):
            lines = _imports_by_value(ast.parse(path.read_text(encoding="utf-8")))
            if lines:
                found[path.relative_to(REPO).as_posix()] = lines
    return found


def test_modules_are_imported_by_literal_name():
    found = _found()

    unexpected = {path: lines for path, lines in found.items() if path not in ALLOWED}
    assert not unexpected, (
        f"import_module with a computed name: {unexpected}. Import the module literally, e.g. a loader "
        "function in agent_host/registry.py"
    )
    assert set(ALLOWED) <= set(found), f"allowlisted but no longer importing by value: {set(ALLOWED) - set(found)}"


def test_the_check_catches_a_computed_name():
    source = (
        "import importlib\n"
        "from importlib import import_module\n"
        "importlib.import_module(p)\n"
        "import_module(f'a.{b}')\n"
        "__import__(x)\n"
        "import_module('ok')\n"
    )

    assert _imports_by_value(ast.parse(source)) == [3, 4, 5]


def _lazy_packages() -> dict[str, ModuleType]:
    inits = (path for root in REPO.glob("packages/*/src") for path in root.rglob("__init__.py"))
    lazy = (path for path in inits if "lazy_exports(__name__" in path.read_text(encoding="utf-8"))
    names = (".".join(path.parent.relative_to(REPO).parts[3:]) for path in lazy)
    return {name: importlib.import_module(name) for name in names}


def test_a_package_that_re_exports_lazily_has_every_name_somebody_imports_from_it():
    packages = _lazy_packages()
    assert "agent.common" in packages

    def has(name: str, imported: str) -> bool:
        package = packages[name]
        known = {*vars(package), *getattr(package, "_LAZY", ())}
        return imported in known or importlib.util.find_spec(f"{name}.{imported}") is not None

    missing = []
    for path in sorted(path for root in REPO.glob("*/*/src") for path in root.rglob("*.py")):
        nodes = [
            node for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))) if isinstance(node, ast.ImportFrom)
        ]
        found = [
            (node, alias.name) for node in nodes if node.module in packages and not node.level for alias in node.names
        ]
        missing += [
            f"{path.relative_to(REPO)}:{node.lineno} {name}" for node, name in found if not has(node.module, name)
        ]
    assert not missing, f"an import inside a function whose ImportError may be swallowed: {missing}"
