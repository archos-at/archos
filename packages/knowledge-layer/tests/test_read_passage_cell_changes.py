from __future__ import annotations

from knowledge_layer.read_passage.rewording import _is_roman
from knowledge_layer.read_passage.wording import differences
from knowledge_layer.read_passage.wording import missed

from agent.common.change_marks import CONTENT
from agent.common.change_marks import ChangeMark

HEAD = "| Gegenstand | GK 4 | GK 5 |\n|---|---|---|\n"


def _said(old: str, new: str, below: str = "") -> list[str]:
    return [found.said for found in differences(old, new, below)]


def _table(*rows: str) -> str:
    return HEAD + "\n".join(rows)


def test_a_row_named_by_an_area_with_a_thousands_separator_is_compared():
    old = _table("| 1 > 1.600 m² und ≤ 4.800 m² | REI 60 | BMA |")
    new = _table("| 1 > 1.600 m² und ≤ 4.800 m² | REI 90 | BMA |")

    assert _said(old, new) == ['table row "1 > 1.600 m² und ≤ 4.800 m²", "GK 4": "REI 60" → "REI 90"']


def test_a_value_in_brackets_is_compared():
    old = _table("| 1 Wände | A2 (REI 60) | Abstand (4,00) |")
    new = _table("| 1 Wände | A2 (REI 90) | Abstand (6,00) |")

    assert _said(old, new) == [
        'table row "1 Wände", "GK 4": "A2 (REI 60)" → "A2 (REI 90)"',
        'table row "1 Wände", "GK 5": "Abstand (4,00)" → "Abstand (6,00)"',
    ]


def test_a_digit_added_after_a_word_is_compared():
    old = _table("| 1 Brandverhalten | Tab. 1a GK | A2 |")
    new = _table("| 1 Brandverhalten | Tab. 1a GK 5 | A2 |")

    assert _said(old, new) == ['table row "1 Brandverhalten", "GK 4": adds "5"']


def test_swapped_values_are_compared():
    old = _table("| 1 Wände | R 30 bzw. REI 60 | A2 |")
    new = _table("| 1 Wände | R 60 bzw. REI 30 | A2 |")

    assert _said(old, new) == ['table row "1 Wände", "GK 4": "R 30 bzw. REI 60" → "R 60 bzw. REI 30"']


def test_a_long_rewritten_cell_shows_the_value_at_its_end():
    old = _table(
        "| 1 Wände | Ausführung der Wände und Decken als brandabschnittsbildende Bauteile mit einer "
        "Feuerwiderstandsdauer gemäß Tabelle 1b mindestens jedoch REI 60 | A2 |"
    )
    new = _table(
        "| 1 Wände | Ausführung sämtlicher Trennwände sowie Trenndecken als brandabschnittsbildende Bauteile in "
        "Anlehnung an die Anforderungen der Tabelle 1b, mindestens jedoch REI 90 | A2 |"
    )

    [said] = _said(old, new)

    assert said.split(" → ")[0].endswith('mindestens jedoch REI 60"')
    assert said.endswith('Tabelle 1b, mindestens jedoch REI 90"')


def test_a_table_whose_names_all_changed_still_names_its_changed_values_by_place():
    head = "| Energieträger | fCO2 | fPE |\n|---|---|---|\n"
    old = head + "| Kohle | 375 | 1,46 |\n| Heizöl | 310 | 1,20 |\n| Biomasse | 17 | 1,08 |"
    new = head + "| Fossile Brennstoffe fest | 375 | 1,46 |\n| Fossile Brennstoffe flüssig | 310 | 1,20 |\n"
    new += "| Biogene Brennstoffe fest | 9 | 1,08 |"

    assert _said(old, new) == [
        "table: rewritten; its rows no longer line up one to one with the old table",
        'table row "Biogene Brennstoffe fest" (in the place of "Biomasse"), "fCO2": "17" → "9"',
    ]


def test_a_condition_found_in_a_sub_clause_about_something_else_is_still_dropped():
    old = (
        "3.9.7 Eine gemeinsame Aufstellung von Behältern und der Feuerstätte mit einer Nennwärmeleistung von "
        "mehr als 50 kW ist in einem Heizraum zulässig."
    )
    new = "3.9.7 Eine gemeinsame Aufstellung von Behältern und der Feuerstätte ist in einem Heizraum zulässig."
    below = "3.9.7.1 Feuerstätten mit einer Nennwärmeleistung von mehr als 50 kW sind in einem Heizraum aufzustellen."

    assert _said(old, new, below) == [
        'drops "mit einer Nennwärmeleistung von mehr als 50 kW" after "… Aufstellung von Behältern und der Feuerstätte"'
    ]


def test_a_sentence_with_a_swapped_term_is_quoted_with_all_its_changes():
    old = (
        "• Raumheizung-Wärmebereitstellung:\no Sole/Wasser-Wärmepumpe Flachkollektor ab 2005, nicht modulierend, "
        "gleitender Betrieb, Soleumwälzpumpe Standard, Standort im nicht konditionierten Bereich, gebäudezentral"
    )
    new = (
        "• Raumheizung-Wärmebereitstellung:\no Luft/Wasser-Wärmepumpe mit dem thermodynamischen Referenzgütegrad in "
        "Punkt 8, nicht modulierend, gleitender Betrieb, Standort im nicht konditionierten Bereich, gebäudezentral"
    )

    assert _said(old, new) == [
        '"Raumheizung-Wärmebereitstellung: o Sole/Wasser-Wärmepumpe Flachkollektor ab 2005, nicht modulierend, '
        'gleitender Betrieb, Soleumwälzpumpe Standard, Standort im nicht konditionierten Bereich, gebäudezentral" → '
        '"Raumheizung-Wärmebereitstellung: o Luft/Wasser-Wärmepumpe mit dem thermodynamischen Referenzgütegrad in '
        'Punkt 8, nicht modulierend, gleitender Betrieb, Standort im nicht konditionierten Bereich, gebäudezentral"'
    ]


def test_a_reordered_and_renamed_table_is_not_compared_row_by_position():
    head = "| Energieträger | fCO2 | fPE |\n|---|---|---|\n"
    old = head + "| Kohle | 375 | 1,46 |\n| Heizöl | 310 | 1,20 |\n| Erdgas | 247 | 1,10 |"
    new = head + "| Gas, fossil | 247 | 1,10 |\n| Öl, fossil | 310 | 1,20 |\n| Feste Brennstoffe | 375 | 1,46 |"

    assert _said(old, new) == ["table: rewritten; its rows no longer line up one to one with the old table"]


def test_a_footnote_digit_after_a_value_is_not_a_change():
    assert _said(_table("| 1 Wände | REI 60 1 | A2 |"), _table("| 1 Wände | REI 60 | A2 |")) == []
    assert _said(_table("| 1 Wände | A2 | B |"), _table("| 1 Wände | A2 2 | B |")) == []


