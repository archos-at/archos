from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from agent.drawings.sheet_listing import Listing
from agent.drawings.sheet_listing import in_region
from agent.drawings.sheet_listing import printed
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Figure
from agent.drawings.sheet_types import Sheet

MIN_COVERED_SHARE = 0.25
MIN_ACROSS_SHARE = 0.4


@dataclass(frozen=True)
class Overlap:
    first: Figure
    second: Figure
    covered: float


def _area(box: Box) -> float:
    return max(0.0, box[2] - box[0]) * max(0.0, box[3] - box[1])


def _span(low_a: float, high_a: float, low_b: float, high_b: float) -> float:
    return max(0.0, min(high_a, high_b) - max(low_a, low_b))


def _overlap(first: Figure, second: Figure) -> Overlap | None:
    a, b = first.box, second.box
    across_x, across_y = _span(a[0], a[2], b[0], b[2]), _span(a[1], a[3], b[1], b[3])
    smaller = min(_area(a), _area(b))
    if smaller <= 0 or across_x <= 0 or across_y <= 0:
        return None
    thinner = min(a[3] - a[1], b[3] - b[1]) if first.angle in (0, 180) else min(a[2] - a[0], b[2] - b[0])
    across = across_y if first.angle in (0, 180) else across_x
    covered = across_x * across_y / smaller
    if covered < MIN_COVERED_SHARE or across < MIN_ACROSS_SHARE * thinner:
        return None
    return Overlap(first, second, covered)


def _overlapping_later(ordered: list[Figure], index: int) -> list[Overlap]:
    first, found = ordered[index], []
    for second in ordered[index + 1 :]:
        if second.box[0] >= first.box[2]:
            break
        found.append(_overlap(first, second))
    return [hit for hit in found if hit is not None]


def overlaps(figures: Sequence[Figure]) -> list[Overlap]:
    ordered = sorted(figures, key=lambda figure: figure.box[0])
    found = [hit for index in range(len(ordered)) for hit in _overlapping_later(ordered, index)]
    return sorted(found, key=lambda hit: -hit.covered)


def _row(sheet: Sheet, hit: Overlap) -> str:
    x, y = sheet.share(hit.first.centre)
    return f"{printed(hit.first)} || {printed(hit.second)} | {hit.covered:.0%} covered | x={x:.4f} y={y:.4f}"


def _holds(box: Box, point: tuple[float, float]) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]


def overstruck(sheet: Sheet, figures: Sequence[Figure]) -> list[tuple[Figure, int]]:
    centres = [((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) for box in sheet.overstruck]
    counted = [(figure, sum(_holds(figure.box, centre) for centre in centres)) for figure in figures]
    return sorted(((figure, n) for figure, n in counted if n), key=lambda found: -found[1])


def _struck_row(sheet: Sheet, figure: Figure, glyphs: int) -> str:
    x, y = sheet.share(figure.centre)
    return f"{printed(figure)} | {glyphs} glyph(s) of another text printed over it, read as one | x={x:.4f} y={y:.4f}"


def text_overlaps(sheet: Sheet, region: Sequence[float] | None = None, limit: int = 50) -> Listing:
    if sheet.scan or not sheet.figures:
        return Listing(("The page has no text layer to check: read it with look.",))
    checked = in_region(sheet, sheet.figures, region)
    found = overlaps(checked)
    struck = overstruck(sheet, checked)
    if not found and not struck:
        return Listing(
            (
                f"No two printed figures overlap ({len(checked):,} checked). Text crossed by linework is not "
                "checked here: look for it.",
            )
        )
    rows = [_struck_row(sheet, figure, glyphs) for figure, glyphs in struck] + [_row(sheet, hit) for hit in found]
    shown = rows[:limit]
    cut = f" {len(shown)} of {len(rows)} are listed." if len(shown) < len(rows) else ""
    head = (
        "Printed text lying on top of other text, from the file's text layer, worst first. A row 'read as one' is "
        "two texts printed on one spot so closely that they read as a single garbled figure; a row 'first || "
        f"second' is two figures whose boxes overlap, with the share of the smaller one covered.{cut} Every row is "
        "a place where a reader may not make out the text; report each one. Text crossed by linework is not "
        "checked here."
    )
    return Listing((head,), tuple(shown))
