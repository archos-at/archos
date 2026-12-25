from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import io
import json
import urllib.error
from typing import Any

import pytest

from agent.common import bff_http
from agent.tools.workspace import client
from agent.tools.workspace import register as workspace

SECRET = "workspace-test-secret"  # noqa: S105 - test fixture value  # pragma: allowlist secret


class _Metadata:
    def __init__(self, headers: dict[str, str]) -> None:
        self.headers = headers


class _Context:
    def __init__(self, headers: dict[str, str]) -> None:
        self.metadata = _Metadata(headers)
        self.conversation_id = "conv-1"


def bind(monkeypatch: pytest.MonkeyPatch, headers: dict[str, str]) -> None:
    from nat.plugin_api import Context

    context = _Context(headers)
    monkeypatch.setattr(Context, "get", staticmethod(lambda: context))


def turn_of(user: str) -> dict[str, str]:
    raw = json.dumps({"organizationId": "org_1", "userId": user, "issuedAt": 1_757_500_000_000})
    header = base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")
    signature = hmac.new(SECRET.encode(), raw.encode(), hashlib.sha256).hexdigest()
    return {"x-request-context": header, "x-request-context-sig": signature}


class _Response:
    def __init__(self, body: str, content_type: str = "application/json") -> None:
        self._body = body.encode("utf-8")
        self.headers = {"Content-Type": content_type}

    def read(self) -> bytes:
        return self._body

    def __enter__(self) -> _Response:
        return self

    def __exit__(self, *_: object) -> None:
        return None


def result(text: str, *, is_error: bool = False) -> str:
    return json.dumps(
        {"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": text}], "isError": is_error}}
    )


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


def header(request: Any, name: str) -> str | None:
    return request.get_header(name.capitalize())


