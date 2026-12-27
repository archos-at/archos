from __future__ import annotations

from knowledge_layer.search.passage_pieces import in_reading_order

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


def _piece(name: str, clause: str, page: int, page_end: int | None = None, kind=ContentType.TEXT) -> Chunk:
    return Chunk(
        chunk_id=name,
        content=name,
        score=0.5,
        file_name="erlaeuterungen.pdf",
        page_number=page,
        display_citation=f"erlaeuterungen.pdf, p.{page}",
        content_type=kind,
        metadata={"clause_id": clause, "document_id": "doc-e", "page_end": str(page_end or page)},
    )


def test_the_pieces_of_one_passage_stand_together_in_reading_order_at_the_best_ones_place():
    middle, last, first = _piece("b", "5.1.3", 42, 43), _piece("c", "5.1.3", 43, 44), _piece("a", "5.1.3", 42)
    other = _piece("x", "5.1.1", 39)

    shown = in_reading_order([middle, other, last, first])

    assert [chunk.chunk_id for chunk in shown] == ["a", "b", "c", "x"]


def test_tables_keep_their_rank():
    table, text = _piece("t", "Tabelle 2b", 29, kind=ContentType.TABLE), _piece("p", "Tabelle 2b", 28)

    assert in_reading_order([table, text]) == [table, text]


def test_a_table_ranked_below_its_clauses_text_follows_that_text():
    lead, start = _piece("b", "7.1.4", 16), _piece("a", "7.1.4", 15)
    table, other = _piece("t", "7.1.4", 16, kind=ContentType.TABLE), _piece("x", "5.1.1", 39)

    shown = in_reading_order([lead, other, table, start])

    assert [chunk.chunk_id for chunk in shown] == ["a", "b", "t", "x"]
