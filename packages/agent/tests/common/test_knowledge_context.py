from __future__ import annotations

import re
from pathlib import Path

import pytest

from agent.common.brand import CONTACT_EMAIL
from agent.common.brand import PRODUCT_NAME
from agent.common.brand import WORKSPACE_PROVIDER
from agent.common.knowledge_context import RELEASED_BY
from agent.common.knowledge_context import UNAVAILABLE
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import corpus_country_allowed
from agent.common.knowledge_context import law_tools_allowed
from agent.common.knowledge_context import parse_knowledge_context
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.knowledge_context import trace_metadata
from agent.common.knowledge_context import turn_knowledge_context
from agent.common.law_gate import building_law_block
from agent.common.law_gate import jurisdiction_note
from agent.common.law_gate import law_base_update
from agent.common.law_gate import law_sources_withheld
from agent.turn.context_client import _parse_blocks

REPO = Path(__file__).resolve().parents[4]

WIRE = {
    "gate": {
        "state": "open",
        "reason": None,
        "leaves": [
            {
                "territoryId": "DE-NW",
                "country": "DE",
                "certainty": "verified",
                "entitled": True,
                "coverage": "open",
                "municipalLaw": None,
            }
        ],
    },
    "packs": [{"packId": "DE", "seq": 12}, {"packId": "EU", "seq": 3}],
    "chains": {"DE-NW": ["DE-NW", "DE", "EU"]},
    "date": "2026-12-14",
    "procedures": [
        {
            "id": "p1",
            "procedureType": None,
            "filedOn": None,
            "decidedOn": None,
            "referenceDates": {"DE-NW": {"date": None, "basis": "undetermined"}},
        }
    ],
    "uses": [{"workId": "work:bauo-nrw", "role": "binding", "via": "territory", "qualifier": "uncurated"}],
    "text": "Building law at this site, Düsseldorf (DE-NW, DE, EU) …",
    "retrieval": {"countries": ["DE", "EU"]},
    "updatedSinceLastAnswer": ["DE"],
}


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _blocks(extra: dict[str, object]) -> dict[str, object]:
    data = {
        "projectContext": None,
        "projectMemory": None,
        "orgInstructions": None,
        "drewOnOtherProjects": False,
        "referenceProjects": None,
        "workspace": None,
        "baseKnowledge": None,
        "baseKnowledgeLabels": [],
    }
    return {"data": {**data, **extra}}


def test_a_turn_the_bff_sent_no_context_reads_as_unavailable():
    assert _parse_blocks(_blocks({})).knowledge_context == UNAVAILABLE


def test_reads_the_gate_coverage_packs_and_retrieval_the_bff_sends():
    context = _parse_blocks(_blocks({"knowledgeContext": WIRE})).knowledge_context
    assert context is not None
    assert context.gate == "open"
    assert context.coverage == "open"
    assert context.packs == {"DE": 12, "EU": 3}
    assert context.retrieval_countries == frozenset({"DE", "EU"})
    assert context.chains == {"DE-NW": ("DE-NW", "DE", "EU")}


def test_reads_the_sources_a_lookup_may_read_and_drops_one_not_of_their_shape():
    source = {"key": "xa-gazette", "revisionId": "r1", "country": "XA", "config": {"id": "xa-gazette"}}
    context = parse_knowledge_context(
        {**WIRE, "sources": [source, {"key": "broken", "country": "XA"}, {**source, "config": "not a record"}]}
    )

    assert [(s.key, s.revision_id, s.country, s.config) for s in context.sources] == [
        ("xa-gazette", "r1", "XA", {"id": "xa-gazette"})
    ]
    assert parse_knowledge_context(WIRE).sources == ()


def test_a_source_the_turn_could_not_carry_is_named_in_the_trace():
    context = parse_knowledge_context({**WIRE, "sourcesDropped": ["xa-huge-portal"]})

    assert context.sources_dropped == ("xa-huge-portal",)
    assert trace_metadata(context)["law_sources_dropped"] == "xa-huge-portal"


@pytest.mark.parametrize(
    "raw", [None, "open", {"gate": {"state": "partial"}, "retrieval": {"countries": []}}, {"gate": {"state": "open"}}]
)
def test_reads_a_context_not_of_its_shape_as_unavailable(raw):
    context = parse_knowledge_context(raw)
    assert context.gate == "knowledge_unavailable"
    assert context.retrieval_countries == frozenset()
    assert context.withholds_law


