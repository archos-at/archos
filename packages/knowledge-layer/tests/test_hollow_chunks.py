from __future__ import annotations

from knowledge_layer.search.chunk_noise import is_hollow_chunk
from knowledge_layer.search.chunk_noise import readable_and_hollow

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


def _clause(chunk_id: str, content: str, clause: str, title: str, **metadata) -> Chunk:
    chunk = _chunk(chunk_id, content)
    return chunk.model_copy(
        update={"metadata": {**chunk.metadata, "clause_id": clause, "clause_title": title, **metadata}}
    )


GUIDE = "Richtlinie 2.2 — Brandschutz bei Garagen"
SECTION = _clause(
    "section", f"{GUIDE}\n\n10 Ladestationen für Elektrofahrzeuge", "10", "Ladestationen für Elektrofahrzeuge"
)
NOTE_HEADING = _clause(
    "note-heading",
    f"{GUIDE}\n10 Ladestationen\n\nZu Punkt 10.2: Garagen und Parkdecks",
    "10.2",
    "Garagen und Parkdecks",
)
NOTE = _clause(
    "note",
    f"{GUIDE}\n\nZu Punkt 10: Ladestationen\nIm Zuge der Zielvorgaben ist eine Regelung notwendig geworden.",
    "10",
    "Ladestationen",
)
ONE_SENTENCE_RULE = _clause(
    "one-rule",
    f"{GUIDE}\n5 Fluchtwege\n\n5.1.3 Zwischen Treppenhäusern und Gängen sind Türen gemäß Tabelle 2a anzuordnen.",
    "5.1.3",
    "Zwischen Treppenhäusern und Gängen sind Türen gemäß Tabelle 2a anzuordnen.",
)
MARKED_HEADING = _clause(
    "marked",
    f"{GUIDE}\n\n3.13 Photovoltaikanlagen auf Dächern",
    "3.13",
    "Photovoltaikanlagen auf Dächern",
    change_marks=[{"kind": "content", "start": 0, "end": 10}],
)
CAPTIONS = _clause(
    "captions",
    "Tabelle 2a: Anforderungen an Treppenhäuser im Verlauf\ndes einzigen Fluchtweges in Gebäuden der\n"
    "Gebäudeklassen 2, 3 und 4\nTabelle 3: Anforderungen an Treppenhäuser gemäß Punkt 5.1.1 c)",
    "12",
    "Bauführungen im Bestand",
)
CAPTIONS_AFTER_TEXT = _clause(
    "rule-and-captions",
    f"{GUIDE}\n\n12 Bauführungen im Bestand\nAbweichungen sind zulässig.\nTabelle 1a: Brandverhalten",
    "12",
    "Bauführungen im Bestand",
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


class TestWhatIsAHeadingOnly:
    def test_a_section_heading_with_nothing_under_it_is_hollow(self):
        assert is_hollow_chunk(SECTION)

    def test_a_note_that_only_names_the_clause_it_is_on_is_hollow(self):
        assert is_hollow_chunk(NOTE_HEADING)

    def test_a_note_with_text_under_its_heading_is_not(self):
        assert not is_hollow_chunk(NOTE)

    def test_a_rule_of_one_sentence_is_not(self):
        assert not is_hollow_chunk(ONE_SENTENCE_RULE)

    def test_a_heading_a_change_list_marks_is_not(self):
        assert not is_hollow_chunk(MARKED_HEADING)

    def test_a_list_of_table_captions_is_hollow(self):
        assert is_hollow_chunk(CAPTIONS)

    def test_captions_after_the_text_of_a_clause_are_not(self):
        assert not is_hollow_chunk(CAPTIONS_AFTER_TEXT)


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


def _ids(chunks) -> list[str]:
    return [chunk.chunk_id for chunk in chunks]


class TestReadableAndHollow:
    def test_hollow_chunks_come_apart_from_those_with_text_and_none_is_dropped(self):
        readable, hollow = readable_and_hollow([BREADCRUMB, CLAUSE, HEADING_ONLY, TABLE, SHORT_CLAUSE])

        assert _ids(readable) == ["clause", "table", "short"]
        assert _ids(hollow) == ["crumb", "heading"]

    def test_the_order_among_the_rest_is_kept(self):
        readable, hollow = readable_and_hollow([TABLE, CLAUSE, PLAIN])

        assert _ids(readable) == ["table", "clause", "plain"]
        assert hollow == []

    def test_a_bare_page_is_hollow_and_a_real_passage_is_not(self):
        readable, hollow = readable_and_hollow([COVER, HEAD_ONLY, PAGE_OF_TEXT, ONE_LINER])

        assert _ids(readable) == ["head", "page", "one"]
        assert _ids(hollow) == ["cover"]

    def test_the_documents_furniture_tells_a_running_head_page_apart(self):
        head_only = HEAD_ONLY.model_copy(
            update={"metadata": {**HEAD_ONLY.metadata, "collection": "c", "document_id": "d"}}
        )

        readable, hollow = readable_and_hollow([head_only, PAGE_OF_TEXT], {("c", "d"): FURNITURE})

        assert _ids(readable) == ["page"]
        assert _ids(hollow) == ["head"]
