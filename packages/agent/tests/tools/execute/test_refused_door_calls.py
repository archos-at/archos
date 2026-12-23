from __future__ import annotations

from typing import Any

import pytest
from langchain_core.tools import StructuredTool
from pydantic import BaseModel

from agent.common import law_gate
from agent.common import nested_calls
from agent.common.bff_http import SignedEnvelope
from agent.common.turn_status import step_scope
from agent.tools.execute.code_tools import CodeTools
from agent.tools.workspace import register
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.client import WorkspaceError

MISFIT = (
    'Not run: knowledge-search has no field "limit"; it takes query*, projectId, shelf. '
    'Call it as {"query":"Treppe","shelf":"base"}.'
)


class _Call(BaseModel):
    name: str
    input: dict[str, Any] = {}


CALL_OPERATION = StructuredTool.from_function(
    coroutine=register.call_operation, name="call_operation", description="The door.", args_schema=_Call
)

SEARCH_OPERATIONS = StructuredTool.from_function(
    coroutine=register.run_search, name="search_operations", description="The catalog."
)

DOOR = {"call_operation": CALL_OPERATION, "search_operations": SEARCH_OPERATIONS}


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> dict[str, ToolResult | WorkspaceError]:
    answers: dict[str, ToolResult | WorkspaceError] = {}

    def call_tool_result(_tool: str, arguments: dict[str, Any], *_: Any, **__: Any) -> ToolResult:
        answer = answers[arguments.get("name") or arguments["query"]]
        if isinstance(answer, WorkspaceError):
            raise answer
        return answer

    monkeypatch.setattr(register, "call_tool_result", call_tool_result)
    monkeypatch.setattr(register, "_envelope", lambda: SignedEnvelope(header="c", signature="s"))
    monkeypatch.setattr(law_gate, "law_sources_withheld", lambda **_: frozenset())
    return answers


async def _called(name: str) -> tuple[CodeTools, dict[str, Any]]:
    tools = CodeTools({"call_operation": CALL_OPERATION}, "conv-1")
    with step_scope("chat"):
        return tools, await tools.call("call_operation", {"name": name, "input": {"query": "Treppe", "limit": 5}})


@pytest.mark.parametrize("operation", ["knowledge-search", "project-list"])
async def test_a_call_the_door_refuses_is_thrown_to_the_script_counted_and_reported(door, operation: str) -> None:
    door[operation] = ToolResult(
        text=f"Error: {MISFIT}", is_error=True, problem={"status": 400, "code": "VALIDATION_ERROR"}
    )

    tools, answer = await _called(operation)

    assert answer == {"ok": False, "error": MISFIT}
    assert tools.summary() == "tools called: 1 (call_operation, 1 refused)"
    assert tools.failed()[1:] == [f"- call_operation {operation}: {MISFIT}"]


@pytest.mark.parametrize(
    ("tool", "arguments"),
    [
        ("call_operation", {"name": "describe-operation", "input": {"name": "issue-get", "variant": "mine"}}),
        ("search_operations", {"query": "open issues"}),
    ],
)
async def test_a_refused_look_at_the_catalog_is_thrown_as_well(door, tool: str, arguments: dict[str, Any]) -> None:
    door["issue-get"] = door["open issues"] = ToolResult(
        text='Error: view is one of list, row, not "mine".', is_error=True
    )

    tools = CodeTools(DOOR, "conv-1")
    with step_scope("chat"):
        answer = await tools.call(tool, arguments)

    assert answer == {"ok": False, "error": 'view is one of list, row, not "mine".'}
    assert tools.failures == 1


async def test_a_look_at_the_catalog_that_worked_is_an_answer(door) -> None:
    door["issue-get"] = ToolResult(text="issue-get: Read issues.")

    tools = CodeTools(DOOR, "conv-1")
    with step_scope("chat"):
        answer = await tools.call("call_operation", {"name": "describe-operation", "input": {"name": "issue-get"}})

    assert answer == {"ok": True, "value": {"text": "issue-get: Read issues.", "data": None}}


async def test_a_call_to_a_source_this_turn_does_not_read_is_thrown(door, monkeypatch) -> None:
    monkeypatch.setattr(law_gate, "law_sources_withheld", lambda **_: frozenset({"ris"}))

    tools, answer = await _called("law-lookup")

    assert not answer["ok"] and answer["error"].startswith("Not executed:")
    assert tools.failures == 1


async def test_a_call_to_an_operation_withheld_from_this_agent_is_thrown(door, monkeypatch) -> None:
    monkeypatch.setattr(register, "_withheld", frozenset({"knowledge-search"}))

    _, answer = await _called("knowledge-search")

    assert not answer["ok"] and answer["error"].startswith("Not executed: knowledge-search is not offered")


async def test_a_call_the_door_could_not_carry_out_is_thrown_too(door) -> None:
    door["project-list"] = WorkspaceError("the workspace server could not be reached", answer_lost=True)

    tools, answer = await _called("project-list")

    assert not answer["ok"] and "could not be reached" in answer["error"]
    assert tools.failures == 1


async def test_a_refusal_reaches_the_script_whole_however_long_it_is(door) -> None:
    long = f"{MISFIT} {'It also takes a field. ' * 400}The corrected call stands here."
    door["project-list"] = ToolResult(text=f"Error: {long}", is_error=True, problem={"status": 400})

    tools, answer = await _called("project-list")

    assert answer["error"] == long
    assert "The corrected call stands here." in "\n".join(tools.failed())


async def test_an_answer_that_found_nothing_is_no_failure(door) -> None:
    door["project-list"] = ToolResult(text="0 projects.", structured={"items": []})

    tools, answer = await _called("project-list")

    assert answer == {"ok": True, "value": {"text": "0 projects.", "data": None}}
    assert tools.failures == 0


async def test_a_refusal_passes_the_same_admission_as_an_answer(door) -> None:
    door["project-list"] = ToolResult(text="Error: it is in the sealed folder", is_error=True, problem={"status": 403})

    async def withholding(name: str, text: str, artifact: Any, args: Any) -> nested_calls.Grounded:
        return nested_calls.Grounded("withheld")

    with nested_calls.grounding(withholding):
        _, answer = await _called("project-list")

    assert answer == {"ok": False, "error": "withheld"}
