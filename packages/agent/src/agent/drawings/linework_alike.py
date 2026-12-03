from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_probe
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet

MAX_EXAMPLE_SEGMENTS = 400
MAX_SAMPLES = 160
MAX_HYPOTHESES = 40_000
MIN_COVERED = 0.9
MIN_TOLERANCE_PT = 0.75
TOLERANCE_SHARE = 0.03
CROWDED_FACTOR = 4
_QUICK_SAMPLES = 16
SAME_PLACE = 0.5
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


def overlap(first: Box, second: Box) -> float:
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
        if all(overlap(candidate.box, other.box) < SAME_PLACE for other in kept):
            kept.append(candidate)
    return sorted(kept, key=lambda item: (round(item.box[1], 1), round(item.box[0], 1)))


def _besides(kept: Sequence[_Found], example: Box) -> list[_Found]:
    own = max(kept, key=lambda item: overlap(item.box, example), default=None)
    if own is None or overlap(own.box, example) < SAME_PLACE:
        return list(kept)
    return [item for item in kept if item is not own]


def alike(sheet: Sheet, box: Box) -> list[Box]:
    if sheet.scan or not len(sheet.segments):
        return []
    x0, y0, x1, y1 = box
    example_indices = _inside(sheet, (x0, y0, x1, y1))
    if not example_indices or len(example_indices) > MAX_EXAMPLE_SEGMENTS:
        return []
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
        return []
    corners = np.array(((low - centre)[0], (low - centre)[1], (high - centre)[0], (high - centre)[1])).reshape(2, 2)
    crowded = CROWDED_FACTOR * len(example_indices) + 10
    found = [
        hit
        for hypothesis in hypotheses
        if (hit := _check(sheet, coords, hypothesis, samples, corners, tolerance, crowded)) is not None
    ]
    symbol = (float(low[0]), float(low[1]), float(high[0]), float(high[1]))
    return [item.box for item in _besides(_kept(found), symbol)]
