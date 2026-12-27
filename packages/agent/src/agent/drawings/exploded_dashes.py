"""Dashed lines that a CAD export wrote as separate short strokes: short, in line, evenly spaced."""

from __future__ import annotations

import math

import numpy as np

from agent.drawings.sheet_types import Sheet

MM = 72 / 25.4
MAX_DASH_MM = 15.0
MAX_GAP_MM = 6.0
MIN_GAP_MM = 0.2
MIN_RUN = 4
EVEN_SPREAD = 0.25
_OFFSET_BIN_PT = 0.25


def all_ends(sheet: Sheet) -> np.ndarray:
    return np.frombuffer(sheet.segments.coords, dtype=float).reshape(-1, 4)


def exploded(sheet: Sheet) -> frozenset[int]:
    """The strokes of every exploded dashed line on the page, read as no line at all, as a drawn dash is."""
    kept = sheet.memo.get("exploded_dashes")
    if kept is None:
        kept = sheet.memo["exploded_dashes"] = frozenset(_exploded(all_ends(sheet)))
    return kept


def _exploded(ends: np.ndarray) -> set[int]:
    found: set[int] = set()
    for pieces in _in_line(ends).values():
        if len(pieces) < MIN_RUN:
            continue
        for run in _runs_a_dash_gap_apart(sorted(pieces)):
            found |= _dashes(run)
    return found


def _runs_a_dash_gap_apart(pieces: list[tuple[float, float, int]]) -> list[list[tuple[float, float, int]]]:
    runs = [[pieces[0]]]
    for piece in pieces[1:]:
        if MIN_GAP_MM * MM <= piece[0] - runs[-1][-1][1] <= MAX_GAP_MM * MM:
            runs[-1].append(piece)
        else:
            runs.append([piece])
    return runs


def _in_line(ends: np.ndarray) -> dict[tuple[int, int], list[tuple[float, float, int]]]:
    run = ends[:, 2:] - ends[:, :2]
    length = np.hypot(run[:, 0], run[:, 1])
    groups: dict[tuple[int, int], list[tuple[float, float, int]]] = {}
    for index in np.nonzero((length > 0) & (length <= MAX_DASH_MM * MM))[0]:
        ux, uy = run[index] / length[index]
        if ux < -1e-9 or (abs(ux) <= 1e-9 and uy < 0):
            ux, uy = -ux, -uy
        angle = round(math.degrees(math.atan2(uy, ux)) % 180) % 180
        offset = round((-uy * ends[index, 0] + ux * ends[index, 1]) / _OFFSET_BIN_PT)
        a, b = sorted((ux * ends[index, 0] + uy * ends[index, 1], ux * ends[index, 2] + uy * ends[index, 3]))
        groups.setdefault((angle, offset), []).append((float(a), float(b), int(index)))
    return groups


def _dashes(run: list[tuple[float, float, int]]) -> set[int]:
    if len(run) < MIN_RUN:
        return set()
    inner = run[1:-1] if len(run) > MIN_RUN else run
    gaps = [after[0] - before[1] for before, after in zip(run, run[1:], strict=False)]
    if _even([b - a for a, b, _ in inner]) and _even(gaps):
        return {index for _, _, index in run}
    return set()


def _even(values: list[float]) -> bool:
    """One beat, or a dash-dot with two beats taking turns."""
    beat = np.asarray(values, dtype=float)

    def flat(part: np.ndarray) -> bool:
        return len(part) < 2 or float(np.std(part)) <= EVEN_SPREAD * max(float(np.mean(part)), 1e-9)

    return flat(beat) or (flat(beat[0::2]) and flat(beat[1::2]))
