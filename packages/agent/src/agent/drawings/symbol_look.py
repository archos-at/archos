from __future__ import annotations

import io
import statistics
import time
from collections.abc import Sequence
from dataclasses import dataclass

from agent.common import decisions
from agent.drawings import sheet_reading
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

SLOT = "count:look"
KIND_SLOT = "count:kind"
TIMEOUT_S = 10.0
CONCURRENCY = 12
CROP_PX = 384
SYMBOL_PX = 120
MAX_PAGE_PX = 8000
CONTEXT_SHARE = 2.0
CONTEXT_FADE = 0.6
MIN_CONTEXT_PT = 24.0
MAX_WHAT_CHARS = 60
NOTHING = "nothing"
NOT_COUNTED = frozenset({NOTHING, "text", "mark", "other"})

_SAME_AS = (
    "The first image shows one symbol from an architect's sheet. Is the symbol framed in red in the second image the "
    "same kind of symbol? Turned, mirrored or drawn a little larger or smaller still counts as the same kind."
)
_IS_A = "Is the symbol framed in red on this architect's sheet a «{what}»? Count a plural as its singular."
_KIND = "What is the symbol framed in red on this architect's sheet?"
_NAMED = "Someone asks to count «{what}» on an architect's drawing. Which kind of drawn symbol is that?"


@dataclass(frozen=True)
class Looked:
    box: Box
    same: float | None
    kind: str | None = None
    kind_sure: float = 0.0
    kinds: tuple[tuple[str, float], ...] = ()

    @property
    def answered(self) -> bool:
        return self.same is not None

    def share(self, kind: str) -> float:
        return dict(self.kinds).get(kind, 0.0)


def countable_kind(what: str) -> str | None:
    word = what.strip().lower()
    return word if word in sheet_reading.SYMBOL_KINDS and word not in NOT_COUNTED else None


def _subject(what: str) -> str:
    kind = countable_kind(what)
    return sheet_reading.SYMBOL_KINDS[kind] if kind else inert(what, MAX_WHAT_CHARS)


def _kinds() -> dict[str, str]:
    return {**sheet_reading.SYMBOL_KINDS, NOTHING: "No symbol: a piece of wall, a hatch, a line or empty paper"}


def questions(what: str | None) -> dict[str, dict]:
    asked = {"kind": decisions.choice(_KIND, _kinds())}
    if what is not None:
        asked["same"] = decisions.noul(
            _IS_A.format(what=_subject(what)), true="It is one", false="It is something else"
        )
    else:
        asked["same"] = decisions.noul(_SAME_AS, true="The same kind of symbol", false="A different symbol or none")
    return asked


def page_side(sheet: Sheet, boxes: Sequence[Box]) -> int:
    long_pt = max(sheet.width_pt, sheet.height_pt)
    sizes = [max(box[2] - box[0], box[3] - box[1]) for box in boxes] or [20.0]
    wanted = SYMBOL_PX / max(statistics.median(sizes), 1.0) * long_pt
    return int(min(MAX_PAGE_PX, max(sheet_reading.IMAGE_LONG_SIDE_PX, wanted)))


def crop_png(sheet: Sheet, box: Box, long_side: int, framed: bool = True) -> bytes:
    from PIL import Image
    from PIL import ImageDraw

    image = sheet_reading.page_image(sheet, long_side)
    factor = sheet_reading.factor_of(sheet, image)
    size = max(box[2] - box[0], box[3] - box[1])
    half = size / 2 + max(MIN_CONTEXT_PT, CONTEXT_SHARE * size)
    middle = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    left, top = round((middle[0] - half) * factor), round((middle[1] - half) * factor)
    side = max(1, round(2 * half * factor))
    crop = Image.new("RGB", (side, side), "white")
    inside = (max(0, left), max(0, top), min(image.width, left + side), min(image.height, top + side))
    if inside[2] > inside[0] and inside[3] > inside[1]:
        crop.paste(image.crop(inside).convert("RGB"), (inside[0] - left, inside[1] - top))
    crop = crop.resize((CROP_PX, CROP_PX))
    if framed:
        scale = CROP_PX / (2 * half)
        frame = [(box[0] - middle[0] + half) * scale - 2, (box[1] - middle[1] + half) * scale - 2]
        frame += [(box[2] - middle[0] + half) * scale + 2, (box[3] - middle[1] + half) * scale + 2]
        crop = _faded_around(crop, frame)
        ImageDraw.Draw(crop).rectangle(frame, outline=sheet_reading.TAG_COLOUR, width=2)
    buffer = io.BytesIO()
    crop.save(buffer, "PNG")
    return buffer.getvalue()