def test_trace_metadata_names_chains_gate_coverage_packs_and_reference_dates():
    assert trace_metadata(parse_knowledge_context(WIRE)) == {
        "gate": "open",
        "coverage": "open",
        "jurisdiction_chains": "DE-NW:DE-NW>DE>EU",
        "pack_seqs": "DE:12,EU:3",
        "reference_dates": "p1@DE-NW=undetermined",
        "base_updated_since_last_answer": "DE",
        "building_law_uses": 1,
        "undetermined_editions": "",
        "law_sources": "",
        "law_sources_dropped": "",
    }


def test_trace_metadata_names_the_law_whose_edition_is_undetermined():
    raw = {**WIRE, "undetermined": [{"workId": "work:bauo-nrw", "reason": "ambiguous_editions"}, {"workId": 3}]}
    assert trace_metadata(parse_knowledge_context(raw))["undetermined_editions"] == "work:bauo-nrw=ambiguous_editions"


def test_without_a_bound_context_nothing_is_allowed():
    assert turn_knowledge_context() == UNAVAILABLE
    assert law_tools_allowed("AT") is False
    assert corpus_country_allowed("AT") is False
    assert law_sources_withheld() == frozenset({"ris"})
    assert "not available this turn" in (jurisdiction_note() or "")


def test_a_gate_that_does_not_read_austria_withholds_the_corpus_and_ris():
    set_turn_knowledge_context(KnowledgeContext(gate="not_entitled", site_country="AT"))
    assert corpus_country_allowed("AT") is False
    assert law_sources_withheld() == frozenset({"ris"})


@pytest.mark.parametrize("gate", ["site_unknown", "none", "open", "core"])
def test_reading_the_primary_law_is_not_a_verdict(gate):
    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country="AT", retrieval_countries=frozenset({"AT"})))
    assert corpus_country_allowed("AT") is True
    assert law_sources_withheld() == frozenset()


@pytest.fixture
def ris_registered():
    from agent.common.data_source_registry import populate_from_config
    from agent.common.data_source_registry import reset_registry

    reset_registry()
    populate_from_config([{"id": "ris", "name": "RIS", "description": "Austrian law.", "tools": ["ris_lookup_tool"]}])
    yield
    reset_registry()


@pytest.mark.parametrize(
    ("gate", "country", "reason"),
    [
        ("organization_unplaced", None, "the office's country is not set"),
        ("not_entitled", "DE", "the site is in DE"),
        ("knowledge_unavailable", "AT", "could not be read"),
    ],
)
def test_a_withheld_legal_database_says_why_and_never_that_it_is_switched_off(gate, country, reason, ris_registered):
    from agent.common.data_sources import disabled_source_notice

    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country=country))
    notice = disabled_source_notice("ris_lookup_tool", {"ris"})
    assert notice is not None and reason in notice
    assert "switched off" not in notice
    assert "below high" in notice


def test_a_legal_database_withheld_before_the_site_is_set_names_the_provider_of_the_workspace(ris_registered):
    from agent.common.data_sources import disabled_source_notice

    set_turn_knowledge_context(KnowledgeContext(gate="site_unknown", retrieval_countries=frozenset({"DE"})))
    notice = disabled_source_notice("ris_lookup_tool", {"ris"}) or ""
    assert "no building law of AT is released for this office" in notice
    assert f"Only {WORKSPACE_PROVIDER} releases" in notice


def test_a_switched_off_source_the_gate_allows_still_reads_as_switched_off(ris_registered):
    from agent.common.data_sources import disabled_source_notice

    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT", retrieval_countries=frozenset({"AT"})))
    assert "switched off" in (disabled_source_notice("ris_lookup_tool", {"ris"}) or "")


def test_the_unknown_site_note_names_what_the_base_covers_and_keeps_the_web_to_information():
    set_turn_knowledge_context(KnowledgeContext(gate="site_unknown", retrieval_countries=frozenset({"AT", "EU"})))
    note = jurisdiction_note() or ""
    assert "AT, EU" in note and "do not assume a" in note
    assert "project memory" in note and "not a confirmed site" in note
    assert "unverified information" in note and "never from a web copy" in note
    assert "You may read and quote the primary law of AT, EU as information." in note
    assert "A place the question names outside AT, EU is not covered by this office's base: say so plainly." in note
    assert "ask for the country and Land" in note


def test_the_unknown_site_note_keeps_a_requirement_s_figure_out_even_as_orientation():
    set_turn_knowledge_context(KnowledgeContext(gate="site_unknown", retrieval_countries=frozenset({"AT", "EU"})))
    note = jurisdiction_note() or ""
    assert "names no figure from any law or guideline, not even as an orientation or an example" in note


