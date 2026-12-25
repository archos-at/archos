from __future__ import annotations

import asyncio
import io
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal
from typing import get_args

from agent.common import decisions
from agent.knowledge import revision_crops as crops
from agent.knowledge.revision_recheck import Mark

SLOT_WHICH = "photo:which"
SLOT_VERDICT = "photo:verdict"
TIMEOUT_S = 15.0
BATCH = 24
MAX_MARKS = 96
SURE_ENOUGH = 0.5
NONE = "none"
MIN_SIDE_PX = 280
MAX_SIDE_PX = 1568

Verdict = Literal["fixed", "still", "unclear"]

WHICH = (
    "The state is a photo an architect took on the building site. Each option is a crop of a plan of the same "
    "project with an open mark framed in grey, and the mark's note. Which mark does the photo show: the same "
    "element or place of the building the note is about?"
)
NOT_SHOWN = "The photo shows none of these marks: another place, another element, or nothing any of the notes is about"
VERDICTS: dict[Verdict, str] = {
    "fixed": "The photo shows what the note asks for done, or the problem it describes can no longer be seen on "
    "site, even where the plan still draws the place as it was when the note was written",
    "still": "The photo itself shows the problem the note describes: on site, what the note asks for is not done",
    "unclear": "The photo cannot tell: the place is covered, cut off, too far or too dark, or the note asks for "
    "something a photo does not show",
}
PLAN_LABEL = (
    "Before: the plan at the note, the place framed in grey, as drawn when the note was written. It shows the "
    "place before; it is no evidence of what is built now"
)
PHOTO_LABEL = "After: a photo taken later on the building site of the place the note is about"
VERDICT_QUESTIONS = {
    "verdict": decisions.choice(
        "An architect left a note on a plan; later a photo was taken on the building site of the place the note "
        "is about. The note comes first, then the plan as drawn when the note was written, then the photo. Judge "
        "from the photo alone whether the note is dealt with on site: a plan that draws the place as before is "
        "not the building now. Does the photo show the note dealt with?",
        VERDICTS,
    ),
}

assert set(VERDICTS) == set(get_args(Verdict))


@dataclass(frozen=True)
class Shown:
    mark: Mark
    crop: bytes


def sized(image: Any) -> bytes:
    from PIL import Image

    width, height = image.size
    scale = min(1.0, MAX_SIDE_PX / max(width, height))
    if min(width, height) * scale < MIN_SIDE_PX:
        scale = min(MIN_SIDE_PX / min(width, height), MAX_SIDE_PX / max(width, height))
    resized = image.resize((max(1, round(width * scale)), max(1, round(height * scale))))
    if min(resized.size) < MIN_SIDE_PX:
        canvas = Image.new(resized.mode, (max(resized.width, MIN_SIDE_PX), max(resized.height, MIN_SIDE_PX)), "white")
        canvas.paste(resized, (0, 0))
        resized = canvas
    buffer = io.BytesIO()
    resized.save(buffer, "PNG")
    return buffer.getvalue()


def photo(raw: bytes) -> bytes | None:
    from PIL import Image
    from PIL import ImageOps

    try:
        with Image.open(io.BytesIO(raw)) as opened:
            upright = ImageOps.exif_transpose(opened).convert("RGB")
    except Exception:  # noqa: BLE001 - a file PIL cannot open is no photo to look at
        return None
    return sized(upright)


def plan_page(jpeg: bytes) -> Any:
    from PIL import Image

    return Image.open(io.BytesIO(jpeg)).convert("L")


def shown(page: Any, mark: Mark) -> Shown:
    from PIL import Image

    piece = crops.crop(page, crops.padded(mark.box), mark.box)
    with Image.open(io.BytesIO(piece)) as opened:
        return Shown(mark, sized(opened.convert("L")))


def which_state(picture: bytes) -> list[dict[str, Any]]:
    return [decisions.text_part("A photo from the building site"), decisions.image_part(picture)]


def which_question(batch: Sequence[Shown]) -> dict[str, dict[str, Any]]:
    criteria: dict[str, Any] = {
        f"m{index}": [
            decisions.text_part(f"Mark {index + 1}: {item.mark.text or '(the note has no text)'}"),
            decisions.image_part(item.crop),
        ]
        for index, item in enumerate(batch)
    }
    criteria[NONE] = NOT_SHOWN
    return {"mark": decisions.choice(WHICH, criteria)}


def verdict_state(picture: bytes, item: Shown) -> list[dict[str, Any]]:
    return [
        decisions.text_part(f"The note on the plan: {item.mark.text or '(the note has no text)'}"),
        decisions.text_part(PLAN_LABEL),
        decisions.image_part(item.crop),
        decisions.text_part(PHOTO_LABEL),
        decisions.image_part(picture),
    ]


def picked(decision: decisions.Decision | None, batch: Sequence[Shown]) -> tuple[Shown, float] | None:
    if decision is None:
        return None
    pick, distribution = decision.choice("mark")
    if not pick or not pick.startswith("m") or not pick[1:].isdigit() or int(pick[1:]) >= len(batch):
        return None
    sure = distribution.get(pick, 0.0)
    return (batch[int(pick[1:])], round(sure, 3)) if sure >= SURE_ENOUGH else None


def verdict_of(decision: decisions.Decision | None) -> tuple[Verdict, float | None]:
    if decision is None:
        return "unclear", None
    chosen, distribution = decision.choice("verdict")
    if chosen not in VERDICTS:
        return "unclear", None
    if chosen != "unclear" and distribution.get(chosen, 0.0) < SURE_ENOUGH:
        return "unclear", round(distribution.get("unclear", 0.0), 3)
    return chosen, round(distribution.get(chosen, 0.0), 3)


async def check(picture: bytes, marks: Sequence[Shown], *, organization_id: str | None) -> dict[str, Any]:
    asked = list(marks[:MAX_MARKS])
    batches = [asked[start : start + BATCH] for start in range(0, len(asked), BATCH)]
    state = which_state(picture)
    answered = await asyncio.gather(
        *(
            decisions.decide(
                state, which_question(batch), slot=SLOT_WHICH, timeout=TIMEOUT_S, organization_id=organization_id
            )
            for batch in batches
        )
    )
    found = [hit for batch, decision in zip(batches, answered, strict=True) if (hit := picked(decision, batch))]
    judged = (
        await decisions.decide_many(
            [verdict_state(picture, item) for item, _ in found],
            VERDICT_QUESTIONS,
            slot=SLOT_VERDICT,
            timeout=TIMEOUT_S,
            organization_id=organization_id,
        )
        if found
        else []
    )
    shown_marks = []
    for (item, concerns), decision in zip(found, judged, strict=True):
        verdict, sure = verdict_of(decision)
        shown_marks.append({"id": item.mark.id, "concerns": concerns, "verdict": verdict, "sure": sure})
    return {
        "marks": shown_marks,
        "asked": len(asked),
        "decided": bool(batches) and all(decision is not None for decision in answered),
    }
