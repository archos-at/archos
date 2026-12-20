from __future__ import annotations

from knowledge_layer.search.table_rows import ROWS_SHOWN
from knowledge_layer.search.table_rows import fitted_table

from agent.common.change_marks import marked_text
from agent.common.change_marks import stored_marks
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType

CAPTION = "Tabelle 1b: Allgemeine Anforderungen an das Brandverhalten und den Feuerwiderstand von Bauteilen"
HEADER = "| Bauteil | GK 3 | GK 4 |\n|---|---|---|"
FILLER = "\n".join(f"| 9.{row} Brandschutzklappen in Lüftungsleitungen | EI 30 | EI 60 |" for row in range(120))
NOTES = "(1) Gilt nicht für Kellergeschoße.\n(2) Bei Garagen gilt Tabelle 3."


def _table(rows: str, marks: list[dict] | None = None) -> Chunk:
    content = f"{CAPTION}\n\n{HEADER}\n{rows}\n{FILLER}\n\n{NOTES}"
    metadata = {"clause_id": "Tabelle 1b", "clause_path": CAPTION, "document_id": "doc-2"}
    if marks is not None:
        metadata["change_marks"] = marks
    return Chunk(
        chunk_id="Tabelle 1b",
        content=content,
        score=0.8,
        file_name="oib-rl-2-2023.pdf",
        page_number=8,
        display_citation="oib-rl-2-2023.pdf, p.8",
        content_type=ContentType.TABLE,
        metadata=metadata,
    )


ROWS = "\n".join(
    (
        "| 1 Tragende Bauteile | R 60 | R 90 |",
        "| 2 Trennwände | REI 60 | REI 90 |",
        "| 3 Decken (2) | REI 60 | REI 90 |",
        "| 3.1 über Garagen | REI 90 | REI 90 |",
        "| 4 Brandabschnitte | max. 1.600 m² | max. 1.200 m² (1) |",
    )
)


def test_a_table_the_question_names_by_number_prints_whole():
    table = _table(ROWS)

    assert fitted_table(table, "Was steht in Tabelle 1b?") is table


def test_a_long_table_keeps_the_rows_a_word_of_the_question_names_as_a_stem_or_compound():
    asked = "Welche Feuerwiderstandsklasse brauchen Decken über der Tiefgarage in GK 4?"

    shown = fitted_table(_table(ROWS), asked).content

    assert "| 3 Decken (2) |" in shown and "| 3.1 über Garagen |" in shown
    assert "Tragende" not in shown and "Brandschutzklappen" not in shown
    assert "(2) Bei Garagen gilt Tabelle 3." in shown and "(1) Gilt nicht" not in shown


def test_a_long_table_no_row_of_which_the_question_names_keeps_its_header_and_notes():
    fitted = fitted_table(_table(ROWS), "Wie hoch muss das Geländer sein?")

    assert fitted.content == f"{CAPTION}\n\n{HEADER}\n\n{NOTES}"
    assert fitted.metadata[ROWS_SHOWN] == "0 of 125"


def test_a_change_mark_stays_on_its_text_in_a_row_that_is_kept():
    content = _table(ROWS).content
    start = content.index("max. 1.600")
    marks = [{"start": start, "end": start + len("max. 1.600 m²"), "kind": "content"}]

    fitted = fitted_table(_table(ROWS, marks), "Wie groß darf ein Brandabschnitt sein?")

    assert "| 4 Brandabschnitte | [+max. 1.600 m²+] | max. 1.200 m² (1) |" in marked_text(
        fitted.content, stored_marks(fitted.metadata)
    )


def test_an_unnumbered_row_is_not_taken_for_the_numbered_row_of_its_line():
    rows = "\n".join(("| Sprinkleranlage | – | erforderlich |", "| 1 Tragende Bauteile | R 60 | R 90 |"))

    shown = fitted_table(_table(f"{rows}\n{ROWS}"), "Brauche ich eine Sprinkleranlage?").content

    assert "| Sprinkleranlage | – | erforderlich |" in shown
    assert "Tragende" not in shown and "Brandabschnitte" not in shown and "(1) Gilt nicht" not in shown
