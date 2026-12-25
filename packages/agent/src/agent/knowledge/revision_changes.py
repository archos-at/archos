"""What a newer Fassung changed against the one before, per page pair and by geometry only: the stored comparison."""

from __future__ import annotations

import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal

from agent.drawings import sheet_diff
from agent.drawings import sheet_parts
from agent.drawings import sheet_scale
from agent.drawings.sheet_types import Sheet
from agent.knowledge import revision_geometry
from agent.knowledge import revision_head
from agent.knowledge import revision_items
from agent.knowledge import revision_recheck
from agent.knowledge.revision_change_rows import Kind
from agent.knowledge.revision_change_rows import change_row
from agent.knowledge.revision_change_rows import declared_row
from agent.knowledge.revision_change_rows import guard_of
from agent.knowledge.revision_change_rows import markup_rows
from agent.knowledge.revision_crops import bounds
from agent.knowledge.revision_pairing import Paired
from agent.knowledge.revision_pairing import PairedBy
from agent.knowledge.revision_pairing import pair_sheets

logger = logging.getLogger(__name__)

ENGINE_VERSION = 1
SLICE_PAGES = 12
MAX_PER_PAGE = 400
TOO_HEAVY_S = 45.0
REDRAWN_SHARE = 0.15
PT_PER_MM = 72 / 25.4

State = Literal["aligned", "failed", "redrawn"]
Reason = revision_items.Reason | Literal["redrawn", "too_heavy"]

__all__ = ["Kind", "PairedBy", "State", "compare", "guard_of", "pair_sheets", "page_changes"]


class TooHeavy(Exception):
    pass


@dataclass(frozen=True)
class _Clock:
    started: float
    limit: float

    def check(self) -> None:
        if time.perf_counter() - self.started > self.limit:
            raise TooHeavy


@dataclass(frozen=True)
class _Aligned:
    older: Sheet
    newer: Sheet
    alignment: sheet_diff.Alignment
    found: sheet_diff.Diffed


def failure(reason: Reason, side: revision_items.Side | None = None, count: int | None = None) -> dict[str, Any]:
    return {"reason": reason, "side": side, "count": count}


def _page(pair: Paired, state: State, reasons: list[dict[str, Any]], **found: Any) -> dict[str, Any]:
    empty = {"alignment": None, "changes": [], "declared": None, "answers": [], "more": 0}
    return {
        "older_page": pair.older,
        "newer_page": pair.newer,
        "paired_by": pair.by,
        "state": state,
        "reasons": reasons,
        **empty,
        **found,
    }


def _aligned(
    older_pdf: bytes, newer_pdf: bytes, pair: Paired, picked: revision_items.Picked | None, clock: _Clock
) -> _Aligned | dict[str, Any]:
    older = revision_geometry.read_page(older_pdf, pair.older)
    newer = revision_geometry.read_page(newer_pdf, pair.newer)
    clock.check()
    sides = (("older", older), ("newer", newer))
    reasons = [
        failure("scanned" if sheet.scan else "few_lines", side)  # type: ignore[arg-type]
        for side, sheet in sides
        if sheet.scan or len(sheet.segments) < revision_geometry.MIN_SEGMENTS
    ]
    if reasons:
        return _page(pair, "failed", reasons)
    alignment = (
        sheet_diff.align_by_points(older, newer, picked.older, picked.newer)
        if picked
        else sheet_diff.align(older, newer)
    )
    if isinstance(alignment, sheet_diff.NotAligned):
        why = [failure("points_apart")] if picked else revision_items.why_not_aligned(older, newer, alignment)
        return _page(pair, "failed", why)
    found = sheet_diff.diff(older, newer, alignment, max_share=REDRAWN_SHARE)
    if isinstance(found, sheet_diff.TooDifferent):
        return _page(pair, "redrawn", [failure("redrawn", count=round(found.changed_share * 100))])
    clock.check()
    return _Aligned(older, newer, alignment, found)


def _reading_order(change: dict[str, Any]) -> tuple[float, float]:
    box = change["newer_box"]
    return round(box["y"] + box["h"] / 2, 2), box["x"]


def _scale(sheet: Sheet) -> int | None:
    reading = sheet_scale.scale_at(sheet, (sheet.width_pt / 2, sheet.height_pt / 2))
    return None if reading.state == "uncalibrated" or reading.ratio is None else round(reading.ratio)


