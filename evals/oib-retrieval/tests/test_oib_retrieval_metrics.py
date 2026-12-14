from pathlib import Path

import pytest
from oib_retrieval import metrics
from oib_retrieval import qrels
from oib_retrieval.citations import extract_units

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


@pytest.fixture(scope="module")
def clause_index() -> qrels.ClauseIndex:
    return qrels.load_clause_index(FIXTURES / "clause_index.json")


@pytest.fixture(scope="module")
def golden() -> qrels.GoldenSet:
    return qrels.load_golden(FIXTURES / "oib_retrieval_golden.json")


def test_forbidden_rate_counts_queries_not_hits_so_three_bad_pages_are_one_failure():
    forbidden = qrels.ForbiddenUnits(("aenderungen_",))
    bad = [("aenderungen_a.pdf", 1), ("aenderungen_a.pdf", 2), ("aenderungen_b.pdf", 3)]
    good = [("oib-rl_2.pdf", 5)]
    rate = metrics.forbidden_rate([bad, good], [forbidden, forbidden], 3)
    assert rate == pytest.approx(0.5)


def test_forbidden_rate_requires_parallel_inputs():
    with pytest.raises(ValueError):
        metrics.forbidden_rate([[("a.pdf", 1)]], [], 3)


def test_the_forbidden_container_matches_by_file_name_prefix_only():
    forbidden = qrels.ForbiddenUnits(("aenderungen_",))
    assert qrels.Unit("aenderungen_oib-rl_2_ausgabe_mai_2023.pdf", 7) in forbidden
    assert qrels.Unit("oib-rl_2_ausgabe_mai_2023.pdf", 7) not in forbidden
    assert ("aenderungen_x.pdf", 1) in forbidden


def test_every_golden_entry_carries_provenance_a_label_method_and_notes(golden):
    for entry in golden.entries:
        assert entry.provenance.strip(), entry.id
        assert entry.label_method.strip(), entry.id
        assert entry.notes.strip(), entry.id
        assert entry.language in ("de", "en"), entry.id


def test_every_german_question_has_an_english_sibling_with_identical_qrels(golden, clause_index):
    qrels.assert_siblings_share_qrels(golden, clause_index)
    assert len(golden.sibling_pairs()) == len({entry.need_id for entry in golden.entries})


def test_the_golden_set_contains_should_refuse_cases_with_empty_qrels(golden):
    refusals = [entry for entry in golden.entries if entry.should_refuse]
    assert len(refusals) >= 4
    assert {entry.language for entry in refusals} == {"de", "en"}
    assert all(not entry.relevant for entry in refusals)


def test_the_golden_set_contains_german_morphology_variants_sharing_one_needs_qrels(golden, clause_index):
    variants = [entry for entry in golden.entries if entry.variant_of is not None]
    assert len(variants) >= 2
    by_id = {entry.id: entry for entry in golden.entries}
    for variant in variants:
        parent = by_id[variant.variant_of]
        assert variant.language == parent.language == "de"
        assert variant.question != parent.question
        assert qrels.expand(variant, clause_index) == qrels.expand(parent, clause_index)


def test_the_forbidden_rule_names_the_amendments_change_logs(golden):
    assert "aenderungen_" in golden.forbidden_file_prefixes


def test_every_golden_label_resolves_against_the_committed_clause_index(golden, clause_index):
    for judged in qrels.build_judgements(golden, clause_index):
        if judged.entry.should_refuse:
            assert judged.graded == {}
        else:
            assert judged.graded, judged.entry.id
            assert all(unit.page > 0 for unit in judged.graded), judged.entry.id


def test_citation_parsing_reads_the_units_the_knowledge_tool_formats():
    answer = "Der Fluchtweg darf 40 m nicht überschreiten (oib-rl_2_ausgabe_mai_2023.pdf, p.13)."
    assert extract_units(answer) == [("oib-rl_2_ausgabe_mai_2023.pdf", 13)]


def test_citation_parsing_ignores_the_collection_qualifier_and_deduplicates_in_order():
    answer = "A.pdf (Projektwissen), p.3 then B.pdf, p.9 then A.pdf, p.3 again"
    assert extract_units(answer) == [("A.pdf", 3), ("B.pdf", 9)]


def test_citation_parsing_returns_nothing_for_an_answer_that_cited_nothing():
    assert extract_units("Dazu enthält der Korpus keine Bestimmung.") == []
    assert extract_units(None) == []
