from __future__ import annotations

import pytest
from agent_testing.law_lookup_parity import Case
from agent_testing.law_lookup_parity import Plan
from agent_testing.law_lookup_parity import Upstream
from agent_testing.law_lookup_parity import run_law_lookup

pytestmark = pytest.mark.asyncio

_SEARCH = "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons"
_LAW = "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage="
_NOE_BTV_TITLE_SEARCH = (
    f"{_SEARCH}&DokumenteProSeite=OneHundred&Seitennummer=1&Titel=N%C3%96+Bautechnikverordnung+2014"
    "&Bundesland.SucheInNiederoesterreich=true&Fassung.FassungVom=2026-12-16"
)
_NOE_BTV = f"{_LAW}LrNO&Gesetzesnummer=20001081"
_NOE_BTV_SECTION_4 = f"{_NOE_BTV_TITLE_SEARCH}&Abschnitt.Von=4&Abschnitt.Bis=4&Abschnitt.Typ=Paragraph"
_ASTV = f"{_LAW}Bundesnormen&Gesetzesnummer=10009098"


def _retry_lines(output: str) -> list[str]:
    return [line for line in output.splitlines() if line.startswith("Retry once")]


async def test_a_named_land_law_is_read_and_never_a_federal_act_the_question_words_name():
    case = Case(
        "noe-btv-escape-route",
        {
            "question": "Wie breit muss ein Fluchtweg (Gang) mindestens sein?",
            "instrument": "NÖ Bautechnikverordnung 2014",
            "jurisdiction": "Niederösterreich",
        },
        picks=("§ 4",),
    )

    result = await run_law_lookup(case, Upstream.load())

    assert list(result.requested) == [_NOE_BTV_TITLE_SEARCH, _NOE_BTV, _NOE_BTV_SECTION_4], (
        "searched by its title, read whole, then the picked section's version"
    )
    assert _ASTV not in result.requested, "'Fluchtweg' is a topic of the federal Arbeitsstättenverordnung"
    assert "Arbeitsstättenverordnung" not in result.output
    assert "NÖ Bautechnikverordnung 2014" in result.output
    assert "\n[1] § 4" in result.output
    assert "nutzbare Breite von mindestens 1,20 m" in result.output


async def test_a_land_question_that_matched_only_ended_versions_retries_with_the_law_in_force_not_case_law():
    case = Case(
        "wien-room-height",
        {"question": "Welche lichte Mindestraumhöhe müssen Aufenthaltsräume in Wien haben?", "jurisdiction": "Wien"},
        plan=Plan("LrKons", "lichte Raumhöhe Aufenthaltsräume Mindesthöhe", territory="Wien"),
    )

    result = await run_law_lookup(case, Upstream.load())

    assert '"Wiener Bautechnikverordnung 2015": not in force today (in force until 2020-01-31)' in result.output
    retry = "Retry once: name the law, e.g. instrument='Wiener Bautechnikverordnung 2023'."
    assert _retry_lines(result.output) == [retry], "the register's law in force with the ended versions' title"
    assert "application='Vwgh'" not in result.output