def _alignment(laid: _Aligned, matrix: list[float], head: bool) -> dict[str, Any]:
    alignment = laid.alignment
    return {
        "by": revision_items.aligned_by(alignment),
        "matrix": matrix,
        "anchors": alignment.agreeing,
        "grid": revision_items.axis_labels(alignment.agreeing_texts),
        "max_deviation_mm": round(alignment.residual_pt / PT_PER_MM, 1),
        "detects_from_mm": revision_items.DETECTS_FROM_MM,
        "scale": _scale(laid.newer),
        "title_block_excluded": head,
        "not_compared": list(revision_items.NOT_COMPARED),
    }


def _listed(
    laid: _Aligned, places: revision_head.Places, pdfs: tuple[bytes, bytes], pair: Paired, matrix: list[float]
) -> tuple[list[dict[str, Any]], list[revision_geometry.Moved]]:
    moves = laid.found.moves([change.box for change in places.drawing])
    cells = sheet_parts.Cells.of(laid.found, laid.older)
    parts = sheet_parts.split(cells, places.drawing, moves)
    carried = [part.move for part in parts if part.move is not None]
    moved = {id(move): revision_geometry.moved(laid.newer, move) for move in (*moves, *carried)}
    rows = [change_row(laid.older, laid.newer, part, moved.get(id(part.move))) for part in parts]
    rows += markup_rows(*pdfs, (pair.older, pair.newer), matrix)
    return sorted(rows, key=_reading_order), list(moved.values())


def page_changes(
    older_pdf: bytes,
    newer_pdf: bytes,
    pair: Paired,
    marks: Sequence[revision_recheck.Mark],
    picked: revision_items.Picked | None = None,
    limit: float = TOO_HEAVY_S,
) -> dict[str, Any]:
    clock = _Clock(time.perf_counter(), limit)
    try:
        laid = _aligned(older_pdf, newer_pdf, pair, picked, clock)
        if isinstance(laid, dict):
            return laid
        places = revision_head.split(laid.found.changes)
        matrix = sheet_diff.share_matrix(laid.alignment, laid.older, laid.newer)
        changes, moves = _listed(laid, places, (older_pdf, newer_pdf), pair, matrix)
        clock.check()
    except TooHeavy:
        return _page(pair, "failed", [failure("too_heavy")])
    listed = changes[:MAX_PER_PAGE]
    drawn = [bounds(row["newer_box"]) for row in listed if row["kind"] != "markup"]
    asked = [mark for mark in marks if mark.page == pair.older]
    answers, _ = revision_items.answered(pair.newer, asked, matrix, drawn, moves)
    return _page(
        pair,
        "aligned",
        [],
        alignment=_alignment(laid, matrix, places.head is not None),
        changes=[{**row, "found_at": index} for index, row in enumerate(listed)],
        declared=declared_row(laid.newer, places.head),
        answers=answers,
        more=max(0, len(changes) - MAX_PER_PAGE),
    )


def _sheets(numbers: dict[int, str], pages: Sequence[int]) -> list[dict[str, Any]]:
    return [{"page": page, "number": numbers.get(page)} for page in pages]


def _safely(older_pdf: bytes, newer_pdf: bytes, pair: Paired, *args: Any) -> dict[str, Any]:
    try:
        return page_changes(older_pdf, newer_pdf, pair, *args)
    except Exception:  # noqa: BLE001 - one page that cannot be read leaves the other pages compared
        logger.warning("Pages %d → %d of a revision pair could not be compared", pair.older, pair.newer, exc_info=True)
        return _page(pair, "failed", [failure("unreadable")])


def compare(
    older_pdf: bytes,
    newer_pdf: bytes,
    marks: Sequence[revision_recheck.Mark],
    picked: dict[int, revision_items.Picked] | None = None,
    start: int = 0,
    count: int = SLICE_PAGES,
    page_limit: float = TOO_HEAVY_S,
) -> dict[str, Any]:
    try:
        pairing = pair_sheets(older_pdf, newer_pdf)
    except Exception:  # noqa: BLE001 - a file pdfium cannot open is no drawing to compare
        return {"engine": ENGINE_VERSION, "pairs": 0, "came": [], "went": [], "pages": [], "unreadable": True}
    picked = picked or {}
    pages = [
        _safely(older_pdf, newer_pdf, pair, marks, picked.get(pair.newer), page_limit)
        for pair in pairing.pairs[start : start + count]
    ]
    return {
        "engine": ENGINE_VERSION,
        "pairs": len(pairing.pairs),
        "came": _sheets(pairing.numbers["newer"], pairing.came),
        "went": _sheets(pairing.numbers["older"], pairing.went),
        "pages": pages,
        "unreadable": False,
    }
