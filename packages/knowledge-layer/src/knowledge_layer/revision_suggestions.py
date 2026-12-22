from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from collections.abc import Collection
from collections.abc import Iterator
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from functools import cached_property
from itertools import chain
from typing import Any
from typing import Literal

from agent.knowledge.document_classification import DOCUMENT_TYPE_TAGS
from agent.knowledge.document_metadata_store import dismissed_revision_ids
from agent.knowledge.document_metadata_store import dismissed_revisions
from agent.knowledge.document_revisions import TITLE_BLOCK_CONFIDENCE
from agent.knowledge.document_revisions import RevisionDocument
from agent.knowledge.document_revisions import title_block_reason
from agent.knowledge.title_block import compare_revisions
from agent.knowledge.title_block import document_key
from agent.knowledge.title_block import newest_first
from knowledge_layer.revision_series import RevisionName
from knowledge_layer.revision_series import extension_of
from knowledge_layer.revision_series import find_revision_series
from knowledge_layer.revision_series import parse_revision_name
from knowledge_layer.revision_series import revision_label
from knowledge_layer.revision_series import series_key_of

NAME_SERIES_CONFIDENCE = 0.9
DOUBTED_CONFIDENCE = 0.5
UNNAMED_TYPE = "Sonstiges"

Doubt = Literal["title", "type", "name", "place", "number", "index", "order", "reading"]


DRAWING_TAGS = frozenset({"Grundriss", "Schnitt", "Ansicht", "Detail"})
DRAWING_TYPES = frozenset({"submission_drawing", "construction_drawing"})
LAW_TAG = "Norm/Richtlinie"


def _attr(row: Any, name: str) -> Any:
    return row.get(name) if isinstance(row, Mapping) else getattr(row, name, None)


def _tokens(text: Any) -> frozenset[str]:
    return frozenset(re.findall(r"[^\W_]+", str(text or "").casefold()))


class Sheet:
    def __init__(self, row: Any) -> None:
        self.row = row
        self.file_name: str = _attr(row, "file_name")
        self.document_id: str | None = _attr(row, "document_id") or None
        self.key = self.document_id or self.file_name
        self.revision_facts: dict[str, Any] = _attr(row, "revision_facts") or {}
        self.superseded_by: str | None = _attr(row, "superseded_by") or None
        self.superseded_by_id: str | None = _attr(row, "superseded_by_id") or None
        self.revision_suggestion: dict[str, Any] = _attr(row, "revision_suggestion") or {}
        self.added = str(_attr(row, "added_at") or "")
        self.is_replaced = bool(self.superseded_by or self.superseded_by_id)

    @cached_property
    def named(self) -> RevisionName | None:
        return parse_revision_name(self.file_name)

    @cached_property
    def extension(self) -> str:
        return extension_of(self.file_name)

    @cached_property
    def series(self) -> str:
        return self.named.key if self.named is not None else series_key_of(self.file_name)

    @cached_property
    def number(self) -> str | None:
        return document_key(self.revision_facts.get("document_number"))

    @cached_property
    def name_tokens(self) -> frozenset[str]:
        return _tokens(self.series) - _tokens(self.printed("revision"))

    @cached_property
    def title_tokens(self) -> frozenset[str]:
        return _tokens(self.printed("title"))

    @cached_property
    def address_tokens(self) -> frozenset[str]:
        place = self._dossier.get("place")
        return _tokens(place.get("address")) if isinstance(place, Mapping) else frozenset()

    @cached_property
    def tags(self) -> frozenset[str]:
        return frozenset(_attr(self.row, "tags") or ())

    @property
    def types(self) -> frozenset[str]:
        return self.tags & _NAMED_TYPES

    @property
    def _dossier(self) -> Mapping[str, Any]:
        dossier = _attr(self.row, "dossier")
        return dossier if isinstance(dossier, Mapping) else {}

    @cached_property
    def is_drawing(self) -> bool:
        if any(self.printed(field) for field in ("document_number", "revision", "scale")):
            return True
        kind = _attr(self.row, "document_type") or self._dossier.get("document_type")
        return bool(self.tags & DRAWING_TAGS) or kind in DRAWING_TYPES

    def printed(self, field: str) -> str | None:
        value = self.revision_facts.get(field)
        return value if isinstance(value, str) and value.strip() else None


