from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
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
from agent.knowledge.title_block import same_document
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


@dataclass(frozen=True)
class Successor:
    older: Any
    newer: Any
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


def _named(field: str, row: Any) -> dict[str, str]:
    document_id = _id(row)
    return {field: row.file_name, **({f"{field}_id": document_id} if document_id else {})}


def _id(row: Any) -> str | None:
    return getattr(row, "document_id", None) or None


def row_key(row: Any) -> str:
    return _id(row) or row.file_name


def _refused(newer: Any, older: Any) -> bool:
    return _refused_by(getattr(newer, "revision_suggestion", None), older)


def _refused_by(suggestion: Any, older: Any) -> bool:
    older_id = _id(older)
    if older_id and older_id in dismissed_revision_ids(suggestion):
        return True
    return older.file_name in dismissed_revisions(suggestion)


def _read_facts(row: Any) -> dict[str, Any]:
    return getattr(row, "revision_facts", None) or {}


def _added(row: Any) -> str:
    return str(getattr(row, "added_at", None) or "")


def _is_replaced(row: Any) -> bool:
    return bool(getattr(row, "superseded_by", None) or getattr(row, "superseded_by_id", None))


class _Links:
    def __init__(self, rows: Sequence[Any]) -> None:
        self._by_id = {_id(row): row for row in rows if _id(row)}
        shared = Counter(row.file_name for row in rows)
        self._by_name = {row.file_name: row for row in rows if shared[row.file_name] == 1}

    def newer(self, row: Any) -> Any | None:
        newer_id = getattr(row, "superseded_by_id", None)
        return self._by_id.get(newer_id) if newer_id else self._by_name.get(getattr(row, "superseded_by", None) or "")

    def leads_to(self, row: Any, wanted: Any) -> bool:
        seen: set[str] = set()
        current: Any | None = row
        while current is not None and row_key(current) not in seen:
            if current is wanted:
                return True
            seen.add(row_key(current))
            current = self.newer(current)
        return False


def _tokens(text: Any) -> set[str]:
    return set(re.findall(r"[^\W_]+", str(text or "").casefold()))


def _differ(first: set[str], second: set[str]) -> bool:
    return bool(first and second) and not (first <= second or second <= first)


def _fact(row: Any, key: str) -> str | None:
    value = _read_facts(row).get(key)
    return value if isinstance(value, str) and value.strip() else None


def _name_tokens(row: Any) -> set[str]:
    return _tokens(series_key_of(row.file_name)) - _tokens(_fact(row, "revision"))


def _address(row: Any) -> set[str]:
    dossier = getattr(row, "dossier", None)
    place = dossier.get("place") if isinstance(dossier, Mapping) else None
    return _tokens(place.get("address")) if isinstance(place, Mapping) else set()


def _types(row: Any) -> set[str]:
    return {tag for tag in getattr(row, "tags", None) or () if tag in DOCUMENT_TYPE_TAGS and tag != UNNAMED_TYPE}


def _index_clashes(newer: Any, older: Any) -> bool:
    names = parse_revision_name(newer.file_name), parse_revision_name(older.file_name)
    if names[0] is None or names[1] is None or series_key_of(newer.file_name) != series_key_of(older.file_name):
        return False
    return _compare_names(names[0], names[1]) == -1


def _identity_doubts(newer: Any, older: Any) -> tuple[Doubt, ...]:
    doubts: list[Doubt] = []
    titles = _tokens(_fact(newer, "title")), _tokens(_fact(older, "title"))
    if _differ(*titles):
        doubts.append("title")
    elif not all(titles) and _types(newer) and _types(older) and not _types(newer) & _types(older):
        doubts.append("type")
    if _differ(_name_tokens(newer), _name_tokens(older)):
        doubts.append("name")
    if _differ(_address(newer), _address(older)):
        doubts.append("place")
    return tuple(doubts)


def _compare_names(first: RevisionName, second: RevisionName) -> int | None:
    a, b = first.index, second.index
    if a is not None and b is not None and a.kind == b.kind and a.rank != b.rank:
        return 1 if a.rank > b.rank else -1
    if first.date and second.date and first.date != second.date:
        return 1 if first.date > second.date else -1
    return 0 if (a, first.date) == (b, second.date) else None


def _compare_named(first: Any, second: Any) -> int | None:
    names = parse_revision_name(first.file_name), parse_revision_name(second.file_name)
    return _compare_names(names[0], names[1]) if names[0] is not None and names[1] is not None else 0


def _next_newer(
    older: Any, ordered: Sequence[Any], links: _Links, compare: Callable[[Any, Any], int | None]
) -> tuple[Any, bool] | None:
    others = [row for row in ordered if row.file_name != older.file_name]
    if any(links.leads_to(row, older) for row in others if compare(row, older) == 1):
        return None
    newer = [row for row in others if compare(row, older) == 1]
    in_series = [row for row in newer if not _is_replaced(row) or links.newer(row) in ordered]
    if newer:
        return (in_series or newer)[-1], True
    later = [
        row
        for row in others
        if compare(row, older) is None
        and extension_of(row.file_name) == extension_of(older.file_name)
        and _added(row) >= _added(older)
        and not links.leads_to(row, older)
        and not _is_replaced(row)
    ]
    if not later:
        return None
    newest = later[0]
    same_day = _added(newest) == _added(older)
    if same_day and row_key(newest) < row_key(older):
        return None
    return newest, False


