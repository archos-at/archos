from __future__ import annotations

import json
from pathlib import Path

import pytest

from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.address import territories_in
from agent.knowledge.law_lookup.source import law_source
from agent.knowledge.law_lookup.territory_mentions import territories_named
from agent.knowledge.law_lookup.territory_mentions import territories_placed

_LAW = law_source("at-ris")
_CASES = json.loads(
    (Path(__file__).resolve().parents[5] / "tests/fixtures/base-knowledge/territory_mentions.json").read_text("utf-8")
)


@pytest.mark.parametrize("case", _CASES, ids=[case["text"] for case in _CASES])
def test_a_land_is_named_as_a_word_and_by_its_adjective_before_a_law_and_placed_only_when_asked_as_one(case):
    assert list(territories_named(case["text"], _LAW.lookup.territory)) == case["named"]
    assert list(territories_placed(case["text"], _LAW.lookup.territory)) == case["places"]


@pytest.mark.parametrize(
    ("question", "lands"),
    [
        ("Wiener Bauordnung § 5", ("Wien",)),
        ("Salzburger Bautechnikgesetz, Brandabschnitte", ("Salzburg",)),
        ("Oberösterreichische Bauordnung, Fluchtwege", ("Oberösterreich",)),
        ("Vorarlberger Landesregierung, Erlass zum Brandschutz", ("Vorarlberg",)),
        ("Steiermark: gilt dort auch die Wiener Bauordnung?", ("Steiermark", "Wien")),
        ("Gilt das in Tirol und Vorarlberg?", ("Tirol", "Vorarlberg")),
        ("Fluchtweglänge, anders als in Wien?", ()),
        ("Burgenland Bau GmbH liefert die Brandschutztüren", ()),
        ("Wien und Ktn.", ("Wien", "Kärnten")),
        ("Gilt das in Wien, anders als in Kärnten und Tirol?", ("Wien",)),
    ],
)
def test_law_lookup_reads_every_land_named_but_one_compared_with_or_a_firm(question, lands):
    assert territories_in(question, _LAW) == lands


def test_a_street_or_a_firm_named_after_a_land_places_no_question_there():
    assert parse_address("Fluchtweg im Haus Kärntner Straße 12", "", "", _LAW).territory == ""
    assert parse_address("Fluchtweglänge, anders als in Wien?", "", "", _LAW).territory == ""
    assert parse_address("Burgenland Bau GmbH liefert die Türen", "", "", _LAW).territory == ""
    assert parse_address("Welche Ausgabe gilt nach der Kärntner Bautechnikverordnung?", "", "", _LAW).territory == (
        "Kärnten"
    )
    assert parse_address("Abweichungen", "Kärntner Bautechnikverordnung", "", _LAW).territory == "Kärnten"
