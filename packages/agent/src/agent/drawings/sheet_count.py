from __future__ import annotations

import time
from collections.abc import Sequence
from dataclasses import dataclass

from agent.drawings import kept_sorting
from agent.drawings import sheet_kinds
from agent.drawings import sheet_symbols
from agent.drawings import symbol_candidates
from agent.drawings import symbol_groups
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_kinds import Kinds
from agent.drawings.sheet_kinds import Namer
from agent.drawings.sheet_kinds import Shares
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_measure import off_page
from agent.drawings.sheet_types import Box
from agent.drawings.sheet_types import Sheet
from agent.drawings.sheet_types import inert
from agent.drawings.symbol_candidates import Places
from agent.drawings.symbol_groups import Group

ShareBox = tuple[float, float, float, float]
POINT_SHARE = 0.004
ONE_SYMBOL_PT = 1.5 * sheet_symbols.MAX_SYMBOL_PT
MAX_SUGGESTIONS = 8
MAX_ON_SHEET = 40
NOTHING = sheet_kinds.NOTHING
CLEAR = 0.6
_NOTHING_LOOKS = (
    "lettering, a dimension or its tick, a grid or axis mark, an arrow, a hatch, a piece of wall, stair or railing, "
    "or only a place where lines meet or end"
)
MAX_LISTED = 200
MAX_WHAT_CHARS = 60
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
    on_sheet: tuple[Suggestion, ...] = ()
    samples: int = 0
    unread: tuple[ShareBox, ...] = ()
    unchecked: int = 0

    def __post_init__(self) -> None:
        if self.read and self.unread:
            raise ValueError("a count that left part of its area unread cannot say it read the sheet")

    @property
    def with_example(self) -> int:
        return self.total + (1 if self.example is not None and not self.example_in_legend else 0)


@dataclass(frozen=True)
class _Asked:
    area: Box
    exemplar: Box | None
    what: str | None
    deadline: float


def _area(sheet: Sheet, region: Sequence[float] | None) -> Box:
    if not region or region[2] <= 0 or region[3] <= 0:
        return _whole(sheet)
    x0, y0 = sheet.point((region[0], region[1]))
    x1, y1 = sheet.point((region[0] + region[2], region[1] + region[3]))
    return x0, y0, x1, y1


def _valid(region: Sequence[float] | None, at: Sequence[float] | None) -> bool:
    inside = all(0 <= value <= 1 for value in at or ())
    if not region:
        return inside
    x, y, width, height = (*region, 0, 0, 0, 0)[:4]
    return inside and len(region) == 4 and min(x, y, width, height) >= 0 and x + width <= 1 and y + height <= 1


def _whole(sheet: Sheet) -> Box:
    return 0.0, 0.0, sheet.width_pt, sheet.height_pt


def _example(sheet: Sheet, area: Box, at: Sequence[float] | None, what: str | None) -> tuple[Box | None, Box]:
    if at is not None:
        return symbol_candidates.exemplar_at(sheet, sheet.point(at)), area
    if what is None and max(area[2] - area[0], area[3] - area[1]) <= ONE_SYMBOL_PT:
        return _exemplar_in(sheet, area), _whole(sheet)
    return None, area


def _exemplar_in(sheet: Sheet, area: Box) -> Box | None:
    if max(area[2] - area[0], area[3] - area[1]) < POINT_SHARE * max(sheet.width_pt, sheet.height_pt):
        return symbol_candidates.exemplar_at(sheet, ((area[0] + area[2]) / 2, (area[1] + area[3]) / 2))
    return symbol_candidates.exemplar_in(sheet, area) or area


def count(
    sheet: Sheet,
    region: Sequence[float] | None,
    request: Request,
    at: Sequence[float] | None = None,
    what: str | None = None,
    namer: Namer | None = None,
) -> Count | NoNumber:
    if not _valid(region, at):
        return off_page(request)
    what = inert(what, MAX_WHAT_CHARS) if what and what.strip() else None
    exemplar, area = _example(sheet, _area(sheet, region), at, what)
    with kept_sorting.one_at_a_time(sheet):
        return _counted(sheet, request, what, namer, exemplar, area)


