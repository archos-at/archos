from __future__ import annotations

import json
from urllib.parse import quote_plus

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


_STATE_LAW = (
    "https://data.bka.gv.at/ris/api/v2.6/Landesrecht?Applikation=LrKons&DokumenteProSeite=OneHundred&Seitennummer=1"
)
_FEDERAL_LAW = (
    "https://data.bka.gv.at/ris/api/v2.6/Bundesrecht?Applikation=BrKons&DokumenteProSeite=OneHundred&Seitennummer=1"
)


def _versions_of(title: str, land: str = "Wien", section: str = "") -> list[str]:
    where = f"&Bundesland.SucheIn{land}=true" if land else ""
    url = f"{_FEDERAL_LAW if not land else _STATE_LAW}&Titel={quote_plus(title)}{where}&Fassung.FassungVom=2026-12-16"
    narrowed = f"{url}&Abschnitt.Von={section}&Abschnitt.Bis={section}&Abschnitt.Typ=Paragraph"
    return [narrowed, url] if section else [url]


DATED_FIRST = {
    "b5-instrument": _versions_of("Wiener Garagengesetz 2008", section="50"),
    "b5-jurisdiction": _versions_of("Wiener Garagengesetz 2008", section="50"),
    "named-subsection": _versions_of("Bauordnung für Wien", section="63"),
    "missing-subsection": _versions_of("Bauordnung für Wien", section="63"),
    "qualified-list": _versions_of("Bauordnung für Wien", section="63"),
    "list": _versions_of("Bauordnung für Wien"),
    "range-with-gap": _versions_of("Bauordnung für Wien"),
    "long-range": _versions_of("Bauordnung für Wien"),
    "salzburg-list": _versions_of("Baupolizeigesetz 1997", land="Salzburg"),
    "federal-act": _versions_of("ArbeitnehmerInnenschutzgesetz", land="", section="19"),
}

PICKED_VERSIONS = {
    "law-picker": _versions_of("Bauordnung für Wien", section="75")[:1],
    "land-in-question": _versions_of("Bauordnung 2022, Tiroler", land="Tirol", section="8")[:1],
}

ADDED_LINES = {
    "range-with-gap": ['[Not printed: § 65, because the text of "Bauordnung für Wien" that was read has no § 65.]'],
    "long-range": [
        f'[Not printed: § {number}, because the text of "Bauordnung für Wien" that was read has no § {number}.]'
        for number in (61, 62, 65)
    ],
}

_IN_FORCE_LINE = "Every passage below is of the version in force today ("


def _without_added(case_id: str, output: str) -> str:
    added = ADDED_LINES.get(case_id, [])
    for line in added:
        assert line in output.splitlines(), line
    return "\n".join(line for line in output.split("\n") if line not in added and not line.startswith(_IN_FORCE_LINE))


DEPARTURES = {
    **DATED_FIRST,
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


_CASE_LAW_RETRY = "Retry once with application='Vwgh' (or 'Vfgh'/'Justiz') if the answer is case law, not statute."
_STATUTE_RETRY = "Retry once with a different statutory term in the question, or name the § directly."


def _statute_retry(line: str = _STATUTE_RETRY):
    return lambda output: output.replace(_CASE_LAW_RETRY, line)


def _title_retry(law: str, words: str):
    retry = _statute_retry(
        f"Retry once: name the law of Wien by its full title as RIS states it (the search for {law!r} read nothing)."
    )
    searched = (
        f"Searched: {words!r} in RIS application LrKons.",
        f"Searched: the law titled {law!r}, then the words {words!r} under that title in RIS application LrKons.",
    )
    return lambda output: retry(output).replace(*searched)


_ASTV = "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098"


IMPROVED = {
    "live-planned": (lambda requested: list(dict.fromkeys(requested)), lambda out: _statute_retry()(_read_once(out))),
    "jurisdiction-only": (list, _names_the_asked_land),
    "federal-act": (lambda requested: [url for url in requested if url != _ASTV], lambda output: output),
    "bare-subsection-list": (list, _statute_retry()),
    "law-no-picker": (list, _statute_retry()),
    "live-unplanned": (list, _title_retry("Hundehaltegesetz", "Hundehaltegesetz Wien Leinenpflicht")),
    "as-of": (list, _title_retry("Garagengesetz Wien", "Was sagt § 50 Wiener Garagengesetz?")),
}


AHEAD = {
    "short-title-off-catalog": (
        ["https://www.ris.bka.gv.at/Dokumente/Landesnormen/LWI40018197/LWI40018197.html"],
        "Bauordnung für Wien, § 63 Abs 1 (Fassung 2026-07-15)",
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
        assert result.records[0][0] == citation
        assert "\n[1] § 63 Abs 1, version of 2026-07-15\n" in result.output
        assert "version of" not in _GOLDEN[case.id]["output"]
        return
    requested, output = _expected(case.id, runner, _GOLDEN[case.id]["requested"], _GOLDEN[case.id]["output"])
    picked = PICKED_VERSIONS.get(case.id, []) if runner != "ris_lookup" else []
    assert sorted(result.requested[len(departed) :]) == sorted([*requested, *picked])
    assert (_without_added(case.id, result.output) if runner != "ris_lookup" else result.output) == output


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
        assert [record[0] for record in new.records][0] == AHEAD[case.id][1]
        return
    assert _without_added(case.id, new.output) == _expected(case.id, "law_lookup", old.requested, old.output)[1]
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
