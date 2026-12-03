from __future__ import annotations

import time
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from contextvars import copy_context
from dataclasses import dataclass

from agent.drawings import linework_alike
from agent.drawings import sheet_reading
from agent.drawings import sheet_symbols
from agent.drawings import symbol_candidates
from agent.drawings import symbol_look
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert

ShareBox = tuple[float, float, float, float]
POINT_SHARE = 0.004
ONE_SYMBOL_PT = 1.5 * sheet_symbols.MAX_SYMBOL_PT
CLEAR_YES = 0.75
SOME_YES = 0.4
NAMED_SHARE = 0.2
MAX_SUGGESTIONS = 8
MAX_LISTED = 200
MAX_TWIN_EXAMPLES = 3
BUDGET_S = 60.0


@dataclass(frozen=True)
class Symbol:
    kind: str
    sure: float
    meaning: str | None


@dataclass(frozen=True)
class Suggestion:
    kind: str
    found: int


@dataclass(frozen=True)
class Count:
    page: int
    example: ShareBox | None
    boxes: tuple[ShareBox, ...]
    total: int
    symbol: Symbol | None = None
    unsure: tuple[ShareBox, ...] = ()
    within: ShareBox | None = None
    looked_for: str | None = None
    suggestions: tuple[Suggestion, ...] = ()
    read: bool = False
    example_in_legend: bool = False
    not_looked_at: int = 0
    left_out: int = 0

    @property
    def with_example(self) -> int:
        return self.total + (1 if self.example is not None and not self.example_in_legend else 0)


@dataclass(frozen=True)
class _Asked:
    area: Box
    exemplar: Box | None
    what: str | None
    deadline: float


def _symbol(sheet: Sheet, box: Box, crop: bytes, deadline: float) -> Symbol | None:
    read = sheet_reading.read_symbol(sheet, box, crop, deadline)
    if read is None or (read.sure < sheet_reading.LIKELY and read.meaning is None):
        return None
    return Symbol(read.kind, read.sure, read.meaning)


def _area(sheet: Sheet, region: Sequence[float] | None) -> Box:
    if not region or region[2] <= 0 or region[3] <= 0:
        return 0.0, 0.0, sheet.width_pt, sheet.height_pt
    x0, y0 = sheet.point((region[0], region[1]))
    x1, y1 = sheet.point((region[0] + region[2], region[1] + region[3]))
    return x0, y0, x1, y1


def _valid(region: Sequence[float] | None) -> bool:
    if not region:
        return True
    return (
        len(region) == 4
        and region[2] >= 0
        and region[3] >= 0
        and 0 <= region[0] <= 1
        and 0 <= region[1] <= 1
        and region[0] + region[2] <= 1
        and region[1] + region[3] <= 1
    )


def _one_symbol(area: Box) -> bool:
    return max(area[2] - area[0], area[3] - area[1]) <= ONE_SYMBOL_PT


def _whole(sheet: Sheet) -> Box:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _example(sheet: Sheet, area: Box, at: Sequence[float] | None, what: str | None) -> tuple[Box | None, Box]:
    if at is not None:
        return symbol_candidates.exemplar_at(sheet, sheet.point(at)), area
    if what is None and _one_symbol(area):
        return _exemplar_in(sheet, area), _whole(sheet)
    return None, area


def count(
    sheet: Sheet,
    region: Sequence[float] | None,
    request: Request,
    at: Sequence[float] | None = None,
    what: str | None = None,
) -> Count | NoNumber:
    if not _valid(region) or (at is not None and not (0 <= at[0] <= 1 and 0 <= at[1] <= 1)):
        return off_page(request)
    deadline = time.monotonic() + BUDGET_S
    what = " ".join(what.split()) if what and what.strip() else None
    exemplar, area = _example(sheet, _area(sheet, region), at, what)
    if exemplar is None and what is None:
        return _suggested(sheet, area, request, deadline)
    return _counted(sheet, _Asked(area, exemplar, what, deadline), request)


def _exemplar_in(sheet: Sheet, area: Box) -> Box | None:
    centre = ((area[0] + area[2]) / 2, (area[1] + area[3]) / 2)
    if max(area[2] - area[0], area[3] - area[1]) < POINT_SHARE * max(sheet.width_pt, sheet.height_pt):
        return symbol_candidates.exemplar_at(sheet, centre)
    return area


def _overlaps(first: Box, second: Box) -> bool:
    return linework_alike.overlap(first, second) >= linework_alike.SAME_PLACE


def _merged(boxes: Sequence[Box], more: Sequence[Box]) -> list[Box]:
    kept = list(boxes)
    kept += [box for box in more if not any(_overlaps(box, other) for other in kept)]
    return kept