def _counted(
    sheet: Sheet, request: Request, what: str | None, namer: Namer | None, exemplar: Box | None, area: Box
) -> Count | NoNumber:
    asked = _Asked(area, exemplar, what, time.monotonic() + BUDGET_S)
    places = symbol_candidates.places(sheet, _whole(sheet))
    found = symbol_groups.groups(sheet, places.boxes)
    kinds = sheet_kinds.kinds_of(sheet, namer)
    if exemplar is None and what is None:
        return _offered(sheet, found, kinds, asked, request, places)
    home = _home(sheet, found, exemplar)
    found = [*found, home] if home is not None and home not in found else found
    meant = sheet_kinds.meaning(sheet, what, kinds.every) if what and kinds else None
    kinds = sheet_kinds.asked_for(sheet, what) if what and not meant else kinds
    options = _options(kinds, what, meant)
    picked = sheet_kinds.sorted_into(sheet, found, options, asked.deadline)
    if picked is None and what is not None and found:
        return _not_looked_at(request, what)
    wanted = _wanted(found, picked, what, meant, home)
    verdicts = [_verdict(shares, wanted) for shares in picked or ()]
    chosen = [group for group, said in zip(found, verdicts, strict=False) if said == "sure"]
    chosen = chosen if picked else [symbol_groups.drawn_like(sheet, home, exemplar)] if home and exemplar else []
    unseen = [group for group, said in zip(found, verdicts, strict=False) if said == "check"]
    placed = _one_per_place(_inside(chosen, area, exemplar))
    samples = sheet_kinds.samples(sheet, placed, asked.deadline)
    sure = [box for box in placed if box not in samples]
    unsure = _inside(unseen, area, exemplar)
    unanswered = _inside(
        [group for group, shares in zip(found, picked or (), strict=False) if shares is None], area, exemplar
    )
    share = sheet.share_box
    return Count(
        request.page,
        share(exemplar) if exemplar is not None else None,
        tuple(share(box) for box in _reading_order(sure))[:MAX_LISTED],
        len(sure),
        _symbol(found, picked, home),
        tuple(share(box) for box in _reading_order(unsure))[:MAX_LISTED],
        share(area),
        what,
        _suggestions(found, picked, kinds, area, wanted),
        (picked is not None or not found) and not places.unread,
        exemplar is not None and _a_sample(sheet, exemplar, asked.deadline),
        len(unanswered),
        places.left_out,
        _on_sheet(sheet, found, picked, kinds),
        len(placed) - len(sure),
        tuple(share(box) for box in places.unread),
        sheet_kinds.unchecked_samples(sheet, placed),
    )


def _a_sample(sheet: Sheet, box: Box, deadline: float) -> bool:
    return symbol_candidates.in_legend(sheet, box) or box in sheet_kinds.samples(sheet, [box], deadline)


def _verdict(shares: Shares | None, wanted: frozenset[str]) -> str | None:
    if shares is None:
        return "check"
    if sheet_kinds.top(shares) not in wanted:
        return None
    return "sure" if sum(shares.get(kind, 0.0) for kind in wanted) >= CLEAR else "check"


def _offered(
    sheet: Sheet, found: Sequence[Group], kinds: Kinds | None, asked: _Asked, request: Request, places: Places
) -> Count:
    picked = sheet_kinds.sorted_into(sheet, found, _options(kinds, None, None), asked.deadline) if kinds else None
    return Count(
        request.page,
        None,
        (),
        0,
        within=sheet.share_box(asked.area),
        suggestions=_suggestions(found, picked, kinds, asked.area),
        read=picked is not None and not places.unread,
        left_out=places.left_out,
        on_sheet=_on_sheet(sheet, found, picked, kinds),
        unread=tuple(sheet.share_box(box) for box in places.unread),
    )


def _home(sheet: Sheet, found: Sequence[Group], exemplar: Box | None) -> Group | None:
    if exemplar is None:
        return None
    return symbol_groups.home_of(sheet, found, exemplar) or Group((exemplar,))


def _options(kinds: Kinds | None, what: str | None, meant: frozenset[str] | None) -> dict[str, str]:
    options = {**(kinds.looks if kinds else {}), **({what: what} if what and not meant else {})}
    return {**options, NOTHING: _NOTHING_LOOKS} if options else {}


def _wanted(
    found: Sequence[Group],
    picked: Sequence[Shares | None] | None,
    what: str | None,
    meant: frozenset[str] | None,
    home: Group | None,
) -> frozenset[str]:
    if what is not None:
        return meant or frozenset({what})
    kind = sheet_kinds.top(dict(zip(found, picked or (), strict=False)).get(home)) if home else None
    return frozenset({kind}) if kind else frozenset()


def _inside(groups: Sequence[Group], area: Box, exemplar: Box | None) -> list[Box]:
    return [
        box
        for group in groups
        for box in group.members
        if _holds(area, _middle(box)) and (exemplar is None or not _holds(box, _middle(exemplar)))
    ]


def _holds(box: Box, point: tuple[float, float]) -> bool:
    return box[0] <= point[0] <= box[2] and box[1] <= point[1] <= box[3]


def _middle(box: Box) -> tuple[float, float]:
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def _area_of(box: Box) -> float:
    return (box[2] - box[0]) * (box[3] - box[1])


def _one_per_place(boxes: Sequence[Box]) -> list[Box]:
    return [
        box
        for box in boxes
        if not any(other != box and _holds(box, _middle(other)) and _area_of(other) < _area_of(box) for other in boxes)
    ]


