from __future__ import annotations

import pytest
from knowledge_layer.search import SearchArgs
from knowledge_layer.search import parse_args
from knowledge_layer.search import scoped_filters
from knowledge_layer.vector_store import translate


def _parse(filters: dict | None, shelf: str | None = None, refers_to: str | None = None) -> SearchArgs | str:
    return parse_args(
        query="Fluchtweglänge",
        filters=filters,
        doc_class=None,
        title_contains=None,
        file_name=None,
        folder=None,
        match="meaning",
        context=None,
        group_by=None,
        stemmed=False,
        shelf=shelf,
        document_type=None,
        refers_to=refers_to,
    )


def test_a_shelf_filter_becomes_the_shelf_argument() -> None:
    args = _parse({"shelf": "project"})

    assert isinstance(args, SearchArgs)
    assert args.shelf == "project"
    assert args.filters is None


def test_a_shelf_filter_beside_a_real_one_keeps_the_real_one() -> None:
    args = _parse({"shelf": "office", "content_type": "text"})

    assert isinstance(args, SearchArgs)
    assert (args.shelf, args.filters) == ("office", {"content_type": "text"})


def test_an_explicit_shelf_argument_wins_over_the_filter() -> None:
    assert scoped_filters({"shelf": "office"}, "project") == (None, "project")


def test_a_shelf_filter_with_an_operator_is_refused_with_the_argument_to_use() -> None:
    refusal = _parse({"shelf": {"$eq": "project"}})

    assert isinstance(refusal, str)
    assert '`shelf="project"`' in refusal


@pytest.mark.parametrize(
    "filters",
    [{"author": "Huber"}, {"$and": [{"content_type": "text"}, {"author": "Huber"}]}],
)
def test_an_unindexed_field_is_refused_as_a_sentence_not_an_exception(filters: dict) -> None:
    refusal = _parse(filters)

    assert isinstance(refusal, str)
    assert "'author'" in refusal


@pytest.mark.parametrize(
    "field",
    [
        "added_at",
        "document_date",
        "dossier_facts",
        "folder_path",
        "image_key",
        "pages_not_read",
        "parties",
        "project_id",
    ],
)
def test_a_field_no_passage_is_stored_with_is_refused_instead_of_finding_nothing(field: str) -> None:
    refusal = _parse({field: "2026-01-01"})

    assert isinstance(refusal, str)
    assert f"'{field}'" in refusal


def test_what_passes_the_check_is_what_the_store_can_translate() -> None:
    args = _parse({"$or": [{"content_type": "text"}, {"doc_class": {"$in": ["law", "oib_guideline"]}}]})

    assert isinstance(args, SearchArgs)
    translate(args.filters)


@pytest.mark.parametrize("refers_to", ["Wiener Bauordnung", "Statikbericht", "fire_safety_concept"])
def test_a_reference_nothing_recognises_is_refused_not_searched_without_it(refers_to: str) -> None:
    refusal = _parse(None, refers_to=refers_to)

    assert isinstance(refusal, str)
    assert repr(refers_to) in refusal


@pytest.mark.parametrize("spelling", ["EN 1992", "§ 5 BauO", "A-101", "Brandschutzkonzept"])
def test_the_spellings_the_refusal_offers_are_recognised(spelling: str) -> None:
    refusal = _parse(None, refers_to="Wiener Bauordnung")
    args = _parse(None, refers_to=spelling)

    assert isinstance(refusal, str) and f"`{spelling}`" in refusal
    assert isinstance(args, SearchArgs) and args.refers_to == spelling


def test_a_blank_reference_is_no_reference() -> None:
    args = _parse(None, refers_to="  ")

    assert isinstance(args, SearchArgs)
    assert args.refers_to is None