_NAMED_TYPES = frozenset(DOCUMENT_TYPE_TAGS) - {UNNAMED_TYPE}


@dataclass(frozen=True)
class NewerRead:
    file_name: str
    doubts: tuple[str, ...] = ()

    @property
    def mark(self) -> str:
        if self.doubts:
            return (
                f"possibly an older Fassung of {self.file_name}, NOT certain (unclear: {', '.join(self.doubts)}): "
                "ask the person"
            )
        return f"newer Fassung read: {self.file_name} (no person has confirmed it)"


@dataclass(frozen=True)
class Successor:
    older: Sheet
    newer: Sheet
    basis: str
    reason: str
    doubts: tuple[Doubt, ...] = ()

    @property
    def confidence(self) -> float:
        if self.doubts:
            return DOUBTED_CONFIDENCE
        return TITLE_BLOCK_CONFIDENCE if self.basis == "title_block" else NAME_SERIES_CONFIDENCE

    def _facts(self) -> dict[str, Any]:
        facts: dict[str, Any] = {"confidence": self.confidence, "reason": self.reason, "basis": self.basis}
        return {**facts, "doubts": list(self.doubts)} if self.doubts else facts

    def as_suggestion(self) -> dict[str, Any]:
        return {**_named("of", self.older), **self._facts()}

    def as_newer(self) -> dict[str, Any]:
        return {**_named("by", self.newer), **self._facts()}


def _named(field: str, sheet: Sheet) -> dict[str, str]:
    return {field: sheet.file_name, **({f"{field}_id": sheet.document_id} if sheet.document_id else {})}


def row_key(row: Any) -> str:
    return _attr(row, "document_id") or _attr(row, "file_name")


def _refused_by(suggestion: Any, older: Any) -> bool:
    older_id = _attr(older, "document_id")
    if older_id and older_id in dismissed_revision_ids(suggestion):
        return True
    return _attr(older, "file_name") in dismissed_revisions(suggestion)


class _Links:
    def __init__(self, sheets: Sequence[Sheet]) -> None:
        self._by_id = {sheet.document_id: sheet for sheet in sheets if sheet.document_id}
        shared = Counter(sheet.file_name for sheet in sheets)
        self._by_name = {sheet.file_name: sheet for sheet in sheets if shared[sheet.file_name] == 1}
        self._replaced: dict[str, list[Sheet]] = {}
        for sheet in sheets:
            newer = self.newer(sheet) if sheet.is_replaced else None
            if newer is not None:
                self._replaced.setdefault(newer.key, []).append(sheet)

    def newer(self, sheet: Sheet) -> Sheet | None:
        if sheet.superseded_by_id:
            return self._by_id.get(sheet.superseded_by_id)
        return self._by_name.get(sheet.superseded_by or "")

    def replaced_by(self, sheet: Sheet) -> dict[str, Sheet]:
        found: dict[str, Sheet] = {}
        frontier = list(self._replaced.get(sheet.key, ()))
        while frontier:
            older = frontier.pop()
            if older.key not in found:
                found[older.key] = older
                frontier += self._replaced.get(older.key, ())
        return found


def _differ(first: frozenset[str], second: frozenset[str]) -> bool:
    return bool(first and second) and not (first <= second or second <= first)


def _index_clashes(newer: Sheet, older: Sheet) -> bool:
    if newer.named is None or older.named is None or newer.series != older.series:
        return False
    return _compare_names(newer.named, older.named) == -1


