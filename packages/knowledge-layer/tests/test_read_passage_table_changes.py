from __future__ import annotations

from knowledge_layer.read_passage.wording import differences

HEAD = "| Gegenstand | GK 4 | GK 5 |\n|---|---|---|\n"
SPLIT = "|  |  | Neubau | Größere Renovierung |\n|---|---|---|---|\n"
SOUND = "| zwischen |  | und | Rw [dB] |\n"


def _said(old: str, new: str, below: str = "") -> list[str]:
    return [found.said for found in differences(old, new, below)]


def _table(rows: str) -> str:
    return HEAD + rows


def test_a_decimal_value_is_compared_whole():
    said = _said(_table("| 1 Faktor | 1,51 | 33,5 |"), _table("| 1 Faktor | 1,48 | 33 |"))

    assert said == ['table row "1 Faktor", "GK 4": "1,51" → "1,48"', 'table row "1 Faktor", "GK 5": "33,5" → "33"']


def test_a_class_with_its_suffixes_is_compared_whole():
    said = _said(_table("| 1 Wand | A2-s1,d0 | C-s1, d0 |"), _table("| 1 Wand | A2-s1,d1 | C-s1, d0 |"))

    assert said == ['table row "1 Wand", "GK 4": "A2-s1,d0" → "A2-s1,d1"']


def test_notation_alone_is_no_difference():
    old = _table("| 1 Fläche | Brandab- schnittsfläche ≤ 1.200 m2 | R’w und L´nT,w |\n| 2 Wand | REI 90 | REI 90 |")
    new = _table("| 1 Fläche | Brandabschnittsfläche ≤ 1.200 m² | Rʼw und LʼnT,w |\n| 2 Wand | REI 90 ¹ | REI 90 1) |")

    assert _said(old, new) == []


def test_a_cell_left_empty_under_a_merged_one_is_no_removal():
    old = _table("| 1 Wand | REI 90 | REI 90 |\n| | EI 90 | REI 90 |")
    new = _table("| 1 Wand | REI 90 | REI 90 |\n| | EI 90 | |")

    assert _said(old, new) == []


def test_a_lone_footnote_digit_before_a_value_is_no_addition():
    old = _table("| Winkel des Stellplatzes | 60° | 45° |\n| Fahrgassenbreite | 4,50 m | 3,50 m |")
    new = _table("| Winkel des Stellplatzes | 60° | 1 45° |\n| Fahrgassenbreite | 4,50 m | 1 3,50 m |")

    assert _said(old, new) == []


def test_a_row_that_stayed_is_not_taken_by_a_reworded_neighbour():
    old = _table(
        "| 5 Wandbekleidungen und Konstruktionen unter der Rohdecke | | |\n"
        "| 5.3 Konstruktionen unter der Rohdecke einschließlich Deckenbeläge | B-s1, d0 | A2 |"
    )
    new = _table(
        "| 5 Wandbekleidungen und Deckenbekleidungen | | |\n"
        "| 5.3 Konstruktionen unter der Rohdecke einschließlich Deckenbeläge | B-s1, d0 | A2 |"
    )

    assert _said(old, new) == [
        'table row "5 Wandbekleidungen und Konstruktionen unter der Rohdecke" '
        'now reads "5 Wandbekleidungen und Deckenbekleidungen"'
    ]


def test_a_deleted_row_leaves_its_neighbour_alone():
    old = _table(
        "| 1.1 in oberirdischen Geschoßen | REI 60 | REI 90 |\n| 1.2 in unterirdischen Geschoßen | REI 90 | REI 90 |"
    )
    new = _table("| 1.2 in unterirdischen Geschoßen | REI 90 | REI 90 |")

    assert _said(old, new) == ['table: no longer has row "1.1 in oberirdischen Geschoßen"']


def test_rows_under_a_group_heading_pair_within_their_group():
    head = "| zu | | aus | dB |\n|---|---|---|---|\n"
    group = "| {} | {} | Räumen | {} |\n{}| | | Terrassen | {} |\n| | | Balkonen | {} |\n"
    added = "| | | Bereichen | {} |\n"
    old = head + group.format(1, "Aufenthaltsräume", 48, "", 48, 55) + group.format(2, "Nebenräume", 53, "", 53, 60)
    new = head + group.format(1, "Aufenthaltsräume", 48, added.format(50), 48, 55)
    new += group.format(2, "Nebenräume", 53, added.format(55), 53, 60)

    assert _said(old, new) == [
        'table: adds row "1 Aufenthaltsräume Bereichen"',
        'table: adds row "2 Nebenräume Bereichen"',
    ]


