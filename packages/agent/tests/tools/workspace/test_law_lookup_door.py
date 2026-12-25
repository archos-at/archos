from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import pytest

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common import bff_http
from agent.common import law_gate
from agent.common.door_operations import DOOR_OPERATIONS
from agent.common.door_sources import door_sources
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.source_kinds import Shelf
from agent.common.source_records import InForceSaid
from agent.common.source_records import SourceRevision
from agent.common.tool_calls import call_corpus
from agent.tools.workspace import client
from agent.tools.workspace import register
from agent.tools.workspace.client import RECORDS_META_KEY

from .test_workspace_client import SECRET
from .test_workspace_client import _Response
from .test_workspace_client import bind
from .test_workspace_client import turn_of

BACKEND_OPERATIONS_TS = Path(__file__).resolve().parents[5] / "apps/workspace/bff/agent-api/backend-operations.ts"

HIT = GroundingHit(
    citation_key="§ 63 BO für Wien",
    file_name="§ 63 BO für Wien",
    page=None,
    shelf=Shelf.BASE,
    collection="ris_lrwien",
    doc_class="law",
    display_title="Bauordnung für Wien",
    folder_path=None,
    clause="§ 63 Abs. 1",
    score=0.91,
    content_type="text",
    provenance=None,
    stored_image_index=None,
    status_note=None,
    body="Die Bauwerber haben dem Ansuchen um Baubewilligung beizulegen ...",
    public_url="https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006",
    revision=SourceRevision(date="2025-06-30", in_force_said=InForceSaid(on="2026-12-18", in_force=True)),
    work_id="work-bo-wien",
    edition_id="edition-2025",
)

DOOR_TEXT = (
    "Found 1 relevant passage(s) in 1 document(s):\n"
    "\n"
    "## Bauordnung für Wien\n"
    "\n"
    "### [1] § 63 Abs. 1 · `§ 63 BO für Wien`\n"
    "<document_content>\n"
    "Die Bauwerber haben dem Ansuchen um Baubewilligung beizulegen ...\n"
    "</document_content>"
)


def _answer(text: str, sources: list[dict[str, Any]]) -> str:
    return json.dumps(
        {
            "jsonrpc": "2.0",
            "id": 1,
            "result": {
                "content": [{"type": "text", "text": text}],
                "_meta": {RECORDS_META_KEY: {"sources": sources}},
            },
        }
    )


@pytest.fixture
def door(monkeypatch: pytest.MonkeyPatch) -> dict[str, Any]:
    seen: dict[str, Any] = {"answer": _answer(DOOR_TEXT, door_sources([HIT]))}

    def _open(request: Any, timeout: float) -> _Response:
        seen["request"], seen["timeout"] = request, timeout
        return _Response(seen["answer"])

    monkeypatch.setattr(bff_http._opener, "open", _open)
    monkeypatch.setattr(law_gate, "law_sources_withheld", lambda **_: frozenset())
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setenv("FRONTEND_INTERNAL_URL", "http://bff.test/")
    bind(monkeypatch, turn_of("anna"))
    return seen


async def _ask(**arguments: Any) -> tuple[str, Any, list[Any]]:
    token = begin_grounding_capture()
    try:
        text = await register.call_operation("law-lookup", arguments)
        found = get_grounding_block(text)
        return text, found, extract_sources_from_tool_result("law_lookup", text)
    finally:
        end_grounding_capture(token)


async def test_law_lookup_asks_the_door_and_gets_its_text_and_its_sources(door) -> None:
    text, block, entries = await _ask(instrument="BO für Wien", provisions=["§ 63"], conclusion="Beilagen")

    sent = json.loads(door["request"].data)
    assert sent["params"] == {
        "name": "call-operation",
        "arguments": {
            "name": "law-lookup",
            "input": {"instrument": "BO für Wien", "provisions": ["§ 63"]},
        },
    }
    assert text == DOOR_TEXT
    assert block is not None and block.hits == (HIT,)
    [entry] = entries
    assert (entry.citation_key, entry.clause, entry.work_id, entry.edition_id) == (
        "§ 63 BO für Wien",
        "§ 63 Abs. 1",
        "work-bo-wien",
        "edition-2025",
    )
    assert (entry.public_url, entry.revision_date) == (HIT.public_url, "2025-06-30")
    assert entry.chunk_text == HIT.body


async def test_a_law_this_turn_does_not_read_is_refused_before_the_door(door, monkeypatch) -> None:
    monkeypatch.setattr(law_gate, "law_sources_withheld", lambda **_: frozenset({"ris"}))

    text = await register.call_operation("law-lookup", {"instrument": "BO für Wien", "provisions": ["§ 63"]})

    assert text.startswith("Not executed:")
    assert "request" not in door


async def test_a_miss_is_the_doors_text_with_nothing_to_cite(door) -> None:
    miss = "No RIS passage answered 'BO für Wien'.\nRetry once with jurisdiction='Wien'."
    door["answer"] = _answer(miss, [])

    text, block, _entries = await _ask(instrument="BO für Wien", provisions=["§ 63"])

    assert text == miss
    assert block is None


async def test_the_client_waits_longer_than_the_door_waits_for_the_backend(door) -> None:
    await _ask(instrument="BO für Wien", provisions=["§ 63"])

    backend_ms = int(re.search(r"BACKEND_TOOL_TIMEOUT_MS = ([\d_]+)", BACKEND_OPERATIONS_TS.read_text()).group(1))
    assert client.BACKEND_READ_TIMEOUT_SECONDS * 1000 == backend_ms
    assert door["timeout"] == client.REQUEST_TIMEOUT_SECONDS > client.BACKEND_READ_TIMEOUT_SECONDS


def test_the_person_sees_a_law_search_as_before() -> None:
    member = DOOR_OPERATIONS["law-lookup"]

    assert member is not None and member.status is None and member.step == "ris"
    assert call_corpus("law_lookup", {}) == "ris"
