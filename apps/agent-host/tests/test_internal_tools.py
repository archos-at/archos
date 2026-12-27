from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel
from pydantic import Field

from agent.common.backend_tools import BACKEND_READ_TOOLS
from agent.common.backend_tools import writes_refused
from agent.common.door_sources import hits_from_door_sources
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.common.knowledge_context import get_turn_knowledge_context
from agent.common.knowledge_context import parse_knowledge_context
from agent.common.knowledge_context import turn_knowledge_context
from agent.common.source_kinds import Shelf
from agent.common.source_records import SourceRevision
from agent.common.source_records import SourceVersion
from agent.common.tool_facts import note_citations
from agent.common.tool_facts import note_evidence
from agent.common.turn_file_kinds import turn_states
from agent.project_context import RequestContext
from agent.project_context import get_organization_id_from_context
from agent.project_context import get_project_id_from_context
from agent_host.routes import internal_tools
from agent_host.routes.internal_tools import add_internal_tool_routes

TOKEN = "real-secret"  # pragma: allowlist secret
PATH = "/v1/internal/tools/{name}"


class _SearchInput(BaseModel):
    query: str = Field(description="what to look for")
    top_k: int = 3


class _FakeFunction:
    input_schema = _SearchInput

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.states_pdf: list[bool] = []
        self.result: Any = "passage text"

    async def ainvoke(self, value: _SearchInput) -> Any:
        context = RequestContext.from_context()
        self.states_pdf.append(turn_states("pdf"))
        self.calls.append(
            {
                "arguments": value.model_dump(),
                "project": get_project_id_from_context(),
                "organization": get_organization_id_from_context(),
                "user": context.user_id,
                "scope": context.collection_scope,
            }
        )
        return self.result


class _FakeBuilder:
    def __init__(self, functions: dict[str, _FakeFunction]) -> None:
        self.functions = functions

    async def get_function(self, name: str) -> _FakeFunction:
        if name not in self.functions:
            raise ValueError(f"Function `{name}` not found")
        return self.functions[name]


def _envelope(payload: dict[str, Any], secret: str = TOKEN) -> dict[str, str]:
    raw = json.dumps(payload)
    return {
        "x-request-context": base64.urlsafe_b64encode(raw.encode()).rstrip(b"=").decode(),
        "x-request-context-sig": hmac.new(secret.encode(), raw.encode(), hashlib.sha256).hexdigest(),
    }


def _payload(**overrides: Any) -> dict[str, Any]:
    return {
        "organizationId": "org_1",
        "userId": "user_1",
        "projectId": "proj_1",
        "collectionScope": [{"collection": "p_proj_1", "shelf": "project"}],
        "issuedAt": int(time.time() * 1000),
        **overrides,
    }


@pytest.fixture
def fake_function(monkeypatch: pytest.MonkeyPatch) -> _FakeFunction:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    function = _FakeFunction()
    builder = _FakeBuilder({"knowledge_search": function, "write_file": _FakeFunction()})
    monkeypatch.setattr(internal_tools, "get_active_builder", lambda: builder)
    return function


@pytest.fixture
def client(fake_function: _FakeFunction) -> TestClient:
    router = APIRouter()
    add_internal_tool_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


def _post(client: TestClient, name: str, body: dict[str, Any], headers: dict[str, str]) -> Any:
    return client.post(PATH.format(name=name), json=body, headers=headers)


def _headers(**payload: Any) -> dict[str, str]:
    return {"x-internal-token": TOKEN, **_envelope(_payload(**payload))}


def test_it_runs_the_tool_for_the_person_the_envelope_names(client: TestClient, fake_function: _FakeFunction):
    response = _post(client, "knowledge_search", {"arguments": {"query": "Fluchtweg"}}, _headers())

    assert response.status_code == 200
    assert response.json() == {"tool": "knowledge_search", "result": "passage text", "sources": []}
    assert fake_function.calls == [
        {
            "arguments": {"query": "Fluchtweg", "top_k": 3},
            "project": "proj_1",
            "organization": "org_1",
            "user": "user_1",
            "scope": ["p_proj_1"],
        }
    ]