def test_a_group_that_changed_number_and_wording_keeps_its_rows():
    old = (
        SOUND
        + "|---|---|---|---|\n"
        + (
            "| 1 | allgemein zugänglichen Bereichen (z.B. Treppenhäuser, Gänge) | Wohnungen ohne Vorraum | 42 |\n"
            "|  |  | Wohnungen mit Vorraum | 33 |\n"
            "| 2 | Aufenthaltsräumen | Aufenthaltsräumen anderer Nutzungseinheiten | 42 |"
        )
    )
    new = (
        SOUND
        + "|---|---|---|---|\n"
        + (
            "| 1 | Aufenthaltsräumen | Aufenthaltsräumen anderer Nutzungseinheiten | 42 |\n"
            "| 2 | allgemein zugänglichen Treppenhäusern, Gängen u. dgl. | Wohnungen ohne Vorraum | 42 |\n"
            "|  |  | Wohnungen mit Vorraum | 32 |"
        )
    )

    said = _said(old, new)

    row = 'table row "2 allgemein zugänglichen Treppenhäusern, Gängen u. dgl" ("Wohnungen mit Vorraum")'
    assert f'{row}, "Rw [dB]": "33" → "32"' in said
    assert not [line for line in said if "no longer has row" in line or "adds row" in line]


def test_a_rewritten_table_is_said_to_be_rewritten_and_nothing_more():
    old = (
        SOUND
        + "|---|---|---|---|\n"
        + (
            "| 1 | Aufenthaltsräumen | Aufenthaltsräumen anderer Nutzungseinheiten | 55 / 50 |\n"
            "|  |  | allgemein zugänglichen Bereichen (z.B. Treppenhäuser, Gänge, Kellerräume) | 55 / 50 |\n"
            "|  |  | Nebenräumen anderer Nutzungseinheiten | 55 / 50 |"
        )
    )
    new = (
        SOUND
        + "|---|---|---|---|\n"
        + (
            "| 1 | Aufenthaltsräumen in Wohngebäuden | anderen Nutzungseinheiten | 55 / 50 |\n"
            "|  |  | allgemein zugänglichen Treppenhäusern, Gängen, Kellerbereichen u. dgl. | 55 / 50 |\n"
            "| 2 | akustisch abgeschlossenen Nebenräumen | anderen Nutzungseinheiten | 50 / 35 |\n"
            "|  |  | allgemein zugänglichen Treppenhäusern, Gängen, Kellerbereichen u. dgl. | 50 / 35 |"
        )
    )

    assert _said(old, new) == ["table: rewritten; its rows no longer line up one to one with the old table"]


def test_a_value_in_a_row_label_is_compared():
    head = "| Brandabschnittsfläche | Anforderung | Löschhilfe |\n|---|---|---|\n"
    old = head + "| 1 Brandabschnitte mit einer Fläche bis 1.200 m² | REI 60 | keine |"
    new = head + "| 1 Brandabschnitte mit einer Fläche bis 1.600 m² | REI 60 | keine |"

    assert _said(old, new) == [
        'table row "1 Brandabschnitte mit einer Fläche bis 1.200 m²" '
        'now reads "1 Brandabschnitte mit einer Fläche bis 1.600 m²"'
    ]


def test_a_row_that_only_lost_its_number_is_not_relabelled():
    old = _table("| 2 Treppenläufe und Podeste | R 60 oder A2 | R 90 und A2 |")
    new = _table("| Treppenläufe und Podeste | R 60 oder A2 | R 90 und A2 |")

    assert _said(old, new) == []


