from __future__ import annotations

from pathlib import Path

from oib_retrieval.qdrant_parity import baseline
from oib_retrieval.qdrant_parity import channels
from oib_retrieval.qdrant_parity import evaluation
from oib_retrieval.qdrant_parity import measures
from oib_retrieval.qdrant_parity import sample

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
HARD_CASES = FIXTURES / "qdrant_lexical_hard_cases.json"


def test_the_hard_case_fixture_loads_and_covers_every_kind_the_gate_names():
    cases = evaluation.load_hard_cases(HARD_CASES)
    assert {case.kind for case in cases} == set(evaluation.HARD_CASE_KINDS)
    queries = {case.query for case in cases}
    for named in ("§ 8", "5.1.1", "REI 90", "Verfahren", "Geschoss", "Gebaeudeklasse"):
        assert named in queries, f"the design's hard case {named!r} left the fixture"


def test_every_oracle_matches_its_own_sample_spelling_and_not_a_neighbour():
    by_id = {case.id: case for case in evaluation.load_hard_cases(HARD_CASES)}
    assert by_id["para-8"].relevant("gemäß § 8 der Statuten")
    assert not by_id["para-8"].relevant("gemäß § 80 der Statuten")
    assert by_id["punkt-5-1-1"].relevant("Punkt 5.1.1 regelt")
    assert not by_id["punkt-5-1-1"].relevant("Punkt 15.1.1 regelt")
    assert by_id["sz-geschoss"].relevant("Obergeschoß") and by_id["sz-geschoss"].relevant("Geschoss")
    assert by_id["uml-gebaeudeklasse-digraph"].relevant("Gebäudeklasse 5")


def test_a_compound_only_case_admits_the_compound_and_not_the_free_word():
    case = next(c for c in evaluation.load_hard_cases(HARD_CASES) if c.id == "comp-only-verfahren")
    assert case.relevant("Das Nachweisverfahren ist anzuwenden.")
    assert not case.relevant("Das Verfahren und das Nachweisverfahren.")


def test_mean_hard_leaves_out_unanswerable_and_non_gating_cases():
    scores = [
        evaluation.HardCaseScore("a", "allcaps_code", 3, 1.0, 1.0, 1.0, 10),
        evaluation.HardCaseScore("b", "compound_only", 3, 0.0, 0.0, 0.0, 10),
        evaluation.HardCaseScore("c", "allcaps_code", 0, 0.0, 0.0, 0.0, 10),
    ]
    assert evaluation.mean_hard(scores, gating_only=True)["r_precision"] == 1.0
    assert evaluation.mean_hard(scores)["r_precision"] == 0.5


def test_graded_scores_skip_queries_without_labels():
    scores = evaluation.score_graded([["a", "b"], ["c"]], [{"b": 3}, {}], ks=(1, 2))
    assert scores.queries == 1
    assert scores.recall == {1: 0.0, 2: 1.0}
    assert scores.mrr == 0.5


def _scores(recall16: float) -> evaluation.RankScores:
    return evaluation.RankScores(queries=1, recall={16: recall16}, ndcg={}, mrr=0.0)


def test_g1b_fails_on_any_exact_mode_difference_even_with_better_recall():
    hard = {"r_precision": 0.5}
    verdict = evaluation.g1b_lexical_verdict(_scores(0.9), _scores(0.5), hard, hard, exact_mismatches=1)
    assert verdict.status == "fail" and "exact mode" in verdict.detail


def test_g1b_fails_when_qdrant_recall_is_below_the_reference():
    hard = {"r_precision": 0.5}
    verdict = evaluation.g1b_lexical_verdict(_scores(0.4), _scores(0.5), hard, hard, exact_mismatches=0)
    assert verdict.status == "fail"
    assert evaluation.g1b_lexical_verdict(_scores(0.5), _scores(0.5), hard, hard, 0).status == "pass"


def test_g2_and_g6_bounds_are_the_design_docs_and_inclusive():
    assert evaluation.g2_latency_verdict({"p95": 230.0}).status == "pass"
    assert evaluation.g2_latency_verdict({"p95": 230.1}).status == "fail"

    def recall(value_at_1: float) -> evaluation.RankScores:
        return evaluation.RankScores(queries=46, recall={1: value_at_1, 5: 1.0, 16: 1.0}, ndcg={}, mrr=0.0)

    assert evaluation.g6_dimension_verdict(recall(0.90), recall(0.89), label="x").status == "pass"
    failed = evaluation.g6_dimension_verdict(recall(0.90), recall(0.888), label="x")
    assert failed.status == "fail", "a drop at the top must fail even when recall@16 is saturated"


def test_the_base_filter_leaves_out_what_production_leaves_out():
    from knowledge_layer.search import base_collection_filters

    assert channels.base_filters([]) == base_collection_filters(None, changes=True)
    assert {"doc_class": {"$nin": ["oib_aenderung"]}} in base_collection_filters(None)["$and"]
    assert {"file_name": {"$nin": ["a.pdf", "b.pdf"]}} in channels.base_filters(["b.pdf", "a.pdf"])["$and"]


def test_the_reference_is_the_gate_reports_chroma_path_and_names_its_source():
    report = (Path(__file__).resolve().parents[3] / "docs" / "audit" / "qdrant-gates-2026-10.md").read_text()
    assert "qdrant-gates-2026-10.md" in baseline.SOURCE
    lexical = baseline.LEXICAL_GOLDEN
    assert f"| {lexical.recall[5]:.3f} | {lexical.recall[10]:.3f} | {lexical.recall[16]:.3f} |" in report
    assert f"| {baseline.LEXICAL_HARD['precision']:.3f} | {baseline.LEXICAL_HARD['r_precision']:.3f} |" in report
    assert f"{baseline.HYBRID['golden_all'].ndcg[10]:.3f} | {baseline.HYBRID['golden_all'].mrr:.3f} |" in report
    assert f"| {baseline.LATENCY_MS['p50']} ms | {baseline.LATENCY_MS['p95']} ms |" in report
    assert f"Chroma {baseline.HYBRID_HARD_R_PRECISION:.3f}" in report


def test_the_regex_scan_finds_the_phrase_with_either_spelling_and_honours_the_base_filter():
    inputs = sample.inputs(HARD_CASES)
    view = measures.Corpus(inputs.chunks, inputs.excluded)
    allowed = [chunk for chunk in inputs.chunks if view.allowed(chunk)]
    by_text = {chunk.chunk_id: chunk.text for chunk in allowed}

    storey = channels.regex_oracle(allowed, "Geschoss")
    section = channels.regex_oracle(allowed, "§ 8")

    assert storey and {by_text[i] for i in storey} == {t for t in by_text.values() if "Geschoß" in t}
    assert len(section) == 1
    assert all(chunk.file_name != sample.CHANGES for chunk in allowed), "the base filter must drop excluded files"