def test_a_grounding_answer_carries_its_passages_as_sources_for_every_client(
    client: TestClient, fake_function: _FakeFunction
):
    hit = GroundingHit(
        citation_key="§ 63 BO für Wien",
        file_name="§ 63 BO für Wien",
        page=None,
        shelf=Shelf.BASE,
        collection="ris_lrwien",
        doc_class="law",
        display_title="Bauordnung für Wien",
        folder_path=None,
        clause="§ 63 Abs. 1",
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body="Die Bauwerber haben ...",
        public_url="https://www.ris.bka.gv.at/x",
        revision=SourceRevision(date="2025-01-01"),
        work_id="work_1",
    )

    async def answer(_value: Any) -> str:
        return render_grounding_block(
            GroundingBlock(preamble="Found 1 passage:", degraded_banner="", hits=(hit,), lanes=(), tool="law_lookup")
        )

    fake_function.ainvoke = answer  # type: ignore[method-assign]
    response = _post(client, "knowledge_search", {"arguments": {"query": "Bauwerber"}}, _headers())

    assert response.status_code == 200
    [source] = response.json()["sources"]
    assert source["citation"] == "§ 63 BO für Wien"
    assert source["locus"] == "§ 63 Abs. 1"
    assert source["versionDate"] == "2025-01-01"
    assert source["url"] == "https://www.ris.bka.gv.at/x"
    assert source["workId"] == "work_1"
    assert source["text"] == "Die Bauwerber haben ..."
    assert hits_from_door_sources(response.json()) == (hit.model_copy(update={"content_type": "text"}),)


@pytest.mark.parametrize(
    ("asked", "printed"),
    [({}, ["Text 1", "Text 2", "Text 3"]), ({"excerpts": 1}, ["Text 1"]), ({"excerpts": 0}, [])],
    ids=["an older workspace sends no count", "one", "none"],
)
def test_excerpts_sets_how_many_hits_print_their_text_and_never_how_many_sources_travel(
    client: TestClient, fake_function: _FakeFunction, asked: dict[str, int], printed: list[str]
):
    hits = tuple(
        GroundingHit(
            citation_key=f"Bericht.pdf, p.{page}",
            file_name="Bericht.pdf",
            page=page,
            shelf=Shelf.PROJECT,
            collection="proj_1",
            display_title="Bericht.pdf",
            document_id="doc_1",
            folder_path=None,
            clause=None,
            score=0.8,
            doc_class=None,
            content_type="text",
            provenance=None,
            stored_image_index=None,
            status_note=None,
            body=f"Text {page}",
        )
        for page in (1, 2, 3)
    )

    async def answer(value: _SearchInput) -> str:
        return render_grounding_block(
            GroundingBlock(preamble="3 passages.", degraded_banner="", hits=hits, lanes=(), tool="knowledge_search")
        )

    fake_function.ainvoke = answer  # type: ignore[method-assign]
    body = _post(client, "knowledge_search", {"arguments": {"query": "x"}, **asked}, _headers()).json()

    assert [line[2:] for line in body["result"].splitlines() if line.startswith("> ")] == printed
    assert [source["text"] for source in body["sources"]] == ["Text 1", "Text 2", "Text 3"]


def test_an_answer_states_its_evidence_and_the_page_of_a_look_as_records(
    client: TestClient, fake_function: _FakeFunction
):
    page = _law_hit("EG.pdf")

    async def look(_value: Any) -> Any:
        note_citations([page])
        note_evidence("Sheet: 841 x 594 mm (A1).")
        return [{"type": "text", "text": "a page"}]

    fake_function.ainvoke = look  # type: ignore[method-assign]
    answer = _post(client, "knowledge_search", {"arguments": {"query": "EG"}}, _headers()).json()

    assert answer["evidence"] == "Sheet: 841 x 594 mm (A1)."
    assert [hit.citation_key for hit in hits_from_door_sources(answer)] == [page.citation_key]


def test_a_passage_read_carries_its_document_page_clause_and_version_as_sources(
    client: TestClient, fake_function: _FakeFunction
):
    hit = GroundingHit(
        citation_key="Brandschutzkonzept.pdf, p.12",
        file_name="Brandschutzkonzept.pdf",
        page=12,
        page_end=13,
        shelf=Shelf.PROJECT,
        collection="p_proj_1",
        doc_class="fire_safety_concept",
        display_title="Brandschutzkonzept",
        folder_path=None,
        clause="11.2",
        score=1.0,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body="11.2 Fluchtwege ...",
        document_id="doc_1",
        version=SourceVersion(content_hash="sha256:" + "a" * 64),
    )

    async def answer(_value: Any) -> str:
        return render_grounding_block(
            GroundingBlock(
                preamble="Read 1 passage(s):", degraded_banner="", hits=(hit,), lanes=(), tool="read_passage"
            )
        )

    fake_function.ainvoke = answer  # type: ignore[method-assign]
    response = _post(client, "knowledge_search", {"arguments": {"query": "11.2"}}, _headers())

    [source] = response.json()["sources"]
    assert {
        key: source[key] for key in ("citation", "documentId", "title", "locus", "page", "pageEnd", "contentHash")
    } == {
        "citation": "Brandschutzkonzept.pdf, p.12",
        "documentId": "doc_1",
        "title": "Brandschutzkonzept",
        "locus": "11.2",
        "page": 12,
        "pageEnd": 13,
        "contentHash": "sha256:" + "a" * 64,
    }
    assert hits_from_door_sources(response.json()) == (hit,)