def test_a_number_or_decimal_in_its_own_brackets_is_compared():
    old = _table("| 1 Wände | EI 30 (60) | Abstand (4,50) |", "| 2 Decken | Höhe (1,5) | A2 |")
    new = _table("| 1 Wände | EI 30 (90) | Abstand (6,50) |", "| 2 Decken | Höhe (2,5) | A2 |")

    assert _said(old, new) == [
        'table row "1 Wände", "GK 4": "EI 30 (60)" → "EI 30 (90)"',
        'table row "1 Wände", "GK 5": "Abstand (4,50)" → "Abstand (6,50)"',
        'table row "2 Decken", "GK 4": "Höhe (1,5)" → "Höhe (2,5)"',
    ]


def test_values_swapped_inside_a_list_cell_are_compared():
    old = _table("| 1 Wände | • R 30 • REI 60 | R 30; REI 60 |")
    new = _table("| 1 Wände | • R 60 • REI 30 | R 60; REI 30 |")

    assert _said(old, new) == ['table row "1 Wände", "GK 4" and "GK 5": "R 30" → "R 60"; "REI 60" → "REI 30"']


def test_a_swap_in_a_long_cell_is_shown_beside_its_other_change():
    old = (
        "R 30 bzw. REI 60, Bauteile aus Baustoffen der Klasse A2, Dämmung mindestens Klasse B, "
        "Abstand mindestens 3 m zur Grundgrenze"
    )
    new = old.replace("R 30 bzw. REI 60", "R 60 bzw. REI 30").replace("3 m", "4 m")

    [said] = _said(_table(f"| 1 Wände | {old} | A2 |"), _table(f"| 1 Wände | {new} | A2 |"))

    assert '"R 30 bzw. REI 60, Bauteile aus Baustoffen …" → "R 60 bzw. REI 30, Bauteile aus Baustoffen …"' in said
    assert '"… B, Abstand mindestens 3 m zur Grundgrenze" → "… B, Abstand mindestens 4 m zur Grundgrenze"' in said


def test_a_long_list_item_is_quoted_around_its_change():
    item = (
        "Ausführung der Trennwände als brandabschnittsbildende Bauteile mit einer Feuerwiderstandsdauer von "
        "mindestens REI 60 sowie Türen in EI2 30-C und Decken in tragender Ausführung gemäß Tabelle 1b und "
        "Dämmstoffe in Klasse A2"
    )
    old = _table(f"| 1 Wände | • {item} • A2 | A2 |")
    new = _table(f"| 1 Wände | • {item.replace('REI 60', 'REI 90')} • A2 | A2 |")

    assert _said(old, new) == [
        'table row "1 Wände", "GK 4": "… mit einer Feuerwiderstandsdauer von mindestens REI 60 sowie Türen in EI2 '
        '30-C und …" → "… mit einer Feuerwiderstandsdauer von mindestens REI 90 sowie Türen in EI2 30-C und …"'
    ]


def test_rows_of_one_name_whose_first_cells_agree_are_told_apart_by_position():
    old = _table("| 1 Wände | nicht erforderlich | REI 60 |", "| 1 Wände | nicht erforderlich | REI 90 |")
    new = _table("| 1 Wände | nicht erforderlich | REI 60 |", "| 1 Wände | nicht erforderlich | REI 120 |")

    assert _said(old, new) == ['table row "1 Wände" (2 of 2), "GK 5": "REI 90" → "REI 120"']


def test_a_swapped_term_shows_every_other_change_of_its_sentence():
    old = (
        "3.4.5 In Treppenhäusern sind Hauptverteiler, Stockwerksverteiler, Zähleinrichtungen von elektrischen "
        "Leitungen/Anlagen von Trennbauteilen zu begrenzen."
    )
    new = (
        "3.4.5 In Treppenhäusern sind Hauptverteiler, Stockwerksverteiler, Messeinrichtungen von elektrischen "
        "Anlagen sowie Wechselrichter von Photovoltaikanlagen von Trennbauteilen zu begrenzen."
    )

    assert _said(old, new) == [
        '"3.4.5 In Treppenhäusern sind Hauptverteiler, Stockwerksverteiler, Zähleinrichtungen von elektrischen '
        'Leitungen/Anlagen von Trennbauteilen zu begrenzen" → "3.4.5 In Treppenhäusern sind Hauptverteiler, '
        "Stockwerksverteiler, Messeinrichtungen von elektrischen Anlagen sowie Wechselrichter von "
        'Photovoltaikanlagen von Trennbauteilen zu begrenzen"'
    ]


def test_a_term_added_to_a_hyphenated_list_is_not_called_a_swap():
    old = "7.2.1 In jedem Sanitärraum sind die erforderlichen Halte- und Stützgriffe anzuordnen und zu befestigen."
    new = old.replace("Halte- und Stützgriffe", "Halte-, Stütz- und Zuziehgriffe")

    assert _said(old, new) == [
        '"… In jedem Sanitärraum sind die erforderlichen Halte- und Stützgriffe anzuordnen und zu befestigen" → '
        '"… In jedem Sanitärraum sind die erforderlichen Halte-, Stütz- und Zuziehgriffe anzuordnen und zu befestigen"'
    ]


def test_a_modal_is_quoted_with_its_negation():
    must_not = "3.1 Türen in Fluchtwegen müssen nicht in Fluchtrichtung öffnend ausgeführt werden."
    may = "3.1 Türen in Fluchtwegen dürfen in Fluchtrichtung öffnend ausgeführt werden."
    may_not = "3.1 Türen in Fluchtwegen dürfen nicht in Fluchtrichtung öffnend ausgeführt werden."
    must = "3.1 Türen in Fluchtwegen müssen in Fluchtrichtung öffnend ausgeführt werden."

    assert _said(must_not, may_not) == [f'"{must_not[:-1]}" → "{may_not[:-1]}"']
    assert _said(may_not, must) == [f'"{may_not[:-1]}" → "{must[:-1]}"']
    assert _said(may, may_not) == [f'"{may[:-1]}" → "{may_not[:-1]}"']


def test_inflection_and_pronouns_and_split_words_are_no_change():
    def same(old: str, new: str) -> None:
        assert _said(f"3.1 {old}", f"3.1 {new}") == []

    same(
        "Jede tragende Wand muss in REI 60 ausgeführt werden, sofern nichts anderes bestimmt ist.",
        "Jede tragende Wände müssen in REI 60 ausgeführt werden, sofern nichts anderes bestimmt ist.",
    )
    same(
        "Fenster in Aufenthaltsräumen müssen eine Lichteintrittsfläche von mindestens 12 % haben.",
        "Ein Fenster in Aufenthaltsräumen muss eine Lichteintrittsfläche von mindestens 12 % haben.",
    )
    same(
        "Diese Räume sind mit einer Brandmeldeanlage auszustatten, wenn sie mehr als 200 m² haben.",
        "Solche Räume sind mit einer Brandmeldeanlage auszustatten, wenn sie mehr als 200 m² haben.",
    )
    same(
        "Bei einer Fallhöhe von mehr als 1,00 m ist eine Absturzsicherung vorzusehen.",
        "Bei einer Fall-\nhöhe von mehr als 1,00 m ist eine Absturzsicherung vorzusehen.",
    )
    same(
        "Der Brandschutz der Lagergebäude ist durch eine Sprinkleranlage sicherzustellen.",
        "Der Brand-schutz der Lager gebäude ist durch eine Sprinkleranlage sicherzustellen.",
    )
    same(
        "Der bewertete Standard-Trittschallpegel L’nT,w in Räumen darf folgende Werte nicht überschreiten.",
        "Der bewertete Standard-Trittschallpegel LʼnT,w in Räumen darf folgende Werte nicht überschreiten.",
    )


