from __future__ import annotations

import io
import time
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from agent.common import decisions
from agent.common import question_language
from agent.drawings import kept_sorting
from agent.drawings import sheet_reading
from agent.drawings import symbol_views
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.symbol_groups import Group

Namer = Callable[[bytes, str | None], tuple[Mapping[str, str], Mapping[str, str]]]
SORT_SLOT = "count:sort"
MEANS_SLOT = "count:means"
SAMPLE_SLOT = "count:sample"
ALIKE_SLOT = "count:alike"
TIMEOUT_S = 10.0
NAMED_PAGE_PX = 2400
MAX_KINDS = 40
MAX_KIND_CHARS = 60
MAX_LOOKS_CHARS = 160
SAMPLE_YES = 0.5
SURE = 0.9
NOTHING = kept_sorting.NOTHING
MAX_ASKED = 20
MAX_SAMPLES_ASKED = 120
SAMPLE_BATCH = 48

_SHOWN = (
    "An architect's whole sheet; red frames mark places that are drawn alike. Then some of those places close up. "
    "Read the sheet as a whole: its legend, labels and title block say what its symbols mean."
)
_WHAT = "What are the places framed in red, as drawn on this sheet?"
_MEANS = "Does «{kind}» name the same kind of thing as «{what}», in any language? A plural is its singular."
_ALIKE_SHOWN = (
    "Close-ups of places on one architect's sheet, each framed in red, what is around it faded. "
    "First places known to be «{kind}»:"
)
_ALIKE_THEN = "Then other places on the same sheet:"
_ALIKE = (
    "Are the places shown second the same kind of building element as those shown first? Judge what each is in the "
    "building, from where it sits (in which wall, between which rooms, inside or outside) as much as from how its "
    "lines are drawn; the same lines can draw two different things."
)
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
    asked: tuple[str, ...] = ()

    @property
    def every(self) -> tuple[str, ...]:
        return (*self.counted, *self.asked, *self.marks)

    @property
    def counts(self) -> tuple[str, ...]:
        return (*self.counted, *self.asked)


def kept_kinds(roles: Mapping[str, Sequence[tuple[str, str]]]) -> Kinds:
    named = {role: tuple(name for name, _ in roles.get(role, ())) for role in kept_sorting.ROLES}
    looks = {name: looks for role in kept_sorting.ROLES for name, looks in roles.get(role, ())}
    return Kinds(named["counted"], named["mark"], looks, named["asked"])


def asked_for(sheet: Sheet, what: str) -> Kinds:
    kinds = sheet.memo.get(kept_sorting.KINDS) or Kinds((), (), {})
    word = inert(what, MAX_KIND_CHARS)
    if word.casefold() in {name.casefold() for name in kinds.every} or len(kinds.asked) >= MAX_ASKED:
        return kinds
    sheet.memo[kept_sorting.KINDS] = Kinds(
        kinds.counted, kinds.marks, {**kinds.looks, word: word}, (*kinds.asked, word)
    )
    kept_sorting.changed(sheet)
    return sheet.memo[kept_sorting.KINDS]


def _clean(said: Mapping[str, str]) -> dict[str, str]:
    kept: dict[str, str] = {}
    for name, looks in said.items():
        kept.setdefault(inert(name, MAX_KIND_CHARS).casefold(), inert(looks, MAX_LOOKS_CHARS))
    kept = {name: looks for name, looks in kept.items() if name}
    return dict(list(kept.items())[:MAX_KINDS])


def _sorted(said: tuple[Mapping[str, str], Mapping[str, str]]) -> Kinds | None:
    counted = _clean(said[0])
    marks = _clean({name: looks for name, looks in said[1].items() if name.casefold() not in counted})
    found = Kinds(tuple(counted), tuple(marks), {**marks, **counted})
    return found if found.every else None


def kinds_of(sheet: Sheet, namer: Namer | None) -> Kinds | None:
    if kept_sorting.KINDS in sheet.memo:
        return sheet.memo[kept_sorting.KINDS]
    if namer is None:
        return None
    with kept_sorting.one_at_a_time(sheet):
        if kept_sorting.KINDS not in sheet.memo:
            sheet.memo[kept_sorting.KINDS] = _named(sheet, namer)
            kept_sorting.changed(sheet)
    return sheet.memo[kept_sorting.KINDS]


def _named(sheet: Sheet, namer: Namer) -> Kinds | None:
    buffer = io.BytesIO()
    sheet_reading.page_image(sheet, NAMED_PAGE_PX).convert("RGB").save(buffer, "JPEG", quality=90)
    try:
        said = namer(buffer.getvalue(), _language(sheet))
    except Exception:  # noqa: BLE001 - a sheet whose kinds could not be read is counted by what was pointed at
        said = {}, {}
    return _sorted(said)


def _language(sheet: Sheet) -> str | None:
    found = question_language.detect(" ".join(figure.text for figure in sheet.figures))
    return question_language.LANGUAGE_NAMES.get(found.code) if found.confidence > 0 else None


def _state(sheet: Sheet, group: Group) -> list:
    return [
        decisions.text_part(_SHOWN),
        decisions.image_part(symbol_views.page_png(sheet, group.members)),
        decisions.image_part(symbol_views.closeups_png(sheet, group.members)),
    ]


Shares = Mapping[str, float]


def top(shares: Shares | None) -> str | None:
    return max(shares, key=lambda kind: shares[kind]) if shares else None