def test_it_binds_the_knowledge_context_the_bff_sends_for_the_call_alone(
    client: TestClient, fake_function: _FakeFunction
):
    seen: list[Any] = []

    async def answer(_value: Any) -> str:
        seen.append(turn_knowledge_context())
        return "ok"

    fake_function.ainvoke = answer  # type: ignore[method-assign]
    sent = {"gate": {"state": "site_unknown"}, "date": "2026-12-16"}
    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}, "knowledge_context": sent}, _headers())

    assert response.status_code == 200
    assert seen[0] == parse_knowledge_context(sent)
    assert get_turn_knowledge_context() is None


def test_it_answers_content_blocks_as_blocks(client: TestClient, fake_function: _FakeFunction):
    blocks = [
        {"type": "text", "text": "page 3"},
        {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64,AA"}},
    ]
    fake_function.result = blocks

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert response.json()["result"] == blocks


def test_it_refuses_a_call_without_the_envelope(client: TestClient, fake_function: _FakeFunction):
    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, {"x-internal-token": TOKEN})

    assert response.status_code == 403
    assert response.json()["detail"]["error"] == "context_envelope_required"
    assert fake_function.calls == []


def test_it_refuses_individual_headers_in_place_of_the_envelope(client: TestClient, fake_function: _FakeFunction):
    headers = {
        "x-internal-token": TOKEN,
        "x-user-id": "user_1",
        "x-organization-id": "org_1",
        "x-project-id": "proj_1",
    }
    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, headers).status_code == 403
    assert fake_function.calls == []


def test_it_refuses_an_envelope_signed_with_another_secret(client: TestClient, fake_function: _FakeFunction):
    headers = {"x-internal-token": TOKEN, **_envelope(_payload(), secret="somebody-else")}

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, headers).status_code == 403
    assert fake_function.calls == []


@pytest.mark.parametrize(
    "payload",
    [
        {"userId": None},
        {"organizationId": None},
        {"issuedAt": None},
        {"issuedAt": int(time.time() * 1000) - 7 * 60 * 60 * 1000},
    ],
    ids=["no-user", "no-organization", "not-stamped", "too-old"],
)
def test_it_refuses_an_envelope_that_names_nobody_or_is_stale(
    client: TestClient, fake_function: _FakeFunction, payload: dict[str, Any]
):
    body = {key: value for key, value in _payload(**payload).items() if value is not None}
    headers = {"x-internal-token": TOKEN, **_envelope(body)}

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, headers).status_code == 403
    assert fake_function.calls == []


def test_it_refuses_a_caller_without_the_internal_token(client: TestClient, fake_function: _FakeFunction):
    envelope = _envelope(_payload())

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, envelope).status_code == 403
    assert (
        _post(
            client, "knowledge_search", {"arguments": {"query": "x"}}, {**envelope, "x-internal-token": "no"}
        ).status_code
        == 403
    )
    assert fake_function.calls == []


def test_it_refuses_a_tool_that_is_not_on_the_allowlist(client: TestClient):
    for name in ("write_file", "file_draft", "does_not_exist"):
        response = _post(client, name, {"arguments": {"query": "x"}}, _headers())
        assert response.status_code == 404, name
        assert response.json()["detail"]["error"] == "unknown_tool"


def test_the_turn_context_does_not_outlive_the_call(client: TestClient):
    from nat.plugin_api import Context

    _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert get_project_id_from_context() is None
    assert Context.get().metadata.headers is None or "x-project-id" not in Context.get().metadata.headers


def test_a_header_set_beside_the_envelope_never_reaches_the_tool(client: TestClient, fake_function: _FakeFunction):
    headers = {**_headers(), "x-project-id": "proj_other", "x-user-id": "user_other"}

    _post(client, "knowledge_search", {"arguments": {"query": "x"}}, headers)

    assert fake_function.calls[0]["project"] == "proj_1"
    assert fake_function.calls[0]["user"] == "user_1"


def test_a_tool_that_fails_is_a_502_that_names_no_internals(client: TestClient, fake_function: _FakeFunction):
    async def boom(value: _SearchInput) -> str:
        raise RuntimeError("qdrant at 10.0.0.4 refused")

    fake_function.ainvoke = boom  # type: ignore[method-assign]

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert response.status_code == 502
    assert "10.0.0.4" not in response.text


def test_a_call_the_tool_refuses_is_a_422_with_its_reason(client: TestClient, fake_function: _FakeFunction):
    async def refuse(value: _SearchInput) -> str:
        return "Error: jurisdiction 'Nowhere' is not a province. Valid: Northmark."

    fake_function.ainvoke = refuse  # type: ignore[method-assign]

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert response.status_code == 422
    assert response.json()["detail"] == "jurisdiction 'Nowhere' is not a province. Valid: Northmark."


def test_the_workflow_not_being_ready_is_a_503(client: TestClient, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(internal_tools, "get_active_builder", lambda: None)

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers()).status_code == 503


