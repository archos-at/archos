from __future__ import annotations

import json
from pathlib import Path

import pytest

from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.address import territories_in
from agent.knowledge.law_lookup.source import law_source

_LAW = law_source("at-ris")
_CASES = json.loads(
    (Path(__file__).resolve().parents[5] / "tests/fixtures/base-knowledge/territory_mentions.json").read_text("utf-8")
)


@pytest.mark.parametrize("case", _CASES, ids=[case["text"] for case in _CASES])
def test_a_land_is_named_by_its_name_or_short_form_as_a_word_and_by_its_adjective_before_a_law(case):
    assert list(territories_in(case["text"], _LAW)) == case["named"]


def test_a_street_or_a_firm_named_after_a_land_places_no_question_there():
    assert parse_address("Fluchtweg im Haus Kärntner Straße 12", "", "", _LAW).territory == ""
    assert parse_address("Welche Ausgabe gilt nach der Kärntner Bautechnikverordnung?", "", "", _LAW).territory == (
        "Kärnten"
    )
    assert parse_address("Abweichungen", "Kärntner Bautechnikverordnung", "", _LAW).territory == "Kärnten"
