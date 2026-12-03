from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_probe
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet

MAX_EXAMPLE_SEGMENTS = 400
MAX_SAMPLES = 160
MAX_HYPOTHESES = 40_000
MAX_LISTED = 200
MIN_COVERED = 0.9
MIN_TOLERANCE_PT = 0.75
TOLERANCE_SHARE = 0.03
CROWDED_FACTOR = 4
_QUICK_SAMPLES = 16
_SAME_PLACE = 0.5
_EDGE_PT = 0.5

_TURNS = tuple(
    np.array(matrix, dtype=float)
    for matrix in (
        ((1, 0), (0, 1)),
        ((0, -1), (1, 0)),
        ((-1, 0), (0, -1)),
        ((0, 1), (-1, 0)),
        ((-1, 0), (0, 1)),
        ((0, -1), (-1, 0)),
        ((1, 0), (0, -1)),
        ((0, 1), (1, 0)),
    )
)


@dataclass(frozen=True)
class Count:
    page: int
    example: tuple[float, float, float, float]
    boxes: tuple[tuple[float, float, float, float], ...]
    total: int

    @property
    def with_example(self) -> int:
        return self.total + 1


@dataclass(frozen=True)
class _Found:
    box: Box
    covered: float


def _coords(sheet: Sheet) -> np.ndarray:
    coords = sheet.memo.get("coords")
    if coords is None:
        coords = sheet.memo["coords"] = np.frombuffer(sheet.segments.coords, dtype=float).reshape(-1, 4)
    return coords


def _inside(sheet: Sheet, box: Box) -> list[int]:
    x0, y0, x1, y1 = box
    near = sheet_probe.index_of(sheet).near_box(x0, y0, x1, y1)
    table = sheet.segments
    kept = []
    for index in sorted(near):
        ax, ay, bx, by = table.ends(index)
        if math.hypot(bx - ax, by - ay) <= sheet_probe.MERGE_PT:
            continue
        if all(x0 - _EDGE_PT <= x <= x1 + _EDGE_PT for x in (ax, bx)) and all(
            y0 - _EDGE_PT <= y <= y1 + _EDGE_PT for y in (ay, by)
        ):
            kept.append(index)
    return kept


def _samples(example: np.ndarray, step: float) -> np.ndarray:
    places = []
    for ax, ay, bx, by in example:
        parts = max(1, math.ceil(math.hypot(bx - ax, by - ay) / step))
        shares = np.linspace(0.0, 1.0, parts + 1)
        places.append(np.column_stack((ax + (bx - ax) * shares, ay + (by - ay) * shares)))
    return np.unique(np.round(np.vstack(places), 6), axis=0)


def _thinned(samples: np.ndarray, most: int) -> np.ndarray:
    if len(samples) <= most:
        return samples
    return samples[np.linspace(0, len(samples) - 1, most).round().astype(int)]


def _distance(points: np.ndarray, segments: np.ndarray) -> np.ndarray:
    start, end = segments[:, :2], segments[:, 2:]
    along = end - start
    squared = np.maximum((along**2).sum(axis=1), 1e-12)
    relative = points[:, None, :] - start[None, :, :]
    share = np.clip((relative * along[None, :, :]).sum(axis=2) / squared[None, :], 0.0, 1.0)
    nearest = start[None, :, :] + share[:, :, None] * along[None, :, :]
    return np.sqrt(((points[:, None, :] - nearest) ** 2).sum(axis=2)).min(axis=1)


def _hypotheses(coords: np.ndarray, anchor: np.ndarray, tolerance: float) -> list[tuple[int, float, float]]:
    vectors = coords[:, 2:] - coords[:, :2]
    lengths = np.hypot(vectors[:, 0], vectors[:, 1])
    anchor_length = math.hypot(anchor[2] - anchor[0], anchor[3] - anchor[1])
    candidates = np.nonzero(np.abs(lengths - anchor_length) <= tolerance)[0]
    found: list[tuple[int, float, float]] = []
    for turn, matrix in enumerate(_TURNS):
        start = matrix @ anchor[:2]
        towards = matrix @ (anchor[2:] - anchor[:2])
        for sign, origin in ((1.0, coords[candidates, :2]), (-1.0, coords[candidates, 2:])):
            off = np.hypot(*(vectors[candidates] * sign - towards).T)
            shifts = origin[off <= tolerance] - start
            found.extend((turn, float(dx), float(dy)) for dx, dy in shifts)
    return sorted(set(found))


def _box_of(matrix: np.ndarray, corners: np.ndarray, shift: np.ndarray) -> Box:
    placed = corners @ matrix.T + shift
    return (
        float(placed[:, 0].min()),
        float(placed[:, 1].min()),
        float(placed[:, 0].max()),
        float(placed[:, 1].max()),
    )


def _overlap(first: Box, second: Box) -> float:
    width = min(first[2], second[2]) - max(first[0], second[0])
    height = min(first[3], second[3]) - max(first[1], second[1])
    if width <= 0 or height <= 0:
        return 0.0
    smaller = min((first[2] - first[0]) * (first[3] - first[1]), (second[2] - second[0]) * (second[3] - second[1]))
    return width * height / max(smaller, 1e-9)


