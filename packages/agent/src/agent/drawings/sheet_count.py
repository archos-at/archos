from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_probe
from agent.drawings import sheet_reading
from agent.drawings import sheet_symbols
from agent.drawings import symbol_candidates
from agent.drawings import symbol_look
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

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


ShareBox = tuple[float, float, float, float]
POINT_SHARE = 0.004
ONE_SYMBOL_PT = 1.5 * sheet_symbols.MAX_SYMBOL_PT
SURE = 0.75
MAYBE = 0.4
MAX_SUGGESTIONS = 8


@dataclass(frozen=True)
class Symbol:
    kind: str
    sure: float
    meaning: str | None


@dataclass(frozen=True)
class Suggestion:
    kind: str
    found: int


@dataclass(frozen=True)
class Count:
    page: int
    example: ShareBox | None
    boxes: tuple[ShareBox, ...]
    total: int
    symbol: Symbol | None = None
    unsure: tuple[ShareBox, ...] = ()
    within: ShareBox | None = None
    looked_for: str | None = None
    suggestions: tuple[Suggestion, ...] = ()
    read: bool = False

    @property
    def with_example(self) -> int:
        return self.total + (1 if self.example is not None and self.looked_for is None else 0)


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


def _symbol(sheet: Sheet, box: Box) -> Symbol | None:
    read = sheet_reading.read_symbol(sheet, box)
    if read is None or (read.sure < sheet_reading.SURE and read.meaning is None):
        return None
    return Symbol(read.kind, read.sure, read.meaning)


def _area(sheet: Sheet, region: Sequence[float] | None) -> Box:
    if not region or region[2] <= 0 or region[3] <= 0:
        return 0.0, 0.0, sheet.width_pt, sheet.height_pt
    x0, y0 = sheet.point((region[0], region[1]))
    x1, y1 = sheet.point((region[0] + region[2], region[1] + region[3]))
    return x0, y0, x1, y1


def _valid(region: Sequence[float] | None) -> bool:
    if not region:
        return True
    return (
        len(region) == 4
        and region[2] >= 0
        and region[3] >= 0
        and 0 <= region[0] <= 1
        and 0 <= region[1] <= 1
        and region[0] + region[2] <= 1
        and region[1] + region[3] <= 1
    )


def _one_symbol(area: Box) -> bool:
    return max(area[2] - area[0], area[3] - area[1]) <= ONE_SYMBOL_PT


def count(
    sheet: Sheet,
    region: Sequence[float] | None,
    request: Request,
    at: Sequence[float] | None = None,
    what: str | None = None,
) -> Count | NoNumber:
    if not _valid(region) or (at is not None and not (0 <= at[0] <= 1 and 0 <= at[1] <= 1)):
        return off_page(request)
    area = _area(sheet, region)
    what = " ".join(what.split()) if what and what.strip() else None
    if at is None and what is None and _one_symbol(area):
        exemplar = _exemplar_in(sheet, area)
        area = (0.0, 0.0, sheet.width_pt, sheet.height_pt)
    elif at is not None and what is None:
        exemplar = symbol_candidates.exemplar_at(sheet, sheet.point(at))
    else:
        exemplar = None
    if exemplar is None and what is None:
        return _suggested(sheet, area, request)
    return _counted(sheet, area, exemplar, what, request)


def _exemplar_in(sheet: Sheet, area: Box) -> Box:
    centre = ((area[0] + area[2]) / 2, (area[1] + area[3]) / 2)
    if max(area[2] - area[0], area[3] - area[1]) < POINT_SHARE * max(sheet.width_pt, sheet.height_pt):
        return symbol_candidates.exemplar_at(sheet, centre)
    return area


def _overlaps(first: Box, second: Box) -> bool:
    return _overlap(first, second) >= _SAME_PLACE


def _merged(boxes: Sequence[Box], more: Sequence[Box]) -> list[Box]:
    kept = list(boxes)
    kept += [box for box in more if not any(_overlaps(box, other) for other in kept)]
    return kept


def _inside_area(box: Box, area: Box) -> bool:
    centre = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    return area[0] <= centre[0] <= area[2] and area[1] <= centre[1] <= area[3]


def _counted(sheet: Sheet, area: Box, exemplar: Box | None, what: str | None, request: Request) -> Count:
    alike = _linework_alike(sheet, exemplar) if exemplar is not None and what is None else []
    alike = [box for box in alike if _inside_area(box, area)]
    boxes = _merged(alike, symbol_candidates.candidates(sheet, area))
    if exemplar is not None:
        boxes = [box for box in boxes if not _overlaps(box, exemplar)]
    looked = symbol_look.look(sheet, boxes, exemplar, what)
    if looked is None:
        sure, unsure = alike, []
    else:
        sure, unsure = _sorted_out(looked, alike, symbol_look.named_kind(sheet, what) if what else None)
    share = sheet.share_box
    return Count(
        request.page,
        share(exemplar) if exemplar is not None else None,
        tuple(share(box) for box in _reading_order(sure))[:MAX_LISTED],
        len(sure),
        _symbol(sheet, exemplar) if exemplar is not None else None,
        tuple(share(box) for box in _reading_order(unsure))[:MAX_LISTED],
        share(area),
        what,
        _suggestions(looked),
        looked is not None,
    )