def test_each_table_of_a_clause_is_compared_with_its_own_counterpart():
    first = "| HWBRef,RK,zul in [kWh/m²a] | ab Inkrafttreten | {} | {} |\n"
    rate = "| fGEE,RK,zul | ab Inkrafttreten | {} | {} |\n"
    old = (
        SPLIT
        + first.format("12 × (1 + 3,0 / ℓc)", "19 × (1 + 2,7 / ℓc)")
        + "|  | ab 01.01.2021 | 10 × (1 + 3,0 / ℓc) | 17 × (1 + 2,9 / ℓc) |\nText.\n"
        + SPLIT
        + first.format("16 × (1 + 3,0 / ℓc)", "25 × (1 + 2,5 / ℓc)")
        + rate.format("0,80", "1,00")
    )
    new = (
        SPLIT
        + first.format("10 × (1 + 3,0 / ℓc)", "17 × (1 + 2,5 / ℓc)")
        + "Text.\n"
        + SPLIT
        + first.format("14 × (1 + 2,8 / ℓc)", "21 × (1 + 2,1 / ℓc)")
        + rate.format("0,75", "0,95")
    )

    said = _said(old, new)

    assert (
        'table row "HWBRef,RK,zul in [kWh/m²a] ab Inkrafttreten" (2 of 2), "Neubau": "16" → "14"; "3,0" → "2,8"' in said
    )
    assert 'table row "fGEE,RK,zul ab Inkrafttreten", "Neubau": "0,80" → "0,75"' in said
    assert not [line for line in said if '"10" →' in line or '"17" →' in line]


def test_a_reworded_condition_is_not_said_to_be_dropped():
    old = "3.9.7 In einem Heizraum mit einer Nennwärmeleistung von mehr als 50 kW ist die Aufstellung zulässig."
    new = "3.9.7 In einem Heizraum mit einer Nennwärmeleistung über 50 kW ist die Aufstellung zulässig."

    assert not [line for line in _said(old, new) if "drops" in line]


def test_a_sentence_carried_into_a_sub_clause_is_not_dropped():
    old = "6 Parkdecks mit einer obersten Stellplatzebene\nEs gelten die Anforderungen gemäß Tabelle 3."
    new = "6 Parkdecks mit einer obersten Stellplatzebene"

    assert _said(old, new, "6.1 Es gelten die Anforderungen gemäß Tabelle 3.") == []


def test_a_cut_range_names_the_words_that_went():
    old = "7.1.2 Es ist ein Handwaschbecken mit einer Tiefe von 35 cm bis 45 cm anzuordnen, das höchstens 20 cm ragt."
    new = "7.1.2 Es ist ein Handwaschbecken mit einer Tiefe von mindestens 35 cm anzuordnen, das höchstens 20 cm ragt."

    assert [line for line in _said(old, new) if "drops" in line] == [
        'drops "bis 45 cm" after "… einer Tiefe von mindestens 35 cm"'
    ]


def test_a_head_repeated_on_the_next_page_continues_the_table():
    head = "| Gegenstand |  | Anforderungen |  |\n|---|---|---|---|\n"
    rows = (
        "| 2 | > 1.600 m² | Natürliche Rauch- und Wärmeabzugseinrichtung | nicht erforderlich |\n"
        + head
        + "|  |  | Mechanische Rauch- und Wärmeabzugseinrichtung 3-facher stündlicher Luftwechsel | {} |\n"
    )
    old, new = head + rows.format("nicht erforderlich"), head + rows.format("Sprinkleranlage")

    assert _said(old, new) == [
        'table row "2 > 1.600 m²" ("Mechanische Rauch- und Wärmeabzugseinrichtung 3-facher …"), "column 2": '
        '"nicht erforderlich" → "Sprinkleranlage"'
    ]


def test_a_space_before_a_bracket_is_no_difference():
    old = _table("| 4.1 Dacheindeckung bzw. Bedachung (7) | BROOF(t1) (8) | BROOF(t1) (8) |")
    new = _table("| 4.1 Dacheindeckung bzw. Bedachung (7) | BROOF (t1) (8) | BROOF (t1) (8) |")

    assert _said(old, new) == []


def test_a_footnote_taken_into_its_cell_is_not_said_to_be_gone():
    note = "bei Garagen mit mehr als zwei unterirdischen Geschoßen ist eine Brandmeldeanlage erforderlich"
    old = _table("| 1 Garage | nicht erforderlich (1) | A2 |") + f"\n(1) B{note[1:]}."
    new = _table(f"| 1 Garage | nicht erforderlich, ausgenommen {note} | A2 |")

    assert not [line for line in _said(old, new) if line.startswith("no longer says")]
