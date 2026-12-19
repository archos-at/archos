from __future__ import annotations

from agent.common.change_marks import ChangeMark
from agent.common.change_marks import marked_text
from agent.common.change_marks import stored_marks
from agent.common.change_marks import trimmed
from agent.common.change_marks import without_markers
from agent.common.figure_lettering import without_lettering
from agent.common.grounding_block import GroundingHit
from agent.common.licensed_text import LicenceTerms
from agent.common.passage_print import printed_passages
from agent.common.source_kinds import Shelf

TEXT = "Die Anforderungen gelten für Gebäude, wobei Wechselwirkungen zählen. Neu."


def _marks(*runs: tuple[str, str]) -> tuple[ChangeMark, ...]:
    return tuple(ChangeMark(TEXT.index(run), TEXT.index(run) + len(run), kind) for run, kind in runs)


def test_a_marked_run_is_bracketed_by_its_kind_and_the_brackets_come_off_again():
    marks = _marks((", wobei Wechselwirkungen zählen", "content"), ("Neu", "editorial"))
    marked = marked_text(TEXT, marks)
    assert marked == "Die Anforderungen gelten für Gebäude[+, wobei Wechselwirkungen zählen+]. [~Neu~]."
    assert without_markers(marked) == TEXT


def test_a_marked_run_that_prints_no_text_is_dropped():
    blank = ChangeMark(TEXT.index(" Neu"), TEXT.index(" Neu") + 1, "content")
    assert marked_text(TEXT, (blank, ChangeMark(len(TEXT), len(TEXT) + 4, "editorial"))) == TEXT


def test_stored_marks_say_whether_the_passage_was_read_for_them():
    assert stored_marks({}) is None
    assert stored_marks({"change_marks": []}) == ()
    assert (
        stored_marks({"change_marks": [{"start": 3, "end": 1, "kind": "content"}, {"start": 0, "end": 2, "kind": "x"}]})
        == ()
    )


def test_a_trimmed_overlap_moves_the_marks_after_it_and_cuts_those_inside():
    marks = (ChangeMark(2, 4, "content"), ChangeMark(8, 14, "content"), ChangeMark(20, 25, "editorial"))
    assert trimmed(marks, 5, 5) == [
        {"start": 2, "end": 4, "kind": "content"},
        {"start": 5, "end": 9, "kind": "content"},
        {"start": 15, "end": 20, "kind": "editorial"},
    ]


def _hit(**overrides) -> GroundingHit:
    fields = {
        "citation_key": "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf, p.4",
        "file_name": "aenderungen_oib-rl_2_ausgabe_mai_2023.pdf",
        "page": 4,
        "shelf": Shelf.BASE,
        "collection": "base_at",
        "doc_class": "oib_amendment",
        "display_title": "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023",
        "folder_path": None,
        "clause": "0",
        "score": 0.5,
        "content_type": "text",
        "provenance": None,
        "stored_image_index": None,
        "status_note": None,
        "body": "Gebäude[+, wobei Wechselwirkungen zählen+].",
        "document_id": "doc-9",
    }
    return GroundingHit(**{**fields, **overrides})


def test_a_marked_change_list_says_what_its_marks_mean_and_how_to_read_only_them():
    printed = "\n".join(printed_passages([_hit(marked_against="Ausgabe April 2019")]))
    assert "> Gebäude[+, wobei Wechselwirkungen zählen+]." in printed
    assert "Changes against Ausgabe April 2019 are marked" in printed
    assert 'call-operation {"name":"passage-read","input":{"document":"doc-9","changes":true}}' in printed
    assert "not marked where it binds" not in printed
    assert "a change list against Ausgabe April 2019, not law" in printed
    assert "marks are not in this text" not in printed


def test_a_change_list_read_without_marks_says_its_marks_are_not_in_the_text():
    printed = "\n".join(printed_passages([_hit(body="Gebäude, wobei Wechselwirkungen zählen.")]))
    assert "marks are not in this text" in printed
    assert "are marked:" not in printed and '"changes":true' not in printed


def test_a_change_list_prints_one_header_and_names_the_passage_whose_colours_were_not_read():
    marked = _hit(marked_against="Ausgabe April 2019")
    table = _hit(body="| GK 5 | REI 90 |", page=28, clause="Tabelle 2b", citation_key="t, p.28")
    printed = "\n".join(printed_passages([marked, table]))
    assert printed.count('document doc-9 "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"') == 1
    assert "marks are not in this text" not in printed
    assert "(not read for marks: the colours of this passage could not be read" in printed


def test_change_markers_in_short_lines_are_not_figure_lettering():
    runs = ["[~Versammlungsstätten~]", "[+bei Bereichen+]", "[~In Versammlungsräumen darf die~]", "[~In~]", "[~darf~]"]
    body = "\n[…]\n".join([*runs, "[~nicht unterschreiten~]", "[~Stühle~]", "[~müssen~]"])
    assert without_lettering(body) == (body, False)


def test_a_licensed_passage_not_read_for_marks_says_so_like_any_other():
    marked = _hit(marked_against="Ausgabe April 2019")
    terms = LicenceTerms(licence_class="licensed", quote_max_chars=400, ai_processing=True)
    table = _hit(body="| GK 5 | REI 90 |", page=28, clause="Tabelle 2b", citation_key="t, p.28", licence=terms)
    printed = "\n".join(printed_passages([marked, table]))
    assert "(not read for marks: the colours of this passage could not be read" in printed


def test_a_drawing_of_a_change_list_gets_no_note_that_its_colours_were_not_read():
    marked = _hit(marked_against="Ausgabe April 2019")
    drawing = _hit(body="[DRAWING from page 18] Linienzeichnung", page=18, clause=None, content_type="drawing")
    printed = "\n".join(printed_passages([marked, drawing]))
    assert printed.count('document doc-9 "Änderungen zu OIB-Richtlinie 2, Ausgabe Mai 2023"') == 1
    assert "not read for marks" not in printed


def test_change_lists_of_one_answer_say_what_their_marks_mean_once():
    other = {
        "display_title": "Änderungen zu OIB-Richtlinie 2 – Leitfaden, Ausgabe Mai 2023",
        "file_name": "aenderungen_oib-rl_2_leitfaden_ausgabe_mai_2023.pdf",
        "document_id": "doc-8",
    }
    hits = [_hit(marked_against="Ausgabe April 2019"), _hit(marked_against="Ausgabe April 2019", **other)]
    printed = "\n".join(printed_passages(hits))
    assert printed.count("[+…+] in content") == 1
    assert 'call-operation {"name":"passage-read","input":{"document":"doc-8","changes":true}}' in printed
