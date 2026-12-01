from __future__ import annotations

import json
from pathlib import Path

import pytest
from agent_testing import law_lookup_portal as xa
from agent_testing.law_lookup_parity import released_record

pytestmark = pytest.mark.asyncio

RECORDED = Path(__file__).resolve().parents[5] / "tests" / "fixtures" / "law_lookup" / "ris_eli_sbtv_2025.json"

ELI = "https://www.ris.bka.gv.at/eli/lgbl/SA/2026/83"
CONTENTS = f"{ELI}/P0/LSB40031524"
WHOLE_LAW = "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrSbg&Gesetzesnummer=20001612"
SECTION_1 = "Den bautechnischen Anforderungen gemäß den Unterabschnitten 1 bis 6"
SECTION_9 = "Diese Verordnung tritt mit 1. September 2026 in Kraft"


def _recorded(*, searches: bool = True) -> xa.Portal:
    responses = json.loads(RECORDED.read_text(encoding="utf-8"))["responses"]
    if not searches:
        responses = {url: answer for url, answer in responses.items() if "data.bka.gv.at" not in url}
    return xa.Portal(responses=responses)


async def _ask(portal: xa.Portal, picks: tuple[str, ...] = (), **args: str) -> tuple[str, xa.Session]:
    async with xa.session(portal, record=released_record(), picker_call=xa.picker(*picks) if picks else None) as s:
        output = await s.call(jurisdiction="Salzburg", **args)
    return output, s


async def test_a_paragraph_link_without_its_document_number_reads_that_paragraph():
    portal = _recorded()
    output, _ = await _ask(portal, question="Wortlaut § 1 OIB-Richtlinien und Sonderregelungen", instrument=f"{ELI}/P1")

    assert "Matched but not read" not in output
    assert "Punkt: § 1" in output
    assert SECTION_1 in xa.body_of(output)
    assert "Citation: Salzburger Bautechnikverordnung, § 1" in output
    assert f"{ELI}/P1" not in portal.documents_requested, "RIS answers 404 at a paragraph link with no document number"
    assert WHOLE_LAW in portal.documents_requested


async def test_the_link_names_the_paragraph_the_question_does_not():
    output, _ = await _ask(_recorded(), question="Wortlaut § 9 In- und Außerkrafttreten", instrument=f"{ELI}/P9")

    assert output.count("--- Result ") == 1
    assert "Punkt: § 9" in output
    assert SECTION_9 in xa.body_of(output)


async def test_a_link_to_the_contents_reads_the_instrument_and_cites_no_section_0():
    portal = _recorded()
    output, session = await _ask(
        portal,
        picks=("§ 1",),
        question="Welche OIB-Richtlinien erklärt die Salzburger Bautechnikverordnung für verbindlich?",
        instrument=CONTENTS,
    )

    assert "Punkt: § 1" in output
    assert SECTION_1 in xa.body_of(output)
    assert "§ 0" not in output
    assert CONTENTS not in portal.documents_requested
    assert [record[0] for record in session.records] == ["Salzburger Bautechnikverordnung, § 1"]


async def test_a_contents_page_is_reported_as_a_listing_never_as_a_passage():
    portal = _recorded(searches=False)
    output, session = await _ask(
        portal, picks=("§ 1", "§ 2", "§ 9"), question="Wortlaut der Bautechnikverordnung", instrument=CONTENTS
    )

    assert CONTENTS in portal.documents_requested
    assert "--- Result " not in output
    assert session.records == []
    assert "Coverage: insufficient — no § text was read, only the table of contents" in output
    assert "INDEX, not evidence" in output
    assert "§ 1 — OIB-Richtlinien und Sonderregelungen" in output
    assert "Citation:" not in output and "Punkt:" not in output


async def test_a_paragraph_link_no_search_can_place_is_named_with_its_next_move():
    output, _ = await _ask(_recorded(searches=False), question="Wortlaut § 1", instrument=f"{ELI}/P1")

    assert "--- Result " not in output
    assert "RIS serves no document at this link without its document number" in output
    assert "instrument='§ 1 <law>'" in output


@pytest.mark.filterwarnings("ignore")
def test_the_contents_page_is_a_listing_and_the_law_is_not():
    from agent.knowledge.law_lookup.sections import is_listing
    from agent.knowledge.law_lookup.sections import split_sections
    from agent.knowledge.law_lookup.source import law_source

    law = law_source("at-ris")
    responses = json.loads(RECORDED.read_text(encoding="utf-8"))["responses"]
    contents = law.engine.text(responses[CONTENTS]["body"])[1]
    whole = law.engine.text(responses[WHOLE_LAW]["body"])[1]

    assert is_listing(split_sections(contents, law.grammar), law.grammar)
    assert not is_listing(split_sections(whole, law.grammar), law.grammar)
    assert "§ 0" not in [section.label for section in split_sections(whole, law.grammar)]


async def test_a_listing_is_never_ingested(monkeypatch):
    from agent.knowledge.law_lookup import ingest
    from agent.knowledge.law_lookup.candidates import Candidate
    from agent.knowledge.law_lookup.client import Document
    from agent.knowledge.law_lookup.fetch import FetchedDocument
    from agent.knowledge.law_lookup.source import law_source

    ingested: list[str] = []

    async def _ingest_one(fetched, _law, _ttl):
        ingested.append(fetched.document.url)
        return fetched.document.url

    monkeypatch.setattr(ingest, "ingest_one", _ingest_one)
    documents = [
        FetchedDocument(candidate=Candidate(title="", url=url), document=Document(url=url, title="", text="§ 1"))
        for url in (CONTENTS, WHOLE_LAW)
    ]

    name = await ingest.ingest_documents(documents, True, law_source("at-ris"), 60, listings={CONTENTS: "index"})

    assert ingested == [WHOLE_LAW]
    assert name == WHOLE_LAW


def test_the_lookup_span_names_the_link_and_the_listing_it_read():
    from agent.knowledge.law_lookup.address import parse_address
    from agent.knowledge.law_lookup.source import law_source
    from agent.knowledge.law_lookup.telemetry import _span_context
    from agent.knowledge.law_lookup.trace import LookupTrace

    law = law_source("at-ris")
    address = parse_address("Wortlaut", CONTENTS, "Salzburg", law)
    trace = LookupTrace(listings={CONTENTS: "index"})

    context = _span_context("Wortlaut", address, trace, [], "law_lookup")

    assert context["provision_link"] == "/eli/lgbl/sa/2026/83/"
    assert context["listings"] == [CONTENTS]
