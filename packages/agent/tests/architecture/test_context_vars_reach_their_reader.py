from __future__ import annotations

import ast

from agent_testing.call_graph import Function
from agent_testing.call_graph import called_name
from agent_testing.call_graph import calls
from agent_testing.call_graph import functions_by_name
from agent_testing.call_graph import paths_to
from agent_testing.call_graph import runtime_modules

BINDERS = ("set_", "bind_", "begin_")
NODE_HOOKS = {"abefore_agent", "abefore_model", "aafter_model", "aafter_agent"}
WHY = (
    "asyncio.gather and a LangGraph node each run on a copy of the context, so a ContextVar bound there is gone "
    "when the turn reads it. Return the value and bind it in the caller after the gather, or bind it around the "
    "handler in awrap_tool_call / awrap_model_call: "
)


def _context_vars(trees: list[ast.Module]) -> set[str]:
    return {
        ast.unparse(target)
        for tree in trees
        for node in tree.body
        if isinstance(node, ast.Assign | ast.AnnAssign)
        and isinstance(node.value, ast.Call)
        and called_name(node.value) == "ContextVar"
        for target in (node.targets if isinstance(node, ast.Assign) else [node.target])
    }


def _binds(function: Function, names: set[str]) -> bool:
    return any(
        isinstance(call.func, ast.Attribute) and call.func.attr == "set" and ast.unparse(call.func.value) in names
        for call in calls(function)
    )


def lost_bindings(trees: list[ast.Module]) -> list[str]:
    context_vars = _context_vars(trees)
    functions = functions_by_name(trees)
    single = {name: found[0] for name, found in functions.items() if len(found) == 1}
    reaching = paths_to(
        {name for name, node in single.items() if name.startswith(BINDERS) and _binds(node, context_vars)},
        {name: {called_name(call) for call in calls(node)} for name, node in single.items()},
    )
    starts = [
        called_name(step)
        for tree in trees
        for gather in calls(tree)
        if called_name(gather) == "gather"
        for argument in gather.args
        for step in calls(argument)
    ]
    starts += [
        called_name(call) for hook in NODE_HOOKS for function in functions.get(hook, ()) for call in calls(function)
    ]
    return sorted({reaching[name] for name in starts if name in reaching})


def test_no_gathered_step_or_graph_node_binds_a_turn_variable():
    assert lost_bindings(list(runtime_modules().values())) == [], WHY


def test_the_scan_follows_a_step_to_its_binder():
    source = """
_families = ContextVar("families", default=())
def set_families(value): _families.set(value)
async def load(): set_families(await read())
async def turn(): await asyncio.gather(spanned("load", load()), other())
class Rounds:
    async def abefore_model(self, state, runtime): set_families(state)
"""
    assert lost_bindings([ast.parse(source)]) == ["load > set_families", "set_families"]
