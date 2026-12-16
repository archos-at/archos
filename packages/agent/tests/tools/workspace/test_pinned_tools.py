from __future__ import annotations

import asyncio
import io
import json
import urllib.error
from pathlib import Path
from typing import Any

import pytest

from agent.common import bff_http
from agent.common.tool_call_scope import tool_call_scope
from agent.tools.workspace import pinned
from agent.tools.workspace import presenters
from agent.tools.workspace import register as workspace
from agent.tools.workspace.client import ToolResult
from agent.turn.response import turn_answer_message_id

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import header
from .test_workspace_client import result
from .test_workspace_client import turn_of

ENTRIES = [
    {
        "name": "project-member-add",
        "tool": "project_member_add",
        "title": "Add a project member",
        "description": "Add a member of the office to a project, with a role.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "params": {
                    "type": "object",
                    "properties": {"id": {"type": "string", "description": "The project's id."}},
                    "required": ["id"],
                    "additionalProperties": False,
                },
                "body": {
                    "type": "object",
                    "properties": {
                        "userId": {"type": "string", "description": "The member's user id."},
                        "role": {
                            "type": "string",
                            "enum": ["viewer", "editor", "owner"],
                            "description": "What the member may do.",
                        },
                    },
                    "required": ["userId", "role"],
                    "additionalProperties": False,
                },
                "idempotencyKey": {"type": "string"},
            },
            "required": ["params", "body"],
            "additionalProperties": False,
        },
        "annotations": {"title": "Add a project member", "readOnlyHint": False},
        "agentWrites": "direct",
        "feature": None,
    },
    {
        "name": "project-get",
        "tool": "project_get",
        "title": "Read a project",
        "description": "Read one project's facts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "params": {
                    "type": "object",
                    "properties": {"id": {"type": "string", "description": "The project's id."}},
                    "required": ["id"],
                }
            },
            "required": ["params"],
            "additionalProperties": False,
        },
        "annotations": {"title": "Read a project", "readOnlyHint": True},
        "agentWrites": None,
        "feature": "projects",
    },
]

ADD_INPUT = {"params": {"id": "p1"}, "body": {"userId": "user_2", "role": "viewer"}}


