from __future__ import annotations

import json
from pathlib import Path

import pytest
from agent_testing.law_lookup_parity import Case
from agent_testing.law_lookup_parity import Upstream
from agent_testing.law_lookup_parity import run_law_lookup
from agent_testing.law_lookup_portal import body_of

pytestmark = pytest.mark.asyncio

RECORDED = Path(__file__).resolve().parents[5] / "tests" / "fixtures" / "law_lookup" / "ris_btv_quote.json"

PAGE_FURNITURE = (
    "Inkrafttretensdatum",
    "Abkürzung",
    "Index",
    "Im RIS seit",
    "Zuletzt aktualisiert am",
    "Gesetzesnummer",
    "Dokumentnummer",
    "Kundmachungsorgan",
)
BTV_4 = [
    "§ 4*)",
    "OIB-Richtlinie 1",
    "(1)",
    "Den in § 3 festgelegten Anforderungen wird entsprochen, wenn die OIB-Richtlinie 1, Mechanische Festigkeit "
    "und Standsicherheit, Ausgabe April 2019, eingehalten wird.",
    "(2)",
    "Abweichend von Punkt 0 der OIB-Richtlinie 1 muss der Leitfaden zur OIB-Richtlinie 1 – Festlegung der "
    "Tragfähigkeit und Gebrauchstauglichkeit von bestehenden Tragwerken – nicht angewendet werden.",
    "*) Fassung LGBl.Nr. 93/2016, 67/2021",
]


def _recorded() -> Upstream:
    return Upstream(responses=json.loads(RECORDED.read_text(encoding="utf-8"))["responses"])


def _lines(output: str) -> list[str]:
    return [line for line in body_of(output).splitlines() if line.strip()]


async def test_a_section_read_from_its_version_page_quotes_the_norm_and_not_the_page_around_it():
    case = Case(
        "btv-section-4",
        {
            "question": "Welche Ausgabe der OIB-Richtlinie 1 ist in Vorarlberg verbindlich?",
            "instrument": "§ 4 Bautechnikverordnung Vorarlberg",
            "jurisdiction": "Vorarlberg",
        },
    )

    output = (await run_law_lookup(case, _recorded())).output

    assert "\n[1] § 4, version of 2022-01-01\n" in output
    assert _lines(output) == BTV_4
    assert not [word for word in PAGE_FURNITURE if word in body_of(output)]


async def test_a_version_page_quote_ends_with_the_norm_and_not_the_record_below_it():
    case = Case(
        "wbtv-section-1",
        {
            "question": "Welche Ausgabe der OIB-Richtlinien ist in Wien verbindlich?",
            "instrument": "§ 1 Wiener Bautechnikverordnung 2023",
            "jurisdiction": "Wien",
        },
    )

    output = (await run_law_lookup(case, _recorded())).output

    assert "\n[1] § 1, version of 2026-07-15\n" in output
    assert _lines(output)[0] == "§ 1."
    assert _lines(output)[-1].endswith("nur die jeweiligen Muster der Anlage 13 ohne QR-Code heranzuziehen.")
    assert not [word for word in PAGE_FURNITURE if word in body_of(output)]


async def test_a_section_the_picker_chose_from_the_whole_law_names_its_version_and_reads_cleanly():
    case = Case(
        "btv-picked",
        {
            "question": "Welche Ausgabe der OIB-Richtlinie 1 erklärt die Bautechnikverordnung für verbindlich?",
            "instrument": "Bautechnikverordnung Vorarlberg",
            "jurisdiction": "Vorarlberg",
        },
        picks=("§ 4",),
    )

    result = await run_law_lookup(case, _recorded())

    assert "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000735" in result.requested
    assert "\n[1] § 4, version of 2022-01-01\n" in result.output
    assert _lines(result.output) == BTV_4