def _identity_doubts(newer: Sheet, older: Sheet) -> tuple[Doubt, ...]:
    doubts: list[Doubt] = []
    if _differ(newer.title_tokens, older.title_tokens):
        doubts.append("title")
    elif not (newer.title_tokens and older.title_tokens) and newer.types and older.types:
        doubts += [] if newer.types & older.types else ["type"]
    if _differ(newer.name_tokens, older.name_tokens):
        doubts.append("name")
    if _differ(newer.address_tokens, older.address_tokens):
        doubts.append("place")
    return tuple(doubts)


def _by_index(first: RevisionName | None, second: RevisionName | None) -> bool:
    a, b = first.index if first else None, second.index if second else None
    return a is not None and b is not None and (a.kind, a.rank) != (b.kind, b.rank)


def dated_only(first: Any, second: Any) -> bool:
    a, b = _as_sheet(first), _as_sheet(second)
    return not _by_index(a.named, b.named) and not (a.is_drawing and b.is_drawing)


def dated_series(first: Any, second: Any) -> bool:
    a, b = _as_sheet(first), _as_sheet(second)
    return a.named is not None and b.named is not None and a.series == b.series and dated_only(a, b)


def _as_sheet(row: Any) -> Sheet:
    return row if isinstance(row, Sheet) else Sheet(row)


def _compare_names(first: RevisionName, second: RevisionName) -> int | None:
    a, b = first.index, second.index
    if a is not None and b is not None and a.kind == b.kind and a.rank != b.rank:
        return 1 if a.rank > b.rank else -1
    if first.date and second.date and first.date != second.date:
        return 1 if first.date > second.date else -1
    return 0 if (a, first.date) == (b, second.date) else None


Compare = Callable[[Sheet, Sheet], int | None]


class _Series:
    def __init__(
        self, ordered: Sequence[Sheet], links: _Links, compare: Compare, state: Callable[[Sheet], Any]
    ) -> None:
        self.ordered = ordered
        self.links = links
        self.compare = compare
        self.keys = {sheet.key for sheet in ordered}
        grouped: dict[Any, list[Sheet]] = {}
        for sheet in ordered:
            grouped.setdefault(state(sheet), []).append(sheet)
        self.states = list(grouped.values())

    def successors(
        self, paired: Callable[[Sheet, Sheet, bool], Successor | None], covered: Collection[str] = ()
    ) -> list[Successor]:
        waiting = [
            (at, older)
            for at, state in enumerate(self.states)
            for older in state
            if not older.is_replaced and older.key not in covered
        ]
        pairs = (self._pair(at, older, paired) for at, older in waiting)
        return [pair for pair in pairs if pair is not None]

    def _pair(
        self, at: int, older: Sheet, paired: Callable[[Sheet, Sheet, bool], Successor | None]
    ) -> Successor | None:
        nearest = self._next_newer(at, older)
        if nearest is None or _refused_by(nearest[0].revision_suggestion, older):
            return None
        return paired(older, *nearest)

    def _nearest_first(self, at: int, wanted: int | None) -> Iterator[Sheet]:
        own = self.states[at][0]
        for state in chain(reversed(self.states[:at]), self.states[at + 1 :]):
            if self.compare(state[0], own) == wanted:
                yield from reversed(state)

    def _next_newer(self, at: int, older: Sheet) -> tuple[Sheet, bool] | None:
        overruled = self.links.replaced_by(older)
        if any(self.compare(sheet, older) == 1 for sheet in overruled.values() if sheet.key in self.keys):
            return None
        fallback = None
        for sheet in self._nearest_first(at, 1):
            if sheet.file_name == older.file_name:
                continue
            if not sheet.is_replaced or self._stays_in_series(sheet):
                return sheet, True
            fallback = fallback or sheet
        if fallback is not None:
            return fallback, True
        newest = next((sheet for sheet in self._unplaced(at) if self._came_later(sheet, older, overruled)), None)
        return (newest, False) if newest is not None else None

    def _unplaced(self, at: int) -> Iterator[Sheet]:
        own = self.states[at][0]
        for state in self.states:
            if self.compare(state[0], own) is None:
                yield from state

    def _stays_in_series(self, sheet: Sheet) -> bool:
        newer = self.links.newer(sheet)
        return newer is not None and newer.key in self.keys

    def _came_later(self, sheet: Sheet, older: Sheet, overruled: Mapping[str, Sheet]) -> bool:
        if sheet.is_replaced or sheet.key in overruled or sheet.file_name == older.file_name:
            return False
        return sheet.extension == older.extension and (sheet.added, sheet.key) > (older.added, older.key)


