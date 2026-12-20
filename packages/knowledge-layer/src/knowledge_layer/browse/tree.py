from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from knowledge_layer.revision_series import parse_revision_name
from knowledge_layer.revision_series import revision_label

from .render import _in_flight_line
from .rows import _SHELF_LABELS
from .rows import MAX_TYPE_COUNTS
from .rows import FileRow
from .rows import RowIndex
from .rows import _RowKey
from .rows import _state_label
from .rows import _subfolders
from .rows import _type_profile
from .rows import confirmed_revision_marks
from .rows import revision_marks
from .rows import title_block_marks
from .text import fold

DEFAULT_TREE_DEPTH = 2

MAX_TREE_DEPTH = 4

MAX_TREE_CARDS = 30

MAX_CURRENT_LINES = 3

MAX_CARD_SUBFOLDERS = 8

MAX_REPLACED_NAMES = 3

MAX_CARD_FILES = 8

TREE_PARAGRAPH = (
    '`view="tree"` (`depth=` 1-4, default 2) returns a card per folder instead of file lines: counts, '
    "Dokumentart mix, pages, dates, the current Fassung; filters apply, no paging. Over several shelves the "
    "cards are grouped under one heading per shelf.\n"
)


@dataclass(frozen=True)
class FolderCard:
    path: str
    depth: int
    direct: int
    total: int
    subfolders: tuple[tuple[str, int], ...]
    types: tuple[tuple[str, int], ...]
    untyped: int
    pages: int
    pages_unknown: int
    first_added: str | None
    last_added: str | None
    newest: str
    current: tuple[str, ...]
    superseded: int
    newest_document: str = ""
    files: tuple[str, ...] = ()


@dataclass(frozen=True)
class ShelfCards:
    shelf: str | None
    cards: tuple[FolderCard, ...]
    total: int
    abstracts: Mapping[str, Sequence[str]] | None = None


@dataclass(frozen=True)
class _Series:
    head: FileRow
    basis: str
    older: tuple[FileRow, ...]


def _confirmed_head(row: FileRow, index: RowIndex) -> FileRow | None:
    seen: set[_RowKey] = set()
    current = row
    while (newer := index.newer(current)) is not None:
        seen.add(current.key)
        current = newer
        if current.key in seen:
            return None
    return current


def _revision_series(rows: Sequence[FileRow]) -> list[_Series]:
    index = RowIndex(rows)
    by_key = {row.key: row for row in rows}
    confirmed = confirmed_revision_marks(rows)
    heads: dict[_RowKey, _RowKey] = {}
    for row in rows:
        if index.newer(row) is not None:
            head = _confirmed_head(row, index)
            if head is not None:
                heads[row.key] = head.key
    replaced: dict[_RowKey, list[FileRow]] = {}
    for key, head_key in heads.items():
        replaced.setdefault(head_key, []).append(by_key[key])
    _, block_series_of = title_block_marks(rows)
    _, name_series_of = revision_marks(rows)
    grouped: list[tuple[str, dict[_RowKey, list[FileRow]]]] = []
    for basis, series_of, skip in (
        ("by Plankopf", block_series_of, set(confirmed)),
        ("by file name", name_series_of, set(confirmed) | set(block_series_of)),
    ):
        groups: dict[_RowKey, list[FileRow]] = {}
        for key, head_key in series_of.items():
            if key == head_key or key in skip:
                continue
            if head_key in heads:
                replaced.setdefault(heads[head_key], []).append(by_key[key])
            else:
                groups.setdefault(head_key, []).append(by_key[key])
        grouped.append((basis, groups))
    series = [_Series(by_key[head], "confirmed", _by_name(older)) for head, older in replaced.items()]
    for basis, groups in grouped:
        series += [_Series(by_key[head], basis, _by_name(older)) for head, older in groups.items()]
    return series


def _by_name(rows: Sequence[FileRow]) -> tuple[FileRow, ...]:
    return tuple(sorted(rows, key=lambda row: fold(row.file_name)))


def _series_label(head: FileRow, basis: str) -> str:
    facts = head.revision_facts or {}
    state = _state_label(facts) if facts.get("revision") or facts.get("revision_date") else ""
    if not state:
        name_revision = parse_revision_name(head.file_name)
        state = revision_label(name_revision) if name_revision is not None else ""
    return "; ".join(part for part in (state, basis) if part)