def test_a_site_nobody_placed_with_no_released_country_says_no_law_is_read_and_who_releases_it():
    set_turn_knowledge_context(KnowledgeContext(gate="site_unknown"))
    note = jurisdiction_note() or ""
    assert "No country's building law is released for this office: no law, ordinance or technical guideline" in note
    assert "no requirement is cited from one" in note
    assert f"Only {WORKSPACE_PROVIDER} releases a country's building law to an office; nobody in the office can" in note
    assert "of no country as information" not in note and "outside no country" not in note
    assert law_tools_allowed("AT") is False and law_sources_withheld() == frozenset({"ris"})


@pytest.mark.parametrize(
    ("gate", "who"),
    [
        ("organization_unplaced", "organization-change `act: settings` with `homeCountry`"),
        ("not_entitled", f"Only {WORKSPACE_PROVIDER} releases a country's building law"),
    ],
)
def test_a_note_that_reads_no_law_names_who_can_change_that(gate, who):
    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country="DE"))
    note = jurisdiction_note() or ""
    assert who in note and "an administrator sets" not in note


@pytest.mark.parametrize(
    "gate", ["organization_unplaced", "site_unknown", "not_entitled", "knowledge_unavailable", "none", "open"]
)
def test_every_note_keeps_the_web_from_supplying_a_requirement_or_an_edition(gate):
    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country="AT"))
    assert "never the source of a requirement or of which edition binds" in (jurisdiction_note() or "")


def test_a_covered_austrian_site_keeps_the_legal_database():
    set_turn_knowledge_context(
        KnowledgeContext(gate="core", site_country="AT", retrieval_countries=frozenset({"AT", "EU"}))
    )
    assert law_sources_withheld() == frozenset()


def test_a_german_site_never_runs_the_austrian_legal_database():
    set_turn_knowledge_context(
        KnowledgeContext(gate="core", site_country="DE", retrieval_countries=frozenset({"DE", "EU"}))
    )
    assert law_sources_withheld() == frozenset({"ris"})


@pytest.mark.parametrize(
    ("gate", "country", "heading"),
    [
        ("organization_unplaced", None, "the office's country is not set"),
        ("site_unknown", None, "site not stated"),
        ("not_entitled", "DE", "DE, not included"),
        ("knowledge_unavailable", "AT", "not available this turn"),
        ("none", "CH", "CH, no base yet"),
        ("open", "DE", "DE, open coverage"),
    ],
)
def test_the_prompt_reads_the_gate_and_shows_the_chain_only_where_law_is_read(gate, country, heading):
    context = KnowledgeContext(gate=gate, site_country=country)
    set_turn_knowledge_context(context)
    assert f"## Building law: {heading}" in (jurisdiction_note() or "")
    assert (building_law_block("Building law at this site") is None) is context.withholds_law


def test_core_coverage_has_no_note_and_says_when_the_base_moved_apart_from_the_note():
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT"))
    assert jurisdiction_note() is None and law_base_update() is None
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT", updated_since_last_answer=("AT",)))
    assert jurisdiction_note() is None
    assert "updated since this conversation's last answer (AT)" in (law_base_update() or "")


def test_an_assumed_site_is_read_from_the_leaf_s_certainty():
    assumed = {**WIRE, "gate": {**WIRE["gate"], "leaves": [{**WIRE["gate"]["leaves"][0], "certainty": "unverified"}]}}
    assert parse_knowledge_context(assumed).site_assumed is True
    assert parse_knowledge_context(WIRE).site_assumed is False


def test_an_assumed_site_is_said_quietly_and_only_where_law_binds():
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT", site_assumed=True))
    note = jurisdiction_note() or ""
    assert "assumption in the project memory" in note
    assert "Do not mention that as a routine caveat" in note
    assert "ask the person to confirm it" in note
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT"))
    assert jurisdiction_note() is None
    set_turn_knowledge_context(KnowledgeContext(gate="none", site_country="AT", site_assumed=True))
    assert "assumption in the project memory" not in (jurisdiction_note() or "")


OIB_PASSAGE = {"citation_key": "oib-rl_2_ausgabe_mai_2023.pdf, p.12", "source_type": "knowledge_layer", "shelf": "base"}
PROJECT_PASSAGE = {"citation_key": "Einreichplan.pdf, p.2", "source_type": "knowledge_layer", "shelf": "project"}