def _compare_printed(first: Sheet, second: Sheet) -> int | None:
    return compare_revisions(first.revision_facts, second.revision_facts)


def _printed_state(sheet: Sheet) -> tuple[Any, Any]:
    return sheet.revision_facts.get("revision"), sheet.revision_facts.get("revision_date")


def _paired_by_title_block(older: Sheet, newer: Sheet, placed: bool) -> Successor:
    doubts = _identity_doubts(newer, older)
    if not placed:
        number = newer.printed("document_number")
        reason = f"Gleiche Nummer im Plankopf ({number}), Reihenfolge nicht lesbar."
        return Successor(older, newer, "title_block", reason, (*doubts, "order"))
    if _index_clashes(newer, older):
        doubts += ("index",)
    reason = title_block_reason(_facts_only(newer), _facts_only(older))
    return Successor(older, newer, "title_block", reason, doubts)


def _title_block_successors(sheets: Sequence[Sheet], links: _Links) -> list[Successor]:
    groups: dict[str, list[Sheet]] = {}
    for sheet in sheets:
        if sheet.number is not None:
            groups.setdefault(sheet.number, []).append(sheet)
    found: list[Successor] = []
    for members in groups.values():
        if len(members) > 1:
            ordered = newest_first(members, lambda sheet: sheet.revision_facts, lambda sheet: sheet.added)
            found += _Series(ordered, links, _compare_printed, _printed_state).successors(_paired_by_title_block)
    return found


def _facts_only(sheet: Sheet) -> RevisionDocument:
    return RevisionDocument(file_name=sheet.file_name, revision_facts=sheet.revision_facts)


def _sheets_disagree(newer: Sheet, older: Sheet) -> bool:
    return newer.number is not None and newer.number == older.number and _compare_printed(newer, older) in (-1, 0)


def _compare_named(first: Sheet, second: Sheet) -> int | None:
    if first.named is None or second.named is None or dated_only(first, second):
        return 0
    return _compare_names(first.named, second.named)


def _named_state(sheet: Sheet) -> tuple[Any, bool]:
    ordered_by_name = sheet.is_drawing or (sheet.named is not None and sheet.named.index is not None)
    return sheet.named if ordered_by_name else None, sheet.is_drawing


def _named_label(sheet: Sheet) -> str:
    return revision_label(sheet.named) if sheet.named is not None else ""


def _paired_by_name(older: Sheet, newer: Sheet, placed: bool) -> Successor | None:
    if _sheets_disagree(newer, older):
        return None
    doubts = _identity_doubts(newer, older)
    if None not in (newer.number, older.number) and newer.number != older.number:
        doubts += ("number",)
    if not placed:
        doubts += ("order",)
    reason = f"Index/Datum im Dateinamen: {_named_label(newer)} nach {_named_label(older)}"
    return Successor(older, newer, "name", reason, doubts)


def _name_successors(sheets: Sequence[Sheet], links: _Links, covered: Collection[str]) -> list[Successor]:
    named = [sheet for sheet in sheets if sheet.named is not None]
    found: list[Successor] = []
    for series in find_revision_series(
        named,
        filename=lambda sheet: sheet.file_name,
        created_at=lambda sheet: sheet.added,
        parsed=lambda sheet: sheet.named,
    ):
        ordered = [member.item for member in (series.current, *series.older)]
        found += _Series(ordered, links, _compare_named, _named_state).successors(_paired_by_name, covered)
    return found


