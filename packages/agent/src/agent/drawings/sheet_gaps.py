from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from shapely.geometry import LineString

from agent.drawings import sheet_probe
from agent.drawings.sheet_types import Sheet

IN_LINE_DEGREES = 3.0
GLAZED_REACH = 5.0
IN_LINE_OFFSET_PT = 0.5
_BIN_DEGREES = 3.0
_BINS = round(180 / _BIN_DEGREES)
_LATERAL_OFFSET = 1 << 20
_LATERAL_SPAN = 1 << 21
_ALONG_SPAN = 1e5
_ALONG_OFFSET = 5e4
_EPSILON = 0.01


def outward_ends(sheet: Sheet, barriers: Sequence[int]) -> tuple[np.ndarray, np.ndarray]:
    coords = np.asarray([sheet.segments.ends(index) for index in barriers], dtype=float).reshape(-1, 4)
    starts, stops = coords[:, :2], coords[:, 2:]
    units = (stops - starts) / np.linalg.norm(stops - starts, axis=1)[:, None]
    places, directions = np.empty((2 * len(coords), 2)), np.empty((2 * len(coords), 2))
    places[0::2], places[1::2] = stops, starts
    directions[0::2], directions[1::2] = units, -units
    return places, directions


@dataclass(frozen=True)
class _Framed:
    along: np.ndarray
    lateral: np.ndarray
    sign: np.ndarray


def _framed(places: np.ndarray, directions: np.ndarray, bins: np.ndarray, width: float) -> _Framed:
    centre = np.radians((bins + 0.5) * _BIN_DEGREES)
    vx, vy = np.cos(centre), np.sin(centre)
    along = places[:, 0] * vx + places[:, 1] * vy
    lateral = np.floor((vx * places[:, 1] - vy * places[:, 0]) / width).astype(np.int64)
    sign = (directions[:, 0] * vx + directions[:, 1] * vy >= 0).astype(np.int64)
    return _Framed(along, lateral, sign)


def _key(bins: np.ndarray, framed: _Framed, lateral: np.ndarray, along: np.ndarray) -> np.ndarray:
    group = ((bins + 2) * 2 + framed.sign) * _LATERAL_SPAN + lateral + _LATERAL_OFFSET
    return group.astype(float) * _ALONG_SPAN + along + _ALONG_OFFSET


def _entries(directions: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    axis = np.degrees(np.arctan2(directions[:, 1], directions[:, 0])) % 180
    bins = np.minimum(np.floor(axis / _BIN_DEGREES).astype(np.int64), _BINS - 1)
    wrap = np.flatnonzero(axis >= 180 - _BIN_DEGREES)
    return np.concatenate([np.arange(len(directions)), wrap]), np.concatenate([bins, np.full(len(wrap), -1)])


def _expand(lows: np.ndarray, highs: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    counts = np.maximum(highs - lows, 0)
    owners = np.repeat(np.arange(len(lows)), counts)
    starts = np.repeat(lows - (np.cumsum(counts) - counts), counts)
    return owners, np.arange(counts.sum()) + starts


@dataclass(frozen=True)
class _Index:
    keys: np.ndarray
    ids: np.ndarray


def _in_frame(index: _Index, ids: np.ndarray, there: np.ndarray, framed: _Framed, gap_pt: float) -> list[np.ndarray]:
    partner = _Framed(framed.along, framed.lateral, 1 - framed.sign)
    low = np.where(framed.sign == 1, framed.along, framed.along - gap_pt) - _EPSILON
    high = low + gap_pt + 2 * _EPSILON
    found = []
    for shift in (-1, 0, 1):
        lows = np.searchsorted(index.keys, _key(there, partner, framed.lateral + shift, low))
        highs = np.searchsorted(index.keys, _key(there, partner, framed.lateral + shift, high))
        owners, positions = _expand(lows, highs)
        found.append(np.stack([ids[owners], index.ids[positions]]))
    return found


def _candidates(places: np.ndarray, directions: np.ndarray, gap_pt: float) -> np.ndarray:
    width = IN_LINE_OFFSET_PT + gap_pt * math.sin(math.radians(1.5 * IN_LINE_DEGREES))
    ids, bins = _entries(directions)
    own = _framed(places[ids], directions[ids], bins, width)
    keys = _key(bins, own, own.lateral, own.along)
    order = np.argsort(keys, kind="stable")
    index = _Index(keys[order], ids[order])
    found = []
    for step in (-1, 0, 1):
        framed = _framed(places[ids], directions[ids], bins + step, width)
        found.extend(_in_frame(index, ids, bins + step, framed, gap_pt))
    return np.concatenate(found, axis=1)


def _facing(places: np.ndarray, directions: np.ndarray, first: np.ndarray, second: np.ndarray, gap_pt: float):
    along = math.cos(math.radians(IN_LINE_DEGREES))
    delta = places[second] - places[first]
    gap = np.hypot(delta[:, 0], delta[:, 1])
    unit, facing = directions[first], directions[second]
    safe = np.where(gap > 0, gap, 1.0)
    ahead = (delta[:, 0] * unit[:, 0] + delta[:, 1] * unit[:, 1]) / safe
    aside = np.abs(delta[:, 0] * unit[:, 1] - delta[:, 1] * unit[:, 0])
    opposed = unit[:, 0] * facing[:, 0] + unit[:, 1] * facing[:, 1] <= -along
    held = (gap > sheet_probe.MERGE_PT) & (gap <= gap_pt) & opposed & (ahead >= along) & (aside <= IN_LINE_OFFSET_PT)
    return held, gap


def _spanned(sheet: Sheet, start: np.ndarray, end: np.ndarray) -> bool:
    near = np.fromiter(sheet_probe.index_of(sheet).near_line(tuple(start), tuple(end)), dtype=np.int64)
    if not len(near):
        return False
    coords = np.frombuffer(sheet.segments.coords, dtype=float).reshape(-1, 4)[near]
    first, second = coords[:, :2], coords[:, 2:]
    close = np.minimum(
        np.linalg.norm(first - start, axis=1) + np.linalg.norm(second - end, axis=1),
        np.linalg.norm(second - start, axis=1) + np.linalg.norm(first - end, axis=1),
    )
    same_length = np.abs(np.linalg.norm(second - first, axis=1) - np.hypot(*(end - start))) <= 2 * IN_LINE_OFFSET_PT
    return bool(np.any((close <= 2 * IN_LINE_OFFSET_PT) & same_length))


def openings(sheet: Sheet, barriers: Sequence[int], gap_pt: float) -> list[LineString]:
    if not barriers:
        return []
    places, directions = outward_ends(sheet, barriers)
    reach = GLAZED_REACH * gap_pt
    first, second = _candidates(places, directions, reach)
    held, gap = _facing(places, directions, first, second, reach)
    wide = np.flatnonzero(held & (gap > gap_pt))
    held[wide] = [_spanned(sheet, places[first[i]], places[second[i]]) for i in wide]
    first, second, gap = first[held], second[held], gap[held]
    order = np.lexsort((second, gap, first))
    _, nearest = np.unique(first[order], return_index=True)
    chosen_first, chosen_second = first[order][nearest], second[order][nearest]
    pairs = sorted({(int(min(a, b)), int(max(a, b))) for a, b in zip(chosen_first, chosen_second, strict=True)})
    return [LineString([places[a], places[b]]) for a, b in pairs]
