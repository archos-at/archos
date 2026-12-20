from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet

PAGE_PX = 6000
PATCH_PX = 24
BLUR_PX = 1.0
MARGIN_PX = 1
SAME_SIZE = 0.1
SAME_LOOK = 0.4
DRAWN_LIKE = 0.38


@dataclass(frozen=True)
class Group:
    members: tuple[Box, ...]


def _key(boxes: Sequence[Box]) -> tuple:
    return ("symbol_groups", tuple(tuple(round(value, 1) for value in box) for box in boxes))


def key_of(found: Sequence[Group]) -> tuple:
    return tuple(group.members for group in found)


def _page(sheet: Sheet) -> tuple[np.ndarray, float]:
    image = sheet_reading.page_image(sheet, PAGE_PX).convert("L")
    return 255 - np.asarray(image), sheet_reading.factor_of(sheet, image)


def _turns(patch: np.ndarray) -> list[np.ndarray]:
    return [np.rot90(face, k) for face in (patch, patch.T) for k in range(4)]


def _patch(ink: np.ndarray, factor: float, box: Box) -> np.ndarray:
    from PIL import Image
    from PIL import ImageFilter

    # a pixel of margin: a curve runs along the edge of its own box, and rounding must not clip it on some copies
    x0, y0 = (math.floor(value * factor) - MARGIN_PX for value in box[:2])
    x1, y1 = (math.ceil(value * factor) + MARGIN_PX for value in box[2:])
    cut = ink[max(0, y0) : y1 + 1, max(0, x0) : x1 + 1]
    side = max(cut.shape) or 1
    square = np.zeros((side, side), dtype=np.uint8)
    top, left = (side - cut.shape[0]) // 2, (side - cut.shape[1]) // 2
    square[top : top + cut.shape[0], left : left + cut.shape[1]] = cut
    small = Image.fromarray(square).resize((PATCH_PX, PATCH_PX), Image.BILINEAR)
    small = small.filter(ImageFilter.GaussianBlur(BLUR_PX))
    return np.asarray(small, dtype=float) / 255


def _size(box: Box) -> float:
    return max(box[2] - box[0], box[3] - box[1])


def _apart(turns: np.ndarray, patches: np.ndarray) -> np.ndarray:
    differ = np.abs(turns[:, None] - patches[None]).sum(axis=(2, 3))
    inked = (turns[:, None] + patches[None]).sum(axis=(2, 3))
    return (differ / np.maximum(inked, 1e-9)).min(axis=0)


def groups(sheet: Sheet, boxes: Sequence[Box]) -> list[Group]:
    key = _key(boxes)
    if key not in sheet.memo:
        sheet.memo[key] = _grouped(sheet, boxes)
    return sheet.memo[key]


def _grouped(sheet: Sheet, boxes: Sequence[Box]) -> list[Group]:
    if not boxes:
        return []
    ink, factor = _page(sheet)
    order = sorted(range(len(boxes)), key=lambda n: -_size(boxes[n]))
    patches = np.stack([_patch(ink, factor, boxes[n]) for n in order])
    sizes = np.array([_size(boxes[n]) for n in order])
    home = list(range(len(order)))
    for index in range(1, len(order)):
        near = sizes[:index] - sizes[index] <= SAME_SIZE * sizes[:index]
        apart = _apart(np.stack(_turns(patches[index])), patches[:index])
        for other in np.flatnonzero(near & (apart <= SAME_LOOK)):
            home[_root(home, index)] = _root(home, int(other))
    members: dict[int, list[Box]] = {}
    for index in range(len(order)):
        members.setdefault(_root(home, index), []).append(boxes[order[index]])
    return sorted((Group(tuple(found)) for found in members.values()), key=lambda group: -len(group.members))


def _root(home: list[int], index: int) -> int:
    while home[index] != index:
        home[index] = home[home[index]]
        index = home[index]
    return index


def home_of(sheet: Sheet, found: Sequence[Group], box: Box) -> Group | None:
    overlaps = [(_overlap(member, box), n) for n, group in enumerate(found) for member in group.members]
    most, home = max(overlaps, default=(0.0, 0))
    if most > 0:
        return found[home]
    return _drawn_like(sheet, found, box)


def _drawn_like(sheet: Sheet, found: Sequence[Group], box: Box) -> Group | None:
    members = [(member, n) for n, group in enumerate(found) for member in group.members]
    near = [(member, n) for member, n in members if abs(_size(member) - _size(box)) <= SAME_SIZE * _size(member)]
    if not near:
        return None
    ink, factor = _page(sheet)
    turns = np.stack(_turns(_patch(ink, factor, box)))
    apart = _apart(turns, np.stack([_patch(ink, factor, member) for member, _ in near]))
    closest = int(np.argmin(apart))
    return found[near[closest][1]] if apart[closest] <= SAME_LOOK else None


def _overlap(first: Box, second: Box) -> float:
    width = min(first[2], second[2]) - max(first[0], second[0])
    height = min(first[3], second[3]) - max(first[1], second[1])
    return max(width, 0.0) * max(height, 0.0)


def drawn_like(sheet: Sheet, group: Group, box: Box) -> Group:
    ink, factor = _page(sheet)
    turns = np.stack(_turns(_patch(ink, factor, box)))
    apart = _apart(turns, np.stack([_patch(ink, factor, member) for member in group.members]))
    return Group(tuple(member for member, far in zip(group.members, apart, strict=True) if far <= DRAWN_LIKE))