def _reused(kept: Shares | None, options: Mapping[str, str]) -> Shares | None:
    if kept is None:
        return None
    if all(kind in kept for kind in options):
        return {kind: kept[kind] for kind in options}
    kind = top(kept)
    if kind is None or kind == NOTHING or kind not in options or kept[kind] < SURE:
        return None
    return {name: kept.get(name, 0.0) for name in options}


def _asked(sheet: Sheet, groups: Sequence[Group], options: Mapping[str, str], deadline: float) -> list[Shares | None]:
    question = {"kind": decisions.choice(_WHAT, dict(options))}
    try:
        answers = decisions.decide_many_blocking(
            [_state(sheet, group) for group in groups],
            question,
            slot=SORT_SLOT,
            timeout=TIMEOUT_S,
            deadline=deadline,
        )
    except Exception:  # noqa: BLE001 - groups not sorted are left to check
        return [None] * len(groups)
    return [None if answer is None else answer.choice("kind")[1] or None for answer in answers]


def sorted_into(
    sheet: Sheet, found: Sequence[Group], options: Mapping[str, str], deadline: float
) -> tuple[Shares | None, ...] | None:
    if not found or not options:
        return None
    with kept_sorting.one_at_a_time(sheet):
        return _sorted_once(sheet, found, options, deadline)


def _sorted_once(
    sheet: Sheet, found: Sequence[Group], options: Mapping[str, str], deadline: float
) -> tuple[Shares | None, ...] | None:
    prints = [kept_sorting.fingerprint(group) for group in found]
    kept = kept_sorting.shares(sheet)
    picked = [_reused(kept.get(key), options) for key in prints]
    asking = [n for n, shares in enumerate(picked) if shares is None]
    if asking and decisions.enabled():
        for n, shares in zip(asking, _asked(sheet, [found[n] for n in asking], options, deadline), strict=True):
            picked[n] = shares
        picked = list(_held_to_the_sure(sheet, found, tuple(picked), deadline, frozenset(asking)))
        kept_sorting.update(sheet, {prints[n]: picked[n] for n in asking if picked[n] is not None})
    return None if all(shares is None for shares in picked) else tuple(picked)


def _references(found: Sequence[Group], picked: Sequence[Shares | None]) -> dict[str, Group]:
    sure: dict[str, Group] = {}
    for group, shares in zip(found, picked, strict=True):
        kind = top(shares)
        if kind is not None and kind != NOTHING and shares[kind] >= SURE:
            sure.setdefault(kind, group)
    return sure


def _held_to_the_sure(
    sheet: Sheet,
    found: Sequence[Group],
    picked: tuple[Shares | None, ...],
    deadline: float,
    among: frozenset[int],
) -> tuple[Shares | None, ...]:
    sure = _references(found, picked)
    asked = [
        (n, top(shares))
        for n, shares in enumerate(picked)
        if n in among and top(shares) in sure and sure[top(shares)] is not found[n] and shares[top(shares)] < SURE
    ]
    if not asked:
        return picked
    states = [
        [
            decisions.text_part(_ALIKE_SHOWN.format(kind=kind)),
            decisions.image_part(symbol_views.closeups_png(sheet, sure[kind].members)),
            decisions.text_part(_ALIKE_THEN),
            decisions.image_part(symbol_views.closeups_png(sheet, found[n].members)),
        ]
        for n, kind in asked
    ]
    question = {"alike": decisions.noul(_ALIKE, true="The same kind", false="Another kind")}
    try:
        answers = decisions.decide_many_blocking(
            states, question, slot=ALIKE_SLOT, timeout=TIMEOUT_S, deadline=deadline
        )
    except Exception:  # noqa: BLE001 - a group not held to the sure ones keeps its own sorting
        return picked
    held = list(picked)
    for (n, kind), answer in zip(asked, answers, strict=True):
        alike = None if answer is None else answer.noul("alike")
        if alike is not None:
            held[n] = {**dict.fromkeys(held[n] or (), 0.0), kind: alike, NOTHING: 1 - alike}
    return tuple(held)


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


def _loneliest_first(boxes: Sequence[Box]) -> list[Box]:
    middles = np.array([((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) for box in boxes])
    apart = np.hypot(*(middles[:, None, :] - middles[None, :, :]).transpose(2, 0, 1))
    np.fill_diagonal(apart, np.inf)
    return [boxes[n] for n in np.argsort(-apart.min(axis=1), kind="stable")]


def _asked_in_batches(sheet: Sheet, boxes: Sequence[Box], deadline: float) -> None:
    for start in range(0, len(boxes), SAMPLE_BATCH):
        if time.monotonic() >= deadline:
            return
        _asked_samples(sheet, boxes[start : start + SAMPLE_BATCH], deadline)


def samples(sheet: Sheet, boxes: Sequence[Box], deadline: float) -> frozenset[Box]:
    asked = [box for box in boxes if ("legend_sample", box) not in sheet.memo]
    if asked and decisions.enabled():
        _asked_in_batches(sheet, _loneliest_first(asked)[:MAX_SAMPLES_ASKED], deadline)
    return frozenset(box for box in boxes if sheet.memo.get(("legend_sample", box)))


def unchecked_samples(sheet: Sheet, boxes: Sequence[Box]) -> int:
    return sum(("legend_sample", box) not in sheet.memo for box in boxes) if decisions.enabled() else 0
