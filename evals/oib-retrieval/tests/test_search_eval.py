import json
import re

import pytest
from oib_retrieval.search_eval import index
from oib_retrieval.search_eval import scoring
from oib_retrieval.search_eval import stages
from oib_retrieval.search_eval.queryset import CATEGORIES
from oib_retrieval.search_eval.queryset import Answer
from oib_retrieval.search_eval.queryset import Query
from oib_retrieval.search_eval.queryset import load_queries
from oib_retrieval.search_eval.queryset import normalized
from oib_retrieval.search_eval.queryset import query_set_problems

RL2 = "oib-rl-2-2023-text-80c174ce27a0.pdf"


def answer(file: str, *patterns: str) -> Answer:
    return Answer(files=(file,), patterns=tuple(re.compile(p.casefold()) for p in patterns))


def query(qid: str, *relevant: Answer, category: str = "law_lookup") -> Query:
    return Query(id=qid, category=category, query=qid, source="modelled", relevant=tuple(relevant))


def test_the_query_set_loads_and_covers_every_category_with_dev_queries_traced_to_langfuse():
    queries = load_queries()
    counts = {category: sum(q.category == category for q in queries) for category in CATEGORIES}
    assert all(count >= 10 for count in counts.values()), counts
    traced = [q for q in queries if q.source.startswith("langfuse:")]
    assert len(traced) >= 30
    assert all(re.fullmatch(r"langfuse:[0-9a-f]{32}/[0-9a-f]{16}", q.source) for q in traced)


def test_every_labelled_file_is_in_the_fixed_index_manifest():
    indexed = {item.file for item in index.load_manifest()}
    labelled = {name for q in load_queries() for unit in q.relevant for name in unit.files}
    assert labelled <= indexed, sorted(labelled - indexed)


def test_the_dev_retrieval_settings_the_eval_pins_are_recorded_beside_the_manifest():
    payload = json.loads(index.manifest_path().read_text(encoding="utf-8"))
    assert payload["dev_retrieval_settings"]["knowledge.top_k"] >= 1


def test_every_base_file_carries_devs_country_and_title_and_each_guideline_its_edition():
    base = [item for item in index.load_manifest() if item.shelf == "base"]
    assert all(item.mark and item.mark.get("country_id") == "AT" and item.display_title for item in base)
    guidelines = [item for item in base if item.doc_class == "oib_guideline"]
    assert guidelines and all(item.mark.get("edition_id") for item in guidelines)


def test_a_no_answer_query_with_a_label_and_a_lookup_without_one_are_both_refused():
    labelled_nothing = query("none-x", answer(RL2, "x"), category="no_answer")
    unlabelled = query("law-x")
    problems = query_set_problems([labelled_nothing, unlabelled])
    assert any("none-x" in problem for problem in problems)
    assert any("law-x" in problem for problem in problems)


def test_a_pair_must_share_its_answer():
    first = Query("ev-a", "everyday_vs_terms", "a", "modelled", (answer(RL2, "40 m"),), pair="ev")
    second = Query("ev-b", "everyday_vs_terms", "b", "modelled", (answer(RL2, "35 m"),), pair="ev")
    assert query_set_problems([first, second]) == ["pair ev: needs exactly two queries with the same relevant units"]


def test_matching_ignores_soft_hyphens_line_break_hyphens_and_sharp_s():
    text = "Ein Fluchtweg von höchstens 40 m Geh￾weg- länge zur Außen­luft"
    assert normalized(text) == "ein fluchtweg von höchstens 40 m gehweglänge zur aussenluft"
    assert answer(RL2, "40 m gehweglänge", "außenluft").answered_by(RL2, text)
    assert not answer(RL2, "40 m gehweglänge").answered_by("oib-rl-2-2019.pdf", text)


def passages(*specs: tuple[str, str]) -> list[scoring.Passage]:
    return [scoring.Passage(file_name=file, text=text) for file, text in specs]


def test_recall_counts_answers_found_by_rank_k_and_mrr_takes_the_first():
    wanted = query("q", answer(RL2, "40 m"), answer(RL2, "1\\.200 m"))
    results = passages(
        *[("other.pdf", "noise")] * 3, (RL2, "höchstens 40 m"), *[("other.pdf", "noise")] * 4, (RL2, "1.200 m²")
    )
    outcome = scoring.Outcome(query=wanted, results=results, pool=results)
    assert outcome.unit_ranks() == [4, 9]
    assert outcome.recall_at(5) == pytest.approx(0.5)
    assert outcome.recall_at(10) == pytest.approx(1.0)
    assert outcome.reciprocal_rank() == pytest.approx(0.25)


def test_pool_recall_separates_a_retrieval_loss_from_a_rerank_loss():
    wanted = query("q", answer(RL2, "40 m"))
    pool = passages(("other.pdf", "noise"), (RL2, "40 m"))
    lost_by_rerank = scoring.Outcome(query=wanted, results=pool[:1], pool=pool)
    assert lost_by_rerank.recall_at(10) == 0.0
    assert lost_by_rerank.pool_recall() == 1.0


def test_a_no_answer_query_passes_by_returning_nothing_or_a_flagged_gap_and_is_left_out_of_recall():
    nothing = query("none", category="no_answer")
    found = query("law", answer(RL2, "40 m"))
    outcomes = [
        scoring.Outcome(query=nothing, results=passages(("other.pdf", "noise")), pool=[], coverage_gap=True),
        scoring.Outcome(query=nothing, results=passages(("other.pdf", "noise")), pool=[]),
        scoring.Outcome(query=found, results=[], pool=[]),
    ]
    summary = scoring.summarize("all", outcomes)
    assert summary.abstain_rate == pytest.approx(0.5)
    assert summary.empty_rate == pytest.approx(1.0)
    assert summary.recall_at_10 == 0.0
    assert [o.query.id for o in scoring.worst(outcomes, 5)] == ["law", "none"]


def test_overlapping_stage_calls_count_once():
    trace = stages.Trace()
    trace.add("qdrant", 0.0, 0.2)
    trace.add("qdrant", 0.1, 0.3)
    trace.add("qdrant", 0.5, 0.6)
    assert trace.milliseconds() == {"qdrant": pytest.approx(400.0)}
