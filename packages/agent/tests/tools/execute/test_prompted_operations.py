from __future__ import annotations

import json
import re

from langchain_core.tools import StructuredTool

from agent.tools.execute.prompted_operations import PROMPTED_OPERATIONS_PATH
from agent.tools.execute.prompted_operations import prompted_inputs
from agent.tools.execute.turn_scope import bind_to_code

MOST_CHARS_IN_EVERY_PROMPT = 8_000

OPERATIONS = json.loads(PROMPTED_OPERATIONS_PATH.read_text(encoding="utf-8"))["operations"]


def _tool(name: str) -> StructuredTool:
    async def call() -> str:
        return ""

    return StructuredTool.from_function(coroutine=call, name=name, description=f"What {name} does.")


def _section(name: str) -> str:
    return re.search(rf"^{re.escape(name)}: .*?(?=\n\n|\Z)", prompted_inputs(), re.DOTALL | re.MULTILINE)[0]


def test_every_field_of_every_operation_is_told_and_no_other() -> None:
    for operation in OPERATIONS:
        section, schema = _section(operation["name"]), operation["inputSchema"]
        own = re.findall(r"^- (\w+)(\??): ", section, re.MULTILINE)
        shared = [name for line in re.findall(r"^- and (.+)$", section, re.MULTILINE) for name in line.split(", ")]
        assert sorted([name for name, _ in own] + shared) == sorted(schema["properties"])
        assert {name for name, optional in own if not optional} == set(schema.get("required") or ())
        assert all(f"\n- {name}?: " in prompted_inputs().split("\n\n")[1] for name in shared)


def test_every_choice_of_a_field_is_told() -> None:
    for operation in OPERATIONS:
        for field in operation["inputSchema"]["properties"].values():
            for choice in field.get("enum") or ():
                assert not choice or json.dumps(choice) in _section(operation["name"])


def test_what_every_prompt_carries_stays_small() -> None:
    assert len(prompted_inputs()) <= MOST_CHARS_IN_EVERY_PROMPT


def test_the_door_carries_the_inputs_with_and_without_a_run_tool() -> None:
    for names in (["call_operation", "web_search"], ["call_operation", "execute", "web_search"]):
        told = {tool.name: tool.description for tool in bind_to_code([_tool(name) for name in names])}
        assert told["call_operation"] == f"What call_operation does.\n\n{prompted_inputs()}"
        assert told["web_search"] == "What web_search does."
