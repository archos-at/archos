"""A stored change as its row: kind, boxes on both pages, values, guard, room, move, the ink it replaced."""

from __future__ import annotations

import re
from collections.abc import Sequence
from typing import Any
from typing import Literal

from agent.drawings import sheet_diff
from agent.drawings import sheet_figures
from agent.drawings.sheet_parts import Part
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.knowledge import revision_geometry
from agent.knowledge import revision_head
from agent.knowledge import revision_items

INK_SCALE = 10_000
MAX_FIGURE = 60
MAX_LINE = 120

Kind = Literal["added", "removed", "changed", "moved", "markup"]

LEVEL_SIGNED = re.compile(r"(?:^|[\s=:(])[+\-±−]\s?\d{1,4}[.,]\d{1,3}(?!\d)")
LEVEL_LABEL = re.compile(r"\b(?:OK|UK|OKFF|OKRF|OKRD|RDOK|FOK|FBOK|FFB|FFL|OKF|OKD|UKD|OKBr|UKBr|OKT|UKT|OKS|UKS)\b")
DECIMAL = re.compile(r"\d[.,]\d")


def ink_on(sheet: Sheet, segments: Sequence[Box]) -> list[list[int]]:
    sx, sy = INK_SCALE / sheet.width_pt, INK_SCALE / sheet.height_pt
    return [[round(x0 * sx), round(y0 * sy), round(x1 * sx), round(y1 * sy)] for x0, y0, x1, y1 in segments]


def reads_as_level(text: str) -> bool:
    return bool(LEVEL_SIGNED.search(text) or (LEVEL_LABEL.search(text) and DECIMAL.search(text)))


def guard_of(texts: Sequence[str]) -> revision_items.Guard | None:
    if any(revision_items.FIRE_RATING.search(text) for text in texts):
        return "fire_rating"
    if any(reads_as_level(text) for text in texts):
        return "level"
    if {sheet_figures.text_kind(text) for text in texts} & {"dimension", "opening_size"}:
        return "dimension"
    return None


def _figures(figures: Sequence[sheet_diff.FigureChange]) -> list[dict[str, Any]]:
    return [
        {
            "kind": figure.kind,
            "before": inert(figure.before or "", MAX_FIGURE) or None,
            "after": inert(figure.after or "", MAX_FIGURE) or None,
        }
        for figure in figures
    ]


def _kind(part: Part) -> Kind:
    if part.kind == "moved":
        return "moved"
    if part.kind == "figure":
        return part.figures[0].kind
    if part.added_mm < sheet_diff.MIN_CHANGE_MM / 2:
        return "removed"
    if part.removed_mm < sheet_diff.MIN_CHANGE_MM / 2:
        return "added"
    return "changed"


def _move(moved: revision_geometry.Moved) -> dict[str, Any]:
    return {key: value for key, value in revision_geometry.move_row(0, moved).items() if key != "page"}


def change_row(older: Sheet, newer: Sheet, part: Part, moved: revision_geometry.Moved | None) -> dict[str, Any]:
    return {
        "kind": _kind(part),
        "newer_box": revision_geometry.share_box(newer, part.box),
        "older_box": revision_geometry.share_box(older, part.box_before),
        "figures": _figures(part.figures),
        "lines": revision_geometry.lines_of(part) if part.kind == "lines" else None,
        "guard": guard_of([text for figure in part.figures for text in (figure.before, figure.after) if text]),
        "area": revision_items.area_of(newer, part.box),
        "move": None if moved is None else _move(moved),
        "markup": None,
        "ink_before": ink_on(newer, part.ink_before),
    }


def markup_rows(
    older_pdf: bytes, newer_pdf: bytes, pages: tuple[int, int], matrix: list[float]
) -> list[dict[str, Any]]:
    empty = {"figures": [], "lines": None, "guard": None, "area": None, "move": None, "ink_before": []}
    return [
        {"kind": "markup", "newer_box": box, "older_box": None, "markup": name, **empty}
        for name, box in revision_geometry.added_marks(older_pdf, newer_pdf, pages, matrix)
    ]


def declared_row(newer: Sheet, head: sheet_diff.Change | None) -> dict[str, Any] | None:
    if head is None:
        return None
    index = revision_head.index_of(head)
    return {
        "box": revision_geometry.share_box(newer, head.box),
        "index": None if index is None else {"before": index[0], "after": index[1]},
        "lines": [inert(line, MAX_LINE) for line in revision_head.new_lines(head)],
    }
