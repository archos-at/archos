from __future__ import annotations

import ast

from agent_testing.call_graph import calls
from agent_testing.call_graph import runtime_modules

GRAPH_ROOTS = {
    "packages/agent/src/agent/core/deep/harness.py",
    "packages/agent/src/agent/agents/intake/agent.py",
}
RUNS = {"invoke", "ainvoke", "stream", "astream", "astream_events", "batch", "abatch", "with_config"}
WHY = (
    "Callbacks passed to a model call replace the ones it inherits from its graph node, and the runtime's profiler, "
    "which bills the call, is one of them. Copy the manager of ensure_config() and add_handler(h, inherit=True): "
)


def _names_callbacks(node: ast.AST) -> bool:
    if isinstance(node, ast.Dict):
        return any(isinstance(key, ast.Constant) and key.value == "callbacks" for key in node.keys)
    if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store):
        return isinstance(node.slice, ast.Constant) and node.slice.value == "callbacks"
    return False


def replaced_callbacks(modules: dict[str, ast.Module]) -> list[str]:
    found = {
        f"{path}:{call.lineno}"
        for path, tree in modules.items()
        for call in calls(tree)
        if isinstance(call.func, ast.Attribute)
        and call.func.attr in RUNS
        and any(keyword.arg == "callbacks" for keyword in call.keywords)
    }
    found |= {
        f"{path}:{node.lineno}" for path, tree in modules.items() for node in ast.walk(tree) if _names_callbacks(node)
    }
    return sorted(place for place in found if place.rsplit(":", 1)[0] not in GRAPH_ROOTS)


def test_no_model_call_replaces_the_callbacks_it_inherits():
    assert replaced_callbacks(runtime_modules(mentioning="callbacks")) == [], WHY


def test_the_scan_sees_both_spellings():
    source = 'llm.with_config(callbacks=[h])\nawait_ = llm.ainvoke(x, {"callbacks": [h]})\nconfig["callbacks"] = [h]\n'

    assert replaced_callbacks({"m.py": ast.parse(source)}) == ["m.py:1", "m.py:2", "m.py:3"]
