from __future__ import annotations

from datetime import date

import pytest
from oib_retrieval.binding_rule import questions as labelled
from oib_retrieval.binding_rule import release
from oib_retrieval.binding_rule import runner

ON = date(2026, 12, 17)
SITES = ("AT-6", "AT-9")
ROLE_OF_KIND = {
    "rule": "binding",
    "special_part": "binding",
    "notes": "interpretation",
    "reason": "interpretation",
    "definition": "information",
}


@pytest.fixture(scope="module")
def fixture() -> dict:
    return labelled.load()


@pytest.fixture(scope="module")
def asked(fixture) -> list[labelled.Question]:
    return labelled.questions(fixture)


def test_every_question_is_asked_at_both_sites_except_a_named_other_edition(fixture):
    ids = [raw["id"] for raw in fixture["questions"]]
    assert len(ids) == len(set(ids))
    for raw in fixture["questions"]:
        assert raw["kind"] in labelled.KINDS
        if raw["kind"] != "other_edition":
            assert sorted(raw["answers"]) == list(SITES), raw["id"]


@pytest.mark.parametrize("kind", sorted(ROLE_OF_KIND))
def test_each_answer_is_an_edition_in_the_role_its_kind_asks_for(asked, kind):
    roles = {site: release.edition_roles(site, ON) for site in SITES}
    for question in (question for question in asked if question.kind == kind):
        editions = {answer.split("#", 1)[0] for answer in question.answers}
        assert {roles[question.site].get(edition) for edition in editions} == {ROLE_OF_KIND[kind]}, question.id


def test_a_named_other_edition_does_not_bind_where_it_is_asked(asked):
    for question in (question for question in asked if question.kind == "other_edition"):
        for answer in question.answers:
            assert answer.split("#", 1)[0] not in release.binding_editions(question.site, ON)


def test_a_project_answer_is_a_passage_of_the_invented_documents(fixture, asked):
    held = {passage.key for passage in labelled.project_passages(fixture)}
    for question in (question for question in asked if question.kind == "project"):
        assert question.answers <= held, question.id


def test_the_site_context_binds_what_the_release_binds():
    context = release.site_context("AT-6", ON)
    bound = {use.edition_id for use in context.uses if use.role == "binding"}
    assert bound == {f"edition:{key}" for key in release.binding_editions("AT-6", ON)}
    assert "edition:oib-rl-2-2019" in bound
    assert "edition:oib-rl-2-2023" not in bound


def test_the_site_context_holds_the_edition_table_with_a_commentary_that_has_no_use_there():
    context = release.site_context("AT-9", ON)
    notes = "edition:oib-rl-2-erlaeuterungen-2019"

    assert notes not in {use.edition_id for use in context.uses}
    held = {edition.edition_id: edition for edition in context.editions}
    assert held[notes].interprets == "edition:oib-rl-2-2019"
    assert held[notes].designation == "OIB-Richtlinie 2 - Erläuterungen"
    assert "AT-9" not in held["edition:oib-rl-2-2019"].binding_in
    assert "AT-9" in held["edition:oib-rl-2-2023"].binding_in


def test_each_scope_answers_its_own_examples():
    for key, table in release.scopes().items():
        for example in table["examples"]:
            expected = example["expect"].get("then")
            assert release.applies(table, example["facts"]) is expected, (key, example)


def test_a_special_part_is_unsettled_without_facts_dropped_out_of_scope_and_settled_in_it():
    def special(building):
        uses = release.site_context("AT-6", ON, building).uses
        return {use.edition_id: use.scope_unsettled for use in uses if use.edition_id == "edition:oib-rl-2-3-2019"}

    assert special(None) == {"edition:oib-rl-2-3-2019": True}
    assert special({"escape_level_m": 10}) == {}
    assert special({"escape_level_m": 30}) == {"edition:oib-rl-2-3-2019": False}


def test_every_released_text_has_an_edition_and_a_document_class():
    texts = release.law_texts()
    assert texts
    assert all(text.edition and text.doc_class for text in texts)


def test_the_summary_counts_ranks_the_way_the_table_reads():
    rows = [
        {"kind": "rule", "rank": 1, "pool_rank": 4},
        {"kind": "rule", "rank": 5, "pool_rank": 9},
        {"kind": "rule", "rank": None, "pool_rank": None},
    ]
    numbers = runner.summary(rows)
    assert numbers["hit@3"] == pytest.approx(1 / 3)
    assert numbers["hit@6"] == pytest.approx(2 / 3)
    assert numbers["mrr"] == pytest.approx((1 + 1 / 5) / 3)
    assert numbers["in_pool"] == pytest.approx(2 / 3)
    assert "| rule | 3 |" in runner.render(rows)


def test_a_change_answer_is_a_listed_change_document(fixture, asked):
    listed = {labelled.change_key(name) for name in labelled.change_documents(fixture)}
    assert all(name.startswith("aenderungen_") for name in labelled.change_documents(fixture))
    for question in (question for question in asked if question.kind == "change"):
        assert question.answers <= listed, question.id