def test_a_negated_threshold_verb_is_the_same_rule_as_a_bound():
    same = "Im Freien darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen"
    pair = _said(
        f"{same} mindestens 35 cm betragen.",
        f"{same} 35 cm nicht unterschreiten.",
    )

    assert pair == []


def test_a_threshold_word_reworded_with_the_same_bound_is_no_change():
    assert (
        _said(
            "3.1 Die Breite darf nicht mehr als 35 cm betragen.",
            "3.1 Die Breite darf höchstens 35 cm betragen.",
        )
        == []
    )


def test_a_bound_changed_to_another_bound_is_quoted():
    cases = [
        (
            "3.1 Türen sind bei mehr als 50 Personen in Fluchtrichtung zu öffnen.",
            "3.1 Türen sind bei nicht mehr als 50 Personen in Fluchtrichtung zu öffnen.",
            ["nicht"],
        ),
        (
            "3.1 Die Breite muss mindestens 35 cm betragen.",
            "3.1 Die Breite muss mehr als 35 cm betragen.",
            ["mehr", "als"],
        ),
        (
            "3.1 Die Breite darf nicht mehr als 35 cm betragen.",
            "3.1 Die Breite darf weniger als 35 cm betragen.",
            ["weniger"],
        ),
        (
            "3.1 Die Breite darf 35 cm nicht unterschreiten.",
            "3.1 Die Breite darf 35 cm unterschreiten.",
            [],
        ),
    ]
    for old, new, changed in cases:
        [found] = differences(old, new)
        assert " → " in found.said
        assert [new[start:end] for start, end in found.spans] == changed


def test_a_long_insertion_with_a_negation_is_quoted():
    old = "3.1 Für Gebäude gelten die Anforderungen nicht."
    new = "3.1 Für eingeschoßige, nicht barrierefrei zu gestaltende Gebäude gelten die Anforderungen nicht."

    [found] = differences(old, new)

    assert [new[start:end] for start, end in found.spans] == ["nicht"]


def test_deleting_one_of_two_repeated_nouns_is_quoted():
    old = (
        "3.1 Für Garagen, in denen flüssiggasbetriebene Kraftfahrzeuge (LPG) oder wasserstoffbetriebene "
        "Kraftfahrzeuge abgestellt werden, gelten Anforderungen."
    )
    new = "3.1 Für Garagen, in denen flüssiggasbetriebene Kraftfahrzeuge (LPG) abgestellt werden, gelten Anforderungen."

    [found] = differences(old, new)

    assert "wasserstoffbetriebene" in found.said and " → " in found.said


def test_bare_reference_and_word_numbers_are_quoted():
    cases = [
        (
            "3.1 Türen sind bei mehr als 50 Personen in Fluchtrichtung zu öffnen.",
            "3.1 Türen sind bei mehr als 60 Personen in Fluchtrichtung zu öffnen.",
            ["60"],
        ),
        (
            "3.1 Gebäude mit mehr als zwei oberirdischen Geschoßen sind zu trennen.",
            "3.1 Gebäude mit mehr als drei oberirdischen Geschoßen sind zu trennen.",
            ["drei"],
        ),
        (
            "3.1 Abweichend zu Punkt 2.8.4 können Fluchttüren ins Freie öffnend ausgeführt werden.",
            "3.1 Abweichend zu Punkt 2.8.5 können Fluchttüren ins Freie öffnend ausgeführt werden.",
            ["5"],
        ),
    ]
    for old, new, changed in cases:
        [found] = differences(old, new)
        assert " → " in found.said
        assert [new[start:end] for start, end in found.spans] == changed


def test_a_rewording_in_a_bullet_item_spans_the_changed_word():
    old = "3.1 Intro.\n• Türen in Fluchtwegen müssen nicht öffnend ausgeführt werden."
    new = "3.1 Intro.\n• Türen in Fluchtwegen dürfen nicht öffnend ausgeführt werden."

    [found] = differences(old, new)

    assert [new[start:end] for start, end in found.spans] == ["dürfen"]


def test_swapped_bounds_modals_or_negations_are_quoted():
    cases = [
        (
            "3.1 Die Breite muss mindestens 35 cm und darf höchstens 50 cm betragen.",
            "3.1 Die Breite muss höchstens 35 cm und darf mindestens 50 cm betragen.",
            ["höchstens", "mindestens"],
        ),
        (
            "3.1 Die Türen müssen nicht öffnen, die Fenster dürfen öffnen.",
            "3.1 Die Türen müssen öffnen, die Fenster dürfen nicht öffnen.",
            ["nicht"],
        ),
    ]
    for old, new, changed in cases:
        [found] = differences(old, new)
        assert " → " in found.said
        assert sorted(new[start:end] for start, end in found.spans) == sorted(changed)


def test_swapped_nouns_and_nouns_starting_with_ein_are_quoted():
    [found] = differences(
        "3.1 Die Wand ist neben der Decke zu schützen.",
        "3.1 Die Decke ist neben der Wand zu schützen.",
    )
    assert '"3.1 Die Wand' in found.said and " → " in found.said

    [found] = differences(
        "3.1 Die Einrichtung ist zu schützen.",
        "3.1 Die Einbauten sind zu schützen.",
    )
    assert '"3.1 Die Einrichtung' in found.said and "Einbauten" in found.said


def test_number_words_ordinals_and_roman_numerals_are_quoted():
    cases = [
        (
            "3.1 Es sind sechzehn Stellplätze herzustellen.",
            "3.1 Es sind siebzehn Stellplätze herzustellen.",
            "siebzehn",
        ),
        (
            "3.1 Die Türen sind in der ersten Spalte anzuordnen.",
            "3.1 Die Türen sind in der zweiten Spalte anzuordnen.",
            "zweiten",
        ),
        (
            "3.1 Es sind zweihundert Stellplätze herzustellen.",
            "3.1 Es sind dreihundert Stellplätze herzustellen.",
            "dreihundert",
        ),
        ("3.1 Abschnitt II ist anzuwenden.", "3.1 Abschnitt III ist anzuwenden.", "III"),
    ]
    for old, new, changed in cases:
        [found] = differences(old, new)
        assert [new[start:end] for start, end in found.spans] == [changed]


def test_other_negation_and_bound_words_are_quoted():
    [found] = differences(
        "3.1 Türen sind öffnend auszuführen.",
        "3.1 Türen sind ohne jede weitere Einschränkung öffnend auszuführen.",
    )
    assert "ohne jede weitere" in found.said and found.spans

    [found] = differences(
        "3.1 Die Breite muss maximal 35 cm betragen.",
        "3.1 Die Breite muss minimal 35 cm betragen.",
    )
    assert "maximal" in found.said and "minimal" in found.said


