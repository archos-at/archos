from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio

GARAGE_ACT = f"https://{xa.DOCS}/consolidated/garage-act"
GARAGE_SECTION = f"https://{xa.DOCS}/documents/national/XAN60000010.html"


def _retry_line(output: str) -> str:
    return next(line for line in output.splitlines() if line.startswith("Retry once"))


async def test_a_word_search_prints_the_matched_provisions_and_not_the_laws_table_of_contents():
    portal = xa.Portal.with_codes()
    urls = {n: f"https://{xa.DOCS}/documents/national/XAN7000000{n}.html" for n in range(1, 9)}
    portal.search = xa.search_answer(
        *(
            xa.hit(
                f"XAN7000000{n}",
                "Garage Act",
                url=url,
                whole_law=xa.CODE_URL,
                since="2014-01-01",
                provision=f"§ {n}",
            )
            for n, url in urls.items()
        )
    )
    for n, url in urls.items():
        portal.set_text(url, "Garage Act", f"§ {n}. (1) Parking rule {n}.")

    async with xa.session(portal) as lookup:
        output = await lookup.call(query="parking")

    assert output.startswith("6 passages in 1 document.")
    assert "Parking rule 1." in output
    assert xa.CODE_URL not in portal.documents_requested
    assert '[2 more matched in Statutes and were not read: "Garage Act" § 7, § 8.' in output


async def test_repealed_versions_do_not_crowd_out_a_current_live_hit():
    portal = xa.Portal.with_codes()
    portal.search = xa.search_answer(
        xa.hit("XAN60000001", "Garage Ordinance 2008", since="2008-01-01", until="2011-12-31"),
        xa.hit("XAN60000002", "Garage Ordinance 2013", since="2013-01-01", until="2017-12-31"),
        xa.hit("XAN00001", "Building Code", whole_law=xa.CODE_URL, since="2014-01-01"),
    )
    async with xa.session(portal) as lookup:
        output = await lookup.call(query="how high may a building be")

    assert portal.documents_requested == [xa.CODE_URL]
    assert "Building Code" in output
    assert "Garage Ordinance 2008: not in force today (in force until 2011-12-31)" in output


async def test_a_miss_says_why_each_matched_law_was_not_read():
    portal = xa.Portal()
    portal.search = xa.search_answer(
        xa.hit("XAN60000020", "Garage Ordinance 2008", since="2008-01-01", until="2015-12-31"),
        xa.hit("XAN60000021", "Garage Act", since="2016-01-01"),
    )
    async with xa.session(portal) as lookup:
        output = await lookup.call(query="garage act")

    assert "Garage Ordinance 2008: not in force today (in force until 2015-12-31)" in output
    assert "Garage Act: " in output and "(fetch failed: Request failed with HTTP 404" in output
    assert portal.documents_requested == [f"https://{xa.DOCS}/documents/national/XAN60000021.html"]


async def test_the_retry_names_a_law_of_the_asked_province_from_the_catalog():
    southmark = xa.catalog_entry(
        id="southmark-code",
        title="Southmark Building Code",
        short="SBC",
        application="Regional",
        document_number="XAN00002",
        full_law_url=xa.REGIONAL_CODE_URL,
        federal_state="Southmark",
        topics=["zoning plan"],
    )
    northmark = xa.catalog_entry(id="northmark-code", federal_state="Northmark", topics=["zoning plan"])

    portal = xa.Portal()
    portal.search = xa.search_answer()
    async with xa.session(portal, catalog=[northmark, southmark]) as lookup:
        output = await lookup.call(query="window distance", jurisdiction="Southmark")

    assert _retry_line(output) == "Retry once: name the law, e.g. instrument='Southmark Building Code'."


async def test_the_retry_never_names_another_provinces_law():
    northmark = xa.catalog_entry(id="northmark-code", federal_state="Northmark", topics=["zoning plan"])
    portal = xa.Portal()
    portal.search = xa.search_answer()
    async with xa.session(portal, catalog=[northmark]) as lookup:
        output = await lookup.call(query="window distance", jurisdiction="Southmark")

    assert _retry_line(output) == (
        "Retry once: name the law of Southmark in instrument, by its full title as Statutes states it."
    )


async def test_the_records_own_example_serves_its_own_province():
    portal = xa.Portal()
    portal.search = xa.search_answer()
    async with xa.session(portal, catalog=[]) as lookup:
        output = await lookup.call(query="window distance", jurisdiction="Northmark")

    assert _retry_line(output) == "Retry once: name the law, e.g. instrument='Building Code'."


async def test_a_miss_does_not_offer_case_law_without_an_explicit_application():
    portal = xa.Portal()
    portal.search = xa.search_answer()
    async with xa.session(portal, catalog=[]) as lookup:
        output = await lookup.call(query="window distance", jurisdiction="Southmark")

    assert "application=" not in output
    assert _retry_line(output) == (
        "Retry once: name the law of Southmark in instrument, by its full title as Statutes states it."
    )
