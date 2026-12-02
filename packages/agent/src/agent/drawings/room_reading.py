from __future__ import annotations

import io
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import replace
from typing import Literal
from typing import get_args

import numpy as np

from agent.common import decisions
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

SLOT = "rooms:reading"
TIMEOUT_S = 8.0
CROP_LONG_SIDE_PX = 1024
CROP_SHORT_SIDE_PX = 300
PAD_SHARE = 0.25
INK = 0
TINT = 205
MAX_STATE_LINES = 6

Use = Literal[
    "living",
    "bedroom",
    "kitchen",
    "dining",
    "bathroom",
    "wc",
    "hall",
    "corridor",
    "stair",
    "lift",
    "storage",
    "wardrobe",
    "utility",
    "technical",
    "shaft",
    "office",
    "meeting",
    "classroom",
    "shop",
    "garage",
    "balcony",
    "terrace",
    "outside",
    "other",
]
USES: dict[Use, str] = {
    "living": "Living room",
    "bedroom": "Bedroom or children's room",
    "kitchen": "Kitchen or kitchenette",
    "dining": "Dining room",
    "bathroom": "Bathroom with a bath or shower",
    "wc": "WC or toilet without a bath or shower",
    "hall": "Entrance hall or lobby of a flat",
    "corridor": "Corridor or passage",
    "stair": "Staircase",
    "lift": "Lift shaft or lift lobby",
    "storage": "Storage room or cellar compartment",
    "wardrobe": "Walk-in wardrobe",
    "utility": "Utility, laundry or cleaning room",
    "technical": "Plant, technical or electrical room",
    "shaft": "Service shaft or duct, too small to enter",
    "office": "Office or study",
    "meeting": "Meeting or common room",
    "classroom": "Classroom or group room",
    "shop": "Shop, sales or retail space",
    "garage": "Garage or parking",
    "balcony": "Balcony or loggia",
    "terrace": "Terrace or roof terrace",
    "outside": "Outside the building: garden, yard, street",
    "other": "Some other use",
}
assert set(USES) == set(get_args(Use))

QUESTIONS = {
    "use": decisions.choice(
        "A crop of an architect's floor plan. The grey-tinted area marks one space. What is that space used as? "
        "Read the room label, the fittings drawn in it (bath, WC, kitchen counter, beds, stairs) and its size.",
        USES,
    ),
    "room": decisions.noul(
        "Is the grey-tinted space a room a person can walk into?",
        true="It is a room, hall, corridor, stair or other walk-in space of the building",
        false="It is not a room: a duct, a wall or column filled in, furniture, the title block, or empty paper",
    ),
    "several": decisions.noul(
        "Does the grey-tinted space hold more than one room, as if a wall between rooms is missing from the drawing?",
        true="It holds two or more rooms: several room labels, or clearly separate rooms with an opening line",
        false="It is one room",
    ),
}


@dataclass(frozen=True)
class RoomReading:
    use: Use
    sure: float
    room: float
    several: float


def _segments_near(sheet: Sheet, box: tuple[float, float, float, float]) -> np.ndarray:
    coords = np.frombuffer(sheet.segments.coords, dtype=float).reshape(-1, 4)
    x0, y0, x1, y1 = box
    xs, ys = coords[:, [0, 2]], coords[:, [1, 3]]
    inside = (xs.max(axis=1) >= x0) & (xs.min(axis=1) <= x1) & (ys.max(axis=1) >= y0) & (ys.min(axis=1) <= y1)
    return coords[inside]


def _frame(sheet: Sheet, points: Sequence[tuple[float, float]]) -> tuple[float, float, float, float]:
    xs = [x * sheet.width_pt for x, _ in points]
    ys = [y * sheet.height_pt for _, y in points]
    pad = PAD_SHARE * max(max(xs) - min(xs), max(ys) - min(ys))
    return min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad


def _scale(box: tuple[float, float, float, float]) -> float:
    width, height = box[2] - box[0], box[3] - box[1]
    return max(CROP_SHORT_SIDE_PX / max(min(width, height), 1e-6), 1.0) if max(width, height) else 1.0


def crop_png(sheet: Sheet, points: Sequence[tuple[float, float]]) -> bytes:
    from PIL import Image
    from PIL import ImageDraw

    box = _frame(sheet, points)
    factor = min(_scale(box), CROP_LONG_SIDE_PX / max(box[2] - box[0], box[3] - box[1]))
    size = (max(int((box[2] - box[0]) * factor), 1), max(int((box[3] - box[1]) * factor), 1))
    image = Image.new("L", size, 255)
    draw = ImageDraw.Draw(image)
    ring = [((x * sheet.width_pt - box[0]) * factor, (y * sheet.height_pt - box[1]) * factor) for x, y in points]
    draw.polygon(ring, fill=TINT)
    for x0, y0, x1, y1 in _segments_near(sheet, box):
        draw.line(
            [((x0 - box[0]) * factor, (y0 - box[1]) * factor), ((x1 - box[0]) * factor, (y1 - box[1]) * factor)],
            fill=INK,
        )
    for figure in sheet.figures:
        fx, fy = figure.box[0], figure.box[1]
        if box[0] <= fx <= box[2] and box[1] <= fy <= box[3]:
            draw.text(((fx - box[0]) * factor, (fy - box[1]) * factor), inert(figure.text, 40), fill=INK)
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def _state(sheet: Sheet, points: Sequence[tuple[float, float]], stamp_lines: Sequence[str]) -> list:
    label = " / ".join(inert(line, 60) for line in stamp_lines[:MAX_STATE_LINES]) or "no room label read"
    return [
        decisions.text_part(f"Room label read from the drawing: {label}"),
        decisions.image_part(crop_png(sheet, points)),
    ]


def verdict(decision: decisions.Decision | None) -> RoomReading | None:
    if decision is None:
        return None
    use, distribution = decision.choice("use")
    room, several = decision.noul("room"), decision.noul("several")
    if use not in USES or room is None or several is None:
        return None
    return RoomReading(use, round(distribution.get(use, 0.0), 3), round(room, 3), round(several, 3))


def read(sheet: Sheet, rooms: Sequence) -> list[RoomReading | None]:
    if not rooms:
        return []
    states = [_state(sheet, room.points, room.stamp.lines if room.stamp else ()) for room in rooms]
    answered = decisions.decide_many_blocking(states, QUESTIONS, slot=SLOT, timeout=TIMEOUT_S)
    return [verdict(decision) for decision in answered]


def with_readings(sheet: Sheet, found):
    try:
        readings = read(sheet, found.rooms)
    except Exception:  # noqa: BLE001 - a room the model did not read is still measured
        return found
    return replace(
        found, rooms=tuple(replace(room, reading=reading) for room, reading in zip(found.rooms, readings, strict=True))
    )
