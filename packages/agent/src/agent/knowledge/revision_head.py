from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

from agent.drawings import sheet_diff
from agent.drawings.sheet_types import Box
from agent.knowledge.title_block import is_revision_label
from agent.knowledge.title_block import reads_as_date
from agent.knowledge.title_block import revision_index_in
from agent.knowledge.title_block import revision_rank

ROW_REACH_HEIGHTS = 20.0
COLUMN_REACH_HEIGHTS = 3.0
INDEX_CELL_REACH_HEIGHTS = 12.0
LABEL_ROW_REACH_HEIGHTS = 12.0
LABEL_COLUMN_REACH_HEIGHTS = 3.0


@dataclass(frozen=True)
class Places:
    drawing: tuple[sheet_diff.Change, ...]
    head: sheet_diff.Change | None


def _texts(figure: sheet_diff.FigureChange) -> list[str]:
    return [text for text in (figure.before, figure.after) if text]


def _keeps_books(figure: sheet_diff.FigureChange) -> bool:
    return any(revision_index_in(text) or reads_as_date(text) for text in _texts(figure))


def _bare_index(figure: sheet_diff.FigureChange) -> tuple[str, str] | None:
    before, after = (figure.before or "").strip(), (figure.after or "").strip()
    if before and after and before != after and revision_rank(before) and revision_rank(after):
        return before, after
    return None


def _index_of(figure: sheet_diff.FigureChange) -> tuple[str | None, str | None]:
    bare = _bare_index(figure)
    if bare:
        return bare
    return revision_index_in(figure.before or ""), revision_index_in(figure.after or "")


def _rank(figure: sheet_diff.FigureChange) -> int:
    if any(revision_index_in(text) for text in _texts(figure)) or _bare_index(figure):
        return 0
    return 1 if _keeps_books(figure) else 2


def _text_only(change: sheet_diff.Change) -> bool:
    return bool(change.figures) and max(change.removed_mm, change.added_mm) < sheet_diff.MIN_CHANGE_MM


def _union(boxes: Sequence[Box]) -> Box:
    return (
        min(box[0] for box in boxes),
        min(box[1] for box in boxes),
        max(box[2] for box in boxes),
        max(box[3] for box in boxes),
    )


def _reach(anchors: Sequence[sheet_diff.Change], down_heights: float = COLUMN_REACH_HEIGHTS) -> Box:
    spans = [figure.span for change in anchors for figure in change.figures if figure.span]
    height = max((span[3] - span[1] for span in spans), default=0.0)
    x0, y0, x1, y1 = _union([change.box for change in anchors])
    across, down = ROW_REACH_HEIGHTS * height, down_heights * height
    return x0 - across, y0 - down, x1 + across, y1 + down


def _within(box: Box, reach: Box) -> bool:
    x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return reach[0] <= x <= reach[2] and reach[1] <= y <= reach[3]


def _folded(head: Sequence[sheet_diff.Change]) -> sheet_diff.Change:
    figures = sorted((figure for change in head for figure in change.figures), key=_rank)
    return sheet_diff.Change(
        kind=head[0].kind if len(head) == 1 else "changed",
        box=_union([change.box for change in head]),
        box_before=_union([change.box_before for change in head]),
        removed_mm=round(sum(change.removed_mm for change in head), 1),
        added_mm=round(sum(change.added_mm for change in head), 1),
        figures=tuple(figures),
    )


def split(changes: Sequence[sheet_diff.Change]) -> Places:
    anchors = [change for change in changes if any(_keeps_books(figure) for figure in change.figures)]
    if not anchors:
        return Places(tuple(changes), None)
    reach, index_cell = _reach(anchors), _reach(anchors, INDEX_CELL_REACH_HEIGHTS)
    head = [
        change
        for change in changes
        if change in anchors
        or (_text_only(change) and _within(change.box, reach))
        or (_text_only(change) and _within(change.box, index_cell) and all(map(_bare_index, change.figures)))
    ]
    return Places(tuple(change for change in changes if change not in head), _folded(head))


def _on(figure: sheet_diff.FigureChange, newer: bool) -> str:
    return ((figure.after if newer else figure.before) or "").strip()


def _height(figure: sheet_diff.FigureChange) -> float:
    return figure.span[3] - figure.span[1] if figure.span else 0.0


def _cell_reach(label: sheet_diff.FigureChange, value: sheet_diff.FigureChange) -> float | None:
    height = _height(label)
    dx, dy = value.at[0] - label.at[0], value.at[1] - label.at[1]
    if abs(dy) <= height and 0 < dx <= LABEL_ROW_REACH_HEIGHTS * height:
        return dx
    if abs(dx) <= LABEL_COLUMN_REACH_HEIGHTS * height and 0 < abs(dy) <= LABEL_COLUMN_REACH_HEIGHTS * height:
        return math.hypot(dx, dy)
    return None


def _labelled_index(figures: Sequence[sheet_diff.FigureChange], newer: bool) -> str | None:
    labels = [figure for figure in figures if is_revision_label(_on(figure, newer))]
    values = [figure for figure in figures if revision_rank(_on(figure, newer))]
    near = [
        (reach, _on(value, newer))
        for label in labels
        for value in values
        if (reach := _cell_reach(label, value)) is not None
    ]
    return min(near)[1] if near else None


def index_of(head: sheet_diff.Change) -> tuple[str | None, str | None] | None:
    """The revision index the title block printed before and prints now, where it reads one."""
    indexed = next((figure for figure in head.figures if _rank(figure) == 0), None)
    before, after = _index_of(indexed) if indexed else (None, None)
    before = before or _labelled_index(head.figures, newer=False)
    after = after or _labelled_index(head.figures, newer=True)
    return (before, after) if before or after else None


def new_lines(head: sheet_diff.Change) -> list[str]:
    """What the title block prints now that it did not, beyond its index and date: the revision table's rows."""
    return [figure.after for figure in head.figures if figure.after and figure.kind != "removed" and _rank(figure) == 2]


def words(head: sheet_diff.Change) -> str:
    before, after = index_of(head) or (None, None)
    if before and after and before != after:
        return f"Title block changed: index {before} → {after}"
    if after or before:
        return f"Title block changed: index {after or before}"
    return "Title block changed"
