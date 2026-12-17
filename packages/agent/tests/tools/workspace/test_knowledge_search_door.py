from __future__ import annotations

import json
from typing import Any

import pytest

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common import bff_http
from agent.common.action_rows import capturing_settled_rows
from agent.common.action_rows import recording_literal_searches
from agent.common.door_operations import DOOR_OPERATIONS
from agent.common.door_sources import door_sources
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.licensed_text import LicenceTerms
from agent.common.licensed_text import current_capture
from agent.common.licensed_text import passage_digest
from agent.common.retrieval_ledger import build_retrieval_ledger
from agent.common.source_kinds import Shelf
from agent.common.tool_calls import call_corpus
from agent.common.tool_declaration import declared_member
from agent.common.tool_declaration import declared_tool
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.common.turn_status import get_lane_captures
from agent.common.turn_status import retrieval_round_scope
from agent.observability.retrieval_trace import recording_step_spans
from agent.tools.workspace import register
from agent.tools.workspace.client import RECORDS_META_KEY

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import turn_of

HIT = GroundingHit(
    citation_key="OIB-RL 2 3.5",
    file_name="OIB-RL_2_2023.pdf",
    page=7,
    shelf=Shelf.BASE,
    collection="base_corpus",
    doc_class="oib_guideline",
    display_title="OIB-Richtlinie 2",
    folder_path="OIB",
    clause="3.5",
    score=0.9,
    content_type="text",
    provenance=None,
    stored_image_index=None,
    status_note=None,
    body="Fluchtwege müssen ins Freie führen.",
)

NORM = "Die lichte Durchgangsbreite beträgt mindestens 90 cm."

LICENSED = HIT.model_copy(
    update={
        "citation_key": "ÖNORM B 1600 4.2",
        "file_name": "B1600.pdf",
        "shelf": Shelf.OFFICE_SHELF,
        "collection": "office_norms",
        "body": NORM,
        "licence": LicenceTerms(licence_class="licensed", ai_processing=True, quote_max_chars=20),
    }
)

CORPUS_KEY = "oib-rl-2-2019-text-4a5eab72c567"

CORPUS = HIT.model_copy(update={"citation_key": f"{CORPUS_KEY}, p.7", "file_name": CORPUS_KEY})

SERVER_READ = {"name": CORPUS_KEY, "title": "OIB-Richtlinie 2", "detail": "Pkt. 3.5 p.7", "shelf": "base"}

TEXT = (
    "Found 1 passage, best first:\n"
    "\n"
    "## OIB-Richtlinie 2\n"
    "\n"
    "### [1] `OIB-RL 2 3.5`\n"
    "<document_content>\n"
    "Fluchtwege …\n"
    "</document_content>\n"
    "\n"
)

SPAN = {"name": "retrieve.knowledge_search", "input": {"query": "Fluchtweg"}, "output": {"picks": 1}}


def _answer(records: dict[str, Any], text: str = TEXT) -> str:
    return json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "result": {"content": [{"type": "text", "text": text}], "_meta": {RECORDS_META_KEY: records}},
        }
    )


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    seen: dict[str, Any] = {}

    def _open(request: Any, timeout: float) -> _Response:
        seen["request"] = request
        return _Response(seen["answer"])

    monkeypatch.setattr(bff_http._opener, "open", _open)
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return seen


async def _search(**arguments: Any) -> str:
    return await register.call_operation("knowledge-search", arguments)


async def test_the_doors_hits_are_the_turns_sources_and_every_passage_is_read(door) -> None:
    door["answer"] = _answer({"result": TEXT, "sources": door_sources([HIT]), "spans": [SPAN], "literal": []})
    token = begin_grounding_capture()
    try:
        with recording_step_spans() as spans, capturing_settled_rows() as rows:
            text = await _search(query="Fluchtweg")
        block = get_grounding_block(text)
        entries = extract_sources_from_tool_result("knowledge_search", text)
    finally:
        end_grounding_capture(token)

    sent = json.loads(door["request"].data)["params"]["arguments"]
    assert sent == {"name": "knowledge-search", "input": {"query": "Fluchtweg", "excerpts": 50}}
    assert block is not None and block.hits == (HIT,) and block.tool == "knowledge_search"
    assert [entry.citation_key for entry in entries] == ["OIB-RL 2 3.5"]
    assert spans == [SPAN]
    assert (rows[0]["verb"], rows[0]["query"]) == ("search", "Fluchtweg")


async def test_a_corpus_document_reaches_the_derivation_by_its_title(door) -> None:
    door["answer"] = _answer({"result": TEXT, "sources": door_sources([CORPUS]), "reads": [SERVER_READ]})
    lanes = begin_lane_capture()
    grounding = begin_grounding_capture()
    try:
        with retrieval_round_scope(0):
            text = await _search(query="Fluchtweg")
        block = get_grounding_block(text)
        ledger = build_retrieval_ledger([{"index": 0, "tools": ["knowledge_search"]}], get_lane_captures())
    finally:
        end_grounding_capture(grounding)
        end_lane_capture(lanes)

    assert block is not None
    assert [(source.name, source.title) for lane in block.lanes for source in lane.sources] == [
        (CORPUS_KEY, "OIB-Richtlinie 2")
    ]
    assert ledger is not None
    assert ledger[0]["docs"] == [{**SERVER_READ, "repeat": False}]


async def test_a_literal_search_is_counted_for_the_turn(door) -> None:
    door["answer"] = _answer({"result": TEXT, "sources": [], "literal": ["exact"]})

    with recording_literal_searches() as modes:
        await _search(query="REI 90", match="exact", excerpts=3)

    assert modes == ["exact"]
    assert json.loads(door["request"].data)["params"]["arguments"]["input"]["excerpts"] == 3


async def test_licensed_text_the_door_hands_a_turn_is_filed_for_the_turn_to_expand(door) -> None:
    ref = passage_digest(NORM)
    door["answer"] = _answer(
        {"sources": door_sources([LICENSED], licensed_text=True)}, text=f"--- Result 1 ---\n⟦licensed:{ref}⟧"
    )
    token = begin_grounding_capture(licensed_text=True)
    try:
        await _search(query="Durchgangsbreite")
        filed = dict(current_capture().passages)
    finally:
        end_grounding_capture(token)

    assert filed == {ref: (NORM, 20)}


async def test_a_turn_that_may_not_read_licensed_text_files_none(door) -> None:
    door["answer"] = _answer({"sources": door_sources([LICENSED], licensed_text=True)})
    token = begin_grounding_capture(licensed_text=False)
    try:
        await _search(query="Durchgangsbreite")
        filed = dict(current_capture().passages)
    finally:
        end_grounding_capture(token)

    assert filed == {}


def test_the_person_sees_a_knowledge_search_as_before() -> None:
    member = DOOR_OPERATIONS["knowledge-search"]

    assert declared_tool("knowledge_search") is None and declared_member("knowledge_search") is None
    assert member is not None and (member.status, member.step) == (None, "corpus")
    assert call_corpus("knowledge_search", {}) == "knowledge"


async def test_a_withheld_operation_is_refused_before_the_door(door, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(register, "_withheld", frozenset({"knowledge-search"}))

    text = await register.call_operation("knowledge-search", {"query": "Fluchtweg"})

    assert text.startswith("Not executed: knowledge-search is not offered to you here.")
    assert "request" not in door
