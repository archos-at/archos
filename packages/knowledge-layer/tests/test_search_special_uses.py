from __future__ import annotations

import pytest
from knowledge_layer import vector_store
from knowledge_layer.search.grounding_hits import grounding_hits
from knowledge_layer.search.special_uses import special_uses_last

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

TITLE = "OIB-Richtlinie 2 — Brandschutz"
ELDERLY = "7 Besondere Bestimmungen › 7.5 Altersheime, Altenwohnheime, Seniorenheime"
LODGING = "7 Besondere Bestimmungen › 7.3 Beherbergungsstätten, Studentenheime"
RETAIL = "7 Besondere Bestimmungen › 7.4 Verkaufsstätten"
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
BEDS = _clause("7.3.1", LODGING, "Beherbergungsstätten mit mehr als 30 Gästebetten müssen …")
SHOP_FLOOR = _clause("7.4.2", RETAIL, "Verkaufsstätten mit einer Verkaufsfläche von mehr als 3.000 m² …")
HUT_ROOMS = _clause("7.9.3", HUTS, "Abweichend zu Punkt 3.9.2 genügt bei Gebäuden der Gebäudeklassen 1 bis 4 REI 60.")


def test_a_special_use_the_question_does_not_name_ranks_after_the_rest():
    asked = "Wohnbau GK 5 mit nur einem Treppenhaus als einzigem Fluchtweg"

    assert special_uses_last([ONE_ESCAPE, STAIRWELL], asked) == [STAIRWELL, ONE_ESCAPE]


def test_a_question_that_names_the_use_keeps_its_rank():
    asked = "Altersheim mit nur einem Fluchtweg"

    assert special_uses_last([ONE_ESCAPE, STAIRWELL], asked) == [ONE_ESCAPE, STAIRWELL]


@pytest.mark.parametrize(
    ("asked", "special"),
    [
        ("Was gilt nach Punkt 7.5.4?", ONE_ESCAPE),
        ("Wie viele Fluchtwege braucht ein Seniorenwohnheim?", ONE_ESCAPE),
        ("Altenheim mit nur einem Treppenhaus", ONE_ESCAPE),
        ("Hotel mit 40 Betten", BEDS),
        ("Fluchtwege in einem Kaufhaus", SHOP_FLOOR),
        ("Was hat sich bei den Fluchtwegen seit 2019 geändert?", ONE_ESCAPE),
    ],
)
def test_a_special_use_the_question_names_by_number_another_word_or_as_a_change_keeps_its_rank(asked, special):
    assert special_uses_last([special, STAIRWELL], asked) == [special, STAIRWELL]


def _search(query: str, top_k: int):
    from types import SimpleNamespace

    from knowledge_layer.search.ranked_search import RankedSearch

    args = SimpleNamespace(
        query=query,
        doc_class=None,
        folder=None,
        file_name=None,
        document_type=None,
        refers_to=None,
        title_contains=None,
        grouping=None,
    )
    engine = SimpleNamespace(retriever=SimpleNamespace(), config=SimpleNamespace(), reranks=False, drop_noise=False)
    return RankedSearch(engine, None, args, [], "base_corpus", (top_k, 10))


async def test_a_special_use_moves_down_inside_the_answer_and_is_never_cut_by_it():
    from agent.knowledge.schema import RetrievalResult

    escapes = [_clause(f"5.1.{at}", ESCAPE, f"Fluchtweg Regel {at}.") for at in range(2, 6)]
    ranked = [ONE_ESCAPE, STAIRWELL, *escapes]
    search = _search("Wohnbau GK 5 mit nur einem Treppenhaus als einzigem Fluchtweg", top_k=3)

    answer, _groups = await search._answer(RetrievalResult(chunks=ranked, query=search.query, backend="qdrant"), ranked)

    assert [chunk.chunk_id for chunk in answer.chunks] == ["5.1.1", "5.1.2", "7.5.4"]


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