def test_every_allowlisted_tool_is_a_read():
    forbidden = ("write", "edit", "file_draft", "propose", "remember", "create", "delete", "submit", "emit")
    assert [name for name in BACKEND_READ_TOOLS if any(word in name for word in forbidden)] == []


def test_a_door_call_is_booked_to_the_envelopes_person_and_may_render_one_look(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    from agent.common import cost_tracking
    from agent.common.image_view_budget import try_consume_image_view

    posted: list[dict[str, Any]] = []
    monkeypatch.setattr(cost_tracking, "_post_usage_events", posted.append)
    looks: list[bool] = []

    async def look_and_read(value: _SearchInput) -> Any:
        looks.extend([try_consume_image_view("region"), try_consume_image_view("region")])
        cost_tracking.record_completion_usage(
            {"usage": {"prompt_tokens": 900, "completion_tokens": 50, "cost": 0.002}},
            role=cost_tracking.USAGE_ROLE_LOOK_READING,
            requested_model="vision-1",
        )
        return "Gelesen: 2,70 m"

    monkeypatch.setattr(fake_function, "ainvoke", look_and_read)

    response = _post(client, "knowledge_search", {"arguments": {"query": "Raumhöhe"}}, _headers())

    assert response.status_code == 200
    assert looks == [True, False]
    [batch] = posted
    assert (batch["organizationId"], batch["userId"], batch["projectId"]) == ("org_1", "user_1", "proj_1")
    assert [(event["role"], event["costUsd"]) for event in batch["events"]] == [("look_reading", 0.002)]


def test_it_states_the_file_kinds_the_bff_states_for_the_call(client: TestClient, fake_function: _FakeFunction):
    _post(client, "knowledge_search", {"arguments": {"query": "Grundriss"}, "stated_kinds": ["pdf"]}, _headers())
    _post(client, "knowledge_search", {"arguments": {"query": "Grundriss"}}, _headers())

    assert fake_function.states_pdf == [True, False]
    assert turn_states("pdf") is False


def test_a_door_search_names_each_edition_and_where_it_binds(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    from agent.common.edition_notes import edition_note

    notes: list[str | None] = []

    async def search(_value: Any) -> str:
        notes.append(edition_note(None, "code-4-2023.pdf", base=True))
        return "passage text"

    monkeypatch.setattr(fake_function, "ainvoke", search)
    editions = [
        {
            "editionId": "edition:code-4-2023",
            "label": "Edition May 2023",
            "bindings": [
                {"territory": name, "workId": "work:bto", "title": "Building Ordinance"} for name in ("North", "South")
            ],
            "corpusFiles": ["code-4-2023.pdf"],
        }
    ]

    _post(client, "knowledge_search", {"arguments": {"query": "Raumhöhe"}, "knowledge_editions": editions}, _headers())
    _post(client, "knowledge_search", {"arguments": {"query": "Raumhöhe"}}, _headers())

    assert notes == [
        "Edition May 2023: binding in North through Building Ordinance, South through Building Ordinance",
        None,
    ]


def test_a_tool_run_through_the_door_may_not_write(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    refused: list[bool] = []

    async def read(value: _SearchInput) -> Any:
        refused.append(writes_refused())
        return "gelesen"

    monkeypatch.setattr(fake_function, "ainvoke", read)

    response = _post(client, "knowledge_search", {"arguments": {"query": "Türen"}}, _headers())

    assert response.status_code == 200
    assert refused == [True]
    assert writes_refused() is False


def _decided(**overrides: Any) -> dict[str, str]:
    from agent_testing.turn_decision import decision_payload
    from agent_testing.turn_decision import sign_payload

    header, signature = sign_payload(decision_payload(**overrides), TOKEN)
    return {"x-turn-decision": header, "x-turn-decision-signature": signature}


@pytest.fixture
def seen_decisions(fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch) -> list[Any]:
    from agent.common import bff_http
    from agent.common.turn_decision import current_turn_decision
    from agent.common.turn_decision import decision_missing
    from agent.knowledge.restricted_use import current_restricted_use

    seen: list[Any] = []

    async def read(value: _SearchInput) -> Any:
        decision = current_turn_decision()
        seen.append(
            {
                "decision": decision,
                "missing": decision_missing(),
                "sent": dict(bff_http._current_turn_headers()),
                "use": current_restricted_use(),
            }
        )
        return "gelesen"

    monkeypatch.setattr(fake_function, "ainvoke", read)
    return seen


def test_a_call_that_forwards_the_turns_decision_runs_with_it(client: TestClient, seen_decisions: list[Any]):
    decided = _decided(conversationId=None, may={"restrictedCollections": ["r_folder"]})

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, {**_headers(), **decided})

    assert response.status_code == 200
    [seen] = seen_decisions
    assert seen["decision"].header == decided["x-turn-decision"]
    assert seen["sent"] == decided
    assert seen["use"].drawable == {"r_folder"}


def test_the_decision_does_not_outlive_the_call(client: TestClient, seen_decisions: list[Any]):
    from agent.common.turn_decision import current_turn_decision
    from agent.knowledge.restricted_use import current_restricted_use

    _post(client, "knowledge_search", {"arguments": {"query": "x"}}, {**_headers(), **_decided(conversationId=None)})

    assert current_turn_decision() is None
    assert current_restricted_use() is None


def test_a_call_without_a_decision_runs_as_before(client: TestClient, seen_decisions: list[Any]):
    _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert seen_decisions == [{"decision": None, "missing": False, "sent": {}, "use": None}]


@pytest.mark.parametrize(
    "decided",
    [
        {"x-turn-decision": _decided(conversationId=None)["x-turn-decision"]},
        {**_decided(conversationId=None), "x-turn-decision-signature": "0" * 64},
        _decided(conversationId=None, userId="user_2"),
        _decided(conversationId=None, organizationId="org_2"),
        _decided(conversationId=None, issuedAt=1),
    ],
    ids=["unsigned", "forged", "another-asker", "another-organization", "stale"],
)
def test_it_refuses_a_decision_that_is_not_this_envelopes(
    client: TestClient, seen_decisions: list[Any], decided: dict[str, str]
):
    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, {**_headers(), **decided})

    assert response.status_code == 403
    assert response.json()["detail"]["error"] == "turn_decision_invalid"
    assert seen_decisions == []


def test_it_refuses_a_decision_for_another_conversation(client: TestClient, seen_decisions: list[Any]):
    other = {**_headers(conversationId="s_conv_1"), **_decided(conversationId="s_conv_2")}
    same = {**_headers(conversationId="s_conv_1"), **_decided(conversationId="s_conv_1")}

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, other).status_code == 403
    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, same).status_code == 200
    assert len(seen_decisions) == 1


