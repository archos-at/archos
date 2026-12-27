from __future__ import annotations

import asyncio
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from agent.common import decisions
from agent.knowledge import revision_crops as crops
from agent.knowledge.revision_crops import Share

SLOT = "revision:place"
TIMEOUT_S = 15.0
MAX_CANDIDATES = 24
MAX_CHANGED = 8
MAX_MARKS = 12
SURE_ENOUGH = 0.5
NONE = "none"
STEPS = range(-2, 3)

INSTRUCTIONS = (
    "The crop in the state is from the older revision of an architectural drawing, with a place framed in grey. "
    "Each option is a crop of the newer revision with a place framed in grey. Which option frames the same place "
    "of the building as the older crop, even if the drawing there changed?"
)
NOT_THERE = "None of the crops frames the place of the older crop: it is elsewhere on the sheet or not drawn at all"


@dataclass(frozen=True)
class Search:
    page: int
    box: Share
    note: str
    center: tuple[float, float]
    changed: tuple[Share, ...] = ()


def _at(box: Share, center: tuple[float, float]) -> Share:
    half_w, half_h = (box[2] - box[0]) / 2, (box[3] - box[1]) / 2
    return center[0] - half_w, center[1] - half_h, center[0] + half_w, center[1] + half_h


def _inside(box: Share) -> bool:
    return 0.0 <= (box[0] + box[2]) / 2 <= 1.0 and 0.0 <= (box[1] + box[3]) / 2 <= 1.0


def candidates(search: Search) -> list[Share]:
    window = crops.padded(search.box)
    step_x, step_y = (window[2] - window[0]) / 2, (window[3] - window[1]) / 2
    offsets = sorted(((i, j) for i in STEPS for j in STEPS), key=lambda o: (o[0] ** 2 + o[1] ** 2, o))
    cx, cy = search.center
    tiles = [_at(search.box, (cx + i * step_x, cy + j * step_y)) for i, j in offsets]
    found = [*search.changed[:MAX_CHANGED], *tiles]
    return [box for box in found if _inside(box)][:MAX_CANDIDATES]


def question(newer: Any, options: Sequence[Share]) -> dict[str, dict[str, Any]]:
    criteria: dict[str, Any] = {
        f"c{index}": [
            decisions.text_part(f"Crop {index + 1} of the newer revision, a place framed in grey"),
            decisions.image_part(crops.crop(newer, crops.padded(box), box)),
        ]
        for index, box in enumerate(options)
    }
    criteria[NONE] = NOT_THERE
    return {"place": decisions.choice(INSTRUCTIONS, criteria)}


def state(older: Any, search: Search) -> list[dict[str, Any]]:
    return [
        decisions.text_part(f"The note on the older revision at the framed place: {search.note or '(no text)'}"),
        decisions.image_part(crops.crop(older, crops.padded(search.box), search.box)),
    ]


def chosen(decision: decisions.Decision | None, options: Sequence[Share]) -> tuple[Share, float] | None:
    if decision is None:
        return None
    pick, distribution = decision.choice("place")
    if not pick or not pick.startswith("c") or not pick[1:].isdigit() or int(pick[1:]) >= len(options):
        return None
    sure = distribution.get(pick, 0.0)
    return (options[int(pick[1:])], round(sure, 3)) if sure >= SURE_ENOUGH else None


def _asked(older_pdf: bytes, newer_pdf: bytes, page: int, searches: Sequence[Search]) -> list[tuple[Any, Any, list]]:
    older, newer = crops.render(older_pdf, page), crops.render(newer_pdf, page)
    out = []
    for search in searches:
        options = candidates(search)
        out.append((state(older, search), question(newer, options), options))
    return out


async def place(
    older_pdf: bytes, newer_pdf: bytes, searches: Sequence[Search], *, organization_id: str | None
) -> list[tuple[Share, float] | None]:
    asked = list(searches[:MAX_MARKS])
    by_page: dict[int, list[int]] = {}
    for index, search in enumerate(asked):
        by_page.setdefault(search.page, []).append(index)
    prepared: dict[int, tuple[Any, Any, list]] = {}
    for page, indices in by_page.items():
        built = await asyncio.to_thread(_asked, older_pdf, newer_pdf, page, [asked[i] for i in indices])
        prepared.update(zip(indices, built, strict=True))
    order = sorted(prepared)
    answered = await asyncio.gather(
        *(
            decisions.decide_many(
                [prepared[i][0]], prepared[i][1], slot=SLOT, timeout=TIMEOUT_S, organization_id=organization_id
            )
            for i in order
        )
    )
    found = {i: chosen(decided[0], prepared[i][2]) for i, decided in zip(order, answered, strict=True)}
    return [found.get(index) for index in range(len(searches))]
