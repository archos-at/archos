from __future__ import annotations

from knowledge_layer.search.chunk_noise import hollow_last
from knowledge_layer.search.chunk_noise import is_hollow_chunk

from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType


def _chunk(
    chunk_id: str, content: str, *, content_type=ContentType.TEXT, chunking: str | None = "clause", shelf: str = "base"
) -> Chunk:
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=0.4,
        file_name="doc.pdf",
        page_number=1,
        display_citation="doc.pdf, p.1",
        content_type=content_type,
        metadata={"shelf": shelf} | ({"chunking": chunking} if chunking else {}),
    )


BREADCRUMB = _chunk("crumb", "OIB-RICHTLINIEN › OIB-330-004/23 MAI 2023")
HEADING_ONLY = _chunk("heading", "OIB-Richtlinie 2 — Brandschutz\n2 Allgemeine Anforderungen › 2.2 Feuerwiderstand")
CLAUSE = _chunk("clause", "OIB-Richtlinie 2 — Brandschutz\n\n0 Vorbemerkungen\nDiese Richtlinie gilt für Gebäude.")
SHORT_CLAUSE = _chunk("short", "OIB-Richtlinie 2 — Brandschutz\n\n1.1 Brandabschnitt: ein Bereich.")
TABLE = _chunk("table", "OIB-Richtlinie 2\nTabelle 2a\n\n| a | b |", content_type=ContentType.TABLE)
ONE_LINER = _chunk("one", "Die Fluchtweglänge beträgt höchstens 40 m.")
PLAIN = _chunk("plain", "Ein Absatz ohne Gliederung.", chunking="page")
COVER = _chunk(
    "cover",
    "RICHTLINIEN DES INSTITUTS\nFÜR PRÜFWESEN\nRICHTLINIE\n2\nBrandschutz\nPR-330.2-029/23\nMAI 2023",
    chunking=None,
)
WEB_PAGE = _chunk("web", "www.pruefwesen.example", chunking=None)
TITLE_PAGE = _chunk("title", "Erläuternde\nBemerkungen zu\nRichtlinie 2\nBrandschutz\nAusgabe: Mai 2023", chunking=None)
RUNNING_HEAD = ["Institut für Prüfwesen", "PR-330.1-006/23 Zitierte Normen und sonstige technische Regelwerke"]
HEAD_ONLY = _chunk(
    "head",
    "\n\n".join([*RUNNING_HEAD, "Zitierte Normen und sonstige technische Regelwerke Ausgabe Mai 2023 Rev. 1"]),
    chunking=None,
)
FURNITURE = frozenset(
    {
        "institut für prüfwesen",
        "pr-#.#-#/# zitierte normen und sonstige technische regelwerke",
        "zitierte normen und sonstige technische regelwerke ausgabe mai # rev. #",
    }
)
PAGE_OF_TEXT = _chunk("page", "Allgemeines\nDie Bemerkungen gelten als konsolidierte Fassung.", chunking=None)
VALUE_LIST = _chunk(
    "values",
    "\n".join(f"U{part},zul = 0,{part} W/m²K Bauteil {part} gegen Außenluft" for part in range(30, 60)),
    chunking=None,
)
OFFICE_COVER = _chunk("office", "BRANDSCHUTZKONZEPT\nNeubau Wohnanlage\nMärz 2024", chunking=None, shelf="project")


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


class TestWhatIsABarePage:
    def test_a_cover_is_hollow(self):
        assert is_hollow_chunk(COVER)

    def test_a_page_with_only_a_web_address_is_hollow(self):
        assert is_hollow_chunk(WEB_PAGE)

    def test_a_title_page_is_hollow(self):
        assert is_hollow_chunk(TITLE_PAGE)

    def test_a_page_of_only_its_running_head_and_footer_is_hollow_once_the_documents_furniture_is_known(self):
        assert is_hollow_chunk(HEAD_ONLY, FURNITURE)

    def test_a_page_with_a_sentence_is_not(self):
        assert not is_hollow_chunk(PAGE_OF_TEXT, FURNITURE)

    def test_a_long_page_of_values_without_a_sentence_is_not(self):
        assert not is_hollow_chunk(VALUE_LIST)

    def test_a_bare_page_of_an_office_document_is_not_judged(self):
        assert not is_hollow_chunk(OFFICE_COVER)


class TestHollowLast:
    def test_hollow_chunks_follow_every_chunk_with_text_and_none_is_dropped(self):
        ordered = hollow_last([BREADCRUMB, CLAUSE, HEADING_ONLY, TABLE, SHORT_CLAUSE])

        assert [chunk.chunk_id for chunk in ordered] == ["clause", "table", "short", "crumb", "heading"]

    def test_the_order_among_the_rest_is_kept(self):
        ordered = hollow_last([TABLE, CLAUSE, PLAIN])

        assert [chunk.chunk_id for chunk in ordered] == ["table", "clause", "plain"]

    def test_a_bare_page_follows_every_real_passage(self):
        ordered = hollow_last([COVER, HEAD_ONLY, PAGE_OF_TEXT, ONE_LINER])

        assert [chunk.chunk_id for chunk in ordered] == ["head", "page", "one", "cover"]

    def test_the_documents_furniture_puts_a_running_head_page_last(self):
        head_only = HEAD_ONLY.model_copy(
            update={"metadata": {**HEAD_ONLY.metadata, "collection": "c", "document_id": "d"}}
        )

        ordered = hollow_last([head_only, PAGE_OF_TEXT], {("c", "d"): FURNITURE})

        assert [chunk.chunk_id for chunk in ordered] == ["page", "head"]