@pytest.fixture
def traced():
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    from agent.observability import direct_trace

    memory = InMemorySpanExporter()
    direct_trace.reset_tracer_provider()
    direct_trace.install_tracer_provider(None, env={}, exporter=memory)

    def finished() -> dict[str, Any]:
        direct_trace.tracer_provider().force_flush()
        return {span.name: span for span in memory.get_finished_spans()}

    yield finished
    direct_trace.reset_tracer_provider()


TRACE_ID = "daf12afab6900789c3ab89274a2a360f"
DOOR_SPAN = "f1ac1027947a45e6"


def test_a_door_call_is_one_step_inside_the_door_calls_trace(client: TestClient, traced):
    headers = {**_headers(), "traceparent": f"00-{TRACE_ID}-{DOOR_SPAN}-01"}
    body = {"arguments": {"query": "Fluchtweg"}, "door_operation": "knowledge-search"}

    assert _post(client, "knowledge_search", body, headers).status_code == 200

    step = traced()["tool.knowledge_search"]
    assert format(step.context.trace_id, "032x") == TRACE_ID
    assert format(step.parent.span_id, "016x") == DOOR_SPAN
    assert step.attributes["langfuse.observation.metadata.tool"] == "knowledge_search"
    assert step.attributes["langfuse.observation.metadata.operation"] == "knowledge-search"
    assert step.attributes["langfuse.observation.metadata.value"] == "knowledge-search"
    assert step.attributes["langfuse.observation.metadata.outcome"] == "answered"
    assert "langfuse.observation.metadata.duration_ms" in step.attributes
    assert "langfuse.trace.name" not in step.attributes


def test_a_counted_look_records_the_budget_on_its_step_for_every_client(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch, traced
):
    from agent.common.image_view_budget import try_consume_image_view

    async def look(value: _SearchInput) -> Any:
        try_consume_image_view("overview")
        return "a page"

    monkeypatch.setattr(fake_function, "ainvoke", look)
    headers = {**_headers(), "traceparent": f"00-{TRACE_ID}-{DOOR_SPAN}-01"}
    spent = {"looks": 2, "pages": 1, "sheets": 1, "regions": 0, "period": "five_minutes"}

    assert (
        _post(client, "knowledge_search", {"arguments": {"query": "x"}, "look_budget": spent}, headers).status_code
        == 200
    )

    attributes = traced()["tool.knowledge_search"].attributes
    metadata = {key.removeprefix("langfuse.observation.metadata."): value for key, value in attributes.items()}
    assert {key: metadata[key] for key in ("look_period", "looks_used", "looks_left")} == {
        "look_period": "five_minutes",
        "looks_used": 3,
        "looks_left": 9,
    }
    assert (metadata["whole_pages_used"], metadata["whole_pages_left"]) == (2, 2)
    assert (metadata["contact_sheets_used"], metadata["contact_sheets_left"]) == (1, 2)


def test_a_read_that_counts_no_looks_records_no_budget(client: TestClient, traced):
    headers = {**_headers(), "traceparent": f"00-{TRACE_ID}-{DOOR_SPAN}-01"}

    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, headers).status_code == 200

    assert not any("looks_" in key for key in traced()["tool.knowledge_search"].attributes)