def _check(
    sheet: Sheet,
    coords: np.ndarray,
    hypothesis: tuple[int, float, float],
    samples: np.ndarray,
    corners: np.ndarray,
    tolerance: float,
    crowded: int,
) -> _Found | None:
    turn, dx, dy = hypothesis
    matrix, shift = _TURNS[turn], np.array((dx, dy))
    box = _box_of(matrix, corners, shift)
    grown = (box[0] - tolerance, box[1] - tolerance, box[2] + tolerance, box[3] + tolerance)
    near = sorted(sheet_probe.index_of(sheet).near_box(*grown))
    if not near:
        return None
    local = coords[near]
    placed = samples @ matrix.T + shift
    quick = _thinned(placed, _QUICK_SAMPLES)
    if (_distance(quick, local) <= tolerance).mean() < MIN_COVERED:
        return None
    covered = float((_distance(placed, local) <= tolerance).mean())
    if covered < MIN_COVERED or len(_inside(sheet, grown)) > crowded:
        return None
    return _Found(box, covered)


def _kept(found: Sequence[_Found]) -> list[_Found]:
    kept: list[_Found] = []
    for candidate in sorted(found, key=lambda item: (-item.covered, item.box[1], item.box[0])):
        if all(_overlap(candidate.box, other.box) < _SAME_PLACE for other in kept):
            kept.append(candidate)
    return sorted(kept, key=lambda item: (round(item.box[1], 1), round(item.box[0], 1)))


def _besides(kept: Sequence[_Found], example: Box) -> list[_Found]:
    own = max(kept, key=lambda item: _overlap(item.box, example), default=None)
    if own is None or _overlap(own.box, example) < _SAME_PLACE:
        return list(kept)
    return [item for item in kept if item is not own]


def _too_many(request: Request, why: str) -> NoNumber:
    return NoNumber(why, "draw the box closely around one symbol", request.page, cause="too_dense")


def count(sheet: Sheet, region: Sequence[float], request: Request) -> Count | NoNumber:
    if len(region) != 4 or region[2] <= 0 or region[3] <= 0:
        return NoNumber("'count' needs a box", "pass `region` as [x, y, w, h] around one symbol", request.page)
    if not (0 <= region[0] <= 1 and 0 <= region[1] <= 1 and region[0] + region[2] <= 1 and region[1] + region[3] <= 1):
        return off_page(request)
    x0, y0 = sheet.point((region[0], region[1]))
    x1, y1 = sheet.point((region[0] + region[2], region[1] + region[3]))
    example_indices = _inside(sheet, (x0, y0, x1, y1))
    if not example_indices:
        return NoNumber(
            "no line lies wholly inside the box",
            "draw the box around the whole symbol",
            request.page,
            cause="scan" if sheet.scan else "no_symbol",
        )
    if len(example_indices) > MAX_EXAMPLE_SEGMENTS:
        return _too_many(request, f"{len(example_indices)} lines lie inside the box: too many for one symbol")
    coords = _coords(sheet)
    example = coords[example_indices]
    low, high = example[:, :2].min(axis=0), example[:, :2].max(axis=0)
    low, high = np.minimum(low, example[:, 2:].min(axis=0)), np.maximum(high, example[:, 2:].max(axis=0))
    centre = (low + high) / 2
    relative = example - np.tile(centre, 2)
    diagonal = float(np.hypot(*(high - low)))
    tolerance = max(MIN_TOLERANCE_PT, TOLERANCE_SHARE * diagonal)
    total_length = float(np.hypot(relative[:, 2] - relative[:, 0], relative[:, 3] - relative[:, 1]).sum())
    samples = _thinned(_samples(relative, max(tolerance, total_length / MAX_SAMPLES)), MAX_SAMPLES)
    lengths = np.hypot(relative[:, 2] - relative[:, 0], relative[:, 3] - relative[:, 1])
    anchor = relative[int(np.argmax(lengths))]
    hypotheses = _hypotheses(coords, anchor, tolerance)
    if len(hypotheses) > MAX_HYPOTHESES:
        return _too_many(request, "the symbol's longest line recurs too often on the page to compare every place")
    corners = np.array(((low - centre)[0], (low - centre)[1], (high - centre)[0], (high - centre)[1])).reshape(2, 2)
    crowded = CROWDED_FACTOR * len(example_indices) + 10
    found = [
        hit
        for hypothesis in hypotheses
        if (hit := _check(sheet, coords, hypothesis, samples, corners, tolerance, crowded)) is not None
    ]
    symbol = (float(low[0]), float(low[1]), float(high[0]), float(high[1]))
    kept = _besides(_kept(found), symbol)
    boxes = tuple(sheet.share_box(item.box) for item in kept)
    return Count(request.page, sheet.share_box((x0, y0, x1, y1)), boxes[:MAX_LISTED], len(boxes))


def render_count(found: Count | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return f"No count: {found.reason}.\nRemedy: {found.remedy}."
    lines = [
        f"count: {found.total} occurrences of the symbol besides the example boxed at {_box(found.example)} on page "
        f"{found.page}; {found.with_example} with the example, if the example itself sits on the plan rather than in "
        "a legend (the same linework turned by a quarter, half or three quarters, or mirrored, counts).",
        "Matched by linework only: a symbol drawn differently, or overlapped by other lines, is not counted; "
        "a person should look over the boxes before relying on the number.",
    ]
    shown = found.boxes
    if found.total > len(shown):
        lines.append(f"{len(shown)} of {found.total} boxes are listed.")
    lines.extend(f"  {number}: {_box(box)}" for number, box in enumerate(shown, start=1))
    lines.append(f"  example: {_box(found.example)}")
    return "\n".join(lines)


def _box(box: tuple[float, float, float, float]) -> str:
    return "[" + ", ".join(f"{value:.4f}" for value in box) + "]"