@pytest.fixture
def operations(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> dict[str, pinned.PinnedOperation]:
    path = tmp_path / "pinned_tools.json"
    path.write_text(json.dumps({"comment": "synthetic", "tools": ENTRIES}), encoding="utf-8")
    loaded = pinned.load_pinned(path)
    monkeypatch.setattr(pinned, "PINNED", loaded)
    return {operation.name: operation for operation in loaded}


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


async def _tools() -> dict[str, Any]:
    async with pinned.workspace_operations(pinned.PinnedOperationsConfig(), None) as group:
        functions = await group.get_all_functions()
    return {name.rsplit("__", 1)[-1]: function for name, function in functions.items()}


def _call_of(tool: str) -> Any:
    return pinned.pinned_function(next(operation for operation in pinned.PINNED if operation.tool == tool))


async def _invoke(tool: str, arguments: dict[str, Any]) -> str:
    call = _call_of(tool)
    return await call(call.__annotations__["value"].model_validate(arguments))


def _arguments(request: Any) -> dict[str, Any]:
    return json.loads(request.data)["params"]


async def test_each_pinned_tool_is_one_named_function_with_the_servers_description(operations, sent) -> None:
    tools = await _tools()

    assert set(tools) == {"project_member_add", "project_get"}
    assert tools["project_get"].description == "Read one project's facts."
    assert tools["project_get"].input_schema is _call_of("project_get").__annotations__["value"]


async def test_each_call_echoes_the_envelope_of_its_own_turn(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await _invoke("project_get", {"params": {"id": "p1"}})
    bind(monkeypatch, turn_of("ben"))
    await _invoke("project_get", {"params": {"id": "p2"}})

    anna, ben = turn_of("anna"), turn_of("ben")
    assert [header(r, "X-request-context") for r in sent] == [anna["x-request-context"], ben["x-request-context"]]
    assert [header(r, "X-request-context-sig") for r in sent] == [
        anna["x-request-context-sig"],
        ben["x-request-context-sig"],
    ]


async def test_concurrent_turns_never_swap_identities(monkeypatch, operations, sent) -> None:
    from nat.plugin_api import Context

    current: dict[str, dict[str, str]] = {}

    class _PerTask:
        metadata = type("M", (), {"headers": property(lambda self: current[asyncio.current_task().get_name()])})()
        conversation_id = None

    monkeypatch.setattr(Context, "get", staticmethod(lambda: _PerTask()))

    async def turn(user: str) -> None:
        current[asyncio.current_task().get_name()] = turn_of(user)
        await asyncio.sleep(0)
        await _invoke("project_get", {"params": {"id": f"project of {user}"}})

    await asyncio.gather(*(asyncio.create_task(turn(u), name=u) for u in ("anna", "ben", "cleo")))

    by_project = {_arguments(r)["arguments"]["input"]["params"]["id"]: header(r, "X-request-context") for r in sent}
    assert by_project == {f"project of {u}": turn_of(u)["x-request-context"] for u in ("anna", "ben", "cleo")}


async def test_the_request_is_call_operation_in_search_mode(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await _invoke("project_get", {"params": {"id": "p1"}})

    (request,) = sent
    assert request.full_url == "http://bff.test/api/mcp"
    assert header(request, "X-internal-token") == SECRET
    assert json.loads(request.data) == {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": "call-operation", "arguments": {"name": "project-get", "input": {"params": {"id": "p1"}}}},
    }


async def test_without_an_envelope_nothing_is_sent(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, {})

    assert "no signed request context" in await _invoke("project_get", {"params": {"id": "p1"}})
    assert sent == []


def test_the_schema_the_model_sees_is_the_operations_own_without_the_key_it_cannot_know(operations) -> None:
    from agent.tools.workspace.pinned import model_of

    operation = operations["project-member-add"]
    schema = model_of(operation.tool, operation.model_schema()).model_json_schema()
    wanted = operation.model_schema()

    assert set(schema["properties"]) == {"params", "body"}
    assert set(schema["required"]) == {"params", "body"}
    assert untitled(schema["properties"]["body"]) == wanted["properties"]["body"]
    assert untitled(schema["properties"]["params"]) == wanted["properties"]["params"]


def test_a_constant_and_the_order_of_an_enum_reach_the_model_as_the_operation_wrote_them() -> None:
    from agent.tools.workspace.pinned import model_of

    part = {"type": "object", "properties": {"op": {"const": "count"}, "metric": {"enum": ["sum", "avg", "max"]}}}
    schema = model_of("tool", {"type": "object", "properties": {"body": part}, "required": ["body"]})

    assert untitled(schema.model_json_schema()["properties"]["body"]) == part


def test_a_presenter_description_is_what_the_model_reads_in_place_of_the_bffs() -> None:
    overridden = [operation for operation in pinned.PINNED if presenters.presenter_for(operation.name).description]

    assert {operation.name for operation in overridden} >= {"annotation-create", "cross-project-search"}
    for operation in pinned.PINNED:
        own = presenters.presenter_for(operation.name).description
        assert pinned.model_description(operation) == (own or operation.description)


def untitled(part: dict) -> dict:
    return {key: value for key, value in part.items() if key != "title"}


async def test_the_model_cannot_send_an_argument_the_operation_does_not_take(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))

    with pytest.raises(ValueError):
        await _invoke("project_get", {"params": {"id": "p1"}, "idempotencyKey": "mine"})
    assert sent == []


async def test_a_write_carries_a_key_made_of_its_answer_and_its_tool_call(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    with tool_call_scope("call_7"):
        await _invoke("project_member_add", ADD_INPUT)
        await _invoke("project_member_add", ADD_INPUT)
    with tool_call_scope("call_8"):
        await _invoke("project_get", {"params": {"id": "p1"}})

    answer = turn_answer_message_id("conv-1")
    inputs = [_arguments(r)["arguments"]["input"] for r in sent]
    assert inputs == [
        {**ADD_INPUT, "idempotencyKey": f"{answer}:call_7:1"},
        {**ADD_INPUT, "idempotencyKey": f"{answer}:call_7:2"},
        {"params": {"id": "p1"}},
    ]


async def test_a_door_call_carries_the_same_key_and_keeps_one_the_model_gave(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    with tool_call_scope("call_9"):
        await workspace.call_operation("project-member-add", ADD_INPUT)
        await workspace.call_operation("project-member-add", {**ADD_INPUT, "idempotencyKey": "mine"})

    answer = turn_answer_message_id("conv-1")
    assert [_arguments(r)["arguments"]["input"] for r in sent] == [
        {**ADD_INPUT, "idempotencyKey": f"{answer}:call_9:1"},
        {**ADD_INPUT, "idempotencyKey": "mine"},
    ]


async def test_a_write_outside_a_tool_call_carries_no_key(monkeypatch, operations, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await _invoke("project_member_add", ADD_INPUT)

    assert _arguments(sent[0])["arguments"]["input"] == ADD_INPUT


async def test_one_presenter_serves_an_operation_whether_pinned_or_called(monkeypatch, operations, sent) -> None:
    seen: list[tuple[str, str]] = []

    async def prepare(arguments: dict[str, Any]) -> dict[str, Any]:
        seen.append(("prepare", arguments["name"]))
        return {**arguments, "input": {"params": {"id": "prepared"}}}

    async def present(answer: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        seen.append(("present", arguments["input"]["params"]["id"]))
        return f"presented {answer.text}"

    monkeypatch.setitem(presenters.PRESENTERS, "project-get", presenters.Presenter(prepare, present))
    bind(monkeypatch, turn_of("anna"))

    pinned_text = await _invoke("project_get", {"params": {"id": "p1"}})
    called_text = await workspace.run_call("project-get", {"params": {"id": "p1"}})

    assert pinned_text == called_text == "presented ok"
    assert seen == [("prepare", "project-get"), ("present", "prepared")] * 2
    assert [_arguments(r)["arguments"]["input"] for r in sent] == [{"params": {"id": "prepared"}}] * 2


def test_every_operation_without_its_own_presenter_gets_the_default(operations) -> None:
    assert presenters.presenter_for("project-get") is presenters.DEFAULT
    assert presenters.presenter_for("document-revision-compare") is not presenters.DEFAULT


async def test_a_rate_limited_door_reads_as_rate_limited(monkeypatch, operations, sent) -> None:
    def _limited(request: Any, timeout: float) -> _Response:
        body = io.BytesIO(json.dumps({"error": "too many requests"}).encode())
        raise urllib.error.HTTPError(request.full_url, 429, "Too Many Requests", {}, body)

    monkeypatch.setattr(bff_http._opener, "open", _limited)
    bind(monkeypatch, turn_of("anna"))

    assert await _invoke("project_get", {"params": {"id": "p1"}}) == workspace.RATE_LIMITED


async def test_a_rate_limited_operation_reads_as_rate_limited(monkeypatch, operations, sent) -> None:
    monkeypatch.setattr(
        bff_http._opener,
        "open",
        lambda request, timeout: _Response(result("Too many requests (HTTP 429, RATE_LIMITED)", is_error=True)),
    )
    bind(monkeypatch, turn_of("anna"))

    assert await _invoke("project_get", {"params": {"id": "p1"}}) == workspace.RATE_LIMITED


def test_an_operation_without_its_own_phrasing_reads_as_a_workspace_call(operations) -> None:
    members = {member.name: member for member in map(pinned._member, operations.values())}

    assert members["project_member_add"].writes_project_state is True
    assert members["project_get"].writes_project_state is False
    assert {member.status for member in members.values()} == {"status.action.workspaceCall"}
    assert {member.step for member in members.values()} == {"workspace"}


def test_a_pinned_operation_with_its_own_phrasing_reads_as_what_it_does() -> None:
    members = {member.name: member for member in map(pinned._member, pinned.PINNED)}

    assert set(pinned._STEPS) <= {operation.name for operation in pinned.PINNED}
    assert (members["bim_model_query"].status, members["bim_model_query"].step) == (
        "status.action.modelQuery",
        "model",
    )
    assert (members["annotation_create"].status, members["annotation_create"].step) == (
        "status.action.annotationsSet",
        "annotations",
    )
    assert (members["conversation_draft_file"].status, members["conversation_draft_file"].step) == (
        "status.action.draftFiled",
        "filing",
    )


def test_an_entry_that_names_its_merged_call_is_sent_as_that_call() -> None:
    merged = pinned._operation({**ENTRIES[0], "call": {"name": "access-change", "input": {"act": "member-add"}}})
    assert merged.door_call({"params": {"id": "p1"}}) == (
        "access-change",
        {"params": {"id": "p1"}, "act": "member-add"},
    )
    assert pinned._operation(ENTRIES[1]).door_call({"params": {"id": "p1"}}) == (
        "project-get",
        {"params": {"id": "p1"}},
    )