def test_a_refused_door_call_is_a_warning_step_with_its_code(client: TestClient, traced):
    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, {"x-internal-token": TOKEN})

    assert response.status_code == 403
    step = traced()["tool.knowledge_search"]
    assert step.parent is None
    assert step.attributes["langfuse.trace.name"] == internal_tools.TOOL_TRACE_NAME
    assert step.attributes["langfuse.trace.metadata.outcome"] == "refused"
    assert step.attributes["langfuse.observation.level"] == "WARNING"
    assert step.attributes["langfuse.observation.status_message"] == "HTTP 403 context_envelope_required"


def test_a_failed_tool_is_an_error_step(client: TestClient, fake_function: _FakeFunction, traced):
    async def boom(value: Any) -> Any:
        raise RuntimeError("boom")

    fake_function.ainvoke = boom  # type: ignore[method-assign]
    assert _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers()).status_code == 502

    step = traced()["tool.knowledge_search"]
    assert step.attributes["langfuse.trace.metadata.outcome"] == "failed"
    assert step.attributes["langfuse.observation.level"] == "ERROR"


def test_a_look_the_door_counts_runs_on_the_spent_looks_it_carries_and_answers_what_is_spent(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    from agent.common.image_view_budget import remaining_views_text
    from agent.common.image_view_budget import try_consume_image_view

    seen: list[Any] = []

    async def look(value: _SearchInput) -> Any:
        seen.extend([try_consume_image_view("overview"), remaining_views_text()])
        return "a page"

    monkeypatch.setattr(fake_function, "ainvoke", look)
    spent = {"looks": 4, "pages": 1, "sheets": 0, "regions": 2}

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}, "look_budget": spent}, _headers())

    assert response.status_code == 200
    assert seen == [True, "7 looks left this turn (2 of them whole pages, 3 contact sheets)."]
    assert response.json()["look_budget"] == {
        "looks": 5,
        "pages": 2,
        "sheets": 0,
        "regions": 2,
        "period": "turn",
        "looks_left": 7,
        "pages_left": 2,
        "sheets_left": 3,
    }


def test_a_look_on_a_persons_token_names_the_five_minutes_it_is_counted_over(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    from agent.common.image_view_budget import remaining_views_text
    from agent.common.image_view_budget import try_consume_image_view

    seen: list[Any] = []

    async def look(value: _SearchInput) -> Any:
        seen.extend([try_consume_image_view("region"), remaining_views_text()])
        return "a page"

    monkeypatch.setattr(fake_function, "ainvoke", look)
    spent = {"looks": 0, "pages": 0, "sheets": 0, "regions": 0, "period": "five_minutes"}

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}, "look_budget": spent}, _headers())

    assert seen == [True, "11 looks left in these 5 minutes (4 of them whole pages, 3 contact sheets)."]
    assert response.json()["look_budget"] == {
        "looks": 1,
        "pages": 0,
        "sheets": 0,
        "regions": 0,
        "period": "five_minutes",
        "looks_left": 11,
        "pages_left": 4,
        "sheets_left": 3,
    }


def test_a_spent_budget_refuses_the_look_whoever_calls(
    client: TestClient, fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch
):
    from agent.common.image_view_budget import try_consume_image_view

    seen: list[bool] = []

    async def look(value: _SearchInput) -> Any:
        seen.append(try_consume_image_view("region"))
        return "a page"

    monkeypatch.setattr(fake_function, "ainvoke", look)
    spent = {"looks": 12, "pages": 4, "sheets": 0, "regions": 8}

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}, "look_budget": spent}, _headers())

    assert seen == [False]
    assert response.json()["look_budget"]["looks"] == 12


def test_a_read_the_door_does_not_count_answers_no_look_budget(client: TestClient, fake_function: _FakeFunction):
    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}}, _headers())

    assert "look_budget" not in response.json()


def _licensed_hit() -> GroundingHit:
    from agent.common.licensed_text import LicenceTerms

    return GroundingHit(
        citation_key="ÖNORM B 1600 4.2",
        file_name="B1600.pdf",
        page=12,
        shelf=Shelf.OFFICE_SHELF,
        collection="office_norms",
        doc_class="norm",
        display_title="ÖNORM B 1600",
        folder_path="Normen",
        clause="4.2",
        score=0.8,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body="Die lichte Durchgangsbreite beträgt mindestens 90 cm.",
        licence=LicenceTerms(licence_class="licensed", ai_processing=True, quote_max_chars=20),
    )


def _law_hit(title: str) -> GroundingHit:
    return GroundingHit(
        citation_key=f"§ 1 {title}",
        file_name=title,
        page=None,
        shelf=Shelf.BASE,
        collection="ris_lrnoe",
        doc_class="law",
        display_title=title,
        folder_path=None,
        clause="§ 1",
        score=0.9,
        content_type="text",
        provenance=None,
        stored_image_index=None,
        status_note=None,
        body="Text",
        public_url=None,
        revision=SourceRevision(date="2025-01-01"),
        work_id="work_1",
    )