def test_a_change_document_above_the_answer_is_counted_only_for_other_questions():
    rows = [
        {"kind": "rule", "rank": 3, "pool_rank": 3, "change_rank": 1},
        {"kind": "rule", "rank": 1, "pool_rank": 1, "change_rank": 2},
        {"kind": "rule", "rank": None, "pool_rank": None, "change_rank": 5},
        {"kind": "change", "rank": 1, "pool_rank": 1, "change_rank": 1},
    ]
    assert runner.summary(rows[:3])["change_above"] == pytest.approx(2 / 3)
    assert runner.summary(rows[3:])["change_above"] == 0.0


def test_the_high_buildings_part_carries_the_word_people_use_for_them():
    uses = {use.edition_id: use for use in release.site_context("AT-9", date(2026, 12, 17)).uses}
    assert uses["edition:oib-rl-2-3-2023"].scope_terms == ("Hochhaus",)
    assert uses["edition:oib-rl-2-2023"].scope_terms == ()


def test_a_commentary_shares_the_scope_of_the_guideline_it_explains():
    def uses(**building):
        context = release.site_context("AT-9", date(2026, 12, 17), building)
        return {use.edition_id.removeprefix("edition:oib-rl-"): use.scope_unsettled for use in context.uses}

    low, unknown = uses(escape_level_m=10, uses=["residential"]), uses()
    assert not {"2-1-2023", "2-1-erlaeuterungen-2023", "2-3-2023", "2-3-erlaeuterungen-2023"} & low.keys()
    assert low["2-2-erlaeuterungen-2023"] and unknown["2-3-erlaeuterungen-2023"]
    assert not low["2-erlaeuterungen-2023"]


def test_the_marks_shown_and_another_guideline_are_counted_per_question():
    rows = [
        {
            "kind": "change",
            "rank": 1,
            "pool_rank": 1,
            "shown_marks": ["content", "content", "unchanged", None, None, None],
        },
        {"kind": "change", "rank": 1, "pool_rank": 1, "shown_marks": ["editorial", "content"], "other_guideline": True},
        {"kind": "rule", "rank": 1, "pool_rank": 1, "other_guideline": False},
        {"kind": "rule", "rank": 1, "pool_rank": 1, "other_guideline": None},
    ]
    numbers = runner.summary(rows[:2])
    assert numbers["content@6"] == pytest.approx((2 / 6 + 1 / 6) / 2)
    assert numbers["unchanged@6"] == pytest.approx((1 / 6) / 2)
    assert numbers["other_guideline"] == 1.0
    assert runner.summary(rows[2:])["other_guideline"] == 0.0
    assert runner.summary(rows[2:])["content@6"] is None
    assert "| change | 2 |" in runner.render(rows)


def test_a_question_naming_a_guideline_counts_a_hit_of_another_one():
    titles = {"a": "OIB-Richtlinie 2, Ausgabe Mai 2023", "b": "OIB-Richtlinie 6, Ausgabe September 2025", "c": ""}
    assert runner._other_guideline("Was ändert sich in OIB-RL 2?", ["a", "c"], titles) is False
    assert runner._other_guideline("Was ändert sich in OIB-RL 2?", ["a", "b"], titles) is True
    assert runner._other_guideline("Wie breit ist ein Fluchtweg?", ["b"], titles) is None


def test_a_run_without_marks_or_titles_counts_nothing_rather_than_zero():
    from oib_retrieval.binding_rule.search import Ranking

    question = labelled.Question("q", "change", "Was ändert sich in OIB-RL 2?", "W", frozenset({"a"}))
    ranking = Ranking(pool=["a"], answer=["a"], answer_ids=["c1", "c2"])
    rows = runner.report([question], [ranking], frozenset(), marks={}, titles={})
    assert rows[0]["shown_marks"] is None
    assert rows[0]["other_guideline"] is None
    numbers = runner.summary(rows)
    assert numbers["content@6"] is None
    assert numbers["unchanged@6"] is None
    assert numbers["other_guideline"] is None
    assert "| – |" in runner.render(rows)


def test_a_change_list_passage_is_read_for_the_marks_it_shows():
    from oib_retrieval.binding_rule import corpus

    def passage(text, marks):
        return corpus.Passage("k", text, text, {"change_marks": marks})

    def file(*passages):
        return corpus.IndexedFile(corpus.BASE, "f.pdf", None, None, {}, passages)

    marked = passage("3.13 Photovoltaik", [{"start": 0, "end": 4, "kind": "content"}])
    blank = passage("3.1  Allgemein", [{"start": 3, "end": 5, "kind": "content"}])
    editorial = passage("4.1 Wände", [{"start": 4, "end": 9, "kind": "editorial"}])
    unmarked = corpus.Passage("k", "table", "table", {})
    assert corpus.marks_by_chunk([file(marked, blank, editorial, unmarked)]) == {
        marked.chunk_id: "content",
        blank.chunk_id: "unchanged",
        editorial.chunk_id: "editorial",
    }