async def test_each_call_echoes_the_envelope_of_its_own_turn(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.run_search("add a member")
    bind(monkeypatch, turn_of("ben"))
    await workspace.run_call("describe-operation", {"name": "project-member-add"})

    anna, ben = turn_of("anna"), turn_of("ben")
    assert [header(r, "X-request-context") for r in sent] == [
        anna["x-request-context"],
        ben["x-request-context"],
    ]
    assert [header(r, "X-request-context-sig") for r in sent] == [
        anna["x-request-context-sig"],
        ben["x-request-context-sig"],
    ]


async def test_concurrent_turns_never_swap_identities(monkeypatch, sent) -> None:
    from nat.plugin_api import Context

    current: dict[str, str] = {}

    class _PerTask:
        metadata = type("M", (), {"headers": property(lambda self: current[asyncio.current_task().get_name()])})()
        conversation_id = None

    monkeypatch.setattr(Context, "get", staticmethod(lambda: _PerTask()))

    async def turn(user: str) -> None:
        current[asyncio.current_task().get_name()] = turn_of(user)
        await asyncio.sleep(0)
        await workspace.run_search(f"query of {user}")

    await asyncio.gather(*(asyncio.create_task(turn(u), name=u) for u in ("anna", "ben", "cleo")))

    by_query = {json.loads(r.data)["params"]["arguments"]["query"]: header(r, "X-request-context") for r in sent}
    assert by_query == {f"query of {u}": turn_of(u)["x-request-context"] for u in ("anna", "ben", "cleo")}


async def test_the_request_is_one_stateless_tools_call_in_search_mode(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.run_call("project-get", {"params": {"id": "p1"}})

    (request,) = sent
    assert request.full_url == "http://bff.test/api/mcp"
    assert header(request, "X-internal-token") == SECRET
    assert json.loads(request.data) == {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": "call-operation", "arguments": {"name": "project-get", "input": {"params": {"id": "p1"}}}},
    }


async def test_a_call_from_a_code_run_says_so_in_its_meta_and_no_other_call_does(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    budget = client.run_proposals_left.set(5)
    try:
        await workspace.run_call("document-reingest", {"act": "reindex-project", "params": {"id": "p1"}})
    finally:
        client.run_proposals_left.reset(budget)
    await workspace.run_call("project-get", {"params": {"id": "p1"}})

    inside, outside = (json.loads(request.data)["params"] for request in sent)
    assert inside["_meta"] == {client.CODE_RUN_META_KEY: True}
    assert "_meta" not in outside


def test_a_program_asks_for_the_routes_data_as_a_code_run_does(monkeypatch, sent) -> None:
    envelope = turn_of("anna")
    signed = bff_http.SignedEnvelope(envelope["x-request-context"], envelope["x-request-context-sig"])

    client.ask_as_program("annotation-list", {"id": "d1"}, signed, answer_message_id="m_1")

    (request,) = sent
    params = json.loads(request.data)["params"]
    assert params["_meta"] == {client.CODE_RUN_META_KEY: True}
    assert params["name"] == client.CALL_OPERATION and params["arguments"]["input"]["id"] == "d1"


async def test_each_call_names_the_answer_its_turn_writes(monkeypatch, sent) -> None:
    from agent.turn.response import turn_answer_message_id

    bind(monkeypatch, turn_of("anna"))
    await workspace.run_call("project-get", {"params": {"id": "p1"}})

    (request,) = sent
    assert header(request, client.ANSWER_MESSAGE_HEADER) == turn_answer_message_id("conv-1")


async def test_a_run_outside_a_conversation_names_no_answer(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    from nat.plugin_api import Context

    Context.get().conversation_id = None
    await workspace.run_search("anything")

    (request,) = sent
    assert header(request, client.ANSWER_MESSAGE_HEADER) is None


async def test_two_functions_reach_the_servers_four_tools(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.run_search("x", domain="projects", limit=3)
    await workspace.run_call("describe-operation", {"name": "a", "field": "body.files", "variant": "preview"})
    await workspace.run_call("a")
    await workspace.run_call("report-missing-operation", {"body": {"description": "cannot do b", "category": ""}})

    names = [json.loads(r.data)["params"]["name"] for r in sent]
    assert names == ["search-operations", "describe-operation", "call-operation", "report-missing-operation"]
    arguments = [json.loads(r.data)["params"]["arguments"] for r in sent]
    assert arguments[0] == {"query": "x", "limit": 3, "domain": "projects"}
    assert arguments[1] == {"name": "a", "field": "body.files", "variant": "preview"}
    assert arguments[3] == {"description": "cannot do b"}


async def test_a_described_variant_reaches_the_server(monkeypatch, sent) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.run_call("describe-operation", {"name": "a", "variant": "preview"})

    (request,) = sent
    assert json.loads(request.data)["params"]["arguments"] == {"name": "a", "variant": "preview"}


@pytest.mark.parametrize("wrapped", ["call_operation", "call-operation"])
async def test_a_call_wrapped_in_a_call_runs_the_inner_operation(monkeypatch, sent, wrapped) -> None:
    bind(monkeypatch, turn_of("anna"))
    await workspace.call_operation(wrapped, {"name": "a", "input": {"view": "overview"}})

    (request,) = sent
    params = json.loads(request.data)["params"]
    assert params["name"] == "call-operation"
    assert params["arguments"]["name"] == "a"
    assert params["arguments"]["input"]["view"] == "overview"


@pytest.mark.parametrize("headers", [{}, {"x-request-context": "h"}, {"x-request-context-sig": "s"}])
async def test_without_a_full_envelope_nothing_is_sent(monkeypatch, sent, headers) -> None:
    bind(monkeypatch, headers)
    text = await workspace.run_call("project-delete", {})

    assert sent == []
    assert "no signed request context" in text


async def test_a_tool_level_error_is_relayed_as_the_servers_lesson(monkeypatch, sent) -> None:
    monkeypatch.setattr(
        bff_http._opener,
        "open",
        lambda request, timeout: _Response(
            result("Unknown operation `proj-get`. Did you mean `project-get`?", is_error=True)
        ),
    )
    bind(monkeypatch, turn_of("anna"))

    text = await workspace.run_call("describe-operation", {"name": "proj-get"})

    assert text == "Error: Unknown operation `proj-get`. Did you mean `project-get`?"


async def test_a_refusal_from_the_server_is_worded_with_its_own_sentence(monkeypatch, sent) -> None:
    def _refuse(request: Any, timeout: float) -> _Response:
        body = io.BytesIO(json.dumps({"error": "request context signature invalid"}).encode())
        raise urllib.error.HTTPError(request.full_url, 401, "Unauthorized", {}, body)

    monkeypatch.setattr(bff_http._opener, "open", _refuse)
    bind(monkeypatch, turn_of("anna"))

    text = await workspace.run_call("project-get", {})

    assert "(401): request context signature invalid" in text
    assert "Nothing was changed" in text


async def test_an_unreachable_server_is_a_sentence_not_a_crash(monkeypatch, sent) -> None:
    def _down(request: Any, timeout: float) -> _Response:
        raise OSError("connection refused")

    monkeypatch.setattr(bff_http._opener, "open", _down)
    bind(monkeypatch, turn_of("anna"))

    assert "could not be reached" in await workspace.run_search("x")


@pytest.mark.parametrize("status", [None, 502])
async def test_a_call_whose_answer_was_lost_is_never_reported_as_not_done(monkeypatch, sent, status) -> None:
    def _lost(request: Any, timeout: float) -> _Response:
        if status is None:
            raise TimeoutError("timed out")
        raise urllib.error.HTTPError(request.full_url, status, "Bad Gateway", {}, io.BytesIO(b"{}"))

    monkeypatch.setattr(bff_http._opener, "open", _lost)
    bind(monkeypatch, turn_of("anna"))

    text = await workspace.run_call("conversation-change", {"act": "update", "title": "Neu"})

    assert "Nothing was changed" not in text
    assert "may have been made" in text


@pytest.mark.parametrize(
    "ask",
    [
        lambda: workspace.run_call("project-get", {}),
        lambda: workspace.run_search("x"),
    ],
)
async def test_a_read_that_did_not_get_through_may_be_tried_again(monkeypatch, sent, ask) -> None:
    def _down(request: Any, timeout: float) -> _Response:
        raise OSError("connection refused")

    monkeypatch.setattr(bff_http._opener, "open", _down)
    bind(monkeypatch, turn_of("anna"))

    text = await ask()

    assert "You may try once more" in text
    assert "do not repeat" not in text


def _answer_lost(request: Any, timeout: float) -> _Response:
    raise TimeoutError("timed out")


@pytest.mark.parametrize(
    "name", ["project-cleanup-propose", "project-consistency-check", "skill-review", "document-look"]
)
async def test_a_read_that_starts_a_model_is_not_offered_again(monkeypatch, sent, name) -> None:
    monkeypatch.setattr(bff_http._opener, "open", _answer_lost)
    bind(monkeypatch, turn_of("anna"))

    text = await workspace.run_call(name, {})

    assert "Do not repeat the call" in text
    assert "try once more" not in text
    assert "may have been made" not in text


@pytest.mark.parametrize("name", ["knowledge-search", "passage-read", "files-browse"])
async def test_a_search_of_the_office_knowledge_is_a_read(monkeypatch, sent, name) -> None:
    monkeypatch.setattr(bff_http._opener, "open", _answer_lost)
    bind(monkeypatch, turn_of("anna"))

    assert "You may try once more" in await workspace.run_call(name, {})


async def test_an_unknown_operation_is_treated_as_one_that_writes(monkeypatch, sent) -> None:
    def _lost(request: Any, timeout: float) -> _Response:
        raise TimeoutError("timed out")

    monkeypatch.setattr(bff_http._opener, "open", _lost)
    bind(monkeypatch, turn_of("anna"))

    assert "do not repeat the call" in await workspace.run_call("something-new", {})


def test_an_event_stream_answer_is_read() -> None:
    sse = f"event: message\ndata: {result('from sse')}\n\n"

    assert client._result_text(client._jsonrpc_from(sse, "text/event-stream")) == "from sse"


def test_a_jsonrpc_error_is_a_workspace_error() -> None:
    message = {"jsonrpc": "2.0", "id": 1, "error": {"code": -32602, "message": "bad params"}}

    with pytest.raises(client.WorkspaceError, match="bad params"):
        client._result_text(message)


def test_a_long_answer_is_passed_on_whole_because_the_server_caps_it() -> None:
    long = "x" * 60_000
    message = json.loads(result(long))

    assert client._result_text(message) == long
    assert not hasattr(client, "MAX_RESULT_CHARS")


def test_the_group_exposes_search_and_call_only() -> None:
    assert set(workspace.DESCRIPTIONS) == set(workspace.MODEL_TOOLS) == {"search", "call"}


def test_the_descriptions_are_the_servers_words_read_from_the_fixture() -> None:
    tools = json.loads(workspace.META_TOOLS_PATH.read_text(encoding="utf-8"))["tools"]

    assert set(tools) == set(workspace.SERVER_TOOLS.values())
    for step in workspace.MODEL_TOOLS:
        expected = tools[workspace.SERVER_TOOLS[step]]["description"]
        for other in workspace.MODEL_TOOLS:
            expected = expected.replace(workspace.SERVER_TOOLS[other], workspace.SERVER_TOOLS[other].replace("-", "_"))
        assert workspace.DESCRIPTIONS[step] == expected
        assert not any(workspace.SERVER_TOOLS[other] in workspace.DESCRIPTIONS[step] for other in workspace.MODEL_TOOLS)


def test_the_model_reads_the_servers_input_schemas_with_their_field_descriptions() -> None:
    tools = json.loads(workspace.META_TOOLS_PATH.read_text(encoding="utf-8"))["tools"]

    for step, name in (("search", workspace.SEARCH_TOOL), ("call", workspace.CALL_TOOL)):
        model = workspace.model_function(step, name, workspace.run_search).__annotations__["value"]
        seen = model.model_json_schema()
        served = tools[workspace.SERVER_TOOLS[step]]["inputSchema"]
        assert set(seen["properties"]) == set(served["properties"])
        assert seen["required"] == served["required"]
        for field, part in served["properties"].items():
            assert seen["properties"][field]["description"] == workspace._local_names(part["description"])
    domain = workspace.SCHEMAS["search"]["properties"]["domain"]
    assert domain["enum"] == tools["search-operations"]["inputSchema"]["properties"]["domain"]["enum"]
    assert "search_operations" in workspace.SCHEMAS["call"]["properties"]["name"]["description"]


async def test_the_schema_bound_tool_hands_the_runner_only_what_the_model_sent() -> None:
    received: list[dict[str, Any]] = []

    async def run(**given: Any) -> str:
        received.append(given)
        return "ok"

    search = workspace.model_function("search", workspace.SEARCH_TOOL, run)
    model = search.__annotations__["value"]

    assert await search(model(query="add a member", domain="projects")) == "ok"
    assert received == [{"query": "add a member", "domain": "projects"}]


def test_the_in_product_search_points_past_the_tools_the_agent_has() -> None:
    text = workspace.DESCRIPTIONS["search"]

    assert "Start here" not in text and "building-law" not in text
    assert "your own tools' work" in text
    assert "BIM checks" in text and "base knowledge" in text


def test_the_call_description_names_the_two_steps_it_reaches_by_name() -> None:
    assert all(name in workspace.DESCRIPTIONS["call"] for name in workspace.DOOR_STEPS)


def test_the_in_product_search_never_offers_the_platform_domain() -> None:
    tools = json.loads(workspace.META_TOOLS_PATH.read_text(encoding="utf-8"))["tools"]

    assert "platform" not in tools["search-operations"]["inputSchema"]["properties"]["domain"]["enum"]


async def test_a_capped_read_ran_and_its_row_is_not_a_failure(monkeypatch, sent) -> None:
    from agent.common.action_outcome import ActionOutcome

    capped = '{"context": {"gate": {"state": "core"}' + "x" * 50 + "\n\n[Truncated: showing 40000 of 43651 characters.]"
    monkeypatch.setattr(bff_http._opener, "open", lambda request, timeout: _Response(result(capped)))
    bind(monkeypatch, turn_of("anna"))
    outcome = ActionOutcome()

    text = await workspace.run_workspace("call", {"name": "project-base-get", "input": {}}, outcome)

    assert text == capped
    assert outcome.failed is False


async def test_a_tool_level_error_is_still_a_failure(monkeypatch, sent) -> None:
    from agent.common.action_outcome import ActionOutcome

    monkeypatch.setattr(
        bff_http._opener, "open", lambda request, timeout: _Response(result("Unknown operation", is_error=True))
    )
    bind(monkeypatch, turn_of("anna"))
    outcome = ActionOutcome()

    await workspace.run_workspace("call", {"name": "proj-get", "input": {}}, outcome)

    assert outcome.failed is True