def test_a_bound_changed_beside_a_dropped_condition_is_also_quoted():
    old = "3.1 Die Breite ist mit einer Tiefe von mindestens 35 cm bis 45 cm zu wählen."
    new = "3.1 Die Breite ist mit einer Tiefe von höchstens 35 cm zu wählen."
    said = _said(old, new)

    assert any(line.startswith("drops ") for line in said)
    assert any("mindestens" in line and "höchstens" in line and " → " in line for line in said)


def test_a_bound_changed_beside_a_condition_kept_below_is_quoted():
    old = "3.1 Die Türen sind nur im Freien bei mindestens 50 Personen zu öffnen."
    new = "3.1 Die Türen sind bei höchstens 50 Personen zu öffnen."

    [found] = differences(old, new, "Nur im Freien.")

    assert [new[start:end] for start, end in found.spans] == ["höchstens"]


def test_a_decimal_ordinal_space_is_no_rewording():
    old = (
        "Hinsichtlich der Möglichkeit, auch ohne Anforderungen an die Feuerwiderstandsdauer (Tabelle 1 in der "
        "1.Spalte) zu errichten, ist zu berücksichtigen, dass eine Begrenzung gilt."
    )
    new = old.replace("1.Spalte", "1. Spalte")

    assert differences(old, new) == []


def test_number_words_with_sharp_s_compounds_deletions_and_ordinal_inflections():
    cases = [
        (
            "3.1 Es sind einunddreißig Stellplätze herzustellen.",
            "3.1 Es sind zweiunddreißig Stellplätze herzustellen.",
            "zweiunddreißig",
        ),
        (
            "3.1 Es sind dreißig Stellplätze herzustellen.",
            "3.1 Es sind dreißigtausend Stellplätze herzustellen.",
            "dreißigtausend",
        ),
        ("3.1 Es sind sechs Stellplätze herzustellen.", "3.1 Es sind Stellplätze herzustellen.", ""),
        ("3.1 Es sind 50 Stellplätze herzustellen.", "3.1 Es sind Stellplätze herzustellen.", ""),
        (
            "3.1 Es sind zweihunderttausend Stellplätze herzustellen.",
            "3.1 Es sind dreihunderttausend Stellplätze herzustellen.",
            "dreihunderttausend",
        ),
        (
            "3.1 Es sind einundzwanzigste Stellplätze herzustellen.",
            "3.1 Es sind zweiundzwanzigste Stellplätze herzustellen.",
            "zweiundzwanzigste",
        ),
        ("3.1 Abschnitt iv ist anzuwenden.", "3.1 Abschnitt vi ist anzuwenden.", "vi"),
    ]
    for old, new, span in cases:
        [found] = differences(old, new)
        assert " → " in found.said
        assert [new[start:end] for start, end in found.spans] == ([span] if span else [])

    assert (
        differences(
            "3.1 Die erste Spalte ist anzuwenden.",
            "3.1 Die ersten Spalte ist anzuwenden.",
        )
        == []
    )


def test_a_swapped_noun_is_quoted_even_when_another_noun_is_added():
    old = "Die Wand ist neben der Decke zu schützen."
    new = "Die Decke ist neben der Wand und dem Boden zu schützen."

    [found] = differences(old, new)

    assert {"Decke", "Wand"} <= {new[start:end] for start, end in found.spans}


def test_determiner_variants_are_no_change():
    for old, new in [
        ("3.1 Dieselbe Wand ist zu schützen.", "3.1 Diese Wand ist zu schützen."),
        ("3.1 Dieselben Wände sind zu schützen.", "3.1 Diese Wände sind zu schützen."),
        ("3.1 Jedwede Ausnahme ist zu melden.", "3.1 Jede Ausnahme ist zu melden."),
        ("3.1 Derselbe Mangel ist zu beheben.", "3.1 Dieser Mangel ist zu beheben."),
        ("3.1 Dasselbe Bauteil ist zu schützen.", "3.1 Dieses Bauteil ist zu schützen."),
        ("3.1 Keinerlei Ausnahme ist zu melden.", "3.1 Keine Ausnahme ist zu melden."),
    ]:
        assert differences(old, new) == []


def test_a_sentence_after_a_numbered_point_is_split_from_its_neighbour():
    old = "3.1 Die Anforderungen ergeben sich aus Punkt 1. Die Türen sind in Fluchtrichtung zu öffnen."
    new = "3.1 Die Anforderungen ergeben sich aus Punkt 1."

    assert _said(old, new) == ['no longer says "Die Türen sind in Fluchtrichtung zu öffnen"']


def test_a_dropped_condition_is_named_beside_a_changed_value_and_quote():
    old = "3.1 Die Breite ist mit einer Tiefe von mindestens 35 cm bis 45 cm zu wählen."
    new = "3.1 Die Breite ist mit einer Tiefe von höchstens 40 cm zu wählen."
    said = _said(old, new)

    assert any('"mindestens 35 cm bis 45" → "höchstens 40"' in line for line in said)
    assert any(" → " in line and "mindestens 35 cm bis 45 cm" in line for line in said if line.startswith('"'))


def test_a_carried_condition_quote_keeps_the_old_wording():
    old = "3.1 Die Türen sind nur im Freien bei mindestens 50 Personen zu öffnen."
    new = "3.1 Die Türen sind bei höchstens 50 Personen zu öffnen."
    [found] = differences(old, new, "Nur im Freien.")

    assert "nur im Freien" in found.said and "höchstens" in found.said
    assert [new[start:end] for start, end in found.spans] == ["höchstens"]


def test_thousand_number_words_and_compounds_are_quoted_with_their_spans():
    cases = [
        (
            "3.1 Es sind dreißigtausend Stellplätze herzustellen.",
            "3.1 Es sind siebenunddreißigtausend Stellplätze herzustellen.",
            "siebenunddreißigtausend",
        ),
        (
            "3.1 Es sind zehntausend Stellplätze herzustellen.",
            "3.1 Es sind zwanzigtausend Stellplätze herzustellen.",
            "zwanzigtausend",
        ),
        (
            "3.1 Es ist die tausendste Spalte anzuwenden.",
            "3.1 Es ist die zweitausendste Spalte anzuwenden.",
            "zweitausendste",
        ),
        (
            "3.1 Es sind acht Stellplätze herzustellen.",
            "3.1 Es sind achte Stellplätze herzustellen.",
            "achte",
        ),
        ("3.1 Abschnitt i ist anzuwenden.", "3.1 Abschnitt v ist anzuwenden.", "v"),
        ("3.1 Abschnitt Iv ist anzuwenden.", "3.1 Abschnitt Vi ist anzuwenden.", "Vi"),
        ("3.1 Abschnitt IIII ist anzuwenden.", "3.1 Abschnitt IIIII ist anzuwenden.", "IIIII"),
    ]
    for old, new, span in cases:
        [found] = differences(old, new)
        assert [new[start:end] for start, end in found.spans] == [span]


