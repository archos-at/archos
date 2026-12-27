from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any
from typing import Literal
from typing import get_args

from agent.common import decisions
from agent.common.pdfium import open_pdf
from agent.drawings.sheet_types import inert
from agent.knowledge import revision_crops as crops
from agent.knowledge import revision_geometry
from agent.knowledge import revision_place
from agent.knowledge.revision_crops import Share

logger = logging.getLogger(__name__)

SLOT = "revision:recheck"
TIMEOUT_S = 8.0
PAGE_TIMEOUT_S = 45.0
MAX_PAGES = 12
SMALLEST_PLACE = 0.02
MAX_NOTE = 300
SURE_ENOUGH = 2 / 3
NOTICED_MM = 0.5

Verdict = Literal["fixed", "still", "changed", "gone"]
Reason = Literal["not_a_drawing", "page_missing", "not_aligned", "too_many_pages"]
VERDICTS: dict[Verdict, str] = {
    "fixed": "The newer crop shows what the note asks for, or the problem the note describes can no longer be "
    "seen there: the drawing changed at this place the way the note wanted",
    "still": "What the note points at is drawn the same in both crops; whatever changed nearby leaves the "
    "note's point as it was",
    "changed": "The place changed, but the newer crop does not clearly answer the note: something else changed "
    "there, it changed in a way the note did not ask for, or the crops cannot tell",
    "gone": "What the note points at is no longer drawn in the newer crop, and the note did not ask for it to "
    "be removed: the place is empty or shows something unrelated",
}
QUESTIONS = {
    "verdict": decisions.choice(
        "An architect left a note on the older revision of a drawing. Two crops of that place follow: the first "
        "from the older revision, the second from the newer one, each with the place framed in grey. What "
        "became of the note on the newer revision?",
        VERDICTS,
    ),
}

assert set(VERDICTS) == set(get_args(Verdict))


@dataclass(frozen=True)
class Mark:
    id: str
    page: int
    box: Share
    text: str


def mark(mark_id: str, page: int, x: float, y: float, w: float, h: float, text: str) -> Mark:
    cx, cy = x + w / 2, y + h / 2
    half_w, half_h = max(w, SMALLEST_PLACE) / 2, max(h, SMALLEST_PLACE) / 2
    return Mark(mark_id, page, (cx - half_w, cy - half_h, cx + half_w, cy + half_h), inert(text, MAX_NOTE))


def place_on(page: int, box: Share) -> dict[str, Any]:
    x0, y0, x1, y1 = box
    return {"page": page, **{key: round(value, 5) for key, value in zip("xywh", (x0, y0, x1 - x0, y1 - y0))}}


def answer(
    found: Mark,
    *,
    placed: Share | None = None,
    changed: bool = False,
    verdict: Verdict | None = None,
    reason: Reason | None = None,
) -> dict[str, Any]:
    return {
        "id": found.id,
        "placed": None if placed is None else place_on(found.page, placed),
        "changed": changed,
        "verdict": verdict,
        "sure": None,
        "method": "geometry",
        "reason": reason,
    }


def on_sheet(box: Share) -> Share | None:
    x0, y0, x1, y1 = box
    if x1 <= 0 or y1 <= 0 or x0 >= 1 or y0 >= 1:
        return None
    return max(0.0, x0), max(0.0, y0), min(1.0, x1), min(1.0, y1)


def meets(a: Share, b: Share) -> bool:
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def changes_at(box: Share, regions: Sequence[dict[str, Any]]) -> list[dict[str, Any]]:
    drawn = [region for region in regions if not (region.get("change") or {}).get("markup")]
    return [region for region in drawn if meets(box, crops.bounds(region))]


def geometric(found: Mark, changes: revision_geometry.GeometricChanges) -> dict[str, Any]:
    where = on_sheet(crops.mapped(changes.matrix, found.box))
    if where is None:
        return answer(found, changed=True, verdict="gone")
    changed = bool(changes_at(where, changes.regions))
    return answer(found, placed=where, changed=changed, verdict="changed" if changed else "still")


def verdict_of(decision: decisions.Decision | None) -> tuple[Verdict, float] | None:
    if decision is None:
        return None
    chosen, distribution = decision.choice("verdict")
    if chosen not in VERDICTS:
        return None
    if chosen in ("fixed", "gone") and distribution.get(chosen, 0.0) < SURE_ENOUGH:
        return "changed", round(distribution.get("changed", 0.0), 3)
    return chosen, round(distribution.get(chosen, 0.0), 3)


def judged(found: dict[str, Any], decision: decisions.Decision | None) -> dict[str, Any]:
    read = verdict_of(decision)
    if read is None:
        return found
    return {**found, "verdict": read[0], "sure": read[1], "method": "decision"}


