from __future__ import annotations

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.grounding_block import PASSAGE_HEADING_RE
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
from agent.common.passage_fence import unfenced
from agent.common.source_kinds import Shelf

NOTE = "OIB-RL 2 (2023); verbindlich in: Wien, Tirol"


def _hit(page: int, **overrides) -> GroundingHit:
    fields = {
        "citation_key": f"oib-rl_2.pdf#p{page}",
        "file_name": "oib-rl_2.pdf",
        "page": page,
        "shelf": Shelf.BASE,
        "collection": "base_at",
        "doc_class": "oib_guideline",
        "display_title": "OIB-Richtlinie 2, Ausgabe Mai 2023",
        "folder_path": None,
        "clause": f"3.{page}",
        "score": 0.0,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": NOTE,
        "body": f"Text of page {page}.",
        "path": "Basis/oib-rl_2.pdf",
        "document_id": "doc-1",
    }
    return GroundingHit(**{**fields, **overrides})


def _text(*hits: GroundingHit) -> str:
    return render_grounding_block(
        GroundingBlock(preamble="Read passages:", degraded_banner="", hits=hits, lanes=(), tool="read_passage")
    )


def _other(page: int) -> GroundingHit:
    return _hit(page, display_title="OIB-Richtlinie 4", document_id="doc-2", file_name="oib-rl_4.pdf")


def test_a_run_of_passages_of_one_document_states_its_facts_once() -> None:
    text = _text(_hit(3), _hit(4), _hit(5))
    assert text.count("## OIB-Richtlinie 2, Ausgabe Mai 2023\n") == 1
    assert text.count(f"Rechtlicher Hinweis: {NOTE}\n") == 1
    assert text.count("Document-ID: doc-1\n") == 1
    assert "### [2] Punkt 3.4 · p. 4 · `oib-rl_2.pdf#p4`\n" in text


def test_a_document_that_comes_back_repeats_only_its_title() -> None:
    text = _text(_hit(3), _other(1), _hit(4))
    assert text.count("## OIB-Richtlinie 2, Ausgabe Mai 2023\n") == 2
    assert text.count("Document-ID: doc-1\n") == 1


def test_two_documents_with_one_title_each_state_their_facts() -> None:
    twin = _hit(3, document_id="doc-9")
    text = _text(_hit(3), twin, _hit(4))
    assert text.count("Document-ID: doc-1\n") == 2 and text.count("Document-ID: doc-9\n") == 1
    entries = extract_sources_from_tool_result("read_passage", text)
    assert [entry.document_id for entry in entries] == ["doc-1", "doc-9", "doc-1"]


def test_every_record_has_one_heading_in_its_order() -> None:
    hits = (_hit(3), _other(1), _hit(4), _other(2))
    printed = [(match.group(1), match.group(3)) for match in unfenced(PASSAGE_HEADING_RE, _text(*hits))]
    assert printed == [(str(nth), hit.citation_key) for nth, hit in enumerate(hits, 1)]


def test_the_collection_is_named_only_where_the_access_gate_reads_it() -> None:
    restricted = "proj_haus_r0123456789ab"
    assert "Collection:" not in _text(_hit(3))
    assert f"\nCollection: {restricted}\n" in _text(_hit(3, collection=restricted))


def test_the_text_alone_gives_back_every_citation_and_fact() -> None:
    text = _text(_hit(3), _other(1), _hit(4, content_type="table", clause="Tabelle 1b", page_end=5))
    entries = extract_sources_from_tool_result("read_passage", text)
    assert [entry.citation_key for entry in entries] == ["oib-rl_2.pdf#p3", "oib-rl_2.pdf#p1", "oib-rl_2.pdf#p4"]
    assert [entry.document_id for entry in entries] == ["doc-1", "doc-2", "doc-1"]
    assert [entry.chunk_text for entry in entries] == ["Text of page 3.", "Text of page 1.", "Text of page 4."]
    assert [entry.clause for entry in entries] == ["3.3", "3.1", "Tabelle 1b"]
    assert {entry.shelf for entry in entries} == {"base"}
    assert {entry.doc_class for entry in entries} == {"oib_guideline"}