def test_a_condition_below_only_carries_the_same_tokens():
    old = "3.1 Die Türen sind im Freien zu öffnen und nur bei mindestens 50 zu blockieren."
    new = "3.1 Die Türen sind im Freien zu öffnen und zu blockieren."

    [found] = differences(old, new, "Nur bei mindestens 500.")
    assert "nur bei mindestens 50" in found.said and found.said.startswith("drops ")


def test_passive_threshold_verb_is_the_same_bound():
    assert (
        differences(
            "3.1 Die Breite darf mindestens 35 cm betragen.",
            "3.1 Die Breite darf 35 cm nicht unterschritten werden.",
        )
        == []
    )
    assert (
        differences(
            "3.1 Die Breite darf höchstens 35 cm betragen.",
            "3.1 Die Breite darf 35 cm nicht überschritten werden.",
        )
        == []
    )


def test_dates_and_decimal_ordinals_stay_inside_their_sentence():
    [found] = differences(
        "3.1 Am 1. Jänner 2021 gilt die Regel.",
        "3.1 Am 2. Jänner 2021 gilt die Regel.",
    )
    assert "1" in found.said and "2" in found.said and "Jänner 2021" in found.said

    [found] = differences(
        "3.1 Die Türen sind in der 1. Spalte der Tabelle anzuwenden.",
        "3.1 Die Türen sind in der 1. Spalte der Tabelle nicht anzuwenden.",
    )
    assert "nicht anzuwenden" in found.said and "Spalte der Tabelle" in found.said


def test_eintausend_and_eintausendste_are_numbers():
    [found] = differences(
        "3.1 Es sind eintausend Stellplätze herzustellen.",
        "3.1 Es sind zweitausend Stellplätze herzustellen.",
    )
    assert "eintausend" in found.said and "zweitausend" in found.said

    [found] = differences(
        "3.1 Es ist die eintausendste Spalte anzuwenden.",
        "3.1 Es ist die zweitausendste Spalte anzuwenden.",
    )
    assert "eintausendste" in found.said and "zweitausendste" in found.said


def test_a_sentence_split_into_a_short_trailing_sentence_is_no_change():
    assert (
        differences(
            "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen und nicht 50 blockieren.",
            "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen. Und nicht 50 blockieren.",
        )
        == []
    )


def test_ordinary_words_with_roman_letters_are_no_numbers():
    assert differences("3.1 Das Klima ist mild.", "3.1 Das Klima ist milde.") == []
    assert differences("3.1 In Gebäuden sind Türen zu öffnen.", "3.1 Bei Gebäuden sind Türen zu öffnen.") == []
    assert not any(_is_roman(word) for word in ("In", "Im", "Da", "Ia", "Mi"))
    assert not any(_is_roman(word) for word in ("CD", "DVD", "CI", "DM", "MIX", "MILD", "DI"))
    assert all(_is_roman(word) for word in ("IV", "V", "IVa", "Va", "IVc", "Vc"))


def test_a_swapped_term_split_at_a_line_end_is_quoted_whole():
    old = "3.1 Bei einer Fall-\nhöhe von mehr als 1,00 m ist eine Absturzsicherung vorzusehen."
    new = "3.1 Bei einer Absturz-\nhöhe von mehr als 1,00 m ist eine Absturzsicherung vorzusehen."

    assert _said(old, new) == [
        '"3.1 Bei einer Fallhöhe von mehr als 1,00 m ist …" → "3.1 Bei einer Absturzhöhe von mehr als 1,00 m ist …"'
    ]


def test_a_renamed_row_is_not_paired_with_a_row_of_another_table():
    second = "\n\n| Material | Dichte | Festigkeit |\n|---|---|---|\n"
    old = "| Gegenstand | Höhe | Breite |\n|---|---|---|\n| Wände | 10 | 20 |\n| Decken | 30 | 40 |"
    old += second + "| Beton | 50 | 60 |"
    new = "| Gegenstand | Höhe | Breite |\n|---|---|---|\n| Trennflächen | 10 | 20 |"
    new += second + "| Mauerwerk | 50 | 60 |\n| Stahl | 70 | 80 |"

    assert _said(old, new) == ["table: rewritten; its rows no longer line up one to one with the old table"]


def test_rows_whose_naming_cells_read_the_same_when_shortened_are_told_apart_by_position():
    start = "Die tragenden Wände und Decken müssen mindestens die Klasse "
    old = _table(f"| Wände | {start}REI 60 erfüllen | A |", f"| Wände | {start}REI 90 erfüllen | B |")
    new = _table(f"| Wände | {start}REI 60 erfüllen | A |", f"| Wände | {start}REI 90 erfüllen | C |")

    assert _said(old, new) == ['table row "Wände" (2 of 2), "GK 5": "B" → "C"']


def test_a_condition_kept_as_a_short_sentence_below_is_not_dropped():
    old = "Die Aufstellung der Geräte ist nur im Freien unter Beachtung der Sicherheitsabstände zulässig."
    new = "Die Aufstellung der Geräte ist unter Beachtung der Sicherheitsabstände zulässig."

    assert _said(old, new, "Nur im Freien.") == []


def test_a_condition_kept_below_for_another_subject_is_still_dropped():
    old = (
        "Die Türen in allgemein zugänglichen Bereichen sind jederzeit ohne besondere Hilfsmittel nur bei mehr "
        "als 50 Personen in Fluchtrichtung zu öffnen."
    )
    new = old.replace(" nur bei mehr als 50 Personen", "")

    assert _said(old, new, old.replace("Türen", "Fenster")) == [
        'drops "nur bei mehr als 50 Personen" after "… Bereichen sind jederzeit ohne besondere Hilfsmittel"'
    ]
    assert _said(old, new, old) == []


def test_list_items_and_references_split_dates_and_large_ordinals_stay_whole():
    old = "3.1 Die tragenden Wände und Decken müssen mindestens die Klasse A2.\nb) Sie sind ebenfalls zulässig."
    new = "3.1 Die tragenden Wände und Decken müssen mindestens die Klasse A2."
    assert _said(old, new) == ['no longer says "b) Sie sind ebenfalls zulässig"']

    old = "3.1 Die Türen sind in der 100. Spalte der Tabelle anzuwenden."
    new = "3.1 Die Türen sind in der 200. Spalte der Tabelle anzuwenden."
    [found] = differences(old, new)
    assert "100. Spalte" in found.said and "200. Spalte" in found.said

    old = (
        "3.1 Möbel und Sanitäreinrichtungen sind nicht Regelungsgegenstand der OIB-Richtlinie 4. "
        "Siehe dazu Anhang D, Abbildung 11 und Abbildung 12."
    )
    new = "3.1 Möbel und Sanitäreinrichtungen sind nicht Regelungsgegenstand der OIB-Richtlinie 4."
    assert _said(old, new) == ['no longer says "Siehe dazu Anhang D, Abbildung 11 und Abbildung 12"']


def test_a_changed_short_trailing_sentence_is_quoted():
    old = "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen und nicht blockieren."
    new = "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen. Und nicht versperren."
    [found] = differences(old, new)
    assert "blockieren" in found.said and "versperren" in found.said


