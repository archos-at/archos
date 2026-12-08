from __future__ import annotations

import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field

from oib_retrieval.search_eval.queryset import CATEGORIES
from oib_retrieval.search_eval.queryset import Query

CUTOFFS = (5, 10)


@dataclass(frozen=True)
class Passage:
    file_name: str
    text: str
    clause: str = ""
    page: int | None = None

    def label(self) -> str:
        where = f" p.{self.page}" if self.page else ""
        clause = f" [{self.clause}]" if self.clause else ""
        return f"{self.file_name}{where}{clause}"


@dataclass
class Outcome:
    query: Query
    results: list[Passage]
    pool: list[Passage]
    coverage_gap: bool = False
    refusal: str | None = None
    stages_ms: dict[str, float] = field(default_factory=dict)

    @property
    def empty(self) -> bool:
        return not self.results

    @property
    def abstained(self) -> bool:
        return self.empty or self.coverage_gap

    def unit_ranks(self) -> list[int | None]:
        return [first_rank(unit, self.results) for unit in self.query.relevant]

    def recall_at(self, k: int) -> float:
        ranks = self.unit_ranks()
        return sum(1 for rank in ranks if rank is not None and rank <= k) / len(ranks) if ranks else 0.0

    def reciprocal_rank(self) -> float:
        found = [rank for rank in self.unit_ranks() if rank is not None]
        return 1.0 / min(found) if found else 0.0

    def pool_recall(self) -> float:
        ranks = [first_rank(unit, self.pool) for unit in self.query.relevant]
        return sum(1 for rank in ranks if rank is not None) / len(ranks) if ranks else 0.0

    def document_hit_at(self, k: int) -> bool:
        wanted = {name for unit in self.query.relevant for name in unit.files}
        return any(passage.file_name in wanted for passage in self.results[:k])


def first_rank(unit, passages: Sequence[Passage]) -> int | None:
    for rank, passage in enumerate(passages, start=1):
        if unit.answered_by(passage.file_name, passage.text):
            return rank
    return None


def _percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, round(pct / 100 * (len(ordered) - 1))))
    return ordered[index]


@dataclass(frozen=True)
class Summary:
    name: str
    queries: int
    recall_at_5: float | None
    recall_at_10: float | None
    mrr: float | None
    pool_recall: float | None
    document_hit_at_10: float | None
    empty_rate: float
    abstain_rate: float | None
    total_ms_p50: float
    total_ms_p95: float


def summarize(name: str, outcomes: list[Outcome]) -> Summary:
    answerable = [o for o in outcomes if o.query.answerable]
    unanswerable = [o for o in outcomes if not o.query.answerable]

    def mean(values: list[float]) -> float | None:
        return round(statistics.fmean(values), 3) if values else None

    totals = [o.stages_ms.get("total", 0.0) for o in outcomes]
    return Summary(
        name=name,
        queries=len(outcomes),
        recall_at_5=mean([o.recall_at(5) for o in answerable]),
        recall_at_10=mean([o.recall_at(10) for o in answerable]),
        mrr=mean([o.reciprocal_rank() for o in answerable]),
        pool_recall=mean([o.pool_recall() for o in answerable]),
        document_hit_at_10=mean([float(o.document_hit_at(10)) for o in answerable]),
        empty_rate=round(sum(o.empty for o in answerable) / len(answerable), 3) if answerable else 0.0,
        abstain_rate=mean([float(o.abstained) for o in unanswerable]),
        total_ms_p50=round(_percentile(totals, 50), 1),
        total_ms_p95=round(_percentile(totals, 95), 1),
    )


def by_category(outcomes: list[Outcome]) -> list[Summary]:
    rows = [
        summarize(category, [o for o in outcomes if o.query.category == category])
        for category in CATEGORIES
        if any(o.query.category == category for o in outcomes)
    ]
    return [*rows, summarize("all", outcomes)]


def stage_percentiles(outcomes: list[Outcome]) -> dict[str, dict[str, float]]:
    stages = sorted({stage for o in outcomes for stage in o.stages_ms})
    table: dict[str, dict[str, float]] = {}
    for stage in stages:
        values = [o.stages_ms[stage] for o in outcomes if stage in o.stages_ms]
        table[stage] = {
            "calls": len(values),
            "p50": round(_percentile(values, 50), 1),
            "p95": round(_percentile(values, 95), 1),
            "max": round(max(values), 1),
        }
    return table


def pair_agreement(outcomes: list[Outcome]) -> list[tuple[str, float, float]]:
    pairs: dict[str, list[Outcome]] = {}
    for outcome in outcomes:
        if outcome.query.pair:
            pairs.setdefault(outcome.query.pair, []).append(outcome)
    rows = []
    for pair, members in sorted(pairs.items()):
        everyday, terms = sorted(members, key=lambda o: o.query.id)
        rows.append((pair, everyday.reciprocal_rank(), terms.reciprocal_rank()))
    return rows


def worst(outcomes: list[Outcome], count: int) -> list[Outcome]:
    def badness(outcome: Outcome) -> tuple[float, float, str]:
        if not outcome.query.answerable:
            return (0.0 if outcome.abstained else 1.0, 0.0, outcome.query.id)
        return (1.0 - outcome.recall_at(10), 1.0 - outcome.reciprocal_rank(), outcome.query.id)

    ranked = sorted(outcomes, key=badness, reverse=True)
    return [o for o in ranked if badness(o)[0] > 0 or badness(o)[1] > 0.5][:count]