def _faded_around(crop, frame: list[float]):
    from PIL import Image

    inside = tuple(round(value) for value in frame)
    faded = Image.blend(crop, Image.new("RGB", crop.size, "white"), CONTEXT_FADE)
    faded.paste(crop.crop(inside), inside[:2])
    return faded


def _state(sheet: Sheet, box: Box, long_side: int, exemplar: bytes | None) -> list:
    parts = [decisions.text_part("Crops of an architect's sheet; a red frame marks the symbol asked about.")]
    if exemplar is not None:
        parts.append(decisions.image_part(exemplar))
    parts.append(decisions.image_part(crop_png(sheet, box, long_side)))
    return parts


def _memo_key(boxes: Sequence[Box], exemplar: Box | None, what: str | None) -> tuple:
    rounded = tuple(tuple(round(value, 1) for value in box) for box in boxes)
    return ("count_look", rounded, None if exemplar is None else tuple(round(v, 1) for v in exemplar), what)


def _looked(box: Box, decision: decisions.Decision | None) -> Looked:
    if decision is None:
        return Looked(box, None)
    kind, distribution = decision.choice("kind")
    kinds = tuple(sorted(((name, round(share, 3)) for name, share in distribution.items()), key=lambda pair: -pair[1]))
    return Looked(box, decision.noul("same"), kind, round(distribution.get(kind or "", 0.0), 3), kinds)


def look(
    sheet: Sheet, boxes: Sequence[Box], exemplar: Box | None, what: str | None, deadline: float | None = None
) -> list[Looked] | None:
    if not boxes or not decisions.enabled():
        return None
    key = _memo_key(boxes, exemplar, what)
    if key in sheet.memo:
        return sheet.memo[key]
    side = page_side(sheet, [*boxes, *([exemplar] if exemplar else [])])
    shown = crop_png(sheet, exemplar, side, framed=False) if exemplar is not None and what is None else None
    states = [_state(sheet, box, side, shown) for box in boxes]
    try:
        answered = decisions.decide_many_blocking(
            states, questions(what), slot=SLOT, timeout=TIMEOUT_S, concurrency=CONCURRENCY, deadline=deadline
        )
    except Exception:  # noqa: BLE001 - what the model did not look at is counted by the linework
        return None
    if all(decision is None for decision in answered):
        return None
    looked = [_looked(box, decision) for box, decision in zip(boxes, answered, strict=True)]
    if all(item.answered for item in looked):
        sheet.memo[key] = looked
    return looked


def named_kind(sheet: Sheet, what: str, deadline: float | None = None) -> str | None:
    if (kind := countable_kind(what)) is not None:
        return kind
    key = ("count_kind", what)
    if key not in sheet.memo:
        sheet.memo[key] = _named_kind(what, deadline)
    return sheet.memo[key]


def _named_kind(what: str, deadline: float | None) -> str | None:
    wait = decisions.DEFAULT_TIMEOUT_S
    left = wait if deadline is None else min(wait, deadline - time.monotonic())
    if not decisions.enabled() or left <= 0:
        return None
    asked = {"kind": decisions.choice(_NAMED.format(what=inert(what, MAX_WHAT_CHARS)), _kinds())}
    try:
        decision = decisions.decide_blocking(
            {"request": inert(what, MAX_WHAT_CHARS)}, asked, slot=KIND_SLOT, timeout=left
        )
    except Exception:  # noqa: BLE001 - without a named kind the yes/no answer alone counts
        return None
    if decision is None:
        return None
    kind, distribution = decision.choice("kind")
    if kind is None or kind in NOT_COUNTED or distribution.get(kind, 0.0) < sheet_reading.LIKELY:
        return None
    return kind