def test_a_year_after_a_preposition_ends_its_sentence():
    for year in ("1699", "1789", "2020", "2100"):
        old = f"3.1 Die Regel gilt seit {year}. Die Türen sind zu öffnen."
        new = f"3.1 Die Regel gilt seit {year}."

        assert _said(old, new) == ['no longer says "Die Türen sind zu öffnen"']


def test_a_date_or_ordinal_wrapped_across_a_line_stays_in_its_sentence():
    old = "3.1 Am 1.\nJänner 2021 gilt die Regel."
    new = "3.1 Am 2.\nJänner 2021 gilt die Regel."
    [found] = differences(old, new)
    assert "Jänner 2021" in found.said and [new[start:end] for start, end in found.spans] == ["2"]

    old = "3.1 Die Türen sind in der 1.\nSpalte der Tabelle anzuwenden."
    new = "3.1 Die Türen sind in der 2.\nSpalte der Tabelle anzuwenden."
    [found] = differences(old, new)
    assert "Spalte der Tabelle" in found.said and [new[start:end] for start, end in found.spans] == ["2"]


def test_abbreviated_months_and_references_stay_in_their_sentence():
    new = "3.1 Am 31. Dez. 2021 gilt die Regel."
    [found] = differences("3.1 Am 31. Dez. 2020 gilt die Regel.", new)
    assert "Dez. 2021" in found.said and [new[start:end] for start, end in found.spans] == ["2021"]

    [found] = differences(
        "3.1 Gemäß § 1 Abs. 2 gilt die Regel.",
        "3.1 Gemäß § 1 Abs. 3 gilt die Regel.",
    )
    assert "Abs. 3" in found.said
    [found] = differences(
        "3.1 Gemäß § 1 lit. 2 gilt die Regel.",
        "3.1 Gemäß § 1 lit. 3 gilt die Regel.",
    )
    assert "lit. 3" in found.said
    new = "3.1 Gemäß Art. V gilt die Regel."
    [found] = differences("3.1 Gemäß Art. IV gilt die Regel.", new)
    assert [new[start:end] for start, end in found.spans] == ["V"]
    new = "3.1 Gemäß Art. Va gilt die Regel."
    [found] = differences("3.1 Gemäß Art. IVa gilt die Regel.", new)
    assert [new[start:end] for start, end in found.spans] == ["Va"]
    new = "3.1 Gemäß Art. Vc gilt die Regel."
    [found] = differences("3.1 Gemäß Art. IVc gilt die Regel.", new)
    assert [new[start:end] for start, end in found.spans] == ["Vc"]
    new = "3.1 Es gilt z.B. „Die Fenster öffnen“."
    [found] = differences("3.1 Es gilt z.B. „Die Türen öffnen“.", new)
    assert [new[start:end] for start, end in found.spans] == ["Fenster"]
    assert differences("3.1 Es gilt z.B. für Treppenhäuser.", "3.1 Es gilt z.B. für Gänge.") != []


def test_a_split_sentence_does_not_merge_an_unrelated_neighbour_into_its_quote():
    old = "3.1 Die Wand ist neben der Decke zu schützen."
    new = "3.1 Die Wand ist neben dem Boden zu schützen. Die Decke ist zu schützen."

    assert _said(old, new) == [
        '"3.1 Die Wand ist neben der Decke zu schützen" → "3.1 Die Wand ist neben dem Boden zu schützen"'
    ]

    old = "3.1 Die Wand ist neben der Decke zu schützen. Die Türen sind 90 cm breit."
    new = "3.1 Die Wand ist neben dem Boden zu schützen. Die Decke ist zu schützen. Die Türen sind 80 cm breit."
    assert _said(old, new) == [
        '90 cm → 80 cm ("… ist zu schützen. Die Türen sind 80 cm")',
        '"3.1 Die Wand ist neben der Decke zu schützen" → "3.1 Die Wand ist neben dem Boden zu schützen"',
    ]


def test_a_merged_split_quote_spans_its_changed_word_and_a_full_mark_hides_it():
    old = "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen und nicht zu blockieren."
    new = "3.1 Die Türen sind im Freien nach den Vorschriften zu öffnen. Und nicht zu versperren."

    [found] = differences(old, new)
    assert [new[start:end] for start, end in found.spans] == ["versperren"]
    start, end = found.spans[0]
    assert missed([found], [ChangeMark(start, end, CONTENT)], new) == []
    assert missed([found], [], new) == [found]


def test_a_sentence_ending_abbreviation_ends_the_sentence():
    for ending in ("usw.", "etc.", "Dez.", "u.s.w.", "u.v.m."):
        old = f"3.1 Die Türen sind zu öffnen {ending} Die Fenster sind zu schließen."
        new = f"3.1 Die Türen sind zu öffnen {ending}"
        assert _said(old, new) == ['no longer says "Die Fenster sind zu schließen"']

    for ending in ("usw.", "u.s.w."):
        old = f"3.1 Die Türen sind zu öffnen {ending}\nDie Fenster sind zu schließen."
        assert _said(old, f"3.1 Die Türen sind zu öffnen {ending}") == [
            'no longer says "Die Fenster sind zu schließen"'
        ]
    for ending in ("usw.", "u.s.w.", "u.v.m.", "etc.", "Dez."):
        for rest in ("Im Freien", "In Gebäuden", "Da"):
            old = f"3.1 Die Türen sind zu öffnen {ending} {rest} sind die Fenster zu schließen."
            new = f"3.1 Die Türen sind zu öffnen {ending}"
            assert _said(old, new) == [f'no longer says "{rest} sind die Fenster zu schließen"']
    assert _said("Das ist die Art. Die Türen sind zu öffnen.", "Das ist die Art.") == [
        'no longer says "Die Türen sind zu öffnen"'
    ]
    for word in ("DVD-Teile", "CD-Teile", "CI-Teile", "DM-Teile", "MIX-Teile", "MILD-Teile", "DI-Teile"):
        old = f"3.1 Die Türen sind zu öffnen usw. {word} sind zu schützen."
        new = "3.1 Die Türen sind zu öffnen usw."
        assert _said(old, new) == [f'no longer says "{word} sind zu schützen"']


def test_a_decimal_with_a_comma_or_slash_ends_its_sentence():
    for number in ("0,7", "2020/21", "2020-21", "12:30"):
        old = f"3.1 Der Wert beträgt {number}. Die Türen sind zu öffnen."
        new = f"3.1 Der Wert beträgt {number}."
        assert _said(old, new) == ['no longer says "Die Türen sind zu öffnen"']


def test_a_split_sentence_does_not_borrow_a_following_sentence():
    old = "3.1 Die Türen sind zu öffnen und die Fenster sind zu schließen."
    new = "3.1 Die Türen sind zu öffnen. Die Fenster sind zu schließen. Und zu prüfen."

    [found] = differences(old, new)
    assert found.said == (
        '"3.1 Die Türen sind zu öffnen und die Fenster sind zu schließen" → '
        '"3.1 Die Türen sind zu öffnen. Die Fenster sind zu schließen"'
    )
    assert found.spans == ()


