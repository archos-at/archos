from __future__ import annotations

from knowledge_layer.search.chunk_noise import hollow_last
from knowledge_layer.search.chunk_noise import is_hollow_chunk

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


def _chunk(chunk_id: str, content: str, *, content_type=ContentType.TEXT, chunking: str = "clause") -> Chunk:
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=0.4,
        file_name="doc.pdf",
        page_number=1,
        display_citation="doc.pdf, p.1",
        content_type=content_type,
        metadata={"chunking": chunking},
    )


BREADCRUMB = _chunk("crumb", "OIB-RICHTLINIEN › OIB-330-004/23 MAI 2023")
HEADING_ONLY = _chunk("heading", "OIB-Richtlinie 2 — Brandschutz\n2 Allgemeine Anforderungen › 2.2 Feuerwiderstand")
CLAUSE = _chunk("clause", "OIB-Richtlinie 2 — Brandschutz\n\n0 Vorbemerkungen\nDiese Richtlinie gilt für Gebäude.")
SHORT_CLAUSE = _chunk("short", "OIB-Richtlinie 2 — Brandschutz\n\n1.1 Brandabschnitt: ein Bereich.")
TABLE = _chunk("table", "OIB-Richtlinie 2\nTabelle 2a\n\n| a | b |", content_type=ContentType.TABLE)
ONE_LINER = _chunk("one", "Die Fluchtweglänge beträgt höchstens 40 m.")
PLAIN = _chunk("plain", "Ein Absatz ohne Gliederung.", chunking="page")


class TestWhatIsHollow:
    def test_a_breadcrumb_alone_is_hollow(self):
        assert is_hollow_chunk(BREADCRUMB)

    def test_a_heading_with_no_body_is_hollow(self):
        assert is_hollow_chunk(HEADING_ONLY)

    def test_a_clause_with_a_body_is_not(self):
        assert not is_hollow_chunk(CLAUSE)

    def test_a_short_clause_with_a_body_is_not(self):
        assert not is_hollow_chunk(SHORT_CLAUSE)

    def test_a_one_line_clause_without_a_breadcrumb_is_not(self):
        assert not is_hollow_chunk(ONE_LINER)

    def test_a_table_is_never_judged(self):
        assert not is_hollow_chunk(TABLE)

    def test_a_chunk_that_is_not_clause_cut_is_not(self):
        assert not is_hollow_chunk(PLAIN)


class TestHollowLast:
    def test_hollow_chunks_follow_every_chunk_with_text_and_none_is_dropped(self):
        ordered = hollow_last([BREADCRUMB, CLAUSE, HEADING_ONLY, TABLE, SHORT_CLAUSE])

        assert [chunk.chunk_id for chunk in ordered] == ["clause", "table", "short", "crumb", "heading"]

    def test_the_order_among_the_rest_is_kept(self):
        ordered = hollow_last([TABLE, CLAUSE, PLAIN])

        assert [chunk.chunk_id for chunk in ordered] == ["table", "clause", "plain"]