def _inside_area(box: Box, area: Box) -> bool:
    centre = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    return area[0] <= centre[0] <= area[2] and area[1] <= centre[1] <= area[3]


def _alike(sheet: Sheet, asked: _Asked) -> list[Box]:
    if asked.exemplar is None:
        return []
    found = linework_alike.alike(sheet, asked.exemplar)
    return [box for box in found if _inside_area(box, asked.area) and not symbol_candidates.in_legend(sheet, box)]


def _looked_with_symbol(
    sheet: Sheet, boxes: Sequence[Box], asked: _Asked
) -> tuple[list[symbol_look.Looked] | None, Symbol | None]:
    if asked.exemplar is None:
        return symbol_look.look(sheet, boxes, None, asked.what, asked.deadline), None
    side = symbol_look.page_side(sheet, [*boxes, asked.exemplar])
    crop = symbol_look.crop_png(sheet, asked.exemplar, side)
    with ThreadPoolExecutor(max_workers=1) as pool:
        named = pool.submit(copy_context().run, _symbol, sheet, asked.exemplar, crop, asked.deadline)
        looked = symbol_look.look(sheet, boxes, asked.exemplar, asked.what, asked.deadline)
        return looked, named.result()


def _not_looked_at(request: Request, what: str) -> NoNumber:
    return NoNumber(
        f"the places on the sheet could not be looked at just now, so nothing was counted as «{inert(what)}»; this "
        "is not a count of zero",
        "count again in a moment, or point at one of them to count the ones drawn exactly like it",
        request.page,
    )


def _counted(sheet: Sheet, asked: _Asked, request: Request) -> Count | NoNumber:
    alike = _alike(sheet, asked)
    found = symbol_candidates.places(sheet, asked.area)
    boxes = _merged(alike, found.boxes)
    if asked.exemplar is not None:
        boxes = [box for box in boxes if not _overlaps(box, asked.exemplar)]
    kind = symbol_look.named_kind(sheet, asked.what, asked.deadline) if asked.what else None
    looked, symbol = _looked_with_symbol(sheet, boxes, asked)
    if looked is None and asked.what is not None and boxes:
        return _not_looked_at(request, asked.what)
    sure, unsure = (alike, []) if looked is None else _sorted_out(looked, alike, kind)
    if asked.exemplar is None and looked is not None:
        unanswered = {item.box for item in looked if not item.answered}
        sure, unsure = _twins_of_sure(sheet, sure, unsure, unanswered)
    share = sheet.share_box
    return Count(
        request.page,
        share(asked.exemplar) if asked.exemplar is not None else None,
        tuple(share(box) for box in _reading_order(sure))[:MAX_LISTED],
        len(sure),
        symbol,
        tuple(share(box) for box in _reading_order(unsure))[:MAX_LISTED],
        share(asked.area),
        asked.what,
        _suggestions(looked),
        looked is not None or not boxes,
        asked.exemplar is not None and symbol_candidates.in_legend(sheet, asked.exemplar),
        sum(not item.answered for item in looked or ()),
        found.left_out,
    )


def _sorted_out(
    looked: Sequence[symbol_look.Looked], alike: Sequence[Box], kind: str | None = None
) -> tuple[list[Box], list[Box]]:
    sure, unsure = [], []
    for item in looked:
        matched = any(_overlaps(item.box, box) for box in alike)
        verdict = _verdict(item, matched, kind)
        if verdict == "sure":
            sure.append(item.box)
        elif verdict == "unsure":
            unsure.append(item.box)
    return sure, unsure


def _twins_of_sure(
    sheet: Sheet, sure: list[Box], unsure: list[Box], unanswered: set[Box]
) -> tuple[list[Box], list[Box]]:
    for example in sure[:MAX_TWIN_EXAMPLES]:
        if not any(box not in unanswered for box in unsure):
            break
        twins = linework_alike.alike(sheet, example)
        promoted = [box for box in unsure if box not in unanswered and any(_overlaps(box, twin) for twin in twins)]
        sure = [*sure, *promoted]
        unsure = [box for box in unsure if box not in promoted]
    return _without_samples(sheet, sure, unsure)


def _without_samples(sheet: Sheet, sure: list[Box], unsure: list[Box]) -> tuple[list[Box], list[Box]]:
    samples = {box for box in [*sure, *unsure] if symbol_candidates.explained_beside(sheet, box)}
    if not any(box not in samples for box in sure):
        return sure, unsure
    return [box for box in sure if box not in samples], [box for box in unsure if box not in samples]


