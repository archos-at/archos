from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
import tiktoken
from agent_testing.tool_payloads import built_tools

from agent.common.door_operations import WORKSPACE_CALL
from agent.common.prompt_store import PromptStore
from agent.common.tool_declaration import chat_tool_refs
from agent.common.tool_declaration import model_tool_name
from agent.core.deep.middleware import prompt as prompt_module
from agent.tools.execute.code_tools import callable_tools
from agent.tools.execute.description import execute_description
from agent.tools.execute.prompted_operations import prompted_inputs
from agent.tools.execute.turn_scope import EXECUTE

SYSTEM_CEILING = 4_100
TOOLS_CEILING = 20_000
DOOR_TOOLS = {"search_operations", WORKSPACE_CALL}

_ENCODING = tiktoken.get_encoding("o200k_base")


def _tokens(text: str) -> int:
    return len(_ENCODING.encode(text, disallowed_special=()))


def _tool_tokens(name: str, description: str, schema: dict) -> int:
    payload = {"type": "function", "function": {"name": name, "description": description, "parameters": schema}}
    return _tokens(json.dumps(payload, ensure_ascii=False))


@pytest.fixture(scope="module")
def chat_tools() -> dict[str, int]:
    built = built_tools()
    names: list[str] = []
    for name in chat_tool_refs():
        names += [name] if name in built else sorted(key for key in built if key.startswith(f"{name}__"))
    costs = {name: _tool_tokens(name, *built[name]) for name in names}
    if EXECUTE in costs:
        offered = [SimpleNamespace(name=name) for name in names]
        costs[EXECUTE] = _tool_tokens(
            EXECUTE, execute_description(list(callable_tools(offered).values())), built[EXECUTE][1]
        )
    door = next(name for name in costs if model_tool_name(name) == WORKSPACE_CALL)
    description, schema = built[door]
    costs[door] = _tool_tokens(door, f"{description}\n\n{prompted_inputs()}", schema)
    return costs


def test_the_system_prompt_stays_under_its_ceiling(monkeypatch):
    monkeypatch.setattr(prompt_module, "prompt_store", lambda: PromptStore(enabled=False))
    system = prompt_module.render_static_block(prompt_module.resolve_static_block().text)
    count = _tokens(system)
    print(f"system prompt: {count} tokens (o200k)")
    assert count <= SYSTEM_CEILING


def test_the_tools_stay_under_their_ceiling(chat_tools):
    total = sum(chat_tools.values())
    print(f"chat tools: {len(chat_tools)}, {total} tokens (o200k)")
    built = built_tools()
    for name, tokens in sorted(chat_tools.items(), key=lambda item: -item[1]):
        print(f"  {name}: {tokens} (description {_tokens(built[name][0])})")
    assert DOOR_TOOLS <= {model_tool_name(name) for name in chat_tools}, "the configured tool list did not resolve"
    assert total <= TOOLS_CEILING
