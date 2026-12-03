from __future__ import annotations

from bisect import bisect_left
from bisect import bisect_right
from collections import defaultdict
from collections.abc import Sequence

from agent.drawings.sheet_types import Box

MAX_GLYPH_PT = 16.0
GLYPH_GAP = 1.2
GLYPH_HEIGHTS = 0.5
MIN_GLYPHS = 2
GLYPH_WIDTHS_VARY = 1.15
KEY_GAP_PT = 12.0
KEY_TEXT_WIDER = 1.5
KEY_ALIGNED_PT = 3.0
KEY_ROWS_APART = 4.0
MIN_KEY_ROWS = 2
LEGEND_MARGIN_PT = 2.0
NESTED = 0.8
NESTED_SIZES = 0.4


def _height(box: Box) -> float:
    return box[3] - box[1]


def _width(box: Box) -> float:
    return box[2] - box[0]


def _area(box: Box) -> float:
    return max(_width(box), 0.0) * max(_height(box), 0.0)


def _intersection(first: Box, second: Box) -> float:
    width = min(first[2], second[2]) - max(first[0], second[0])
    height = min(first[3], second[3]) - max(first[1], second[1])
    return width * height if width > 0 and height > 0 else 0.0


def _side_by_side(left: Box, right: Box) -> bool:
    tall = max(_height(left), _height(right))
    low = min(_height(left), _height(right))
    shared = min(left[3], right[3]) - max(left[1], right[1])
    return low >= GLYPH_HEIGHTS * tall and shared >= 0.5 * low and -0.2 * tall <= right[0] - left[2] <= GLYPH_GAP * tall


def _root(parent: list[int], node: int) -> int:
    while parent[node] != node:
        parent[node] = parent[parent[node]]
        node = parent[node]
    return node


def _joined(count: int, pairs: Sequence[tuple[int, int]]) -> list[list[int]]:
    parent = list(range(count))
    for first, second in pairs:
        parent[_root(parent, first)] = _root(parent, second)
    groups: dict[int, list[int]] = defaultdict(list)
    for node in range(count):
        groups[_root(parent, node)].append(node)
    return list(groups.values())


def _glyph_pairs(boxes: Sequence[Box]) -> list[tuple[int, int]]:
    glyphs = [n for n, box in enumerate(boxes) if _height(box) <= MAX_GLYPH_PT and _width(box) <= 2.5 * _height(box)]
    glyphs.sort(key=lambda n: boxes[n][0])
    starts = [boxes[n][0] for n in glyphs]
    pairs = []
    for n in glyphs:
        reach = GLYPH_GAP * MAX_GLYPH_PT
        low, high = bisect_left(starts, boxes[n][2] - 0.2 * MAX_GLYPH_PT), bisect_right(starts, boxes[n][2] + reach)
        pairs.extend((n, m) for m in glyphs[low:high] if m != n and _side_by_side(boxes[n], boxes[m]))
    return pairs


def _reads_as_text(boxes: Sequence[Box], run: Sequence[int]) -> bool:
    widths = [_width(boxes[n]) for n in run]
    return len(run) >= MIN_GLYPHS and max(widths) > GLYPH_WIDTHS_VARY * max(min(widths), 1e-6)


def glyph_runs(boxes: Sequence[Box]) -> list[list[int]]:
    runs = _joined(len(boxes), _glyph_pairs(boxes))
    return [sorted(run) for run in runs if _reads_as_text(boxes, run)]


def around(boxes: Sequence[Box]) -> Box:
    return min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)


def mostly_inside(box: Box, covers: Sequence[Box], share: float = 0.5) -> bool:
    area = _area(box)
    return area > 0 and any(_intersection(box, cover) >= share * area for cover in covers)


def _key_text(swatch: Box, lines: Sequence[Box]) -> Box | None:
    gap = max(KEY_GAP_PT, 2 * _width(swatch))
    for line in lines:
        shared = min(swatch[3], line[3]) - max(swatch[1], line[1])
        if (
            -1.0 <= line[0] - swatch[2] <= gap
            and shared >= 0.3 * min(_height(swatch), _height(line))
            and _width(line) >= KEY_TEXT_WIDER * _width(swatch)
        ):
            return line
    return None


def _stacked(first: Box, second: Box) -> bool:
    apart = abs((first[1] + first[3]) - (second[1] + second[3])) / 2
    return abs(first[0] - second[0]) <= KEY_ALIGNED_PT and apart <= KEY_ROWS_APART * max(
        _height(first), _height(second)
    )


def legend_areas(symbols: Sequence[Box], lines: Sequence[Box]) -> list[Box]:
    rows = [(swatch, text) for swatch in symbols if (text := _key_text(swatch, lines)) is not None]
    pairs = [(a, b) for a in range(len(rows)) for b in range(a + 1, len(rows)) if _stacked(rows[a][0], rows[b][0])]
    areas = []
    for column in _joined(len(rows), pairs):
        if len(column) >= MIN_KEY_ROWS:
            x0, y0, x1, y1 = around([box for n in column for box in rows[n]])
            areas.append((x0 - LEGEND_MARGIN_PT, y0 - LEGEND_MARGIN_PT, x1 + LEGEND_MARGIN_PT, y1 + LEGEND_MARGIN_PT))
    return areas


def centre_in(box: Box, areas: Sequence[Box]) -> bool:
    x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    return any(area[0] <= x <= area[2] and area[1] <= y <= area[3] for area in areas)


def _nested_pairs(boxes: Sequence[Box]) -> list[tuple[int, int]]:
    from shapely import box as shape
    from shapely.strtree import STRtree

    shapes = [shape(*b) for b in boxes]
    found = STRtree(shapes).query(shapes, predicate="intersects")
    pairs = []
    for first, second in zip(found[0].tolist(), found[1].tolist(), strict=True):
        if first >= second:
            continue
        small, large = sorted((boxes[first], boxes[second]), key=_area)
        if _intersection(small, large) >= NESTED * _area(small) and _area(small) >= NESTED_SIZES * _area(large):
            pairs.append((first, second))
    return pairs


def one_per_symbol(boxes: Sequence[Box]) -> list[Box]:
    if len(boxes) < 2:
        return list(boxes)
    return [around([boxes[n] for n in group]) for group in _joined(len(boxes), _nested_pairs(boxes))]
