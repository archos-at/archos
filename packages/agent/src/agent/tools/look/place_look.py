from __future__ import annotations

import io
import logging
from collections.abc import Sequence
from typing import Any
from uuid import uuid4

from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.messages import ToolMessage

from agent.common.focus_region import FocusRegion
from agent.common.focus_region import Outline

logger = logging.getLogger(__name__)

DOOR_CALL = "call_operation"
LOOK_OPERATION = "document-look"
MARGIN_OF_THE_FRAME = 0.2
MARGIN_OF_THE_PAGE = 0.03
SIDE_NOT_GROWN = 0.9
LOCATOR_LONG_SIDE = 768
DIMMED_TOWARD_WHITE = 0.5
OUTLINE = (0, 163, 255)
JPEG_QUALITY = 85

Box = tuple[float, float, float, float]


def _margin(side: float) -> float:
    return 0.0 if side >= SIDE_NOT_GROWN else max(MARGIN_OF_THE_FRAME * side, MARGIN_OF_THE_PAGE)


def surroundings(frame: FocusRegion) -> Box:
    return context_of(frame.box)


def context_of(box: Box) -> Box:
    x, y, w, h = box
    dx, dy = _margin(w), _margin(h)
    left, top = max(0.0, x - dx), max(0.0, y - dy)
    right, bottom = min(1.0, x + w + dx), min(1.0, y + h + dy)
    return (round(left, 6), round(top, 6), round(right - left, 6), round(bottom - top, 6))


def _pixels(outline: Outline, shown: Box, size: tuple[int, int]) -> list[tuple[float, float]]:
    x, y, w, h = shown
    width, height = size
    return [((px - x) / w * width, (py - y) / h * height) for px, py in outline]


def _jpeg(image: Any) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=JPEG_QUALITY)
    return buffer.getvalue()


def framed_jpeg(jpeg: bytes, shown: Box, outline: Outline) -> bytes:
    from PIL import Image
    from PIL import ImageDraw

    image = Image.open(io.BytesIO(jpeg)).convert("RGB")
    corners = _pixels(outline, shown, image.size)
    inside = Image.new("L", image.size, 0)
    ImageDraw.Draw(inside).polygon(corners, fill=255)
    dimmed = Image.blend(image, Image.new("RGB", image.size, (255, 255, 255)), DIMMED_TOWARD_WHITE)
    framed = Image.composite(image, dimmed, inside)
    ImageDraw.Draw(framed).polygon(corners, outline=OUTLINE, width=max(2, round(max(image.size) / 400)))
    return _jpeg(framed)


def located_jpeg(jpeg: bytes, outline: Outline) -> bytes:
    from PIL import Image
    from PIL import ImageDraw

    image = Image.open(io.BytesIO(jpeg)).convert("RGB")
    corners = _pixels(outline, (0.0, 0.0, 1.0, 1.0), image.size)
    ImageDraw.Draw(image).polygon(corners, outline=OUTLINE, width=max(3, round(max(image.size) / 160)))
    return _jpeg(image)


def place_text(frame: FocusRegion, file_name: str, shown: Box, size: tuple[int, int]) -> str:
    x, y, w, h = shown
    shape = "frame" if frame.is_rectangle else "outline"
    return (
        f"The place the person selected on page {frame.page} of '{file_name}': its {shape} is drawn in blue, "
        f"shown with its surroundings (the box [x={x:.3f}, y={y:.3f}, w={w:.3f}, h={h:.3f}] of the page, "
        f"{size[0]}x{size[1]}px), everything outside it dimmed. Answer about what lies within the {shape}; "
        "what lies around it is there to orient you."
    )


def rectangle(box: Box) -> Outline:
    x, y, w, h = box
    return ((x, y), (x + w, y), (x + w, y + h), (x, y + h))


def region_text(roi: Box, shown: Box, what: str, size: tuple[int, int]) -> str:
    x, y, w, h = roi
    cx, cy, cw, ch = shown
    return (
        f"Region [x={x:.3f}, y={y:.3f}, w={w:.3f}, h={h:.3f}] (shares of the page, origin top left) of {what}, "
        f"outlined in blue. The image shows it with its surroundings (the box [x={cx:.3f}, y={cy:.3f}, w={cw:.3f}, "
        f"h={ch:.3f}] of the page, {size[0]}x{size[1]}px), lightened outside the outline, so a thing the outline "
        "cuts is seen whole. A thing is in the region when its centre lies inside the outline, so looks side by "
        "side add up without counting it twice."
    )


LOCATOR_TEXT = (
    "The whole page, small: the place is outlined in the same blue, so you see where it lies on the sheet. Too "
    "coarse to read figures from."
)


def image_block(jpeg: bytes) -> dict[str, Any]:
    import base64

    return {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()}}


def look_call(frame: FocusRegion, document: str) -> dict[str, Any]:
    x, y, w, h = frame.box
    return {
        "name": DOOR_CALL,
        "args": {
            "name": LOOK_OPERATION,
            "input": {
                "document": document,
                "page": frame.page,
                "region": [round(x, 4), round(y, 4), round(w, 4), round(h, 4)],
            },
        },
        "id": f"call_place_{uuid4().hex[:16]}",
        "type": "tool_call",
    }


UNSHOWN = "The place could not be shown before the question. Look at it with `document-look` and the region above."


async def _admitted_place(document: str, frame: FocusRegion, call: dict[str, Any], model_id: str | None) -> list[Any]:
    from agent.common.model_vision import chat_model_scope
    from agent.knowledge.restricted_use import admit_tool_results
    from agent.knowledge.restricted_use import report_collections_read

    from .register import run_place_look

    async def shown(_: Any) -> list[ToolMessage]:
        return [ToolMessage(content=await run_place_look(document, frame), tool_call_id=call["id"], name=DOOR_CALL)]

    with chat_model_scope(model_id):
        read = await report_collections_read(None, shown)
    return await admit_tool_results(read)


async def place_look(turn: Any, tool_names: Sequence[str], model_id: str | None = None) -> list[BaseMessage]:
    frame = getattr(turn, "focus_region", None)
    if frame is None or DOOR_CALL not in tool_names:
        return []
    document = getattr(turn, "focus_file_name", None) or ""
    call = look_call(frame, document)
    try:
        shown = await _admitted_place(document, frame, call, model_id)
    except Exception:
        logger.warning("The place of the question could not be shown before the first call", exc_info=True)
        shown = [ToolMessage(content=UNSHOWN, tool_call_id=call["id"], name=DOOR_CALL)]
    return [AIMessage(content="", tool_calls=[call]), *shown]
