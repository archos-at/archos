from __future__ import annotations

import io
from collections.abc import Sequence
from typing import Any
from typing import Literal
from typing import get_args

from agent.common import decisions

SLOT = "revision:triage"
TIMEOUT_S = 8.0
RENDER_LONG_SIDE_PX = 6000
CROP_LONG_SIDE_PX = 1024
MIN_PAD_SHARE = 0.06
OUTLINE_GREY = 140

Kind = Literal["dimension", "layout", "opening", "label", "equipment", "sheet", "graphics"]
KINDS: dict[Kind, str] = {
    "dimension": "A dimension, level or other measured value changed",
    "layout": "Walls, room boundaries or the building outline moved, appeared or disappeared",
    "opening": "A door, window or other opening appeared, disappeared or moved",
    "label": "A room name, number or other wording on the drawing changed, not a measured value",
    "equipment": "Furniture, fittings, sanitary or technical symbols changed",
    "sheet": "The title block, revision index, legend or a note about the drawing changed",
    "graphics": "Only hatching, line style or drawing graphics changed; what is designed is the same",
}
QUESTIONS = {
    "kind": decisions.choice(
        "Two crops of the same place on an architectural drawing: the first is the older revision, "
        "the second the newer one. What changed between them?",
        KINDS,
    ),
    "matters": decisions.noul(
        "Would an architect checking the newer revision against the older one need to look at this change?",
        true="It changes what is designed or built: a size, a position, a room, an opening, a use",
        false="It changes nothing about what is built: the sheet's bookkeeping, graphics, "
        "or wording that leaves the design as it was",
    ),
}

assert set(KINDS) == set(get_args(Kind))

Matrix = Sequence[float]
Share = tuple[float, float, float, float]


def _inverse(matrix: Matrix) -> list[float]:
    a, b, c, d, e, f = matrix
    det = a * d - b * c
    return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]


def _mapped(matrix: Matrix, box: Share) -> Share:
    a, b, c, d, e, f = matrix
    x0, y0, x1, y1 = box
    corners = [(a * x + c * y + e, b * x + d * y + f) for x in (x0, x1) for y in (y0, y1)]
    xs, ys = [p[0] for p in corners], [p[1] for p in corners]
    return min(xs), min(ys), max(xs), max(ys)


def _bounds(region: dict[str, Any]) -> Share:
    return region["x"], region["y"], region["x"] + region["w"], region["y"] + region["h"]


def _padded(region: dict[str, Any]) -> Share:
    pad = max(MIN_PAD_SHARE, 0.5 * max(region["w"], region["h"]))
    return region["x"] - pad, region["y"] - pad, region["x"] + region["w"] + pad, region["y"] + region["h"] + pad


def _render(pdf: bytes, page: int) -> Any:
    import pypdfium2 as pdfium

    sheet = pdfium.PdfDocument(pdf)[page - 1]
    scale = RENDER_LONG_SIDE_PX / max(sheet.get_width(), sheet.get_height())
    return sheet.render(scale=scale).to_pil().convert("L")


def _crop(image: Any, box: Share, mark: Share) -> bytes:
    from PIL import ImageDraw

    width, height = image.size
    x0, y0, x1, y1 = (min(1.0, max(0.0, v)) for v in box)
    left, top = int(x0 * width), int(y0 * height)
    piece = image.crop((left, top, max(int(x1 * width), left + 1), max(int(y1 * height), top + 1))).copy()
    line = max(2, piece.width // 200)
    outline = [
        int(mark[0] * width) - left - 2 * line,
        int(mark[1] * height) - top - 2 * line,
        int(mark[2] * width) - left + 2 * line,
        int(mark[3] * height) - top + 2 * line,
    ]
    ImageDraw.Draw(piece).rectangle(outline, outline=OUTLINE_GREY, width=line)
    piece.thumbnail((CROP_LONG_SIDE_PX, CROP_LONG_SIDE_PX))
    buffer = io.BytesIO()
    piece.save(buffer, "PNG")
    return buffer.getvalue()


def states(older_pdf: bytes, newer_pdf: bytes, page: int, regions: Sequence[dict[str, Any]], matrix: Matrix) -> list:
    older, newer = _render(older_pdf, page), _render(newer_pdf, page)
    back = _inverse(matrix)
    out = []
    for region in regions:
        box, mark = _padded(region), _bounds(region)
        out.append(
            [
                decisions.text_part(f"The grey frame marks the place. Read from the files there: {region['label']}"),
                decisions.image_part(_crop(older, _mapped(back, box), _mapped(back, mark))),
                decisions.image_part(_crop(newer, box, mark)),
            ]
        )
    return out


def verdict(decision: decisions.Decision | None) -> dict[str, Any] | None:
    if decision is None:
        return None
    kind, distribution = decision.choice("kind")
    matters = decision.noul("matters")
    if kind not in KINDS or matters is None:
        return None
    return {"kind": kind, "sure": round(distribution.get(kind, 0.0), 3), "matters": round(matters, 3)}


async def triage(
    older_pdf: bytes, newer_pdf: bytes, page: int, regions: Sequence[dict[str, Any]], matrix: Matrix
) -> list[dict[str, Any] | None]:
    import asyncio

    asked = [region for region in regions if not (region.get("change") or {}).get("markup")]
    if not asked:
        return [None] * len(regions)
    shown = await asyncio.to_thread(states, older_pdf, newer_pdf, page, asked, matrix)
    answered = await decisions.decide_many(shown, QUESTIONS, slot=SLOT, timeout=TIMEOUT_S)
    by_region = {id(region): verdict(decision) for region, decision in zip(asked, answered, strict=True)}
    return [by_region.get(id(region)) for region in regions]


def ranked(regions: Sequence[dict[str, Any]], verdicts: Sequence[dict[str, Any] | None]) -> list[dict[str, Any]]:
    judged = [{**region, "triage": found} for region, found in zip(regions, verdicts, strict=True)]
    return sorted(judged, key=lambda region: -(region["triage"] or {"matters": 1.0})["matters"])
