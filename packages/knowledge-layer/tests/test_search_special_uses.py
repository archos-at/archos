from __future__ import annotations

import pytest
from knowledge_layer import vector_store
from knowledge_layer.search.grounding_hits import grounding_hits
from knowledge_layer.search.special_uses import special_uses_last

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

TITLE = "OIB-Richtlinie 2 — Brandschutz"
ELDERLY = "7 Besondere Bestimmungen › 7.5 Altersheime, Altenwohnheime, Seniorenheime"
HUTS = "7 Besondere Bestimmungen › 7.9 Schutzhütten in Extremlage"
ESCAPE = "5 Flucht- und Rettungswege › 5.1 Fluchtwege"


def _clause(clause: str, path: str, text: str) -> Chunk:
    return Chunk(
        chunk_id=clause,
        content=f"{TITLE}\n{path}\n\n{clause} {text}",
        score=0.8,
        file_name="oib-rl-2-2023.pdf",
        page_number=18,
        display_citation="oib-rl-2-2023.pdf, p.18",
        content_type=ContentType.TEXT,
        metadata={
            "chunking": "clause",
            "clause_id": clause,
            "clause_path": f"{path} › {clause} {text[:40]}",
            "collection": "base_corpus",
            "shelf": "base",
            "document_id": "doc-2",
        },
    )


ONE_ESCAPE = _clause("7.5.4", ELDERLY, "Ein einziger Fluchtweg ist nur zulässig bei nicht mehr als 60 Bewohnern.")
STAIRWELL = _clause("5.1.1", ESCAPE, "Von jeder Stelle muss ein Treppenhaus erreichbar sein.")
HUT_ROOMS = _clause("7.9.3", HUTS, "Abweichend zu Punkt 3.9.2 genügt bei Gebäuden der Gebäudeklassen 1 bis 4 REI 60.")


def test_a_special_use_the_question_does_not_name_ranks_after_the_rest():
    asked = "Wohnbau GK 5 mit nur einem Treppenhaus als einzigem Fluchtweg"

    assert special_uses_last([ONE_ESCAPE, STAIRWELL], asked) == [STAIRWELL, ONE_ESCAPE]


def test_a_question_that_names_the_use_keeps_its_rank():
    asked = "Altersheim mit nur einem Fluchtweg"

    assert special_uses_last([ONE_ESCAPE, STAIRWELL], asked) == [ONE_ESCAPE, STAIRWELL]


@pytest.fixture
def no_lookups(monkeypatch):
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f, **_k: {})
    monkeypatch.setattr(vector_store, "document_page_texts", lambda *_a: [])


def test_a_clause_prints_under_the_heading_of_its_use(no_lookups):
    from agent.common.passage_print import printed_passages

    [hit] = grounding_hits([HUT_ROOMS])
    text = "\n".join(printed_passages((hit,)))

    assert f"> {HUTS}\n>\n> 7.9.3 Abweichend zu Punkt 3.9.2" in text
    assert TITLE not in text