def _current_lines(series: Sequence[_Series], keys: set[_RowKey]) -> tuple[list[str], int]:
    lines: list[str] = []
    older_held = 0
    for entry in sorted(series, key=lambda item: fold(item.head.file_name)):
        older_held += sum(1 for row in entry.older if row.key in keys)
        if entry.head.key not in keys:
            continue
        shown = ", ".join(row.file_name for row in entry.older[:MAX_REPLACED_NAMES])
        more = len(entry.older) - MAX_REPLACED_NAMES
        replaces = f"{shown} and {more} more" if more > 0 else shown
        lines.append(f"{entry.head.file_name} ({_series_label(entry.head, entry.basis)}) replaces {replaces}")
    return lines, older_held


def _folder_card(path: str, depth: int, rows: Sequence[FileRow], series: Sequence[_Series]) -> FolderCard:
    subfolders, direct = _subfolders(rows, path or None)
    types, untyped = _type_profile(rows)
    dated = [row for row in rows if row.added_at]
    newest = max(dated, key=lambda row: (row.added_at or "", fold(row.file_name)), default=None)
    current, older_held = _current_lines(series, {row.key for row in rows})
    own_dated = [row for row in rows if row.document_date]
    newest_own = max(own_dated, key=lambda row: (row.document_date or "", fold(row.file_name)), default=None)
    direct_rows = sorted((row for row in rows if row.folder == path), key=lambda row: fold(row.file_name))
    return FolderCard(
        path=path,
        depth=depth,
        direct=direct,
        total=len(rows),
        subfolders=tuple(subfolders),
        types=tuple(types),
        untyped=untyped,
        pages=sum(row.page_count or 0 for row in rows),
        pages_unknown=sum(1 for row in rows if row.page_count is None),
        first_added=min((row.added_at or "" for row in dated), default=None),
        last_added=max((row.added_at or "" for row in dated), default=None),
        newest=f"{newest.file_name} ({newest.added_at})" if newest else "",
        newest_document=f"{newest_own.file_name} ({newest_own.document_date})" if newest_own else "",
        files=tuple(row.file_name for row in direct_rows) if 0 < len(direct_rows) <= MAX_CARD_FILES else (),
        current=tuple(current),
        superseded=older_held,
    )


def _card_ancestors(folder: str, root: str, depth: int) -> list[str]:
    base = len(root.split("/")) if root else 0
    parts = folder.split("/") if folder else []
    return ["/".join(parts[:count]) for count in range(base, min(len(parts), base + depth) + 1)]


def _card_order(card: FolderCard) -> list[str]:
    return [fold(part) for part in card.path.split("/")] if card.path else []


def folder_cards(
    rows: Sequence[FileRow],
    *,
    root: str | None,
    depth: int = DEFAULT_TREE_DEPTH,
    series_rows: Sequence[FileRow] | None = None,
) -> list[FolderCard]:
    root = root or ""
    depth = max(0, min(depth, MAX_TREE_DEPTH))
    members: dict[str, list[FileRow]] = {}
    for row in rows:
        for path in _card_ancestors(row.folder, root, depth):
            members.setdefault(path, []).append(row)
    series = _revision_series(series_rows if series_rows is not None else rows)
    base = len(root.split("/")) if root else 0
    cards = [
        _folder_card(path, (len(path.split("/")) if path else 0) - base, group, series)
        for path, group in members.items()
    ]
    return sorted(cards, key=_card_order)


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}{'' if number == 1 else 's'}"


def abstract_lines(found: Mapping[tuple[str, str], Any]) -> dict[str, list[str]]:
    lines: dict[str, list[str]] = {}
    for (_collection, path), card in sorted(found.items()):
        line = f"About: {card.abstract}"
        if card.status != "fresh":
            written = f", written {str(card.generated_at)[:10]}" if card.generated_at else ""
            line += f" ({card.status}{written})"
        lines.setdefault(path, []).append(line)
    return lines


