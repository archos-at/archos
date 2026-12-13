"""Where the walls and the line weights outline a room differently, the decision model picks one; it never measures."""

from __future__ import annotations

import io
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal

from shapely.geometry import Polygon

from agent.common import decisions
from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

SLOT = "rooms:referee"
PICKS = "room_referee_picks"
TIMEOUT_S = 20.0
MAX_DISPUTES = 12
SURE = 0.7
PANEL_PX = 384
GAP_PX = 12
HEAD_PX = 28
MARGIN = 0.3
RENDER_SIDES = (2000, 4000)
OUTLINE = (30, 90, 220)
TINT = (30, 90, 220, 50)

Method = Literal["walls", "weights"]

_SHOWN = (
    "Pieces of an architect's floor plan. Each picture shows one piece twice, side by side: panel A on the left and "
    "panel B on the right, each with one blue outline drawn over the plan. The two outlines are two readings of the "
    "floor area of one room."
)
_WHICH = (
    "Picture {n}: the room labelled «{label}». Which panel's blue outline follows that room's walls all round, the "
    "way its floor area is measured for a room schedule: the whole room and no more, door openings closed along the "
    "wall, no neighbouring room or corridor inside?"
)
_OPTIONS = {"A": "The outline in panel A", "B": "The outline in panel B"}


@dataclass(frozen=True)
class Dispute:
    label: str
    walls: Polygon
    weights: Polygon


def settle(sheet: Sheet, disputes: Sequence[Dispute]) -> list[Method | None]:
    """Each dispute's pick, None where the model is unsure, unreachable or was not asked; each is asked once a sheet."""
    if not disputes:
        return []
    known: dict[tuple[str, bytes, bytes], Method | None] = sheet.memo.setdefault(PICKS, {})
    keys = [(dispute.label, dispute.walls.wkb, dispute.weights.wkb) for dispute in disputes]
    open_ = [n for n, key in enumerate(keys) if key not in known][:MAX_DISPUTES]
    picks = _asked(sheet, [disputes[n] for n in open_]) if open_ else None
    if picks is not None:
        known.update({keys[n]: pick for n, pick in zip(open_, picks, strict=True)})
    return [known.get(key) for key in keys]


def _asked(sheet: Sheet, asked: Sequence[Dispute]) -> list[Method | None] | None:
    if not decisions.enabled():
        decisions.record_skipped(SLOT, decisions.SKIPPED_DISABLED)
        return None
    state = [decisions.text_part(_SHOWN)]
    questions = {}
    for n, dispute in enumerate(asked, start=1):
        state += [decisions.text_part(f"Picture {n}"), decisions.image_part(_pair_png(sheet, *_panels(n, dispute)))]
        questions[f"room{n}"] = decisions.choice(_WHICH.format(n=n, label=inert(dispute.label, 40)), _OPTIONS)
    try:
        decision = decisions.decide_blocking(state, questions, slot=SLOT, timeout=TIMEOUT_S)
    except Exception:  # noqa: BLE001 - an unsettled room keeps both outlines
        return None
    if decision is None:
        return None
    return [_method(n, _pick(decision, n)) for n in range(1, len(asked) + 1)]


def _panels(n: int, dispute: Dispute) -> tuple[Polygon, Polygon]:
    return (dispute.walls, dispute.weights) if n % 2 else (dispute.weights, dispute.walls)


def _method(n: int, pick: str | None) -> Method | None:
    if pick is None:
        return None
    walls_first = n % 2 == 1
    return "walls" if (pick == "A") == walls_first else "weights"


def _pick(decision: decisions.Decision | None, n: int) -> str | None:
    if decision is None:
        return None
    chosen, distribution = decision.choice(f"room{n}")
    if chosen not in _OPTIONS or distribution.get(chosen, 0.0) < SURE:
        return None
    return chosen


def _pair_png(sheet: Sheet, first: Polygon, second: Polygon) -> bytes:
    from PIL import Image
    from PIL import ImageDraw

    box = _around(first, second)
    image, factor = _render(sheet, box)
    panels = [_panel(image, factor, box, outline) for outline in (first, second)]
    width = sum(panel.width for panel in panels) + GAP_PX
    board = Image.new("RGB", (width, max(panel.height for panel in panels) + HEAD_PX), "white")
    draw = ImageDraw.Draw(board)
    for number, (panel, name) in enumerate(zip(panels, "AB", strict=True)):
        left = number * (panels[0].width + GAP_PX)
        board.paste(panel, (left, HEAD_PX))
        middle = (left + panel.width / 2, HEAD_PX / 2)
        draw.text(middle, name, fill=(0, 0, 0), font=sheet_reading._font(20), anchor="mm")
    buffer = io.BytesIO()
    board.save(buffer, "PNG")
    return buffer.getvalue()


def _around(first: Polygon, second: Polygon) -> tuple[float, float, float, float]:
    x0, y0, x1, y1 = first.union(second).bounds
    reach = MARGIN * max(x1 - x0, y1 - y0)
    return x0 - reach, y0 - reach, x1 + reach, y1 + reach


def _render(sheet: Sheet, box: tuple[float, float, float, float]):
    long_pt = max(sheet.width_pt, sheet.height_pt)
    wanted = PANEL_PX / max(box[2] - box[0], box[3] - box[1], 1.0) * long_pt
    side = next((side for side in RENDER_SIDES if side >= wanted), RENDER_SIDES[-1])
    image = sheet_reading.page_image(sheet, side)
    return image, sheet_reading.factor_of(sheet, image)


def _panel(image, factor: float, box: tuple[float, float, float, float], outline: Polygon):
    from PIL import Image
    from PIL import ImageDraw

    crop = tuple(round(value * factor) for value in box)
    panel = Image.new("RGB", (max(1, crop[2] - crop[0]), max(1, crop[3] - crop[1])), "white")
    inside = (max(crop[0], 0), max(crop[1], 0), min(crop[2], image.width), min(crop[3], image.height))
    if inside[0] < inside[2] and inside[1] < inside[3]:
        panel.paste(image.crop(inside).convert("RGB"), (inside[0] - crop[0], inside[1] - crop[1]))
    layer = Image.new("RGBA", panel.size, (0, 0, 0, 0))
    points = [((x * factor - crop[0]), (y * factor - crop[1])) for x, y in outline.exterior.coords]
    draw = ImageDraw.Draw(layer)
    draw.polygon(points, fill=TINT)
    draw.line(points, fill=(*OUTLINE, 255), width=max(2, round(panel.width / 150)))
    panel = Image.alpha_composite(panel.convert("RGBA"), layer).convert("RGB")
    panel.thumbnail((PANEL_PX, PANEL_PX), Image.LANCZOS)
    return panel
