from __future__ import annotations

import json

import pytest
from agent_testing.law_lookup_parity import CASES
from agent_testing.law_lookup_parity import GOLDEN
from agent_testing.law_lookup_parity import Upstream
from agent_testing.law_lookup_parity import run_law_lookup
from agent_testing.law_lookup_parity import run_law_lookup_from_turn
from agent_testing.law_lookup_parity import run_ris_lookup

pytestmark = pytest.mark.asyncio

_GOLDEN = json.loads(GOLDEN.read_text(encoding="utf-8"))
_RUNNERS = {
    "ris_lookup": run_ris_lookup,
    "law_lookup": run_law_lookup,
    "law_lookup_from_turn": run_law_lookup_from_turn,
}


DEPARTURES = {
    "as-of": [
        "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred"
        "&Seitennummer=1&Titel=Garagengesetz+Wien&Bundesland.SucheInWien=true&Fassung.FassungVom=2023-06-01"
        "&Abschnitt.Von=50&Abschnitt.Bis=50&Abschnitt.Typ=Paragraph",
        "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred"
        "&Seitennummer=1&Titel=Garagengesetz+Wien&Bundesland.SucheInWien=true&Fassung.FassungVom=2023-06-01",
    ],
    "short-title-off-catalog": [
        "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred"
        "&Seitennummer=1&Titel=BO+Wien&Bundesland.SucheInWien=true&Fassung.FassungVom=2026-12-16"
        "&Abschnitt.Von=63&Abschnitt.Bis=63&Abschnitt.Typ=Paragraph",
    ],
    "live-unplanned": [
        "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred"
        "&Seitennummer=1&Titel=Hundehaltegesetz&Bundesland.SucheInWien=true&Fassung.FassungVom=2026-12-16"
        "&Abschnitt.Von=5&Abschnitt.Bis=5&Abschnitt.Typ=Paragraph",
        "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred"
        "&Seitennummer=1&Titel=Hundehaltegesetz&Bundesland.SucheInWien=true&Fassung.FassungVom=2026-12-16",
    ],
}


def _read_once(output: str) -> str:
    lines = output.split("\n")
    start = next(index for index, line in enumerate(lines) if line.endswith("(INDEX, not evidence):")) + 1
    end = next(index for index, line in enumerate(lines) if line.startswith("Retry once"))
    block = lines[start:end]
    half = len(block) // 2
    assert block[:half] == block[half:], "the RIS tool read the one law twice"
    return "\n".join([*lines[:start], *block[:half], *lines[end:]])


def _names_the_asked_land(output: str) -> str:
    return output.replace("instrument='Bauordnung für Wien'", "instrument='Bauordnung 2022, Tiroler'")


IMPROVED = {
    "live-planned": (lambda requested: list(dict.fromkeys(requested)), _read_once),
    "jurisdiction-only": (list, _names_the_asked_land),
}


AHEAD = {
    "short-title-off-catalog": (
        ["https://www.ris.bka.gv.at/Dokumente/Landesnormen/LWI40018197/LWI40018197.html"],
        "Citation: Bauordnung für Wien, § 63 Abs 1 (Fassung 2026-07-15)",
    ),
}


def _expected(case_id: str, runner: str, requested, output: str) -> tuple[list[str], str]:
    if runner == "ris_lookup" or case_id not in IMPROVED:
        return list(requested), output
    requested_of, output_of = IMPROVED[case_id]
    return requested_of(requested), output_of(output)


def test_every_case_has_its_recording():
    assert sorted(_GOLDEN) == sorted(case.id for case in CASES)


@pytest.mark.parametrize("runner", sorted(_RUNNERS))
@pytest.mark.parametrize("case", CASES, ids=[case.id for case in CASES])
async def test_the_lookup_sends_and_returns_what_the_ris_tool_did(case, runner):
    result = await _RUNNERS[runner](case, Upstream.load())

    departed = DEPARTURES.get(case.id, []) if runner != "ris_lookup" else []
    assert list(result.requested[: len(departed)]) == departed
    if runner != "ris_lookup" and case.id in AHEAD:
        read, citation = AHEAD[case.id]
        assert list(result.requested[len(departed) :]) == read
        assert citation in result.output
        assert citation not in _GOLDEN[case.id]["output"]
        return
    requested, output = _expected(case.id, runner, _GOLDEN[case.id]["requested"], _GOLDEN[case.id]["output"])
    assert sorted(result.requested[len(departed) :]) == sorted(requested)
    assert result.output == output


def _records_turn():
    from agent.common.knowledge_context import EditionUse
    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import SourceRef

    use = EditionUse(
        work_id="work:bo-wien",
        edition_id=None,
        role="binding",
        via="territory",
        source_refs=(SourceRef(scheme="ris_gesetzesnummer", value="20000006"),),
    )
    return KnowledgeContext(gate="core", site_country="AT", uses=(use,), retrieval_countries=frozenset({"AT"}))


@pytest.mark.parametrize("case", CASES, ids=[case.id for case in CASES])
async def test_every_hit_states_the_record_the_ris_tool_stated(case):
    from agent.common.knowledge_context import set_turn_knowledge_context

    set_turn_knowledge_context(_records_turn())
    try:
        old = await run_ris_lookup(case, Upstream.load())
        new = await run_law_lookup(case, Upstream.load())
    finally:
        set_turn_knowledge_context(None)

    if case.id in AHEAD:
        assert not old.records
        assert [record[0] for record in new.records][0] == AHEAD[case.id][1].removeprefix("Citation: ")
        return
    assert new.output == _expected(case.id, "law_lookup", old.requested, old.output)[1]
    assert new.records == old.records


async def test_a_hit_from_a_document_the_records_name_carries_its_work():
    from agent.common.knowledge_context import set_turn_knowledge_context

    case = next(case for case in CASES if case.id == "named-subsection")
    set_turn_knowledge_context(_records_turn())
    try:
        result = await run_law_lookup(case, Upstream.load())
    finally:
        set_turn_knowledge_context(None)

    assert {record[3] for record in result.records} == {"work:bo-wien"}
