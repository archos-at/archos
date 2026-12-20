from __future__ import annotations

import json
from typing import Any

import pytest

from agent.common import bff_http
from agent.common.tool_call_scope import tool_call_scope
from agent.memory import presenting
from agent.tools.workspace import presenters
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult
from agent.turn.response import turn_answer_message_id

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import result
from .test_workspace_client import turn_of

ADD_INPUT = {"params": {"id": "p1"}, "body": {"userId": "user_2", "role": "viewer"}}


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    requests: list[Any] = []

    def _open(request: Any, timeout: float) -> _Response:
        requests.append(request)
        return _Response(result("ok"))

    monkeypatch.setattr(bff_http._opener, "open", _open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    return requests


def _input(request: Any) -> dict[str, Any]:
    return json.loads(request.data)["params"]["arguments"]["input"]


async def test_a_write_through_the_door_carries_a_key_made_of_its_answer_and_its_tool_call(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    with tool_call_scope("call_7"):
        await workspace.call_operation("project-member-add", ADD_INPUT)
        await workspace.call_operation("project-member-add", ADD_INPUT)
        await workspace.call_operation("project-member-add", {**ADD_INPUT, "idempotencyKey": "mine"})

    answer = turn_answer_message_id("conv-1")
    assert [_input(request) for request in sent] == [
        {**ADD_INPUT, "idempotencyKey": f"{answer}:call_7:1"},
        {**ADD_INPUT, "idempotencyKey": f"{answer}:call_7:2"},
        {**ADD_INPUT, "idempotencyKey": "mine"},
    ]


async def test_a_write_outside_a_tool_call_carries_no_key(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.call_operation("project-member-add", ADD_INPUT)

    assert _input(sent[0]) == ADD_INPUT


async def test_one_presenter_serves_an_operation_called_by_name(monkeypatch, sent) -> None:
    seen: list[tuple[str, str]] = []

    async def prepare(arguments: dict[str, Any]) -> dict[str, Any]:
        seen.append(("prepare", arguments["name"]))
        return {**arguments, "input": {"params": {"id": "prepared"}}}

    async def present(answer: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        seen.append(("present", arguments["input"]["params"]["id"]))
        return f"presented {answer.text}"

    monkeypatch.setitem(presenters.PRESENTERS, "project-get", presenters.Presenter(prepare, present))
    bind(monkeypatch, turn_of("anna"))

    text = await workspace.run_call("project-get", {"params": {"id": "p1"}})

    assert text == "presented ok"
    assert seen == [("prepare", "project-get"), ("present", "prepared")]
    assert [_input(request) for request in sent] == [{"params": {"id": "prepared"}}]


def test_every_operation_without_its_own_presenter_gets_the_default() -> None:
    assert presenters.presenter_for("project-get") is presenters.DEFAULT
    assert presenters.presenter_for("document-revision-compare") is not presenters.DEFAULT


@pytest.mark.parametrize("operation", ["annotation-create", "conversation-draft-file", "cross-project-brief"])
def test_the_operations_our_agent_once_held_as_tools_keep_their_presenter(operation: str) -> None:
    assert presenters.presenter_for(operation) is not presenters.DEFAULT


async def test_the_workspace_group_binds_the_memory_judge_of_its_own_config(monkeypatch) -> None:
    async def build(builder: Any, ref: Any) -> tuple[str, Any]:
        return "judge", ref

    monkeypatch.setattr(workspace, "build_memory_judge", build)
    monkeypatch.setattr(presenting, "_judge", {})

    async with workspace.workspace_tools(workspace.WorkspaceConfig(memory_judge_llm="card_llm"), None) as group:
        functions = await group.get_all_functions()

    assert {name.rsplit("__", 1)[-1] for name in functions} == {workspace.SEARCH_TOOL, workspace.CALL_TOOL}
    assert presenting._judge["base"] == ("judge", "card_llm")