def _overlap(a: Share, b: Share) -> float:
    return max(0.0, min(a[2], b[2]) - max(a[0], b[0])) * max(0.0, min(a[3], b[3]) - max(a[1], b[1]))


def moved_from(where: Share, moves: Sequence[revision_geometry.Moved]) -> revision_geometry.Moved | None:
    at = [move for move in moves if meets(where, move.before)]
    return max(at, key=lambda move: _overlap(where, move.before), default=None)


def shifted(box: Share, move: revision_geometry.Moved) -> Share:
    dx, dy = move.after[0] - move.before[0], move.after[1] - move.before[1]
    return box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy


def _union(a: Share, b: Share) -> Share:
    return min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])


def heading(shift_mm: tuple[float, float]) -> str:
    dx, dy = shift_mm
    parts = [
        f"{abs(value):.1f} mm {word}"
        for value, word in ((dx, "to the right" if dx > 0 else "to the left"), (dy, "down" if dy > 0 else "up"))
        if abs(value) >= NOTICED_MM
    ]
    return " and ".join(parts) or "in place"


def compass(shift_mm: tuple[float, float]) -> str | None:
    dx, dy = shift_mm
    parts = [
        word
        for value, word in ((dy, "south" if dy > 0 else "north"), (dx, "east" if dx > 0 else "west"))
        if abs(value) >= NOTICED_MM
    ]
    return "-".join(parts) or None


def _state(
    older: Any, newer: Any, found: Mark, where: Share, labels: Sequence[str], move: revision_geometry.Moved | None
) -> list[dict[str, Any]]:
    note = found.text or "(the note has no text)"
    read = "; ".join(labels) or "lines changed"
    said = f"The note, as written on the older revision: {note}\nRead from the files there: {read}"
    now, shown = where, where
    if move is not None:
        now = shifted(where, move)
        shown = _union(where, now)
        said += (
            "\nMeasured from the files: the linework drawn at the note's place on the older revision is taken away "
            f"there and drawn again, the same, {heading(move.shift_mm)} on the sheet. The second crop frames where "
            "it is drawn now."
        )
        towards = compass(move.shift_mm)
        if towards:
            said += f" On a sheet drawn with north up, as plans usually are, that is {towards}."
    return [
        decisions.text_part(said),
        decisions.image_part(crops.crop(older, crops.padded(found.box), found.box)),
        decisions.image_part(crops.crop(newer, crops.padded(shown), now)),
    ]


Asked = tuple[Mark, Share, list[str], revision_geometry.Moved | None]


def page_states(older_pdf: bytes, newer_pdf: bytes, page: int, asked: Sequence[Asked]) -> list[list[dict[str, Any]]]:
    older, newer = crops.render(older_pdf, page), crops.render(newer_pdf, page)
    return [_state(older, newer, found, where, labels, move) for found, where, labels, move in asked]


def _where(found: dict[str, Any]) -> Share:
    p = found["placed"]
    return p["x"], p["y"], p["x"] + p["w"], p["y"] + p["h"]


def _regions(pages: dict[int, revision_geometry.GeometricChanges], page: int) -> Sequence[dict[str, Any]]:
    return pages[page].regions if page in pages else ()


def _moves(pages: dict[int, revision_geometry.GeometricChanges], page: int) -> Sequence[revision_geometry.Moved]:
    return pages[page].moves if page in pages else ()


def _asked(found: Mark, where: Share, pages: dict[int, revision_geometry.GeometricChanges]) -> Asked:
    labels = [region["label"] for region in changes_at(where, _regions(pages, found.page))]
    return found, where, labels, moved_from(where, _moves(pages, found.page))


def _lost(found: dict[str, Any]) -> bool:
    return found["placed"] is None and (found["reason"] == "not_aligned" or found["verdict"] == "gone")


def search_for(found: Mark, changes: revision_geometry.GeometricChanges | None) -> revision_place.Search:
    x0, y0, x1, y1 = found.box if changes is None else crops.mapped(changes.matrix, found.box)
    center = (min(1.0, max(0.0, (x0 + x1) / 2)), min(1.0, max(0.0, (y0 + y1) / 2)))
    drawn = tuple(crops.bounds(region) for region in changes_at((0.0, 0.0, 1.0, 1.0), _regions_of(changes)))
    return revision_place.Search(found.page, found.box, found.text, center, drawn)


def _regions_of(changes: revision_geometry.GeometricChanges | None) -> Sequence[dict[str, Any]]:
    return () if changes is None else changes.regions


