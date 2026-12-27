from __future__ import annotations

from datetime import date
from unittest.mock import patch

import pytest
from agent_testing import law_lookup_portal as xa

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.source_records import InForceSaid
from agent.common.source_records import SourceRevision

pytestmark = pytest.mark.asyncio

TODAY = date(2026, 12, 18)
_ORDINANCE = "Building Technology Ordinance"
_CURRENT = f"https://{xa.DOCS}/documents/regional/XAR70000001.html"
_ENDED = f"https://{xa.DOCS}/documents/regional/XAR70000002.html"


def _current_hit(title: str = f"{_ORDINANCE} 2023", since: str = "2024-02-23") -> dict:
    return xa.hit(
        "XAR70000001", title, collection="Regional", url=_CURRENT, region="Southmark", since=since, provision="§ 1"
    )


def _portal(title: str = f"{_ORDINANCE} 2023") -> xa.Portal:
    portal = xa.Portal.with_codes()
    whole = f"https://{xa.DOCS}/consolidated/building-technology-ordinance-2023"

    def answer(params: dict[str, str]) -> dict[str, str]:
        if params.get("title") != title or params.get("q"):
            return xa.search_answer()
        return xa.search_answer(_current_hit(title))

    portal.answer = answer
    portal.set_text(_CURRENT, title, "§ 1. (1) The guidelines of the annexes are binding.")
    portal.set_text(whole, title, f"{title}\nGuidelines\n§ 1. (1) The guidelines of the annexes are binding.")
    return portal


def _catalog_entry(title: str = f"{_ORDINANCE} 2023"):
    return xa.catalog_entry(
        id="xa-bto",
        title=title,
        short="BTO",
        application="Regional",
        document_number="XAR70000001",
        full_law_url=f"https://{xa.DOCS}/consolidated/building-technology-ordinance-2023",
        federal_state="Southmark",
        topics=["building technology"],
    )


async def _ask(portal: xa.Portal, *, catalog=None, now: date = TODAY, **args) -> str:
    with (
        patch("agent.knowledge.law_lookup.tool.today", lambda: now),
        patch("agent.knowledge.law_lookup.candidates.today", lambda: now),
        patch("agent.knowledge.law_lookup.render.today", lambda: now),
    ):
        async with xa.session(portal, catalog=catalog) as lookup:
            return await lookup.call(jurisdiction="Southmark", **args)


async def _revision_read(portal: xa.Portal, **args) -> SourceRevision | None:
    token = begin_grounding_capture()
    try:
        block = get_grounding_block(await _ask(portal, **args))
    finally:
        end_grounding_capture(token)
    assert block is not None
    return block.hits[0].revision


async def test_the_record_of_a_version_read_says_on_which_day_it_is_in_force():
    assert await _revision_read(_portal(), instrument=f"§ 1 {_ORDINANCE} 2023") == SourceRevision(
        date="2024-02-23", in_force_said=InForceSaid(on="2026-12-18", in_force=True)
    )


async def test_a_version_read_says_it_is_the_one_in_force_today():
    output = await _ask(_portal(), instrument=f"§ 1 {_ORDINANCE} 2023")

    assert "\n[1] § 1, version of 2024-02-23\n" in output
    assert "Every passage below is of the version in force today (2026-12-18)." in output


async def test_a_version_of_a_past_day_that_has_ended_says_so():
    portal = xa.Portal.with_codes()
    ended = xa.hit(
        "XAR70000002",
        _ORDINANCE,
        collection="Regional",
        url=_ENDED,
        region="Southmark",
        since="2016-01-01",
        until="2024-02-22",
        provision="§ 1",
    )
    portal.search = xa.search_answer(ended)
    portal.set_text(_ENDED, _ORDINANCE, "§ 1. (1) The guidelines of 2015 are binding.")

    output = await _ask(portal, instrument=f"§ 1 {_ORDINANCE}", as_of="2019-06-01")
    revision = await _revision_read(portal, instrument=f"§ 1 {_ORDINANCE}", as_of="2019-06-01")
    assert revision == SourceRevision(date="2016-01-01", in_force_said=InForceSaid(on="2026-12-18", in_force=False))

    assert "\n[1] § 1, version of 2016-01-01\n" in output
    assert "[1] § 1: this version is in force until 2024-02-22, not today (2026-12-18)." in output


async def test_a_law_named_by_the_catalog_prints_the_version_date_of_its_section():
    portal = _portal()

    output = await _ask(portal, catalog=[_catalog_entry()], instrument=f"§ 1 {_ORDINANCE} 2023")

    assert portal.documents_requested == [_CURRENT]
    assert "\n[1] § 1, version of 2024-02-23\n" in output


async def test_a_law_named_by_an_earlier_year_says_which_law_replaced_it():
    portal = _portal()

    output = await _ask(portal, catalog=[_catalog_entry()], instrument=f"§ 1 {_ORDINANCE} 2020")

    assert (
        f'["{_ORDINANCE} 2020" is no longer in force: "{_ORDINANCE} 2023" replaced it. '
        "The passages below are of the law that replaced it.]"
    ) in output
    assert "\n[1] § 1, version of 2024-02-23\n" in output


async def test_a_law_named_by_its_own_year_gets_no_replacement_note():
    output = await _ask(_portal(), catalog=[_catalog_entry()], instrument=f"§ 1 {_ORDINANCE} 2023")

    assert "replaced it" not in output
