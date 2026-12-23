from __future__ import annotations

import json
from datetime import date
from unittest.mock import patch

import pytest
from agent_testing.law_lookup_parity import Case
from agent_testing.law_lookup_parity import Upstream
from agent_testing.law_lookup_parity import run_law_lookup
from lxml import etree
from public_sources import get_source

from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.description import describe
from agent.knowledge.law_lookup.sections import split_sections
from agent.knowledge.law_lookup.sections import subsection_numbers
from agent.knowledge.law_lookup.source import law_source

SOURCE = get_source("ch-fedlex")
LAW = law_source("ch-fedlex")
TITLE = "Bundesgesetz vom 22. Juni 1979 über die Raumplanung (Raumplanungsgesetz, RPG)"
ACT = (SOURCE.directory / "fixtures" / "rpg_20260701_de.xml").read_text(encoding="utf-8")
VERSIONS = (SOURCE.directory / "fixtures" / "search_rpg_20261223.json").read_text(encoding="utf-8")
RECORDED_ON = date(2026, 12, 23)


@pytest.fixture(autouse=True)
def _on_the_day_of_the_recording():
    with (
        patch("agent.knowledge.law_lookup.candidates.today", lambda: RECORDED_ON),
        patch("agent.knowledge.law_lookup.tool.today", lambda: RECORDED_ON),
    ):
        yield


def _upstream(day: str = RECORDED_ON.isoformat()) -> Upstream:
    recorded = next(iter(next(f for f in SOURCE.fixtures if f.operation == "search").responses))
    search = recorded.replace(RECORDED_ON.isoformat(), day)
    served = {row["fetch_url"]["value"]: row for row in json.loads(VERSIONS)["results"]["bindings"]}
    return Upstream(
        responses={search: {"content_type": "application/json", "body": VERSIONS}}
        | {url: {"content_type": "application/xml", "body": ACT} for url in served}
    )


async def _read(*provisions: str, upstream: Upstream | None = None, **asked: str):
    record = SOURCE.model_dump(mode="json", exclude_none=True)
    record.pop("fixtures")
    case = Case("recorded-act", {"instrument": "RPG", "provisions": list(provisions), **asked})
    with patch("agent_testing.law_lookup_parity.RECORDED_ON", RECORDED_ON):
        return await run_law_lookup(case, upstream or _upstream(), turn_record=record)


async def test_one_subsection_of_an_article_is_read_from_the_version_in_force():
    result = await _read("Art. 16b Abs. 1")

    assert "> Art. 16b. 1 Bauten und Anlagen, die nicht mehr zonenkonform verwendet werden" in result.output
    assert "Wurde die Bewilligung befristet" not in result.output
    assert f'[Art. 16b of "{TITLE}" also has Abs 2, not printed:' in result.output
    assert [record[:2] for record in result.records] == [
        (f"{TITLE}, Art 16b Abs 1 (Fassung 2026-07-01)", "https://fedlex.data.admin.ch/eli/cc/1979/1573_1573_1573")
    ]


async def test_an_article_asked_for_whole_is_printed_whole():
    result = await _read("Art. 16b")

    assert "1 Bauten und Anlagen, die nicht mehr" in result.output
    assert "2 Wurde die Bewilligung befristet" in result.output
    assert "not printed" not in result.output.lower()


async def test_an_inserted_subsection_is_not_taken_for_the_one_it_follows():
    result = await _read("Art. 5 Abs. 1bis")

    assert "> 1bis Planungsvorteile, die sich aus neu" in result.output
    assert "Das kantonale Recht regelt" not in result.output
    assert "1ter Der Ertrag" not in result.output
    assert "also has Abs 1, 1ter, 1quater, 1quinquies, 1sexies, 2, 3, not printed" in result.output


async def test_an_inserted_article_is_not_taken_for_the_one_it_follows():
    result = await _read("Art. 16abis Abs. 2")

    assert "Pferde" in result.output
    assert "Art 16abis Abs 2 (Fassung 2026-07-01)" in result.records[0][0]


async def test_a_subsection_the_article_does_not_have_is_said_to_be_missing():
    result = await _read("Art. 16b Abs. 9")

    assert f'because Art. 16b of "{TITLE}" has no Abs 9. All of Art. 16b is printed instead.' in result.output
    assert "2 Wurde die Bewilligung befristet" in result.output


async def test_an_article_without_numbers_is_not_said_to_lack_the_subsection():
    result = await _read("Art. 8b Abs. 1")

    assert "has no Abs 1" not in result.output
    assert f'Art. 8b of "{TITLE}" shows no Abs numbers in the text read. All of Art. 8b is printed' in result.output
    assert "Der Richtplan bezeichnet die für die Nutzung erneuerbarer Energien" in result.output


async def test_a_past_day_reads_the_version_of_that_day():
    result = await _read("Art. 16b Abs. 1", upstream=_upstream("2026-05-01"), as_of="2026-05-01")

    assert "Art 16b Abs 1: this version is in force until 2026-06-30, not today" in result.output
    assert "/20260401/" in result.requested[-1]


def test_the_act_can_be_the_record_a_tool_is_described_from():
    assert "a document number or a fedlex.data.admin.ch URL" in describe(LAW)


def test_every_article_shows_the_subsection_numbers_its_source_states():
    root = etree.fromstring(ACT.encode())
    ns = {"a": root.nsmap[None]}
    _title, text = LAW.engine.text(ACT)
    read = {
        section.number: subsection_numbers(section.body, LAW.grammar) for section in split_sections(text, LAW.grammar)
    }
    stated = {}
    for article in root.iterfind(".//a:article", ns):
        numbers = [LAW.engine._text(num).split() for num in article.iterfind("a:paragraph/a:num", ns)]
        number = LAW.engine._text(article.find("a:num", ns)).removeprefix("Art. ")
        stated[number] = [written[0] for written in numbers if written]

    assert len(stated) == 69
    assert read == stated


@pytest.mark.parametrize(
    ("written", "read"),
    [
        ("Art. 5 Abs. 1bis RPG", [("5", "1bis")]),
        ("Art. 16a Abs. 1bis Bst. abis RPG", [("16a", "1bis")]),
        ("Art. 16b Abs. 1 Bst. a und b RPG", [("16b", "1")]),
        ("Art. 5 Abs. 1 und 2 RPG", [("5", "")]),
        ("Art. 5 Abs. 1 bis 3 RPG", [("5", "")]),
        ("Art. 16a bis 16c RPG", [("16a", ""), ("16b", ""), ("16c", "")]),
        ("Art. 24bis und 24ter RPG", [("24bis", ""), ("24ter", "")]),
        ("Art. 16a bis 16abis RPG", [("16a", ""), ("16abis", "")]),
    ],
)
def test_a_word_that_joins_a_range_and_ends_a_number_is_read_by_its_space(written, read):
    address = parse_address("", [written], "", LAW)

    assert [(each.number, each.subsection) for each in address.provisions] == read
    assert address.law == "RPG"