async def _placed(
    pdfs: tuple[bytes, bytes],
    marks: Sequence[Mark],
    answers: list[dict[str, Any]],
    pages: dict[int, revision_geometry.GeometricChanges],
    organization_id: str | None,
) -> list[dict[str, Any]]:
    lost = [index for index, found in enumerate(answers) if _lost(found)]
    if not lost:
        return answers
    searches = [search_for(marks[index], pages.get(marks[index].page)) for index in lost]
    found = await revision_place.place(*pdfs, searches, organization_id=organization_id)
    out = list(answers)
    for index, where in zip(lost, found, strict=True):
        if where is not None:
            out[index] = {
                **answer(marks[index], placed=where[0], changed=True, verdict="changed"),
                "method": "decision",
            }
    return out


async def _looked(
    pdfs: tuple[bytes, bytes],
    marks: Sequence[Mark],
    answers: list[dict[str, Any]],
    pages: dict[int, revision_geometry.GeometricChanges],
    organization_id: str | None,
) -> list[dict[str, Any]]:
    asked: dict[int, list[int]] = {}
    for index, found in enumerate(answers):
        if found["verdict"] == "changed" and found["placed"] is not None:
            asked.setdefault(marks[index].page, []).append(index)
    shown: list[list[dict[str, Any]]] = []
    order: list[tuple[int, Asked]] = []
    for page, indices in asked.items():
        entries = [_asked(marks[i], _where(answers[i]), pages) for i in indices]
        shown.extend(await asyncio.to_thread(page_states, *pdfs, page, entries))
        order.extend(zip(indices, entries, strict=True))
    if not shown:
        return answers
    decided = await decisions.decide_many(
        shown, QUESTIONS, slot=SLOT, timeout=TIMEOUT_S, organization_id=organization_id
    )
    out = list(answers)
    for (index, entry), decision in zip(order, decided, strict=True):
        out[index] = _followed(judged(out[index], decision), entry)
    return out


def _followed(found: dict[str, Any], entry: Asked) -> dict[str, Any]:
    mark_, where, _, move = entry
    now = None if move is None else on_sheet(shifted(where, move))
    if now is None:
        return found
    return {**found, "placed": answer(mark_, placed=now)["placed"]}


def page_counts(older_pdf: bytes, newer_pdf: bytes) -> tuple[int, int]:
    with open_pdf(older_pdf) as older, open_pdf(newer_pdf) as newer:
        return len(older), len(newer)


async def _compared(older_pdf: bytes, newer_pdf: bytes, page: int) -> revision_geometry.GeometricChanges | None:
    try:
        return await asyncio.wait_for(
            asyncio.to_thread(revision_geometry.compare_pages, older_pdf, newer_pdf, page), PAGE_TIMEOUT_S
        )
    except Exception:  # noqa: BLE001 - a page that cannot be laid on the other is said as such, never as "still there"
        logger.info("A page could not be compared for the recheck of marks", exc_info=True)
        return None


def _first(found: Mark, read: set[int], last: int, pages: dict[int, Any]) -> dict[str, Any]:
    if found.page not in read:
        return answer(found, reason="too_many_pages")
    if found.page > last:
        return answer(found, reason="page_missing")
    changes = pages.get(found.page)
    return answer(found, reason="not_aligned") if changes is None else geometric(found, changes)


async def recheck(
    older_pdf: bytes, newer_pdf: bytes, marks: Sequence[Mark], *, look: bool, organization_id: str | None
) -> list[dict[str, Any]]:
    try:
        last = min(await asyncio.to_thread(page_counts, older_pdf, newer_pdf))
    except Exception:  # noqa: BLE001 - a file pdfium cannot open is no drawing to recheck on
        return [answer(found, reason="not_a_drawing") for found in marks]
    read = set(sorted({found.page for found in marks})[:MAX_PAGES])
    wanted = sorted(page for page in read if page <= last)
    compared = await asyncio.gather(*(_compared(older_pdf, newer_pdf, page) for page in wanted))
    pages = {page: changes for page, changes in zip(wanted, compared, strict=True) if changes is not None}
    answers = [_first(found, read, last, pages) for found in marks]
    if not look:
        return answers
    try:
        answers = await _placed((older_pdf, newer_pdf), marks, answers, pages, organization_id)
    except Exception:  # noqa: BLE001 - a mark the model could not find again keeps what geometry said
        logger.info("The decision model did not place the marks geometry lost", exc_info=True)
    try:
        return await _looked((older_pdf, newer_pdf), marks, answers, pages, organization_id)
    except Exception:  # noqa: BLE001 - a place the model did not look at stays "changed, check it"
        logger.info("The decision model did not look at the rechecked marks", exc_info=True)
        return answers