def test_a_four_digit_ordinal_stays_in_its_sentence():
    templates = [
        "3.1 Die Türen sind in der {number}. Spalte der Tabelle anzuwenden.",
        "3.1 Die Türen sind bis zur {number}. Spalte der Tabelle anzuwenden.",
        "3.1 Die Türen sind im {number}. Jahrhundert anzuwenden.",
        "3.1 Die Türen sind zum {number}. Mal anzuwenden.",
        "3.1 Die Türen sind ins {number}. Jahrhundert anzuwenden.",
        "3.1 Die Türen sind fürs {number}. Mal anzuwenden.",
        "3.1 Die Türen sind übers {number}. Mal anzuwenden.",
        "3.1 Die Türen sind trotz {number}. Spalte anzuwenden.",
        "3.1 Die Türen sind laut {number}. Spalte anzuwenden.",
        "3.1 Die Türen sind gemäß {number}. Spalte anzuwenden.",
        "3.1 {number}. Spalte der Tabelle anzuwenden.",
    ]
    for template in templates:
        for number in ("1000", "2100"):
            old = template.format(number=number)
            new = old.replace(f"{number}.", f"{int(number) + 1}.")
            [found] = differences(old, new)
            assert "anzuwenden" in found.said
            assert [new[start:end] for start, end in found.spans] == [str(int(number) + 1)]

    old = "3.1 Die Regel gilt in der 2020. Die Türen sind zu öffnen."
    assert _said(old, "3.1 Die Regel gilt in der 2020.") == ['no longer says "Die Türen sind zu öffnen"']


def test_two_digit_ordinals_after_contractions_and_prepositions_stay_whole():
    for lead, noun in (
        ("ins", "Jahrhundert"),
        ("fürs", "Mal"),
        ("übers", "Mal"),
        ("trotz", "Spalte"),
        ("laut", "Spalte"),
        ("gemäß", "Spalte"),
    ):
        old = f"3.1 Die Türen sind {lead} 21. {noun} anzuwenden."
        new = f"3.1 Die Türen sind {lead} 22. {noun} anzuwenden."
        [found] = differences(old, new)
        assert noun in found.said
        assert [new[start:end] for start, end in found.spans] == ["22"]


def test_a_year_ends_before_a_following_sentence_with_a_non_starter_word():
    old = "3.1 Die Regel gilt seit 2020. Fenster sind jetzt zu öffnen."
    new = "3.1 Die Regel gilt seit 2020."

    assert _said(old, new) == ['no longer says "Fenster sind jetzt zu öffnen"']


def test_a_four_digit_year_is_not_dropped_as_a_condition():
    for year in ("1699", "1789", "2020", "2100"):
        old = f"3.1 Die Regel gilt im Jahr {year} bei mehr als 50 Personen für Türen."
        new = f"3.1 Die Regel gilt im Jahr {year} bei mehr als 50 Personen für Fenster."
        [found] = differences(old, new)
        assert "drops" not in found.said
        assert [new[start:end] for start, end in found.spans] == ["Fenster"]


def test_a_split_sentence_does_not_take_a_short_trailing_or_middle_sentence():
    old = "3.1 Die Türen sind zu öffnen und die Fenster sind zu schließen."
    new = "3.1 Die Türen sind zu öffnen. Die Fenster sind zu schließen. Und prüfen."
    [found] = differences(old, new)
    assert found.said.endswith('"3.1 Die Türen sind zu öffnen. Die Fenster sind zu schließen"')
    assert "Und prüfen" not in found.said
    assert found.spans == ()

    middle = "3.1 Die Türen sind zu öffnen. Und zu prüfen. Die Fenster sind zu schließen."
    assert all("Und zu prüfen" not in found.said for found in differences(old, middle))


def test_a_four_digit_quantity_is_still_dropped():
    phrases = [
        "ab 150 Personen",
        "ab 1500 Personen",
        "ab 1899 Personen",
        "ab 1900 Personen",
        "ab 1999 Personen",
        "ab 2000 Personen",
        "ab 2020 Personen",
        "ab 2099 Personen",
        "ab 2100 Personen",
        "bei 2020 Personen",
        "bis 2000 Stück",
    ]
    for phrase in phrases:
        old = f"3.1 Die Türen sind {phrase} zu öffnen."
        new = "3.1 Die Türen sind zu öffnen."
        assert _said(old, new) == [f'drops "{phrase}" after "… 3.1 Die Türen sind"']


def test_a_middle_sentence_with_a_tie_is_not_merged_into_the_split_quote():
    old = "3.1 Die Türen sind zu öffnen und die Fenster sind zu schließen."
    new = "3.1 Die Türen sind zu öffnen. Die Fenster sind zu prüfen. Die Fenster sind zu schließen."
    found = differences(old, new)
    assert all("prüfen" not in item.said for item in found)
    assert all("prüfen" not in new[start:end] for item in found for start, end in item.spans)


def test_a_quantity_whose_unit_stays_is_still_dropped():
    cases = [
        (
            "3.1 Es sind mehr als 2020 Stellplätze für alle Gebäude herzustellen.",
            "3.1 Es sind Stellplätze für alle Gebäude herzustellen.",
            'drops "mehr als 2020" after "… 3.1 Es sind"',
        ),
        (
            "3.1 Die Türen sind bei mehr als 2020 Personen in Fluchtrichtung zu öffnen.",
            "3.1 Die Türen sind bei Personen in Fluchtrichtung zu öffnen.",
            'drops "mehr als 2020" after "… 3.1 Die Türen sind bei"',
        ),
        (
            "3.1 Es sind mehr als 1999 Stellplätze für alle Gebäude herzustellen.",
            "3.1 Es sind Stellplätze für alle Gebäude herzustellen.",
            'drops "mehr als 1999" after "… 3.1 Es sind"',
        ),
    ]
    for old, new, expected in cases:
        assert _said(old, new) == [expected]


def test_a_sentence_level_noun_change_is_quoted_even_when_the_noun_occurs_elsewhere():
    old = (
        "7.8.4 Für die Bestuhlung in Versammlungsräumen gilt:\n"
        "d) Die lichte Durchgangsbreite zwischen den Sitzplatzreihen darf 40 cm nicht unterschreiten.\n"
        "e) In Versammlungsstätten müssen Stühle – ausgenommen bei Tischbestuhlung – in Reihen aufgestellt werden."
    )
    new = (
        "7.8.4 Für die Bestuhlung in Versammlungsstätten gilt:\n"
        "d) In Versammlungsräumen darf die lichte Durchgangsbreite zwischen den Sitzplatzreihen 40 cm nicht "
        "unterschreiten.\n"
        "e) Stühle – ausgenommen bei Tischbestuhlung – müssen in Reihen aufgestellt werden."
    )
    said = _said(old, new)
    assert any(line.startswith('"d) Die lichte Durchgangsbreite') for line in said)
    assert any(line.startswith('"e) In Versammlungsstätten') for line in said)


def test_spaced_abbreviations_stay_inside_their_sentence():
    for abbreviation in ("u. dgl.", "z. B.", "d. h.", "u. a."):
        old = f"3.1 Die Türen sind für Wohnungen, Schulen {abbreviation} zu öffnen und die Fenster sind zu schließen."
        new = old.replace("Fenster", "Gitter")
        [found] = differences(old, new)
        assert abbreviation in found.said
        assert [new[start:end] for start, end in found.spans] == ["Gitter"]


