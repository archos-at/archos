from __future__ import annotations

import ast

from agent_testing.call_graph import Function
from agent_testing.call_graph import called_name
from agent_testing.call_graph import functions_by_name
from agent_testing.call_graph import own_calls
from agent_testing.call_graph import paths_to
from agent_testing.call_graph import runtime_modules

BLOCKING = {
    "bff_http.send",
    "bff_http.get_json",
    "bff_http.post_json",
    "bff_http.request_json",
    "httpx.get",
    "httpx.post",
}
BLOCKING_ENDINGS = ("_sync_engine.connect", "_sync_engine.begin")
LAST_NAMES = {target.rpartition(".")[2] for target in (*BLOCKING, *BLOCKING_ENDINGS)}
WHY = (
    "A synchronous BFF, HTTP or SQL call inside an async function stops every turn on the replica. "
    "Hand the function to a thread, `await asyncio.to_thread(fn, *args)`: "
)


def _keyword(call: ast.Call, name: str) -> bool:
    return any(
        keyword.arg == name and isinstance(keyword.value, ast.Constant) and keyword.value.value is True
        for keyword in call.keywords
    )


def _waiting_calls(function: Function) -> list[ast.Call]:
    under_wait = {
        id(node)
        for guard in ast.walk(function)
        if isinstance(guard, ast.If) and isinstance(guard.test, ast.Name) and guard.test.id == "wait"
        for statement in guard.body
        for node in ast.walk(statement)
    }
    return [call for call in own_calls(function) if id(call) not in under_wait and not _keyword(call, "cached_only")]


def _target(call: ast.Call) -> str:
    return ast.unparse(call.func) if called_name(call) in LAST_NAMES else ""


def _blocks(call: ast.Call) -> bool:
    return _target(call) in BLOCKING or _target(call).endswith(BLOCKING_ENDINGS)


def loop_blockers(modules: dict[str, ast.Module]) -> list[str]:
    functions = functions_by_name(list(modules.values()))
    single = {
        name: found[0] for name, found in functions.items() if len(found) == 1 and isinstance(found[0], ast.FunctionDef)
    }
    waiting = {name: _waiting_calls(node) for name, node in single.items()}
    reaching = paths_to(
        {name for name, found in waiting.items() if any(map(_blocks, found))},
        {name: {called_name(call) for call in found} for name, found in waiting.items()},
    )
    return sorted(
        f"{path}:{call.lineno} {node.name}: {reaching.get(called_name(call), ast.unparse(call.func))}"
        for path, tree in modules.items()
        for node in ast.walk(tree)
        if isinstance(node, ast.AsyncFunctionDef)
        for call in _waiting_calls(node)
        if called_name(call) in reaching or _target(call) in BLOCKING
    )


def test_no_async_function_calls_a_blocking_reader():
    assert loop_blockers(runtime_modules()) == [], WHY


def test_the_scan_follows_a_reader_to_its_request():
    source = """
def _fetch(org): return bff_http.get_json("/api/internal/x", timeout=1)
def resolve(org, cached_only=False): return _fetch(org)
async def on_the_loop(org): return resolve(org)
async def in_a_thread(org): return await asyncio.to_thread(resolve, org)
async def from_the_cache(org): return resolve(org, cached_only=True)
"""
    assert loop_blockers({"reader.py": ast.parse(source)}) == ["reader.py:4 on_the_loop: resolve > _fetch"]
