from __future__ import annotations

import ast
from collections import defaultdict
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SOURCES = (
    ROOT / "packages" / "agent" / "src",
    ROOT / "packages" / "knowledge-layer" / "src",
    ROOT / "apps" / "agent-host" / "src",
)
BINDERS = ("set_", "bind_", "begin_")
NODE_HOOKS = {"abefore_agent", "abefore_model", "aafter_model", "aafter_agent"}
MAX_DEPTH = 5
WHY = (
    "asyncio.gather and a LangGraph node each run on a copy of the context, so a ContextVar bound there is gone "
    "when the turn reads it. Return the value and bind it in the caller after the gather, or bind it around the "
    "handler in awrap_tool_call / awrap_model_call: "
)

Function = ast.FunctionDef | ast.AsyncFunctionDef


def _called_name(call: ast.Call) -> str:
    target = call.func
    return target.id if isinstance(target, ast.Name) else target.attr if isinstance(target, ast.Attribute) else ""


def _calls(node: ast.AST) -> Iterator[ast.Call]:
    return (child for child in ast.walk(node) if isinstance(child, ast.Call))


def _context_vars(trees: list[ast.Module]) -> set[str]:
    return {
        ast.unparse(target)
        for tree in trees
        for node in tree.body
        if isinstance(node, ast.Assign | ast.AnnAssign)
        and isinstance(node.value, ast.Call)
        and _called_name(node.value) == "ContextVar"
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
    }


def _binds(function: Function, names: set[str]) -> bool:
    return any(
        isinstance(call.func, ast.Attribute) and call.func.attr == "set" and ast.unparse(call.func.value) in names
        for call in _calls(function)
    )


def lost_bindings(sources: list[str]) -> list[str]:
    trees = [ast.parse(source) for source in sources]
    context_vars = _context_vars(trees)
    functions: dict[str, list[Function]] = defaultdict(list)
    for tree in trees:
        for node in ast.walk(tree):
            if isinstance(node, Function):
                functions[node.name].append(node)

    called = {name: {_called_name(call) for call in _calls(found[0])} for name, found in functions.items()}
    reaching = {
        name: name
        for name, found in functions.items()
        if len(found) == 1 and name.startswith(BINDERS) and _binds(found[0], context_vars)
    }
    for _ in range(MAX_DEPTH):
        reaching |= {
            name: f"{name} > {reaching[min(inner)]}"
            for name, found in functions.items()
            if name not in reaching and len(found) == 1 and (inner := called[name] & reaching.keys())
        }

    starts = [
        _called_name(step)
        for tree in trees
        for gather in _calls(tree)
        if _called_name(gather) == "gather"
        for argument in gather.args
        for step in _calls(argument)
    ]
    starts += [
        _called_name(call) for hook in NODE_HOOKS for function in functions.get(hook, ()) for call in _calls(function)
    ]
    return sorted({reaching[name] for name in starts if name in reaching})


def test_no_gathered_step_or_graph_node_binds_a_turn_variable():
    sources = [path.read_text(encoding="utf-8") for root in SOURCES for path in sorted(root.rglob("*.py"))]

    assert lost_bindings(sources) == [], WHY


def test_the_scan_follows_a_step_to_its_binder():
    source = """
_families = ContextVar("families", default=())
def set_families(value): _families.set(value)
async def load(): set_families(await read())
async def turn(): await asyncio.gather(spanned("load", load()), other())
class Rounds:
    async def abefore_model(self, state, runtime): set_families(state)
"""
    assert lost_bindings([source]) == ["load > set_families", "set_families"]