def _sorted_out(
    looked: Sequence[symbol_look.Looked], alike: Sequence[Box], kind: str | None = None
) -> tuple[list[Box], list[Box]]:
    sure, unsure = [], []
    for item in looked:
        matched = any(_overlaps(item.box, box) for box in alike)
        named = kind is not None and item.kind == kind and item.kind_sure >= sheet_reading.SURE
        elsewise = (
            kind is not None
            and item.kind not in (None, kind, "other", *symbol_look.NOT_COUNTED)
            and item.kind_sure >= sheet_reading.SURE
        )
        if named or (not elsewise and (item.same >= SURE or (item.same >= MAYBE and matched))):
            sure.append(item.box)
        elif item.same >= MAYBE or matched:
            unsure.append(item.box)
    return sure, unsure


def _reading_order(boxes: Sequence[Box]) -> list[Box]:
    return sorted(boxes, key=lambda box: (round(box[1], 1), round(box[0], 1)))


def _suggestions(looked: Sequence[symbol_look.Looked] | None) -> tuple[Suggestion, ...]:
    if not looked:
        return ()
    found: dict[str, int] = {}
    for item in looked:
        if item.kind and item.kind not in symbol_look.NOT_COUNTED and item.kind_sure >= sheet_reading.SURE:
            found[item.kind] = found.get(item.kind, 0) + 1
    ranked = sorted(found.items(), key=lambda pair: -pair[1])
    return tuple(Suggestion(kind, number) for kind, number in ranked[:MAX_SUGGESTIONS])


def _suggested(sheet: Sheet, area: Box, request: Request) -> Count:
    boxes = symbol_candidates.candidates(sheet, area)
    looked = symbol_look.look(sheet, boxes, None, None) if boxes else None
    share = sheet.share_box
    return Count(
        request.page, None, (), 0, within=share(area), suggestions=_suggestions(looked), read=looked is not None
    )


def _linework_alike(sheet: Sheet, box: Box) -> list[Box]:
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


def _named(symbol: Symbol | None) -> str:
    if symbol is None:
        return "the symbol"
    shown = sheet_reading.SYMBOL_KINDS.get(symbol.kind, symbol.kind).lower()
    meaning = f", which the sheet explains as '{inert(symbol.meaning)}'" if symbol.meaning else ""
    return f"the symbol (read as {shown}, p {symbol.sure:.2f}{meaning})"


def _suggestion_line(found: Count) -> str:
    if not found.suggestions:
        return ""
    kinds = ", ".join(f"{suggestion.kind} ({suggestion.found})" for suggestion in found.suggestions)
    return f"Seen in the area, to count next: {kinds}."


def _what(found: Count) -> str:
    if found.looked_for:
        return f"«{inert(found.looked_for)}»"
    return _named(found.symbol)


def _how(found: Count) -> str:
    if found.read:
        return (
            "Each place was looked at by the decision model on the page itself; the linework, where the page has it, "
            "confirms and places them. A person should look over the unsure places."
        )
    if found.looked_for:
        return "The decision model could not be asked, so nothing named in words was counted."
    return "Matched by linework only (the decision model could not be asked): a symbol drawn differently is missed."


def render_count(found: Count | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return f"No count: {found.reason}.\nRemedy: {found.remedy}."
    area = f" inside {_box(found.within)}" if found.within else ""
    if found.example is None and found.looked_for is None:
        lines = [
            f"count: nothing was named to count on page {found.page}{area}. Point at one symbol (`from`) or name "
            "what to count (`what`).",
            _suggestion_line(found),
        ]
        return "\n".join(line for line in lines if line)
    example = f"; the example at {_box(found.example)} besides" if found.example and not found.looked_for else ""
    lines = [
        f"count: {found.total} sure place(s) of {_what(found)} on page {found.page}{area}{example}; "
        f"{len(found.unsure)} more unsure.",
        _how(found),
    ]
    lines.extend(f"  {number}: {_box(box)}" for number, box in enumerate(found.boxes, start=1))
    lines.extend(f"  unsure {number}: {_box(box)}" for number, box in enumerate(found.unsure, start=1))
    if found.example:
        lines.append(f"  example: {_box(found.example)}")
    lines.append(_suggestion_line(found))
    return "\n".join(line for line in lines if line)


def _box(box: tuple[float, float, float, float]) -> str:
    return "[" + ", ".join(f"{value:.4f}" for value in box) + "]"
