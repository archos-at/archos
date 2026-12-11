from __future__ import annotations

import math
import statistics
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Literal

from revision_diff_eval.golden import Pair
from revision_diff_eval.golden import Share
from revision_diff_eval.golden import TrueChange
from revision_diff_eval.golden import Verdict

REACH_MM = 5.0
PLACED_MM = 10.0

PageState = Literal["aligned", "redrawn", "failed", "fell_back", "not_run"]
REPORTED_STATES = ("aligned", "redrawn")


@dataclass(frozen=True)
class Place:
    page: int
    box: Share
    guard: str | None = None


@dataclass(frozen=True)
class PageReport:
    page: int
    state: PageState
    reason: str | None = None
    seconds: float | None = None


@dataclass(frozen=True)
class Report:
    pair: str
    engine: str
    pages: tuple[PageReport, ...]
    places: tuple[Place, ...] = ()
    answers_marks: bool = False
    verdicts: dict[str, Verdict | None] = field(default_factory=dict)
    cost_usd: float | None = None
    notes: tuple[str, ...] = ()


def _grown(box: Share, mm: float, page_mm: tuple[float, float]) -> Share:
    dx, dy = mm / page_mm[0], mm / page_mm[1]
    x, y, w, h = box
    return x - dx, y - dy, w + 2 * dx, h + 2 * dy


def _meets(a: Share, b: Share) -> bool:
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


def _within(inner: Share, outer: Share) -> bool:
    return (
        inner[0] >= outer[0]
        and inner[1] >= outer[1]
        and inner[0] + inner[2] <= outer[0] + outer[2]
        and inner[1] + inner[3] <= outer[1] + outer[3]
    )


def _centre_mm(a: Share, b: Share, page_mm: tuple[float, float]) -> float:
    ax, ay = a[0] + a[2] / 2, a[1] + a[3] / 2
    bx, by = b[0] + b[2] / 2, b[1] + b[3] / 2
    return math.hypot((ax - bx) * page_mm[0], (ay - by) * page_mm[1])


@dataclass(frozen=True)
class ChangeScore:
    change: TrueChange
    found: bool
    placed: bool
    off_mm: float | None
    guard_named: bool | None
    places: int = 0


@dataclass(frozen=True)
class PairScore:
    pair: Pair
    report: Report
    changes: tuple[ChangeScore, ...]
    false_places: tuple[Place, ...]
    verdicts: tuple[tuple[str, Verdict, Verdict | None], ...]
    failed_pages: tuple[PageReport, ...]
    redrawn_listed: tuple[int, ...] = ()


def _listing(pair: Pair, place: Place, near: dict[str, Share]) -> str | None:
    met = [change for change in pair.changes if change.page == place.page and _meets(place.box, near[change.id])]
    nearest = min(met, key=lambda change: _centre_mm(place.box, change.place(), pair.page_mm), default=None)
    return None if nearest is None else nearest.id


def score_pair(pair: Pair, report: Report) -> PairScore:
    near = {change.id: _grown(change.place(), REACH_MM, pair.page_mm) for change in pair.changes}
    loose = {change.id: _grown(change.place(), PLACED_MM, pair.page_mm) for change in pair.changes}
    lists = [_listing(pair, place, near) for place in report.places]
    scored = []
    unmeasured = {page.page for page in report.pages if page.state == "not_run"}
    for change in (change for change in pair.changes if change.page not in unmeasured):
        hits = [place for place in report.places if place.page == change.page and _meets(place.box, near[change.id])]
        best = min(hits, key=lambda place: _centre_mm(place.box, change.place(), pair.page_mm), default=None)
        named = None
        if change.guard is not None and hits:
            named = any(place.guard == change.guard for place in hits)
        scored.append(
            ChangeScore(
                change=change,
                found=bool(hits),
                placed=any(_within(place.box, loose[change.id]) for place in hits),
                off_mm=None if best is None else round(_centre_mm(best.box, change.place(), pair.page_mm), 1),
                guard_named=named,
                places=lists.count(change.id),
            )
        )
    false = tuple(
        place
        for place in report.places
        if not any(place.page == change.page and _meets(place.box, near[change.id]) for change in pair.changes)
    )
    asked = pair.marks if report.answers_marks else ()
    verdicts = tuple((mark.id, mark.verdict, report.verdicts.get(mark.id)) for mark in asked)
    failed = tuple(page for page in report.pages if page.state not in REPORTED_STATES)
    listed = tuple(
        page for page in pair.redrawn if page not in unmeasured and any(place.page == page for place in report.places)
    )
    return PairScore(pair, report, tuple(scored), false, verdicts, failed, listed)