def _card_lines(card: FolderCard, about: Sequence[str] = ()) -> list[str]:
    older = f"; {card.superseded} older Fassung{'' if card.superseded == 1 else 'en'}" if card.superseded else ""
    here = f"{card.direct} here, {card.total - card.direct} below{older}" if card.subfolders else f"all here{older}"
    head = f"{card.path}/" if card.path else "Top level"
    head += f"  {_count(card.total, 'document')} ({here})"
    if card.subfolders:
        head += f", {_count(len(card.subfolders), 'subfolder')}"
    if card.pages:
        head += f", {_count(card.pages, 'page')}"
        head += f" ({card.pages_unknown} without count)" if card.pages_unknown else ""
    lines = [head, *(f"  {line}" for line in about)]
    types = [f"{tag} {count}" for tag, count in card.types[:MAX_TYPE_COUNTS]]
    if card.untyped:
        types.append(f"untyped {card.untyped}")
    lines.append(f"  Dokumentart: {' · '.join(types)}")
    if card.first_added:
        span = card.first_added if card.first_added == card.last_added else f"{card.first_added} to {card.last_added}"
        if card.newest_document:
            lines.append(f"  Added: {span}. Newest by document date (Plankopf Stand or photo): {card.newest_document}")
        else:
            lines.append(f"  Added: {span}. Newest upload (no document date known): {card.newest}")
    if card.files:
        lines.append(f"  Files here: {' · '.join(card.files)}")
    elif card.direct > MAX_CARD_FILES:
        call = "a listing of the folder"
        lines.append(
            f"  Files here: {card.direct}, too many to name (a card names them up to {MAX_CARD_FILES}); "
            f"{call} lists them."
        )
    lines.extend(f"  Current Fassung: {line}" for line in card.current[:MAX_CURRENT_LINES])
    if len(card.current) > MAX_CURRENT_LINES:
        lines.append(f"  … and {len(card.current) - MAX_CURRENT_LINES} more documents with several Fassungen")
    if card.subfolders:
        names = [f"{path.rsplit('/', 1)[-1]}/ ({count})" for path, count in card.subfolders[:MAX_CARD_SUBFOLDERS]]
        rest = len(card.subfolders) - MAX_CARD_SUBFOLDERS
        lines.append(f"  Subfolders: {' · '.join(names)}{f' · and {rest} more' if rest > 0 else ''}")
    indent = "  " * card.depth
    return [indent + line for line in lines]


def render_tree(
    cards: Sequence[FolderCard],
    *,
    total_rows: int,
    notes: Sequence[str] = (),
    scope: str = "",
    in_flight: Sequence[str] = (),
    abstracts: Mapping[str, Sequence[str]] | None = None,
) -> str:
    return render_shelf_trees(
        [ShelfCards(None, tuple(cards), total_rows, abstracts)],
        total_rows=total_rows,
        notes=notes,
        scope=scope,
        in_flight=in_flight,
    )


def _shelf_heading(group: ShelfCards) -> str:
    if not group.shelf:
        return f"Shelf not stated: {_count(group.total, 'document')}"
    label = _SHELF_LABELS.get(group.shelf, group.shelf)
    return f'Shelf {label} (`shelf="{group.shelf}"`): {_count(group.total, "document")}'


def _group_lines(group: ShelfCards, shown: set[int]) -> list[str]:
    if not group.cards:
        return []
    indent = "  " if group.shelf is not None else ""
    abstracts = group.abstracts or {}
    lines = [_shelf_heading(group)] if group.shelf is not None else []
    for position, card in enumerate(group.cards):
        if position in shown:
            lines.extend(indent + line for line in _card_lines(card, abstracts.get(card.path, ())))
    return lines


def render_shelf_trees(
    groups: Sequence[ShelfCards],
    *,
    total_rows: int,
    notes: Sequence[str] = (),
    scope: str = "",
    in_flight: Sequence[str] = (),
) -> str:
    lines: list[str] = [*notes]
    if not any(group.cards for group in groups):
        if not notes:
            lines.append(f"No file{f' on {scope}' if scope else ''} matches these filters.")
        return "\n".join(lines)
    by_shelf = any(group.shelf is not None for group in groups)
    grouped = ", as folder cards grouped by shelf:" if by_shelf else ", as folder cards:"
    lines.append(f"{_count(total_rows, 'document')}{f' on {scope}' if scope else ''}{grouped}")
    ranked = sorted(
        ((index, position) for index, group in enumerate(groups) for position in range(len(group.cards))),
        key=lambda key: (
            groups[key[0]].cards[key[1]].depth,
            -groups[key[0]].cards[key[1]].total,
            key[0],
            _card_order(groups[key[0]].cards[key[1]]),
        ),
    )
    shown = set(ranked[:MAX_TREE_CARDS])
    for index, group in enumerate(groups):
        lines.extend(_group_lines(group, {position for kept, position in shown if kept == index}))
    hidden = len(ranked) - len(shown)
    if hidden:
        lines.append(
            f"… {_count(hidden, 'folder')} not shown (the {MAX_TREE_CARDS} largest of the shallowest levels are). "
            'Open one with `list_files(folder="…", view="tree")`.'
        )
    if in_flight:
        lines.append(_in_flight_line(in_flight))
    lines.append(
        f'The files of a folder: `list_files(folder="…"{", shelf=…" if by_shelf else ""})`. '
        "An index, not a source: never cite it; open a document with read_passage."
    )
    return "\n".join(lines)
