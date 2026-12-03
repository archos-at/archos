from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet

INK = 200
PAGE_PX = 6000
PATCH_PX = 24
SAME_SIZE = 0.1
SAME_LOOK = 0.4


@dataclass(frozen=True)
class Group:
    members: tuple[Box, ...]


def _key(boxes: Sequence[Box]) -> tuple:
    return ("symbol_groups", tuple(tuple(round(value, 1) for value in box) for box in boxes))


def key_of(found: Sequence[Group]) -> tuple:
    return tuple(group.members for group in found)


def _page(sheet: Sheet) -> tuple[np.ndarray, float]:
    image = sheet_reading.page_image(sheet, PAGE_PX).convert("L")
    return np.asarray(image) < INK, sheet_reading.factor_of(sheet, image)


def _turns(patch: np.ndarray) -> list[np.ndarray]:
    return [np.rot90(face, k) for face in (patch, patch.T) for k in range(4)]


def _patch(ink: np.ndarray, factor: float, box: Box) -> np.ndarray:
    from PIL import Image

    x0, y0, x1, y1 = (round(value * factor) for value in box)
    cut = ink[max(0, y0) : y1 + 1, max(0, x0) : x1 + 1]
    side = max(cut.shape) or 1
    square = np.zeros((side, side), dtype=np.uint8)
    top, left = (side - cut.shape[0]) // 2, (side - cut.shape[1]) // 2
    square[top : top + cut.shape[0], left : left + cut.shape[1]] = cut * 255
    return np.asarray(Image.fromarray(square).resize((PATCH_PX, PATCH_PX), Image.BILINEAR), dtype=float) / 255


def _size(box: Box) -> float:
    return max(box[2] - box[0], box[3] - box[1])


def _alike(first: Box, looks: list[np.ndarray], second: Box, patch: np.ndarray) -> bool:
    sizes = sorted((_size(first), _size(second)))
    near_in_size = sizes[1] - sizes[0] <= SAME_SIZE * sizes[1]
    return near_in_size and min(_apart(turned, patch) for turned in looks) <= SAME_LOOK


def _apart(first: np.ndarray, second: np.ndarray) -> float:
    return float(np.abs(first - second).sum() / max(float((first + second).sum()), 1e-9))


def groups(sheet: Sheet, boxes: Sequence[Box]) -> list[Group]:
    key = _key(boxes)
    if key not in sheet.memo:
        sheet.memo[key] = _grouped(sheet, boxes)
    return sheet.memo[key]


def _grouped(sheet: Sheet, boxes: Sequence[Box]) -> list[Group]:
    if not boxes:
        return []
    ink, factor = _page(sheet)
    looks = [_turns(_patch(ink, factor, box)) for box in boxes]
    heads: list[int] = []
    members: list[list[Box]] = []
    for index in sorted(range(len(boxes)), key=lambda n: -_size(boxes[n])):
        alike = (n for n, head in enumerate(heads) if _alike(boxes[index], looks[index], boxes[head], looks[head][0]))
        home = next(alike, len(heads))
        if home == len(heads):
            heads.append(index)
            members.append([])
        members[home].append(boxes[index])
    return sorted((Group(tuple(found)) for found in members), key=lambda group: -len(group.members))


def group_of(found: Sequence[Group], box: Box) -> Group | None:
    middle = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    holding = [group for group in found for member in group.members if _holds(member, middle)]
    return holding[0] if holding else None


def _holds(box: Box, point: tuple[float, float]) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]