def _successors_in(
    ordered: Sequence[Any],
    links: _Links,
    compare: Callable[[Any, Any], int | None],
    paired: Callable[[Any, Any, bool], Successor | None],
) -> list[Successor]:
    found = []
    for older in ordered:
        nearest = None if _is_replaced(older) else _next_newer(older, ordered, links, compare)
        if nearest is None or _refused(nearest[0], older):
            continue
        pair = paired(older, *nearest)
        if pair is not None:
            found.append(pair)
    return found


def _compare_printed(first: Any, second: Any) -> int | None:
    return compare_revisions(_read_facts(first), _read_facts(second))


def _paired_by_title_block(older: Any, newer: Any, placed: bool) -> Successor:
    doubts = _identity_doubts(newer, older)
    if not placed:
        number = _fact(newer, "document_number")
        reason = f"Gleiche Nummer im Plankopf ({number}), Reihenfolge nicht lesbar."
        return Successor(older, newer, "title_block", reason, (*doubts, "order"))
    if _index_clashes(newer, older):
        doubts += ("index",)
    reason = title_block_reason(_facts_only(newer), _facts_only(older))
    return Successor(older, newer, "title_block", reason, doubts)


def _title_block_successors(rows: Sequence[Any], links: _Links) -> list[Successor]:
    groups: dict[str, list[Any]] = {}
    for row in rows:
        key = document_key(_read_facts(row).get("document_number"))
        if key is not None:
            groups.setdefault(key, []).append(row)
    found: list[Successor] = []
    for members in groups.values():
        ordered = newest_first(members, _read_facts, _added)
        found += _successors_in(ordered, links, _compare_printed, _paired_by_title_block)
    return found


def _facts_only(row: Any) -> RevisionDocument:
    return RevisionDocument(file_name=row.file_name, revision_facts=_read_facts(row))


def _sheets_disagree(newer: Any, older: Any) -> bool:
    if not same_document(_read_facts(newer), _read_facts(older)):
        return False
    return compare_revisions(_read_facts(newer), _read_facts(older)) in (-1, 0)


def _numbers_clash(newer: Any, older: Any) -> bool:
    numbers = document_key(_fact(newer, "document_number")), document_key(_fact(older, "document_number"))
    return None not in numbers and numbers[0] != numbers[1]


def _named_label(row: Any) -> str:
    revision = parse_revision_name(row.file_name)
    return revision_label(revision) if revision is not None else ""


def _paired_by_name(older: Any, newer: Any, placed: bool) -> Successor | None:
    if _sheets_disagree(newer, older):
        return None
    doubts = _identity_doubts(newer, older)
    if _numbers_clash(newer, older):
        doubts += ("number",)
    if not placed:
        doubts += ("order",)
    reason = f"Index/Datum im Dateinamen: {_named_label(newer)} nach {_named_label(older)}"
    return Successor(older, newer, "name", reason, doubts)


def _name_successors(rows: Sequence[Any], links: _Links) -> list[Successor]:
    found: list[Successor] = []
    for series in find_revision_series(rows, filename=lambda row: row.file_name, created_at=_added):
        ordered = [member.item for member in (series.current, *series.older)]
        found += _successors_in(ordered, links, _compare_named, _paired_by_name)
    return found


def derive_successors(rows: Sequence[Any]) -> list[Successor]:
    links = _Links(rows)
    by_block = _title_block_successors(rows, links)
    covered = {row_key(found.older) for found in by_block}
    return by_block + [found for found in _name_successors(rows, links) if row_key(found.older) not in covered]


def derive_suggestions(rows: Sequence[Any]) -> dict[str, dict[str, Any]]:
    return suggestions_of(derive_successors(rows))


def suggestions_of(successors: Sequence[Successor]) -> dict[str, dict[str, Any]]:
    suggestions: dict[str, dict[str, Any]] = {}
    for found in sorted(successors, key=lambda pair: len(pair.doubts)):
        if not _judged_newer_than_another(found.newer, found.older):
            suggestions.setdefault(row_key(found.newer), found.as_suggestion())
    return suggestions


def _judged_newer_than_another(row: Any, older: Any) -> bool:
    stored = getattr(row, "revision_suggestion", None) or {}
    if not stored or stored.get("dismissed") or stored.get("basis") in ("title_block", "name"):
        return False
    return stored.get("of") != older.file_name


def stored_successors(rows: Sequence[Any], known: Sequence[Successor]) -> list[Successor]:
    links = _Links(rows)
    spoken_for = {row_key(found.older) for found in known}
    by_id = {_id(row): row for row in rows if _id(row)}
    named: dict[str, list[Any]] = {}
    for row in rows:
        named.setdefault(row.file_name, []).append(row)
    found = []
    for newer in rows:
        stored = getattr(newer, "revision_suggestion", None) or {}
        if not stored or stored.get("dismissed"):
            continue
        holders = named.get(stored.get("of") or "", [])
        older = by_id.get(stored.get("of_id")) or (holders[0] if len(holders) == 1 else None)
        if older is None or older is newer or _is_replaced(older) or row_key(older) in spoken_for:
            continue
        if links.leads_to(newer, older):
            continue
        spoken_for.add(row_key(older))
        found.append(Successor(older, newer, stored["basis"], stored.get("reason") or "", ("reading",)))
    return found
