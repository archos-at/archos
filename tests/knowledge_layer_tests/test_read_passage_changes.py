from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from knowledge_layer.read_passage import ReadPassageConfig
from knowledge_layer.read_passage import read_passage
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.citations.quote_matching import normalize_for_quote_match
from agent.common.source_kinds import Shelf
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.scoping import ScopedCollection

CHANGES = "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"
TITLE = "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"
HALF_SENTENCE = ", wobei gegenseitige Wechselwirkungen zu berücksichtigen sind"
CLAUSE_0 = f"{TITLE}\n\n0 Vorbemerkungen\nDie Anforderungen gelten für Gebäude{HALF_SENTENCE}.\nSie gelten weiter."
CLAUSE_3_13 = (
    f"{TITLE}\n3 Allgemeine Anforderungen\n\n3.13 Photovoltaikanlagen auf Dächern\nDie Module müssen BROOF entsprechen."
)
CLAUSE_3_1 = f"{TITLE}\n3 Allgemeine Anforderungen\n\n3.1 Brandverhalten\nBaustoffe müssen der Tabelle entsprechen."


def _marks(text: str, *runs: tuple[str, str]) -> list[dict[str, object]]:
    return [{"start": text.index(run), "end": text.index(run) + len(run), "kind": kind} for run, kind in runs]


def _chunk(chunk_id: str, clause: str, page: int, content: str, marks: list | None, **extra) -> Chunk:
    metadata: dict[str, object] = {
        "clause_id": clause,
        "page_label": str(page),
        "chunking": "clause",
        "reading_order": page,
    }
    metadata["clause_path"] = " › ".join(
        ["3 Allgemeine Anforderungen", f"{clause} x"] if "." in clause else [f"{clause} x"]
    )
    if marks is not None:
        metadata |= {"change_marks": marks, "changes_against": "Ausgabe April 2019"}
    return Chunk(
        chunk_id=chunk_id,
        content=content,
        score=0.7,
        file_name=CHANGES,
        page_number=page,
        display_citation=f"{CHANGES}, p.{page}",
        content_type=ContentType.TEXT,
        metadata=metadata | extra,
    )


def _change_list() -> list[Chunk]:
    table = "| Gebäudeklasse | Anforderung |\n|---|---|\n| GK 5 | REI 90 |"
    return [
        _chunk("p0", "0", 4, CLAUSE_0, _marks(CLAUSE_0, (HALF_SENTENCE, "content"))),
        _chunk("p31", "3.1", 5, CLAUSE_3_1, _marks(CLAUSE_3_1, ("Tabelle", "editorial"))),
        _chunk("t31", "3.1", 5, table, None, chunking="table"),
        _chunk("p313", "3.13", 11, CLAUSE_3_13, _marks(CLAUSE_3_13, (CLAUSE_3_13.split("\n\n", 1)[1], "content"))),
    ]


class _Store:
    def __init__(self, chunks):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters):
        return SimpleNamespace(
            chunks=[chunk.model_copy(deep=True) for chunk in self.chunks], success=True, error_message=None
        )


@pytest.fixture
def chunks(monkeypatch) -> list[Chunk]:
    held = _change_list()
    store = _Store(held)

    async def _documents(collection: str):
        return [SimpleNamespace(file_name=CHANGES, display_title=TITLE, summary=None, tags=None)]

    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: store)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection("base_corpus", Shelf.BASE)],
    )
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    return held


async def _read(**kwargs) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(
        return_value=KnowledgeRetrievalConfig(collection_name="base_corpus", include_base_collection=True)
    )
    async with read_passage(ReadPassageConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**kwargs))


async def test_a_quoted_passage_of_a_change_list_shows_its_marked_text_and_says_what_unmarked_means(chunks):
    text = await _read(document=CHANGES, clause="0")
    assert f"[+{HALF_SENTENCE}+]" in text
    assert "Changes against Ausgabe April 2019 are marked: [+…+] in content, [~…~] editorial;" in text
    assert "text outside the marks is not marked, which does not prove it unchanged" in text
    assert "marks are not in this text" not in text


async def test_the_changes_of_a_change_list_come_in_one_call_as_their_marked_lines(chunks):
    text = await _read(document=CHANGES, changes=True)
    assert f"> Die Anforderungen gelten für Gebäude[+{HALF_SENTENCE}+]." in text
    assert "> [+3.13 Photovoltaikanlagen auf Dächern+]\n> [+Die Module müssen BROOF entsprechen.+]" in text
    assert "> Baustoffe müssen der [~Tabelle~] entsprechen." in text
    assert "Sie gelten weiter" not in text and "0 Vorbemerkungen" not in text
    assert "Not read for marks: 1 passage(s) (p.5); their colours could not be read" in text
    assert '"changes":true' not in text


STANDS = (
    "7.8.4 Für die Bestuhlung in Versammlungsstätten gilt:\n"
    "a) In Versammlungsräumen dürfen in einer Sitzplatzreihe, welche von zwei Seiten zugänglich ist,\n"
    "höchstens 30 Sitzplätze angeordnet werden.\n"
    "b) In Stadien und bei Bereichen im Freien dürfen in einer Sitzplatzreihe, welche von zwei Seiten\n"
    "zugänglich ist, höchstens 40 Sitzplätze angeordnet werden.\n"
    "d) In Versammlungsräumen darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen 40 cm\n"
    "nicht unterschreiten. In Stadien und bei Bereichen im Freien darf die lichte Durchgangsbreite"
)


