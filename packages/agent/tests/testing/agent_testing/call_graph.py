from __future__ import annotations

import ast
from collections import defaultdict
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[5]
SOURCES = (
    ROOT / "packages" / "agent" / "src",
    ROOT / "packages" / "knowledge-layer" / "src",
    ROOT / "apps" / "agent-host" / "src",
)
MAX_DEPTH = 8

Function = ast.FunctionDef | ast.AsyncFunctionDef
Functions = dict[str, list[Function]]


def runtime_modules(mentioning: str = "") -> dict[str, ast.Module]:
    return {
        str(path.relative_to(ROOT)): ast.parse(source)
        for root in SOURCES
        for path in sorted(root.rglob("*.py"))
        if mentioning in (source := path.read_text(encoding="utf-8"))
    }


def called_name(call: ast.Call) -> str:
    target = call.func
    return target.id if isinstance(target, ast.Name) else target.attr if isinstance(target, ast.Attribute) else ""


def calls(node: ast.AST) -> Iterator[ast.Call]:
    return (child for child in ast.walk(node) if isinstance(child, ast.Call))


def own_calls(function: Function) -> Iterator[ast.Call]:
    pending: list[ast.AST] = list(function.body)
    while pending:
        node = pending.pop()
        if isinstance(node, Function | ast.Lambda | ast.ClassDef):
            continue
        if isinstance(node, ast.Call):
            yield node
        pending.extend(ast.iter_child_nodes(node))


def functions_by_name(trees: list[ast.Module]) -> Functions:
    found: Functions = defaultdict(list)
    for tree in trees:
        for node in ast.walk(tree):
            if isinstance(node, Function):
                found[node.name].append(node)
    return found


def paths_to(goals: set[str], called: dict[str, set[str]]) -> dict[str, str]:
    reaching = {name: name for name in goals}
    for _ in range(MAX_DEPTH):
        reaching |= {
            name: f"{name} > {reaching[min(inner)]}"
            for name, names in called.items()
            if name not in reaching and (inner := names & reaching.keys())
        }
    return reaching
