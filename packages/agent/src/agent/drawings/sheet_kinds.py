from __future__ import annotations

import io
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from dataclasses import dataclass

from agent.common import decisions
from agent.drawings import sheet_reading
from agent.drawings import symbol_groups
from agent.drawings import symbol_views
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.symbol_groups import Group

Namer = Callable[[bytes], tuple[Mapping[str, str], Mapping[str, str]]]
SORT_SLOT = "count:sort"
MEANS_SLOT = "count:means"
SAMPLE_SLOT = "count:sample"
TIMEOUT_S = 10.0
NAMED_PAGE_PX = 2400
MAX_KINDS = 40
MAX_KIND_CHARS = 60
LISTINGS = 1
MAX_LOOKS_CHARS = 160
SAMPLE_YES = 0.5

_SHOWN = (
    "An architect's whole sheet; red frames mark places that are drawn alike. Then some of those places close up. "
    "Read the sheet as a whole: its legend, labels and title block say what its symbols mean."
)
_WHAT = "What are the places framed in red, as drawn on this sheet?"
_MEANS = "Does «{kind}» name the same kind of thing as «{what}», in any language? A plural is its singular."
_SAMPLE_SHOWN = "An architect's whole sheet; a red frame marks one place."
_SAMPLE = (
    "Is the framed place a sample in the sheet's legend or key, shown there beside its explanation, rather than one "
    "drawn on the plan itself?"
)


@dataclass(frozen=True)
class Kinds:
    counted: tuple[str, ...]
    marks: tuple[str, ...]
    looks: Mapping[str, str]

    @property
    def every(self) -> tuple[str, ...]:
        return (*self.counted, *self.marks)


def _clean(said: Mapping[str, str]) -> dict[str, str]:
    kept: dict[str, str] = {}
    for name, looks in said.items():
        kept.setdefault(inert(name, MAX_KIND_CHARS).casefold(), inert(looks, MAX_LOOKS_CHARS))
    kept = {name: looks for name, looks in kept.items() if name}
    return dict(list(kept.items())[:MAX_KINDS])


def _merged(said: Sequence[tuple[Mapping[str, str], Mapping[str, str]]]) -> Kinds | None:
    counted = _clean({name: looks for listed, _ in said for name, looks in listed.items()})
    marks = _clean({name: looks for _, listed in said for name, looks in listed.items() if name not in counted})
    found = Kinds(tuple(counted), tuple(marks), {**marks, **counted})
    return found if found.every else None


def _listed(namer: Namer, page: bytes) -> tuple[Mapping[str, str], Mapping[str, str]]:
    try:
        return namer(page)
    except Exception:  # noqa: BLE001 - one listing that failed leaves the others
        return {}, {}


def kinds_of(sheet: Sheet, namer: Namer | None) -> Kinds | None:
    if "sheet_kinds" in sheet.memo:
        return sheet.memo["sheet_kinds"]
    if namer is None:
        return None
    buffer = io.BytesIO()
    sheet_reading.page_image(sheet, NAMED_PAGE_PX).convert("RGB").save(buffer, "JPEG", quality=90)
    with ThreadPoolExecutor(max_workers=LISTINGS) as pool:
        said = list(pool.map(lambda _: copy_context().run(_listed, namer, buffer.getvalue()), range(LISTINGS)))
    sheet.memo["sheet_kinds"] = _merged(said)
    return sheet.memo["sheet_kinds"]


def _state(sheet: Sheet, group: Group) -> list:
    return [
        decisions.text_part(_SHOWN),
        decisions.image_part(symbol_views.page_png(sheet, group.members)),
        decisions.image_part(symbol_views.closeups_png(sheet, group.members)),
    ]


Shares = Mapping[str, float]


def top(shares: Shares | None) -> str | None:
    return max(shares, key=lambda kind: shares[kind]) if shares else None


def sorted_into(
    sheet: Sheet, found: Sequence[Group], options: Mapping[str, str], deadline: float
) -> tuple[Shares | None, ...] | None:
    key = ("sorted_into", symbol_groups.key_of(found), tuple(options.items()))
    if key in sheet.memo:
        return sheet.memo[key]
    if not found or not options or not decisions.enabled():
        return None
    question = {"kind": decisions.choice(_WHAT, dict(options))}
    try:
        answers = decisions.decide_many_blocking(
            [_state(sheet, group) for group in found],
            question,
            slot=SORT_SLOT,
            timeout=TIMEOUT_S,
            deadline=deadline,
        )
    except Exception:  # noqa: BLE001 - groups not sorted are left to check
        return None
    picked = tuple(None if answer is None else answer.choice("kind")[1] or None for answer in answers)
    if all(kind is None for kind in picked):
        return None
    if all(kind is not None for kind in picked):
        sheet.memo[key] = picked
    return picked


def meaning(sheet: Sheet, what: str, kinds: Sequence[str]) -> frozenset[str] | None:
    key = ("kind_meaning", what, tuple(kinds))
    if key in sheet.memo:
        return sheet.memo[key]
    if not kinds or not decisions.enabled():
        return None
    asked = {
        str(number): decisions.noul(
            _MEANS.format(kind=kind, what=inert(what, MAX_KIND_CHARS)), true="The same kind", false="Another kind"
        )
        for number, kind in enumerate(kinds)
    }
    try:
        answer = decisions.decide_blocking(
            {"asked": inert(what, MAX_KIND_CHARS)}, asked, slot=MEANS_SLOT, timeout=TIMEOUT_S
        )
    except Exception:  # noqa: BLE001 - words the model did not match are asked about as they are
        return None
    if answer is None:
        return None
    sheet.memo[key] = frozenset(kind for number, kind in enumerate(kinds) if (answer.noul(str(number)) or 0) >= 0.5)
    return sheet.memo[key]


def _asked_samples(sheet: Sheet, boxes: Sequence[Box], deadline: float) -> None:
    states = [
        [decisions.text_part(_SAMPLE_SHOWN), decisions.image_part(symbol_views.page_png(sheet, [box]))] for box in boxes
    ]
    question = {"sample": decisions.noul(_SAMPLE, true="A sample in the legend", false="Drawn on the plan")}
    try:
        answers = decisions.decide_many_blocking(
            states, question, slot=SAMPLE_SLOT, timeout=TIMEOUT_S, deadline=deadline
        )
    except Exception:  # noqa: BLE001 - a place not asked about is counted as drawn on the plan
        return
    answered = [(box, answer) for box, answer in zip(boxes, answers, strict=True) if answer is not None]
    sheet.memo.update({("legend_sample", box): (answer.noul("sample") or 0) >= SAMPLE_YES for box, answer in answered})


def samples(sheet: Sheet, boxes: Sequence[Box], deadline: float) -> frozenset[Box]:
    asked = [box for box in boxes if ("legend_sample", box) not in sheet.memo]
    if asked and decisions.enabled():
        _asked_samples(sheet, asked, deadline)
    return frozenset(box for box in boxes if sheet.memo.get(("legend_sample", box)))
