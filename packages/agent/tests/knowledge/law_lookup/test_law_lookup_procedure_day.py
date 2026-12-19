from __future__ import annotations

import pytest

from agent.knowledge.law_lookup.procedure_day import ProcedureDay
from agent.knowledge.law_lookup.procedure_day import asks_pending
from agent.knowledge.law_lookup.procedure_day import procedure_day


@pytest.mark.parametrize(
    ("question", "day"),
    [
        (
            "Ein Bauansuchen wurde im November 2024 in Kärnten eingereicht und ist noch anhängig.",
            ProcedureDay("2024-11-01", "november 2024, its first day"),
        ),
        ("Eingereicht am 15. Jänner 2025, welche Ausgabe gilt?", ProcedureDay("2025-01-15", "15. jaenner 2025")),
        ("Antrag eingebracht am 3.3.2025", ProcedureDay("2025-03-03", "3.3.2025")),
        ("Application filed on 2026-02-10, which edition?", ProcedureDay("2026-02-10", "2026-02-10")),
    ],
)
def test_the_day_a_procedure_started_is_read_from_the_question(question, day):
    assert procedure_day(question) == day


@pytest.mark.parametrize(
    "question",
    [
        "Welche Ausgabe gilt im November 2024 in Kärnten?",
        "Ist die Ausgabe Mai 2023 für ein anhängiges Verfahren anzuwenden?",
        "Gilt für ein eingereichtes Projekt die Fassung vom 1. Mai 2023?",
        "Ein Antrag wurde am 31.2.2025 eingereicht.",
    ],
)
def test_no_procedure_day_without_a_procedure_or_from_an_edition_or_an_impossible_date(question):
    assert procedure_day(question) is None


def test_a_pending_procedure_or_a_transitional_rule_asks_for_the_changes():
    assert asks_pending("Das Verfahren ist noch anhängig.")
    assert asks_pending("Gibt es eine Übergangsbestimmung?")
    assert not asks_pending("Welche Ausgabe gilt in Kärnten?")
