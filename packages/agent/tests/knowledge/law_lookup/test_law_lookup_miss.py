from __future__ import annotations

import pytest
from agent_testing import law_lookup_portal as xa

pytestmark = pytest.mark.asyncio


async def _ask(portal=None, *, catalog=None, **args) -> str:
    portal = portal or xa.Portal.with_codes()
    async with xa.session(portal, catalog=catalog) as lookup:
        return await lookup.call(**args)


async def test_nothing_matched_says_what_was_searched_and_a_concrete_retry():
    output = await _ask(query="parking obligation", jurisdiction="Southmark")

    assert output.strip()
    assert "'parking obligation'" in output
    assert "Assumed province: Southmark (from jurisdiction argument)." in output
    assert "Retry once" in output


async def test_a_number_the_source_cannot_place_is_searched_as_a_title_and_reads_no_other_law():
    portal = xa.Portal.with_codes()
    other = xa.search_answer(xa.hit("XAN40000009", "Visa Agreement", whole_law=xa.CODE_URL))
    portal.answer = lambda params: xa.search_answer() if params.get("title") else other
    output = await _ask(portal, instrument="ZZZ40000001", provisions=["§ 63"], jurisdiction="Northmark")

    assert portal.searches and all(params["title"] == "ZZZ40000001" for params in portal.searches)
    assert portal.documents_requested == []
    assert "Visa Agreement" not in output


async def test_an_unresolved_province_is_the_first_thing_the_retry_asks_for():
    output = await _ask(instrument="Building Code", provisions=["§ 63"])

    assert "No province was resolved" in output
    assert "Retry once with jurisdiction=" in output


async def test_a_catalog_entry_with_no_full_text_is_named_and_not_invented():
    standard = xa.catalog_entry(
        id="xa-standard-1300",
        title="XA Standard 1300",
        short="S 1300",
        application="",
        document_number="",
        citation_url="",
        full_law_url="",
        topics=["building code", "object security"],
    )

    output = await _ask(catalog=[standard], instrument="XA Standard 1300", provisions=["§ 1"], jurisdiction="Northmark")

    assert "Matched but not read:" in output
    assert "XA Standard 1300" in output
    assert "Not in Statutes - no accessible full text (reference only, say so openly)" in output


async def test_a_web_only_catalog_entry_hands_the_web_tool_its_next_move():
    leaflet = xa.catalog_entry(
        id="xa-permit-leaflet",
        title="Permit Office Leaflet",
        short="Leaflet",
        application="",
        document_number="",
        citation_url="",
        full_law_url="",
        source_url="https://permits.xa.example/leaflet",
        topics=["building code", "permit application"],
    )

    output = await _ask(catalog=[leaflet], instrument="Permit Office Leaflet", provisions=["§ 1"])

    assert "Not in Statutes - web source: https://permits.xa.example/leaflet" in output


async def test_a_document_that_was_read_but_no_provision_was_addressed_returns_its_index():
    portal = xa.Portal.with_codes()
    output = await _ask(portal, catalog=[xa.catalog_entry()], instrument="Building Code")

    assert portal.documents_requested == [xa.CODE_URL], "the law was read; it just names nothing"
    assert output.startswith("No § was asked for, so this is the table of contents (an index, not evidence).")
    assert "§ 63 — Permit application" in output
    assert "\n[" not in output, "an index is not evidence and must carry no citation key"


async def test_a_named_provision_the_law_does_not_have_is_a_miss_not_a_guess():
    output = await _ask(
        catalog=[xa.catalog_entry()], instrument="Building Code", provisions=["§ 999"], jurisdiction="Northmark"
    )

    assert output.startswith('"Building Code" has no § 999 in force today.')
    assert "\n[" not in output


async def test_a_miss_lists_only_the_sections_nearest_to_the_asked_one():
    portal = xa.Portal.with_codes()
    portal.set_text(xa.CODE_URL, "Building Code", "\n".join(f"§ {n}. Rule {n}." for n in range(1, 60)))

    output = await _ask(
        portal, catalog=[xa.catalog_entry()], instrument="Building Code", provisions=["§ 30a"], jurisdiction="Northmark"
    )

    listed = [line for line in output.splitlines() if line.startswith("§ ")]
    assert len(listed) == 8
    assert any(line.startswith("§ 30 ") for line in listed)


async def test_a_search_of_several_words_that_finds_nothing_says_every_word_must_stand_in_the_provision():
    output = await _ask(query="parking obligation bicycles", jurisdiction="Southmark")

    assert "matches a provision only when it holds every word" in output


@pytest.mark.parametrize(
    "answer",
    [xa.search_answer(error="page number too high"), {"status": "503", "content_type": "text/plain", "body": "down"}],
    ids=["refused", "unavailable"],
)
async def test_a_failed_live_search_is_a_miss_with_a_retry_not_an_exception(answer):
    portal = xa.Portal.with_codes()
    portal.search = answer

    output = await _ask(portal, query="building code")

    assert portal.searches, "the search was sent"
    assert "No Statutes passage answered" in output
    assert "Retry once" in output


async def test_a_live_hit_that_cannot_be_fetched_is_named_as_unread():
    portal = xa.Portal()  # every document is a 404
    portal.search = xa.search_answer(xa.hit("XAN40299999", "Garage Act 2008", collection="Regional"))

    output = await _ask(portal, query="garage act")

    assert "Matched but not read:" in output
    assert "Garage Act 2008" in output


class TestActionRow:
    @pytest.fixture
    def rows(self, monkeypatch):
        bodies = []
        monkeypatch.setattr("agent.common.turn_status.get_stream_writer", lambda: bodies.append)
        return bodies

    @staticmethod
    def _call(bodies):
        actions = [body.step for body in bodies if body.step.kind == "action"]
        assert len(actions) == 2
        assert actions[0].status == "running"
        assert actions[0].id == actions[1].id
        return actions

    async def test_a_miss_is_an_empty_row(self, rows):
        await _ask(query="parking spaces", jurisdiction="Southmark", instrument="Building Code", provisions=["§ 36"])

        started, finished = self._call(rows)
        assert (started.verb, started.query, started.target) == ("law", "parking spaces", "Building Code")
        assert (finished.status, finished.counts.hits) == ("empty", 0)

    async def test_a_named_provision_is_an_ok_row_with_its_passage_count(self, rows):
        await _ask(catalog=[xa.catalog_entry()], instrument="Building Code", provisions=["§ 63"])

        finished = self._call(rows)[1]
        assert (finished.status, finished.counts.hits) == ("ok", 1)

    async def test_an_empty_call_is_refused_without_a_row(self, rows):
        output = await _ask()

        assert output.startswith("Error: law_lookup needs `instrument`")
        assert rows == []