def derive_successors(rows: Sequence[Any]) -> list[Successor]:
    sheets = [_as_sheet(row) for row in rows]
    links = _Links(sheets)
    by_block = _title_block_successors(sheets, links)
    placed = [found for found in by_block if "order" not in found.doubts]
    covered = {found.older.key for found in placed}
    by_name = _name_successors(sheets, links, covered)
    covered |= {found.older.key for found in by_name}
    return placed + by_name + [found for found in by_block if found.older.key not in covered]


def rules_by_edition(row: Any) -> bool:
    shelf = _attr(row, "shelf")
    return str(getattr(shelf, "value", shelf)) == "base" or LAW_TAG in (_attr(row, "tags") or ())


def newer_reads(rows: Sequence[Any]) -> dict[str, NewerRead]:
    sheets = [_as_sheet(row) for row in rows if not rules_by_edition(row)]
    found = {pair.older.key: pair for pair in derive_successors(sheets)}
    if not found:
        return {}
    links = _Links(sheets)
    following: dict[str, Sheet] = {}
    for sheet in sheets:
        pair = found.get(sheet.key)
        newer = links.newer(sheet) if sheet.is_replaced else pair.newer if pair and not pair.doubts else None
        if newer is not None:
            following[sheet.key] = newer
    ends: dict[str, Sheet] = {}
    return {
        key: NewerRead((pair.newer if pair.doubts else _end_of(pair.newer, following, ends)).file_name, pair.doubts)
        for key, pair in found.items()
    }


def _end_of(sheet: Sheet, following: Mapping[str, Sheet], ends: dict[str, Sheet]) -> Sheet:
    walked: dict[str, Sheet] = {}
    while sheet.key not in ends and sheet.key not in walked and sheet.key in following:
        walked[sheet.key] = sheet
        sheet = following[sheet.key]
    end = ends.get(sheet.key, sheet)
    ends.update(dict.fromkeys(walked, end))
    return end


def derive_suggestions(rows: Sequence[Any]) -> dict[str, dict[str, Any]]:
    return suggestions_of(derive_successors(rows))


def suggestions_of(successors: Sequence[Successor]) -> dict[str, dict[str, Any]]:
    suggestions: dict[str, dict[str, Any]] = {}
    for found in sorted(successors, key=lambda pair: len(pair.doubts)):
        if not _judged_newer_than_another(found.newer, found.older):
            suggestions.setdefault(found.newer.key, found.as_suggestion())
    return suggestions


def _judged_newer_than_another(newer: Sheet, older: Sheet) -> bool:
    stored = newer.revision_suggestion
    if not stored or stored.get("dismissed") or stored.get("basis") in ("title_block", "name"):
        return False
    return stored.get("of") != older.file_name


def stored_successors(rows: Sequence[Any], known: Sequence[Successor]) -> list[Successor]:
    sheets = [_as_sheet(row) for row in rows]
    links = _Links(sheets)
    spoken_for = {found.older.key for found in known}
    by_id = {sheet.document_id: sheet for sheet in sheets if sheet.document_id}
    named: dict[str, list[Sheet]] = {}
    for sheet in sheets:
        named.setdefault(sheet.file_name, []).append(sheet)
    found = []
    for newer in sheets:
        stored = newer.revision_suggestion
        if not stored or stored.get("dismissed"):
            continue
        holders = named.get(stored.get("of") or "", [])
        older = by_id.get(stored.get("of_id")) or (holders[0] if len(holders) == 1 else None)
        if older is None or older is newer or older.is_replaced or older.key in spoken_for:
            continue
        if newer.key in links.replaced_by(older) or dated_series(newer, older):
            continue
        spoken_for.add(older.key)
        found.append(Successor(older, newer, stored["basis"], stored.get("reason") or "", ("reading",)))
    return found
