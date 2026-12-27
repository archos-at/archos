from __future__ import annotations

import pytest

from agent.common.clause_labels import heading_of
from agent.common.clause_labels import shown_clause


@pytest.mark.parametrize(
    ("stored", "shown"),
    [
        ("Oia -Richtlinien › Begriffsbestimmungen", "Begriffsbestimmungen"),
        (
            "-Richtlinien › Zitierte Normen und sonstige technische Regelwerke",
            "Zitierte Normen und sonstige technische Regelwerke",
        ),
        ("∑ Si › Wohnung", "Wohnung"),
        ("Begriffsbestimmungen › Aufenthaltsraum", "Begriffsbestimmungen › Aufenthaltsraum"),
        (
            "Teil 2 Linienförmig gelagerte Verglasungen › Bezug der Regelwerke",
            "Teil 2 Linienförmig gelagerte Verglasungen › Bezug der Regelwerke",
        ),
        ("Bau- und Ausstattung › Fenster", "Bau- und Ausstattung › Fenster"),
        ("5.1.2", "5.1.2"),
        ("-Richtlinien", "-Richtlinien"),
    ],
)
def test_a_heading_path_leaves_out_what_a_scan_made_of_a_logo_or_a_formula(stored, shown):
    assert shown_clause(stored) == shown


def test_the_heading_of_a_path_is_its_last_title_without_the_repeat_count():
    assert (
        heading_of("Zitierte Normen › Fundstelle Regelwerk Titel Ausgabe (2)") == "Fundstelle Regelwerk Titel Ausgabe"
    )
    assert heading_of("Begriffsbestimmungen") == "Begriffsbestimmungen"
