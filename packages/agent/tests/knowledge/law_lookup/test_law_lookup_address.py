from __future__ import annotations

import pytest

from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.knowledge.law_lookup.address import AddressRefusal
from agent.knowledge.law_lookup.address import parse_address
from agent.knowledge.law_lookup.source import law_source

_LAW = law_source("at-ris")


def _address(instrument: str, provisions: list[str] | None = None, jurisdiction: str = ""):
    return parse_address(instrument, provisions or [], jurisdiction, _LAW)


def test_a_provision_lists_its_sign_number_and_subsection():
    address = _address("Bauordnung für Wien", ["§ 63 Abs 1"])

    assert address.law == "Bauordnung für Wien"
    assert address.has_section
    assert [(p.kind, p.number, p.subsection) for p in address.provisions] == [("§", "63", "1")]


def test_an_artikel_and_a_list_or_range_expand_in_order():
    assert _address("B-VG", ["Art. 5 und 7"]).sections == ("5", "7")
    assert _address("BO Wien", ["§§ 63 bis 65"]).sections == ("63", "64", "65")
    assert _address("BO Wien", ["§ 5a-5c"]).sections == ("5a", "5b", "5c")


def test_a_full_citation_in_instrument_is_split_by_the_legal_grammar_not_by_prose():
    address = _address("§ 63 Abs 1 Bauordnung für Wien")

    assert address.law == "Bauordnung für Wien"
    assert address.sections == ("63",)
    assert address.subsection == "1"


def test_a_url_and_a_document_number_are_addresses_without_a_law_name():
    url = "https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006"
    assert (_address(url).url, _address(url).law) == (url, "")
    assert _address("NOR40217157").document_number == "NOR40217157"
    assert _address("JWT_2020130074_20210415J00").document_number == "JWT_2020130074_20210415J00"


def test_the_document_number_of_every_catalogued_law_opens_its_document():
    from agent.common.norm_registry import load_registry

    numbers = [entry.document_number for entry in load_registry().entries if entry.is_ris]

    assert len(numbers) > 10
    assert [number for number in numbers if not _LAW.document_url(number)] == []


def test_a_code_the_source_cannot_place_is_the_name_of_a_law():
    address = _address("BTV2023", ["§ 1"])

    assert (address.document_number, address.law) == ("", "BTV2023")


def test_a_foreign_url_is_not_an_address():
    assert _address("https://example.com/gesetz.html").url == ""


def test_more_than_six_provisions_keeps_the_rest_as_unread():
    address = _address("BO Wien", ["§§ 1 bis 300"])

    assert address.sections == ("1", "2", "3", "4", "5", "6")
    assert [provision.number for provision in address.unread][0] == "7"
    assert address.unread[-1].number == "300"
    assert len(address.unread) == 294


@pytest.mark.parametrize("provision", ["Abs 2", "see § 3", "§", "63", "section 3"])
def test_a_provision_that_is_not_an_explicit_citation_is_refused(provision):
    with pytest.raises(AddressRefusal, match="is not a provision"):
        _address("Bauordnung für Wien", [provision])


def test_a_provision_without_a_law_is_refused():
    with pytest.raises(AddressRefusal, match="needs `instrument`"):
        _address("", ["§ 3"])


@pytest.mark.parametrize(
    ("said", "land"),
    [
        ("Wien", "Wien"),
        ("AT-6", "Steiermark"),
        ("Styria", "Steiermark"),
        ("Stmk", "Steiermark"),
        ("Lower Austria", "Niederösterreich"),
        ("vlbg", "Vorarlberg"),
    ],
)
def test_a_jurisdiction_resolves_by_name_alias_or_territory_id(said, land):
    assert _address("Bauordnung", [], said).territory == land


def test_an_unknown_jurisdiction_is_refused_with_the_valid_names():
    with pytest.raises(AddressRefusal) as raised:
        _address("Bauordnung", [], "Atlantis")

    assert "Valid:" in str(raised.value)
    assert "Steiermark" in str(raised.value)
    assert "Wien" in str(raised.value)


def test_the_context_site_supplies_the_default_jurisdiction():
    set_turn_knowledge_context(
        KnowledgeContext(gate="core", site_basis="project", chains={"AT:gkz:60101": ("AT:gkz:60101", "AT-6", "AT")})
    )
    try:
        address = _address("Bauordnung")
    finally:
        set_turn_knowledge_context(None)

    assert (address.territory, address.territory_source) == ("Steiermark", "the project's site")


def test_the_office_default_is_labelled_as_such():
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_basis="office", chains={"AT": ("AT-9", "AT")}))
    try:
        address = _address("Bauordnung")
    finally:
        set_turn_knowledge_context(None)

    assert (address.territory, address.territory_source) == ("Wien", "the office's default place")