async def test_a_short_blue_run_in_body_text_shows_on_its_line_and_is_not_figure_lettering(chunks):
    runs = (
        ("Versammlungsstätten", "editorial"),
        ("bei Bereichen", "content"),
        ("In Versammlungsräumen darf die", "editorial"),
    )
    chunks[:] = [_chunk("p784", "7.8.4", 20, STANDS, _marks(STANDS, *runs))]
    text = await _read(document=CHANGES, changes=True)
    assert "> b) In Stadien und [+bei Bereichen+] im Freien dürfen in einer Sitzplatzreihe" in text
    assert "> 7.8.4 Für die Bestuhlung in [~Versammlungsstätten~] gilt:" in text
    assert "(no text)" not in text and "figure lettering" not in text
    assert "> […]" in text and "höchstens 30 Sitzplätze" not in text


async def test_a_passage_changed_only_in_its_number_or_punctuation_returns_its_marked_span(chunks):
    renumbered, stop = "7.1.8 Garagen sind zu lüften.", "7.1.9 Stellplätze sind zu kennzeichnen."
    chunks[:] = [
        _chunk("p718", "7.1.8", 15, renumbered, _marks(renumbered, ("7.1.8", "editorial"))),
        _chunk("p719", "7.1.9", 15, stop, [{"start": len(stop) - 1, "end": len(stop), "kind": "editorial"}]),
    ]
    text = await _read(document=CHANGES, changes=True)
    assert "[~7.1.8~] Garagen sind zu lüften." in text
    assert "7.1.9 Stellplätze sind zu kennzeichnen[~.~]" in text
    assert "Changed in number or punctuation" not in text


async def test_the_changes_of_one_clause_take_its_sub_clauses_and_leave_the_rest(chunks):
    text = await _read(document=CHANGES, clause="3", changes=True)
    assert "3.13 Photovoltaikanlagen" in text and "[~Tabelle~]" in text
    assert "wobei gegenseitige" not in text


async def test_a_clause_with_no_marks_says_no_change_is_marked_and_not_that_nothing_changed(chunks):
    chunks[1:] = [_chunk("p32", "3.2", 6, CLAUSE_3_1.replace("3.1 ", "3.2 "), [])]
    text = await _read(document=CHANGES, clause="3.2", changes=True)
    assert text.startswith("No change is marked in Punkt 3.2 of ")
    assert text.endswith(" against Ausgabe April 2019.")
    assert "unchanged" not in text


async def test_a_document_read_without_marks_says_it_has_none_to_give(chunks):
    chunks[:] = [chunk.model_copy(update={"metadata": {"clause_id": chunk.metadata["clause_id"]}}) for chunk in chunks]
    text = await _read(document=CHANGES, changes=True)
    assert "carries no change marks" in text


def test_a_quote_matches_its_passage_with_or_without_the_marks():
    marked = f"Die Anforderungen gelten für Gebäude[+{HALF_SENTENCE}+]."
    plain = f"Die Anforderungen gelten für Gebäude{HALF_SENTENCE}."
    assert normalize_for_quote_match(marked) == normalize_for_quote_match(plain)


async def test_a_passage_whose_marks_print_no_text_is_not_listed(chunks):
    blank, kept = "7.8.4 Für die Bestuhlung gilt:", "7.8.5 Stühle sind zu verbinden."
    gap = blank.index(" gilt")
    chunks[:] = [
        _chunk("p784", "7.8.4", 20, blank, [{"start": gap, "end": gap + 1, "kind": "content"}]),
        _chunk("p785", "7.8.5", 20, kept, _marks(kept, ("verbinden", "content"))),
    ]
    text = await _read(document=CHANGES, changes=True)
    assert "7.8.5, p.20" in text and "[+verbinden+]" in text
    assert "7.8.4" not in text and "[+ +]" not in text


async def test_a_changed_limit_sign_is_a_content_change_not_punctuation(chunks):
    row = "| 4 Verkaufsstätten | ≤ 3.000 m² | > 3.000 m² |"
    chunks[:] = [_chunk("t6", "Tabelle 6", 34, row, _marks(row, ("≤", "content")), chunking="table")]
    text = await _read(document=CHANGES, changes=True)
    assert "> | 4 Verkaufsstätten | [+≤+] 3.000 m² | > 3.000 m² |" in text
    assert "punctuation" not in text


async def test_a_table_value_equal_to_its_clause_number_is_not_a_renumbering(chunks):
    row = "| Durchgangsbreite | 3.1 m |"
    chunks[:] = [_chunk("t31", "3.1", 5, row, _marks(row, ("3.1", "content")), chunking="table")]
    text = await _read(document=CHANGES, changes=True)
    assert "> | Durchgangsbreite | [+3.1+] m |" in text
    assert "renumbered" not in text


async def test_a_clause_whose_heading_number_alone_is_marked_keeps_its_marked_span(chunks):
    clause = "7.1.8 Garagen sind zu lüften, siehe 7.1.8 der Ausgabe davor."
    chunks[:] = [_chunk("p718", "7.1.8", 15, clause, _marks(clause, ("7.1.8", "editorial")))]
    text = await _read(document=CHANGES, changes=True)
    assert "[~7.1.8~] Garagen sind zu lüften, siehe 7.1.8 der Ausgabe davor." in text
    assert "renumbered" not in text


async def test_a_drawing_page_of_a_change_list_is_not_named_as_not_read_for_marks(chunks):
    term = "Abstellraum\nRaum zum Abstellen von Fahrrädern und Kinderwagen."
    drawing = _chunk("d18", "", 18, "[DRAWING from page 18]\n\naxonometric Abstrakte Linienzeichnung", None)
    chunks[:] = [
        _chunk("p5", "", 5, term, _marks(term, ("und Kinderwagen", "content"))),
        drawing.model_copy(update={"content_type": ContentType.DRAWING}),
    ]
    text = await _read(document=CHANGES, changes=True)
    assert "[+und Kinderwagen+]" in text
    assert "Not read for marks" not in text