@pytest.fixture
def licensed_search(fake_function: _FakeFunction, monkeypatch: pytest.MonkeyPatch) -> list[str]:
    from agent.common.licensed_text import licensed_body

    bodies: list[str] = []

    async def search(value: _SearchInput) -> Any:
        hit = _licensed_hit()
        bodies.append(licensed_body(hit.body, hit.licence))
        block = GroundingBlock(preamble="", degraded_banner="", hits=(hit,), lanes=(), tool="knowledge_search")
        return render_grounding_block(block)

    monkeypatch.setattr(fake_function, "ainvoke", search)
    return bodies


def _licensed_sources(response: Any) -> list[str | None]:
    return [source.get("licensedText") for source in response.json()["sources"]]


def test_licensed_text_reaches_a_turn_whose_signed_decision_allows_it_when_the_door_asks(
    client: TestClient, licensed_search: list[str]
):
    decided = _decided(may={"features": {"deepResearch": False, "tasks": False, "licensedText": True}})

    response = _post(
        client, "knowledge_search", {"arguments": {"query": "x"}, "licensed_text": True}, {**_headers(), **decided}
    )

    assert licensed_search[0].startswith("⟦licensed:")
    assert _licensed_sources(response) == ["Die lichte Durchgangsbreite beträgt mindestens 90 cm."]
    assert response.json()["sources"][0]["text"] == "Die lichte Durchgang"


@pytest.mark.parametrize(
    ("asked", "features"),
    [
        (True, {"deepResearch": False, "tasks": False}),
        (False, {"deepResearch": False, "tasks": False, "licensedText": True}),
    ],
)
def test_a_turn_without_the_decision_or_without_the_doors_ask_gets_the_withheld_note(
    client: TestClient, licensed_search: list[str], asked: bool, features: dict[str, bool]
):
    from agent.common.licensed_text import WITHHELD_NOTE

    decided = _decided(may={"features": features})

    response = _post(
        client, "knowledge_search", {"arguments": {"query": "x"}, "licensed_text": asked}, {**_headers(), **decided}
    )

    assert licensed_search == [WITHHELD_NOTE]
    assert _licensed_sources(response) == [None]


def test_a_persons_token_never_gets_licensed_text(client: TestClient, licensed_search: list[str]):
    from agent.common.licensed_text import WITHHELD_NOTE

    response = _post(client, "knowledge_search", {"arguments": {"query": "x"}, "licensed_text": True}, _headers())

    assert licensed_search == [WITHHELD_NOTE]
    assert _licensed_sources(response) == [None]


def _law_client(monkeypatch: pytest.MonkeyPatch, answer: Any, tool: str = "law_lookup") -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    function = _FakeFunction()
    function.input_schema = _LawInput
    function.ainvoke = answer  # type: ignore[method-assign]
    builder = _FakeBuilder({tool: function})
    monkeypatch.setattr(internal_tools, "get_active_builder", lambda: builder)
    router = APIRouter()
    add_internal_tool_routes(router)
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


class _LawInput(BaseModel):
    question: str = ""
    instrument: str = ""
    document: str = ""
    page: int | None = None


def test_a_law_lookup_step_carries_the_question_and_the_laws_it_named(monkeypatch: pytest.MonkeyPatch, traced):
    async def answer(_value: Any) -> str:
        hits = (_law_hit("NÖ Bauordnung 2014"), _law_hit("NÖ Bauordnung 2014"), _law_hit("NÖ Raumordnungsgesetz"))
        return render_grounding_block(
            GroundingBlock(preamble="Found 3 passages:", degraded_banner="", hits=hits, lanes=(), tool="law_lookup")
        )

    client = _law_client(monkeypatch, answer)
    body = {"arguments": {"question": "Abstand zur Grundgrenze", "instrument": "NÖ BO 2014"}}
    assert _post(client, "law_lookup", body, _headers()).status_code == 200

    step = traced()["tool.law_lookup"]
    assert json.loads(step.attributes["langfuse.observation.input"]) == body["arguments"]
    assert json.loads(step.attributes["langfuse.observation.output"]) == {
        "hits": 3,
        "laws": ["NÖ Bauordnung 2014", "NÖ Raumordnungsgesetz"],
    }


def test_a_law_lookup_miss_names_its_reason_on_the_step(monkeypatch: pytest.MonkeyPatch, traced):
    async def answer(_value: Any) -> str:
        return "No RIS passage answered 'x'.\nSearched: x."

    client = _law_client(monkeypatch, answer)
    assert _post(client, "law_lookup", {"arguments": {"question": "x"}}, _headers()).status_code == 200

    output = json.loads(traced()["tool.law_lookup"].attributes["langfuse.observation.output"])
    assert output == {"hits": 0, "laws": [], "miss": "No RIS passage answered 'x'."}