@pytest.mark.parametrize(
    ("gate", "passage", "unsettled"),
    [
        ("none", OIB_PASSAGE, True),
        ("site_unknown", OIB_PASSAGE, True),
        ("open", OIB_PASSAGE, True),
        ("core", OIB_PASSAGE, False),
        ("full", OIB_PASSAGE, False),
        ("none", PROJECT_PASSAGE, False),
    ],
)
def test_an_answer_on_law_the_records_do_not_settle_is_unsettled(gate, passage, unsettled):
    from agent.citations.entries import SourceEntry
    from agent.common.law_gate import law_unsettled

    set_turn_knowledge_context(KnowledgeContext(gate=gate, site_country="AT", retrieval_countries=frozenset({"AT"})))
    assert law_unsettled([SourceEntry(**passage)]) is unsettled


def test_every_gate_state_the_bff_sends_has_a_policy():
    from agent.common.knowledge_context import GATES

    source = (REPO / "apps/workspace/bff/base-knowledge/wire/vocab.ts").read_text(encoding="utf-8")

    def listed(name: str) -> list[str]:
        match = re.search(rf"export const {name} = \[([^\]]*)\]", source)
        assert match is not None, name
        items = re.findall(r"'([a-z_]+)'|\.\.\.([A-Z_]+)", match.group(1))
        return [value for word, spread in items for value in ([word] if word else listed(spread))]

    assert tuple(listed("GATE_STATES")) == tuple(GATES)


def test_an_unknown_gate_state_fails_closed():
    from agent.common.knowledge_context import gate_policy

    assert gate_policy("partial") == gate_policy("knowledge_unavailable")
    assert KnowledgeContext(gate="partial").withholds_law
    set_turn_knowledge_context(KnowledgeContext(gate="partial", retrieval_countries=frozenset({"AT"})))
    assert law_sources_withheld() == frozenset({"ris"})


def _request(monkeypatch, **fields):
    from agent import project_context

    monkeypatch.setattr(
        project_context.RequestContext, "from_context", classmethod(lambda cls: cls(**fields)), raising=True
    )


def test_a_read_of_no_request_is_explicitly_unscoped(monkeypatch):
    from agent.common.knowledge_context import UNSCOPED
    from agent.common.knowledge_context import corpus_countries

    _request(monkeypatch)
    assert corpus_countries() is UNSCOPED


@pytest.mark.parametrize(
    "fields",
    [
        {"organization_id": "org_1", "collection_scope_entries": [{"collection": "base", "shelf": "base"}]},
        {"organization_id": "org_1", "collection_scope_entries": ["base"]},
        {"organization_id": "org_1", "collection_scope_entries": []},
        {"organization_id": "org_1"},
        {"user_id": "user_1"},
        {"collection_scope_entries": [{"collection": "base", "shelf": "base", "countries": "QA"}]},
    ],
)
def test_a_request_whose_scope_names_no_countries_reads_no_country(monkeypatch, fields):
    from agent.common.knowledge_context import corpus_countries

    _request(monkeypatch, **fields)
    assert corpus_countries() == frozenset()


def test_an_entitled_request_reads_only_its_countries(monkeypatch):
    from agent.common.knowledge_context import corpus_countries

    entry = {"collection": "base", "shelf": "base", "countries": ["QA", "QB", 7]}
    _request(monkeypatch, organization_id="org_1", collection_scope_entries=[entry])
    assert corpus_countries() == frozenset({"QA", "QB"})


def test_unscoped_corpus_reads_is_the_explicit_marker_inside_a_request(monkeypatch):
    from agent.common.knowledge_context import UNSCOPED
    from agent.common.knowledge_context import corpus_countries
    from agent.common.knowledge_context import unscoped_corpus_reads

    _request(monkeypatch, organization_id="org_1", collection_scope_entries=[])
    with unscoped_corpus_reads():
        assert corpus_countries() is UNSCOPED
    assert corpus_countries() == frozenset()


def test_a_country_without_a_base_offers_its_primary_law_only_where_a_legal_database_reads_it():
    set_turn_knowledge_context(KnowledgeContext(gate="none", site_country="AT"))
    assert "You may read and quote its primary law" in (jurisdiction_note() or "")
    set_turn_knowledge_context(KnowledgeContext(gate="none", site_country="CH"))
    note = jurisdiction_note() or ""
    assert "## Building law: CH, no base yet" in note
    assert "no legal database for CH is connected, so its law cannot be read here" in note
    assert "You may read and quote" not in note


def test_who_releases_building_law_is_named_in_the_office_s_words_with_how_to_reach_them():
    assert f"provider of this office's {PRODUCT_NAME} workspace" in RELEASED_BY
    assert CONTACT_EMAIL in RELEASED_BY
    assert "platform operator" not in RELEASED_BY.lower()