def _verdict(item: symbol_look.Looked, matched: bool, kind: str | None) -> str | None:
    if not item.answered:
        return "sure" if matched else "unsure"
    seen_as = _seen_as(item)
    if kind is not None and seen_as == kind:
        return "sure"
    if kind is not None and seen_as is not None:
        return "unsure" if item.same >= CLEAR_YES or matched else None
    yes = item.same >= CLEAR_YES or (item.same >= SOME_YES and matched)
    if yes and _backs(item, kind):
        return "sure"
    return "unsure" if item.same >= SOME_YES or matched else None


def _seen_as(item: symbol_look.Looked) -> str | None:
    countable = item.kind is not None and item.kind not in symbol_look.NOT_COUNTED
    return item.kind if countable and item.kind_sure >= sheet_reading.LIKELY else None


def _backs(item: symbol_look.Looked, kind: str | None) -> bool:
    return kind is None or item.share(kind) >= NAMED_SHARE


def _reading_order(boxes: Sequence[Box]) -> list[Box]:
    return sorted(boxes, key=lambda box: (round(box[1], 1), round(box[0], 1)))


def _suggestions(looked: Sequence[symbol_look.Looked] | None) -> tuple[Suggestion, ...]:
    if not looked:
        return ()
    found: dict[str, int] = {}
    for item in looked:
        if (kind := _seen_as(item)) is not None:
            found[kind] = found.get(kind, 0) + 1
    ranked = sorted(found.items(), key=lambda pair: -pair[1])
    return tuple(Suggestion(kind, number) for kind, number in ranked[:MAX_SUGGESTIONS])


def _suggested(sheet: Sheet, area: Box, request: Request, deadline: float) -> Count:
    found = symbol_candidates.places(sheet, area)
    looked = symbol_look.look(sheet, found.boxes, None, None, deadline) if found.boxes else None
    return Count(
        request.page,
        None,
        (),
        0,
        within=sheet.share_box(area),
        suggestions=_suggestions(looked),
        read=looked is not None,
        left_out=found.left_out,
    )


def _looks_like(symbol: Symbol | None) -> str:
    if symbol is None:
        return ""
    shown = sheet_reading.SYMBOL_KINDS.get(symbol.kind, symbol.kind).split(":")[0].lower()
    looks = f"it looks like {shown}" if symbol.sure >= sheet_reading.LIKELY else ""
    said = f"the sheet explains it as '{inert(symbol.meaning)}'" if symbol.meaning else ""
    return " (" + "; ".join(part for part in (looks, said) if part) + ")"


def _what(found: Count) -> str:
    if found.looked_for:
        return f"«{inert(found.looked_for)}»"
    return "the symbol pointed at" + _looks_like(found.symbol)


def _example_line(found: Count) -> str:
    if found.example is None:
        return ""
    if found.example_in_legend:
        return "The symbol pointed at is the legend's sample, so it is not counted."
    return f"The symbol pointed at is one more: {found.with_example} with it."


def _how(found: Count) -> str:
    if found.read:
        return "Each place was looked at on the sheet. The places to check may be one; a person should decide."
    return (
        "The sheet could not be looked at just now, so only symbols drawn exactly like the one pointed at were "
        "counted; one drawn differently is missed."
    )


def _short_lines(found: Count) -> list[str]:
    lines = []
    if found.not_looked_at:
        lines.append(f"{found.not_looked_at} place(s) could not be looked at in time; they are among those to check.")
    if found.left_out:
        lines.append(
            f"The area holds more symbols than one count looks at: {found.left_out} were not looked at. Frame a "
            "smaller area to count them all."
        )
    if found.suggestions:
        kinds = ", ".join(f"{suggestion.kind} ({suggestion.found})" for suggestion in found.suggestions)
        lines.append(f"Also seen here, to count next (pass the word as `what`): {kinds}.")
    return lines


def render_count(found: Count | NoNumber) -> str:
    if isinstance(found, NoNumber):
        return f"No count: {found.reason}.\nRemedy: {found.remedy}."
    area = f" inside {_box(found.within)}" if found.within else ""
    if found.example is None and found.looked_for is None:
        head = (
            f"count: nothing to count was named on page {found.page}{area}. Point at one symbol (`from`) or say "
            "what to count (`what`)."
        )
        return "\n".join([head, *_short_lines(found)])
    lines = [
        f"count: {found.total} found, {len(found.unsure)} more to check ({_what(found)}, page {found.page}{area}).",
        _example_line(found),
        _how(found),
        *(f"  {number}: {_box(box)}" for number, box in enumerate(found.boxes, start=1)),
        *(f"  to check {number}: {_box(box)}" for number, box in enumerate(found.unsure, start=1)),
        f"  pointed at: {_box(found.example)}" if found.example else "",
        *_short_lines(found),
    ]
    return "\n".join(line for line in lines if line)


def _box(box: tuple[float, float, float, float]) -> str:
    return "[" + ", ".join(f"{value:.4f}" for value in box) + "]"