def test_a_read_passage_hit_records_its_input_and_is_answered(monkeypatch: pytest.MonkeyPatch, traced):
    async def answer(_value: Any) -> str:
        return render_grounding_block(
            GroundingBlock(
                preamble="Found 1 passage:",
                degraded_banner="",
                hits=(_law_hit("OIB-RL 2"),),
                lanes=(),
                tool="read_passage",
            )
        )

    client = _law_client(monkeypatch, answer, "read_passage")
    body = {"arguments": {"document": "oib.pdf", "page": 59}}
    assert _post(client, "read_passage", body, _headers()).status_code == 200

    step = traced()["tool.read_passage"]
    assert json.loads(step.attributes["langfuse.observation.input"]) == body["arguments"]
    assert step.attributes["langfuse.trace.metadata.outcome"] == "answered"


def test_a_read_passage_miss_is_not_recorded_as_answered(monkeypatch: pytest.MonkeyPatch, traced):
    async def answer(_value: Any) -> str:
        return "oib.pdf carries no passage at S. 59."

    client = _law_client(monkeypatch, answer, "read_passage")
    body = {"arguments": {"document": "oib.pdf", "page": 59}}
    assert _post(client, "read_passage", body, _headers()).status_code == 200

    step = traced()["tool.read_passage"]
    assert step.attributes["langfuse.trace.metadata.outcome"] == "no_passage"
    assert json.loads(step.attributes["langfuse.observation.output"])["miss"].startswith("oib.pdf carries no passage")


@pytest.fixture
def working_directory(monkeypatch: pytest.MonkeyPatch) -> Any:
    from langgraph.store.memory import InMemoryStore

    from agent.tools.documents.draft_store import DraftBackend
    from agent.tools.look import draft

    store = InMemoryStore()

    async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=store, conversation_id=conversation_id)

    monkeypatch.setattr(draft, "get_draft_backend", backend)
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setenv("VLM_API_KEY", "sk-test")  # pragma: allowlist secret
    return store


@pytest.fixture
def looking(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    from agent.tools.look.register import run_look

    class _LookInput(BaseModel):
        document: str = ""
        contact_sheet: bool = False

    class _Look(_FakeFunction):
        input_schema = _LookInput

        async def ainvoke(self, value: _LookInput) -> Any:
            return await run_look(value.document, contact_sheet=value.contact_sheet)

    monkeypatch.setattr(internal_tools, "get_active_builder", lambda: _FakeBuilder({"look": _Look()}))
    return client


def _deck() -> bytes:
    import io

    import pypdfium2 as pdfium

    document = pdfium.PdfDocument.new()
    for _ in range(3):
        document.new_page(960, 540)
    kept = io.BytesIO()
    document.save(kept)
    return kept.getvalue()


DRAFT_LOOK = {"arguments": {"document": "/drafts/Deck.pdf", "contact_sheet": True}}


@pytest.mark.parametrize("project", ["proj_1", None], ids=["project-chat", "personal-chat"])
def test_a_chat_looks_at_the_deck_it_just_made(looking: TestClient, working_directory: Any, project: str | None):
    from agent.tools.documents.draft_store import draft_namespace
    from agent.tools.documents.draft_store import run_file_value

    working_directory.put(draft_namespace("s_conv_1"), "/drafts/Deck.pdf", run_file_value("/drafts/Deck.pdf", _deck()))

    mine = _post(looking, "look", DRAFT_LOOK, _headers(conversationId="s_conv_1", projectId=project)).json()["result"]
    other = _post(looking, "look", DRAFT_LOOK, _headers(conversationId="s_conv_2", projectId=project)).json()["result"]

    assert mine[0]["text"].startswith("Contact sheet of pages 1 to 3 of 3 of your draft '/drafts/Deck.pdf'")
    assert mine[1]["type"] == "image_url"
    assert other.startswith("There is no file at `/drafts/Deck.pdf`")


def test_the_conversation_does_not_outlive_the_call(looking: TestClient, working_directory: Any):
    _post(looking, "look", DRAFT_LOOK, _headers(conversationId="s_conv_1"))

    assert _post(looking, "look", DRAFT_LOOK, _headers()).json()["result"].startswith("This run belongs to no conv")


def test_a_look_that_shows_nothing_is_not_recorded_as_answered(
    looking: TestClient, working_directory: Any, traced: Any
):
    _post(looking, "look", DRAFT_LOOK, _headers(conversationId="s_conv_1"))

    step = traced()["tool.look"]
    assert step.attributes["langfuse.trace.metadata.outcome"] == "not_shown"
    assert step.attributes["langfuse.observation.level"] == "WARNING"
    assert "There is no file at" in step.attributes["langfuse.observation.status_message"]