def test_reordered_identical_sentences_are_no_change():
    old = "3.1 Die Wand ist neben der Decke zu schützen. Die Decke ist neben der Wand zu schützen."
    new = "3.1 Die Decke ist neben der Wand zu schützen. Die Wand ist neben der Decke zu schützen."
    assert differences(old, new) == []


def test_boilerplate_twins_pair_by_position_and_surface_the_changed_one():
    old = "3.1 Abschnitt 0 gilt für Türen. Abschnitt 1 gilt für Türen. Abschnitt 2 gilt für Türen."
    new = "3.1 Abschnitt 0 gilt für Türen. Abschnitt 1 gilt für Türen. Abschnitt 999 gilt für Fenster."
    [found] = differences(old, new)
    assert found.said == '"Abschnitt 2 gilt für Türen" → "Abschnitt 999 gilt für Fenster"'
    assert [new[start:end] for start, end in found.spans] == ["999", "Fenster"]


def test_two_old_sentences_merged_into_one_identical_sentence_are_no_change():
    old = "3.1 Die Türen sind zu öffnen. Die Fenster sind zu schließen."
    new = "3.1 Die Türen sind zu öffnen, die Fenster sind zu schließen."
    assert differences(old, new) == []


def test_a_running_header_before_an_unchanged_sentence_is_no_change():
    old = "Die Türen sind zu öffnen und die Fenster sind zu schließen."
    new = (
        "OIB-Richtlinie 2 – Erläuterungen — Brandschutz 5 Fluchtwege Zu Punkt 3.1 "
        "Die Türen sind zu öffnen und die Fenster sind zu schließen."
    )
    assert differences(old, new) == []


def test_a_split_sentence_with_a_changed_middle_is_quoted_whole():
    old = "3.1 Die Türen sind zu öffnen und die Fenster sind zu schließen und die Tore sind zu öffnen."
    new = "3.1 Die Türen sind zu öffnen. Die Fenster sind zu verlegen. Die Tore sind zu öffnen."
    [found] = differences(old, new)
    assert "Die Fenster sind zu verlegen" in found.said
    assert [new[start:end] for start, end in found.spans] == ["verlegen"]


def test_bound_synonyms_and_same_negation_are_no_change():
    cases = [
        ("mindestens", "zumindest"),
        ("mindestens", "wenigstens"),
        ("höchstens", "allenfalls"),
    ]
    for old_word, new_word in cases:
        old = f"3.1 Es sind {old_word} 50 Personen zu öffnen."
        new = f"3.1 Es sind {new_word} 50 Personen zu öffnen."
        assert differences(old, new) == []
    assert (
        differences(
            "3.1 Die Türen sind nicht zu öffnen.",
            "3.1 Die Türen sind keinesfalls zu öffnen.",
        )
        == []
    )
    assert (
        differences(
            "3.1 Die Türen sind nicht zu öffnen.",
            "3.1 Die Türen sind keineswegs zu öffnen.",
        )
        == []
    )


def test_inserted_negations_and_opposite_deadlines_are_quoted():
    for word in ("keinesfalls", "keineswegs"):
        old = "3.1 Die Türen öffnen."
        new = f"3.1 Die Türen öffnen {word}."
        [found] = differences(old, new)
        assert [new[start:end] for start, end in found.spans] == [word]
    old = "3.1 Die Türen sind spätestens am Montag zu öffnen."
    new = "3.1 Die Türen sind frühestens am Montag zu öffnen."
    [found] = differences(old, new)
    assert [new[start:end] for start, end in found.spans] == ["frühestens"]


def test_short_noun_inflections_and_possessive_determiners_are_no_change():
    cases = [
        ("Eine Tür ist zu öffnen.", "Türen sind zu öffnen."),
        ("Ein Tor ist zu öffnen.", "Tore sind zu öffnen."),
        ("Ein Bad ist zu öffnen.", "Bäder sind zu öffnen."),
        ("Ein Saal ist zu öffnen.", "Säle sind zu öffnen."),
        ("Alle Türen sind zu öffnen.", "Sämtliche Türen sind zu öffnen."),
        ("Mein Tor ist zu öffnen.", "Dein Tor ist zu öffnen."),
    ]
    for old, new in cases:
        assert differences(f"3.1 {old}", f"3.1 {new}") == []


def test_a_compound_noun_changed_to_its_base_noun_is_quoted():
    old = "3.1 Die Fenstertür ist zu schützen."
    new = "3.1 Das Fenster ist zu schützen."
    [found] = differences(old, new)
    assert found.said
    assert [new[start:end] for start, end in found.spans] == ["Fenster"]


def test_roman_references_accept_suffixes_through_e():
    for old_word, new_word in (("IVd", "Vd"), ("IVe", "Ve")):
        old = f"3.1 Gemäß Art. {old_word} gilt die Regel."
        new = f"3.1 Gemäß Art. {new_word} gilt die Regel."
        [found] = differences(old, new)
        assert [new[start:end] for start, end in found.spans] == [new_word]
    old = "3.1 Abschnitt ic ist anzuwenden."
    new = "3.1 Abschnitt iic ist anzuwenden."
    [found] = differences(old, new)
    assert [new[start:end] for start, end in found.spans] == ["iic"]


def test_a_long_dropped_condition_is_reported_even_when_below_holds_a_variant():
    old = "3.1 Die Türen sind nur bei mehr als 50 Personen in Fluchtrichtung zu öffnen."
    new = "3.1 Die Türen sind in Fluchtrichtung zu öffnen."
    for below in (
        "Die Türen sind nur bei mehr als 500 Personen in Fluchtrichtung zu öffnen.",
        "Die Fenster sind nur bei mehr als 50 Personen in Fluchtrichtung zu öffnen.",
    ):
        assert _said(old, new, below) == ['drops "nur bei mehr als 50 Personen" after "… 3.1 Die Türen sind"']


def test_an_unnumbered_renamed_row_keeping_values_names_its_changed_value():
    head = "| Gegenstand | GK 4 | GK 5 |\n|---|---|---|\n"
    old = head + "| Wände | REI 60 | REI 60 |\n| Decken | REI 60 | REI 60 |\n| Böden | REI 60 | REI 60 |"
    new = head + "| Trennwände | REI 61 | REI 60 |\n| Decken | REI 60 | REI 60 |\n| Böden | REI 60 | REI 60 |"
    assert _said(old, new) == [
        'table row "Wände" now reads "Trennwände"',
        'table row "Trennwände", "GK 4": "REI 60" → "REI 61"',
    ]


def test_many_identical_sentences_and_quantities_compare_quickly():
    same = " ".join(f"Abschnitt {at} gilt für Türen und Fenster." for at in range(300))
    assert differences(same, same) == []
    old = "3.1 " + " ".join(f"Die Türen in Raum {at} sind {at + 1} cm breit." for at in range(60))
    new = old.replace(" cm breit", " m breit")
    assert len(differences(old, new)) == 60