def _suggestions(
    found: Sequence[Group],
    picked: Sequence[Shares | None] | None,
    kinds: Kinds | None,
    area: Box,
    wanted: frozenset[str] = frozenset(),
) -> tuple[Suggestion, ...]:
    counted = set(kinds.counts) - wanted if kinds else set()
    totals: dict[str, int] = {}
    for group, shares in zip(found, picked or (), strict=False):
        kind = sheet_kinds.top(shares)
        inside = len(_inside([group], area, None))
        totals[kind or ""] = totals.get(kind or "", 0) + inside
    ranked = sorted(((kind, n) for kind, n in totals.items() if kind in counted and n), key=lambda pair: -pair[1])
    return tuple(Suggestion(kind, number) for kind, number in ranked[:MAX_SUGGESTIONS])


def _known_sample(sheet: Sheet, box: Box) -> bool:
    return bool(sheet.memo.get(("legend_sample", box))) or symbol_candidates.in_legend(sheet, box)


def _on_sheet(
    sheet: Sheet, found: Sequence[Group], picked: Sequence[Shares | None] | None, kinds: Kinds | None
) -> tuple[Suggestion, ...]:
    places: dict[str, set[Box]] = {}
    for group, shares in zip(found, picked or (), strict=False):
        kind = sheet_kinds.top(shares)
        if kinds and kind in kinds.counts and shares[kind] >= CLEAR:
            places.setdefault(kind, set()).update(group.members)
    counted = {
        kind: sum(not _known_sample(sheet, box) for box in _one_per_place(sorted(boxes)))
        for kind, boxes in places.items()
    }
    ranked = sorted(((kind, n) for kind, n in counted.items() if n), key=lambda pair: (-pair[1], pair[0]))
    return tuple(Suggestion(kind, number) for kind, number in ranked[:MAX_ON_SHEET])


def _symbol(found: Sequence[Group], picked: Sequence[Shares | None] | None, home: Group | None) -> Symbol | None:
    kind = next(iter(_wanted(found, picked, None, None, home)), None) if home is not None else None
    return Symbol(kind, 1.0, None) if kind else None


def _not_looked_at(request: Request, what: str) -> NoNumber:
    return NoNumber(
        f"the places on the sheet could not be looked at just now, so nothing was counted as «{inert(what)}»; this "
        "is not a count of zero",
        "count again in a moment, or point at one of them to count the ones drawn exactly like it",
        request.page,
    )


def _reading_order(boxes: Sequence[Box]) -> list[Box]:
    return sorted(boxes, key=lambda box: (round(box[1], 1), round(box[0], 1)))


def _looks_like(symbol: Symbol | None) -> str:
    if symbol is None:
        return ""
    looks = f"it looks like {inert(symbol.kind)}"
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
    if found.unread:
        return (
            "Part of the sheet's linework was not read in time, so places there were neither looked at nor counted; "
            "the places elsewhere were looked at and sorted by what they show."
        )
    if found.read:
        return (
            "Each group of places drawn alike was looked at on the sheet and sorted by what it shows; the places to "
            "check are ones that may be it but were not clearly so."
        )
    return (
        "The sheet could not be looked at just now, so only symbols drawn exactly like the one pointed at were "
        "counted; one drawn differently is missed."
    )


def _short_lines(found: Count) -> list[str]:
    lines = []
    if found.unread:
        areas = ", ".join(_box(box) for box in found.unread)
        lines.append(
            f"Not looked at: {areas}. Nothing there is counted, and that is not a count of zero there; frame one "
            "of these areas to count it."
        )
    if found.not_looked_at:
        lines.append(f"{found.not_looked_at} place(s) could not be looked at in time; they are among those to check.")
    if found.unchecked:
        lines.append(
            f"{found.unchecked} place(s) were not checked for being a legend sample; they are counted as drawn on "
            "the plan."
        )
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
            f"count: nothing to count was named on page {found.page}{area}. Point at one symbol (`start`, or `from`) "
            "or say what to count (`what`)."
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
        _misses(found),
    ]
    return "\n".join(line for line in lines if line)


def _misses(found: Count) -> str:
    drawn = (
        "a symbol drawn at another size or turned, which may be sorted with another kind"
        if found.read
        else "every symbol not drawn exactly like the one pointed at"
    )
    parts = [
        f"{found.samples} legend sample(s), left out" if found.samples else "",
        drawn,
        "symbols lying on top of each other, counted once",
        f"{found.left_out} symbol(s) not looked at" if found.left_out else "",
        f"every symbol in the {len(found.unread)} part(s) of the sheet not read" if found.unread else "",
    ]
    listed = "; ".join(part for part in parts if part)
    return f"What this count can miss, to say with the number: {listed}."


def _box(box: tuple[float, float, float, float]) -> str:
    return "[" + ", ".join(f"{value:.4f}" for value in box) + "]"
