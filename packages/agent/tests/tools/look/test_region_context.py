"""A look at a region the model chose (#2181, KAN-104): the image covers the box with its surroundings, the box
outlined and the rest lightened, so what the box cuts is seen whole; the box stays the look's place and printed
text. No text the model or the second reader gets tells it to pass a cut frame on to the person."""

from __future__ import annotations

import base64
import io

import pytest
from agent_testing import look
from agent_testing.canvas import DOCUMENT
from agent_testing.file_service import bound_stand_in
from agent_testing.file_service import word
from agent_testing.file_service import words
from agent_testing.look import _pdf
from PIL import Image

from agent.common.focus_file import set_turn_intent
from agent.tools.look import register
from agent.tools.look.register import run_look

stored = look.stored

ROI = [0.4, 0.4, 0.2, 0.1]
CONTEXT = (0.36, 0.37, 0.28, 0.16)
WIDTH, HEIGHT = 2384.0, 1684.0
PICTURE = "GET /v1/files/{id}/pages/{number}/picture"


def _grey(size: tuple[int, int], shade: int) -> bytes:
    held = io.BytesIO()
    Image.new("RGB", size, (shade, shade, shade)).save(held, format="JPEG", quality=95)
    return held.getvalue()


def _image(blocks: list[dict]) -> Image.Image:
    [block] = [block for block in blocks if block["type"] == "image_url"]
    return Image.open(io.BytesIO(base64.b64decode(block["image_url"]["url"].split(",", 1)[1]))).convert("RGB")


async def test_a_region_look_shows_the_box_with_its_surroundings_and_keeps_the_box_as_its_place(
    stored, monkeypatch
) -> None:
    inside = word("2,40", 0.5 * WIDTH, 0.45 * HEIGHT)
    around = word("T30", 0.37 * WIDTH, 0.45 * HEIGHT)
    service = bound_stand_in()
    service.hold(data=_pdf(), pictures={1: _grey((400, 300), 100)}, words={1: words(inside, around)})
    set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
    noted: list[tuple[float, ...]] = []
    monkeypatch.setattr(register, "note_look", lambda _resolved, _page, region, *_, **__: noted.append(region))

    shown = await run_look("Grundriss_EG.pdf", 1, ROI)

    [picture] = service.asked_of(PICTURE)
    part = tuple(float(picture.query[key]) for key in ("x", "y", "width", "height"))
    assert part == pytest.approx(CONTEXT)
    assert isinstance(shown, list)
    text = shown[0]["text"]
    assert text.startswith("Region [x=0.400, y=0.400, w=0.200, h=0.100]") and "outlined in blue" in text
    assert "[x=0.360, y=0.370, w=0.280, h=0.160]" in text
    assert "2,40" in text and "T30" not in text
    assert noted == [pytest.approx(tuple(ROI))]
    image = _image(shown)
    assert image.getpixel((5, 5))[0] == pytest.approx(177, abs=8)
    assert image.getpixel((200, 150))[0] == pytest.approx(100, abs=8)