@dataclass(frozen=True)
class Totals:
    engine: str
    pairs: int
    sheets: int
    changes: int
    found: int
    guarded: int
    guarded_found: int
    guard_named: int
    placed: int
    off_mm_median: float | None
    false_places: int
    null_pairs: int
    null_false_places: int
    null_pairs_with_false: int
    marks: int
    verdicts_right: int
    failed_pages: tuple[tuple[str, int, str, str | None], ...]
    seconds_per_page: float | None
    cost_per_pair_usd: float | None
    by_kind: dict[str, tuple[int, int]]
    title_block: int = 0
    title_block_found: int = 0
    counted_twice: int = 0
    redrawn_pages: int = 0
    redrawn_listed: int = 0

    @property
    def recall(self) -> float | None:
        return self.found / self.changes if self.changes else None

    @property
    def guarded_recall(self) -> float | None:
        return self.guarded_found / self.guarded if self.guarded else None

    @property
    def false_per_sheet(self) -> float | None:
        return self.false_places / self.sheets if self.sheets else None

    @property
    def verdict_accuracy(self) -> float | None:
        return self.verdicts_right / self.marks if self.marks else None

    @property
    def placed_share(self) -> float | None:
        return self.placed / self.found if self.found else None

    @property
    def silent_failures(self) -> int:
        return sum(1 for *_, reason in self.failed_pages if not reason)


def totals(engine: str, scores: Sequence[PairScore]) -> Totals:
    changes = [c for s in scores for c in s.changes if not c.change.title_block]
    title_block = [c for s in scores for c in s.changes if c.change.title_block]
    guarded = [c for c in changes if c.change.guard is not None]
    nulls = [s for s in scores if s.pair.null]
    seconds = [p.seconds for s in scores for p in s.report.pages if p.seconds is not None]
    costs = [s.report.cost_usd for s in scores if s.report.cost_usd is not None]
    offs = [c.off_mm for c in changes if c.off_mm is not None]
    marks = [v for s in scores for v in s.verdicts]
    kinds: dict[str, tuple[int, int]] = {}
    for c in changes:
        found, total = kinds.get(c.change.kind, (0, 0))
        kinds[c.change.kind] = (found + c.found, total + 1)
    return Totals(
        engine=engine,
        pairs=len(scores),
        sheets=sum(s.pair.pages for s in scores),
        changes=len(changes),
        found=sum(c.found for c in changes),
        guarded=len(guarded),
        guarded_found=sum(c.found for c in guarded),
        guard_named=sum(bool(c.guard_named) for c in guarded),
        placed=sum(c.placed for c in changes),
        off_mm_median=round(statistics.median(offs), 1) if offs else None,
        false_places=sum(len(s.false_places) for s in scores),
        null_pairs=len(nulls),
        null_false_places=sum(len(s.false_places) for s in nulls),
        null_pairs_with_false=sum(1 for s in nulls if s.false_places),
        marks=len(marks),
        verdicts_right=sum(1 for _, truth, said in marks if said == truth),
        failed_pages=tuple((s.pair.name, p.page, p.state, p.reason) for s in scores for p in s.failed_pages),
        seconds_per_page=round(sum(seconds) / len(seconds), 3) if seconds else None,
        cost_per_pair_usd=round(sum(costs) / len(costs), 5) if costs else None,
        by_kind=kinds,
        title_block=len(title_block),
        title_block_found=sum(c.found for c in title_block),
        counted_twice=sum(1 for c in changes if c.places > 1),
        redrawn_pages=sum(len(s.pair.redrawn) for s in scores),
        redrawn_listed=sum(len(s.redrawn_listed) for s in scores),
    )


@dataclass(frozen=True)
class Bar:
    name: str
    met: bool | None
    reading: str


def bars(t: Totals) -> tuple[Bar, ...]:

    def share(value: float | None) -> str:
        return "n/a" if value is None else f"{value:.0%}"

    return (
        Bar(
            "every guarded change found",
            None if not t.guarded else t.guarded_found == t.guarded,
            f"{t.guarded_found}/{t.guarded}",
        ),
        Bar(
            "at least 95 % of all changes found",
            None if not t.changes else (t.recall or 0) >= 0.95,
            f"{t.found}/{t.changes} ({share(t.recall)})",
        ),
        Bar(
            "0 changes counted twice",
            None if not t.found else t.counted_twice == 0,
            f"{t.counted_twice} of {t.found} found",
        ),
        Bar(
            "placed within 10 mm ≥ 90 %",
            None if not t.found else (t.placed_share or 0) >= 0.9,
            f"{t.placed}/{t.found} ({share(t.placed_share)})",
        ),
        Bar(
            "a redrawn page lists nothing",
            None if not t.redrawn_pages else t.redrawn_listed == 0,
            f"{t.redrawn_listed} of {t.redrawn_pages} listed changes",
        ),
        Bar(
            "at most 1 false change per sheet",
            None if not t.sheets else (t.false_per_sheet or 0) <= 1,
            f"{t.false_places} on {t.sheets} sheets",
        ),
        Bar(
            "0 false changes on unchanged re-exports",
            None if not t.null_pairs else t.null_false_places == 0,
            f"{t.null_false_places} on {t.null_pairs} pairs",
        ),
        Bar(
            "at least 95 % of verdicts right",
            None if not t.marks else (t.verdict_accuracy or 0) >= 0.95,
            f"{t.verdicts_right}/{t.marks} ({share(t.verdict_accuracy)})",
        ),
        Bar(
            "failed alignments named, never silent",
            t.silent_failures == 0,
            f"{len(t.failed_pages)} failed, {t.silent_failures} silent",
        ),
    )
