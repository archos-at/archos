from __future__ import annotations

import copy

import pytest
from public_sources import access_for
from public_sources import engine_for
from public_sources.access import AccessError
from public_sources.source import get_source
from public_sources.source import parse_source

_ASKED = {"title": "RPG", "date_from": "2026-12-23"}


def _access():
    return access_for(get_source("ch-fedlex"))


def _bound(**values: str) -> dict:
    return {"results": {"bindings": [{name: {"type": "literal", "value": value} for name, value in values.items()}]}}


def test_a_title_is_searched_with_the_query_of_the_record():
    query = _access().params("search", {**_ASKED, "application": "cc", "page": "1", "query": "", "federal_state": ""})[
        "query"
    ]

    assert 'jolux:titleShort "RPG"' in query
    assert '?in_force_from <= "2026-12-23"^^xsd:date' in query
    assert "authority/language/DEU" in query


@pytest.mark.parametrize("title", ['RPG" } UNION { ?s ?p ?o', "RPG\\", "RPG\n}", "{work}", "x" * 301])
def test_a_title_that_could_leave_its_quotes_is_refused(title):
    with pytest.raises(AccessError, match="title"):
        _access().params("search", {**_ASKED, "title": title})


def test_the_columns_of_the_answer_become_the_fields_of_a_hit():
    rows = _bound(title="Act", fetch_url="https://x.example/act.xml", in_force_from="2026-07-01")

    (hit,) = _access().hits(rows, engine=None).hits

    assert (hit.title, hit.fetch_url, hit.citation_url) == ("Act", "https://x.example/act.xml", "")
    assert hit.metadata == {"in_force_from": "2026-07-01"}


@pytest.mark.parametrize("payload", [{}, [], {"results": {}}, {"results": {"bindings": ["row"]}}])
def test_an_answer_that_is_no_result_set_is_an_error(payload):
    with pytest.raises(AccessError, match="not a result set"):
        _access().hits(payload, engine=None)


def test_a_record_without_a_search_offers_none():
    source = get_source("ch-fedlex")
    raw = copy.deepcopy(source.model_dump(mode="json", exclude_none=True))
    raw["access"].pop("search")
    raw.pop("lookup")

    access = access_for(parse_source(raw))

    assert access.operations_of(access.config) == ("expression",)
    with pytest.raises(AccessError, match="no operation 'search'"):
        access.url("search", _ASKED)


_AKN = '<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>{}</body></act></akomaNtoso>'
_ARTICLE = '<article eId="{}"><num>Art. {}</num><paragraph><content><p>{}</p></content></paragraph></article>'


def test_the_main_part_keeps_its_numbers_when_the_transitional_part_counts_from_one_again():
    main = _ARTICLE.format("art_1", "1", "The act applies to every building.")
    transitional = _ARTICLE.format("disp_u1/art_1", "1", "The act does not reach back " + "in time " * 40)

    _title, text = engine_for(get_source("ch-fedlex")).text(
        _AKN.format(f"{main}<transitional>{transitional}</transitional>")
    )

    assert "Art. 1. The act applies to every building." in text
    assert "reach back" not in text
