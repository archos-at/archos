from __future__ import annotations

from agent.citations.extraction import extract_sources_from_tool_result
from agent.common.grounding_block import GroundingBlock
from agent.common.grounding_block import GroundingHit
from agent.common.grounding_block import render_grounding_block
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


def _block(hits: tuple[GroundingHit, ...], *, shared: bool) -> GroundingBlock:
    return GroundingBlock(
        preamble="Read passages:", degraded_banner="", hits=hits, lanes=(), tool="read_passage", shared_header=shared
    )


def test_a_shared_header_prints_the_document_facts_once() -> None:
    text = render_grounding_block(_block((_hit(3), _hit(4), _hit(5)), shared=True))
    assert text.count("Source: OIB-Richtlinie 2") == 1
    assert text.count("Rechtlicher Hinweis:") == 1
    assert text.count(f"Rechtlicher Hinweis: {NOTE}") == 1
    assert text.count("Document-ID: doc-1") == 1
    assert text.count("Citation: ") == 3
    assert "Relevance Score" not in text
    assert "Citation: oib-rl_2.pdf#p4" in text


def test_a_shared_header_is_shorter_than_repeating_it() -> None:
    hits = tuple(_hit(page) for page in range(3, 9))
    assert (
        len(render_grounding_block(_block(hits, shared=True)))
        < len(render_grounding_block(_block(hits, shared=False))) * 0.7
    )


def test_a_fact_that_differs_stays_on_its_passage() -> None:
    other = _hit(4, status_note="anders")
    text = render_grounding_block(_block((_hit(3), other), shared=True))
    assert text.count("Rechtlicher Hinweis:") == 2


def test_a_replayed_shared_header_keeps_every_citation_and_fact() -> None:
    text = render_grounding_block(_block((_hit(3), _hit(4)), shared=True))
    entries = extract_sources_from_tool_result("read_passage", f"{text} ")
    assert [entry.citation_key for entry in entries] == ["oib-rl_2.pdf#p3", "oib-rl_2.pdf#p4"]
    assert {entry.title for entry in entries} == {"OIB-Richtlinie 2, Ausgabe Mai 2023"}
    assert {entry.collection for entry in entries} == {"base_at"}
    assert {entry.document_id for entry in entries} == {"doc-1"}
    assert [entry.chunk_text for entry in entries] == ["Text of page 3.", "Text of page 4."]
    assert [entry.clause for entry in entries] == ["3.3", "3.4"]
