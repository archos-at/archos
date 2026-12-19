from __future__ import annotations

import pytest

from agent.common.figure_lettering import without_lettering

PROSE = "Die gemeinsame Fluchtweglänge darf höchstens 15 m von der Wohnungseingangstüre betragen."
CAPTION = "Abbildung 25: zu Punkt 5.1.4 – gemeinsame Fluchtwege bei Wohnungen"
LABELS = ["BE 1", "TOP 2", "Stiegenhaus", "15 m", "Gang"]


def _body(*lines: str) -> str:
    return "\n".join(lines)


def test_the_lettering_before_a_caption_goes_and_text_and_caption_stay() -> None:
    assert without_lettering(_body(PROSE, *LABELS, CAPTION, PROSE)) == (_body(PROSE, CAPTION, PROSE), True)


def test_lettering_without_a_caption_goes_only_when_it_is_broken() -> None:
    debris = ["l~_", "f'x", "--- --", "T^P 2", "BE 1", "15 m"]
    assert without_lettering(_body(PROSE, *debris, PROSE)) == (_body(PROSE, PROSE), True)
    assert without_lettering(_body(PROSE, *LABELS, "Hof", PROSE))[1] is False


def test_a_sentence_between_the_labels_stays() -> None:
    sentence = "Dieser Bereich muss von der Feuerwehr jederzeit erreichbar bleiben"
    text, changed = without_lettering(_body(PROSE, *LABELS, sentence, CAPTION))
    assert changed and sentence in text and "TOP 2" not in text


@pytest.mark.parametrize(
    "body",
    [
        _body("5.1.1 Von jeder Stelle muss erreichbar sein:", "a) ein Ausgang, oder", "b) ein Treppenhaus", CAPTION),
        _body("• Holz", "• Stahl", "• Beton", "• Ziegel", "• Glas", CAPTION),
        _body("| GK 1 | R 30 |", "| GK 2 | R 60 |", "| GK 3 | R 90 |", "| GK 4 | R 90 |", CAPTION),
        _body("§ 63.", "(1) Der Bauwerber hat vorzulegen:", "a) Baupläne", "b) entfällt", "c) die Zustimmung"),
        _body("Pos. 1", "Pos. 2", "Beton C25/30", "Stahl B550", "Dämmung 16 cm", "Putz 2 cm", "Summe 42 m²"),
        PROSE,
        "",
    ],
)
def test_lists_tables_laws_and_short_office_lines_stay_whole(body: str) -> None:
    assert without_lettering(body) == (body, False)


def test_a_caption_keeps_its_second_line_and_lettering_between_captions_goes() -> None:
    first = "Abbildung 19: zu Punkt 3.5.13 Fassadenbegrünung – Maßnahmen bei Gebäuden der GK 4 und"
    second = "Abbildung 20: zu Punkt 3.5.13 Fassadenbegrünung – Maßnahmen bei Gebäuden der GK 4 und"
    body = _body(PROSE, *LABELS, first, "GK 5 mit Steildach", second, "GK 5 mit Attika/Flachdach", "im Deckenbereich")
    third = "Abbildung 21: zu Punkt 3.5.13 Fassadenbegrünung"

    assert without_lettering(_body(body, "im Deckenbereich", third)) == (
        _body(PROSE, first, "GK 5 mit Steildach", second, "GK 5 mit Attika/Flachdach", third),
        True,
    )


def test_bare_letters_before_a_caption_are_lettering():
    text = "Die Türschließfunktion bleibt im Brandfall erhalten.\nC,\nC, C,\nAbbildung 24: zu Punkt 5.1.3 – Treppenhaus"

    kept, lettered = without_lettering(text)

    assert lettered and "C," not in kept and kept.endswith("Abbildung 24: zu Punkt 5.1.3 – Treppenhaus")


def test_only_short_lines_between_two_captions_are_lettering():
    text = (
        "Abbildung 25: zu den Punkten 5.1.4 und 5.1.5 – gemeinsame Fluchtwege bei Wohnungen\n"
        "gemeinsam 1. Fluchtweg mit Fluchtweg in der Wohnung\nund\n"
        "Abbildung 26: zu den Punkten 5.1.4 und 5.1.5 – gemeinsame Fluchtwege bei Wohnungen"
    )

    kept, lettered = without_lettering(text)

    assert lettered and "\nund\n" not in kept and "gemeinsam 1. Fluchtweg mit Fluchtweg in der Wohnung" in kept


def test_a_wrapped_caption_and_a_sentence_without_its_stop_stay_between_captions():
    wrapped = "mit mehreren Wohnungen je Geschoß und Laubengang"
    sentence = "Der zweite Fluchtweg darf über den offenen Laubengang führen"
    text = (
        "Abbildung 11: zu Punkt 3.1.1 – Bildung von Brandabschnitten in Gebäuden\n"
        f"{wrapped}\nTH\n{sentence}\nLG\n"
        "Abbildung 12: zu Punkt 3.1.1 – Bildung von Brandabschnitten in Gebäuden"
    )

    kept, lettered = without_lettering(text)

    assert lettered and "\nTH\n" not in kept and "\nLG\n" not in kept
    assert f"{wrapped}\n{sentence}\n" in kept


def test_bare_item_letters_between_captions_stay():
    text = "Abbildung 3: Varianten\na)\nb)\nAbbildung 4: Varianten"

    assert without_lettering(text) == (text, False)
