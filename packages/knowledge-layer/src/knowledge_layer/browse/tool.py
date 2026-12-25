from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any
from typing import Literal

from pydantic import Field

from agent.common.action_outcome import ActionOutcome
from agent.common.action_rows import ActionRow
from agent.common.estate_paths import ESTATE_MOUNTS
from agent.common.estate_paths import MOUNT_ROOTS
from agent.common.estate_paths import MOUNT_SHELVES
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_facts import note_evidence
from agent.knowledge.unread_shelves import noting_unread
from agent.knowledge.unread_shelves import with_unread_note
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import register_function

from .compare import compare_files
from .compare import resolve_compare
from .render import _scope_of
from .render import render_listing
from .revisions import _resolve_chain
from .revisions import render_revisions
from .rows import DEFAULT_PAGE_SIZE
from .rows import MAX_PAGE_SIZE
from .rows import USER_SHELVES
from .rows import FileRow
from .rows import Listing
from .rows import _check_shelf
from .rows import on_shelves
from .rows import select_files
from .text import _coerce_int
from .tool_text import _LIST_FILES_DESCRIPTION
from .tree import DEFAULT_TREE_DEPTH
from .tree import MAX_TREE_DEPTH
from .tree import ShelfCards
from .tree import abstract_lines
from .tree import folder_cards
from .tree import render_shelf_trees
from .turn import PERSONAL_SHELF_CLOSED
from .turn import TurnRows
from .turn import _readable_rows
from .turn import personal_shelf_rows
from .turn import restrict_rows_to_turn
from .turn import shelf_restricted_message
from .turn import turn_shelves
from .turn import unread_here
from .versions import version_blocks

logger = logging.getLogger(__name__)

ListShelf = Literal["project", "office_shelf", "session", "base", "personal"]


def shelf_and_folder(folder: str | None) -> tuple[str | None, str | None]:
    given = (folder or "").strip()
    segments = [part for part in given.split("/") if part]
    if not given.startswith("/") or not segments:
        return None, "/".join(segments) or None
    mount = next((mount for mount in ESTATE_MOUNTS if MOUNT_ROOTS[mount].strip("/").split("/")[0] == segments[0]), None)
    if mount is None:
        return None, "/".join(segments)
    if mount == "law":
        return MOUNT_SHELVES[mount], None
    return MOUNT_SHELVES[mount], "/".join(segments[1:]) or None


async def _turn_rows(search_config: Any) -> list[FileRow]:
    from agent.knowledge.restricted_use import without_restricted

    return without_restricted(await _readable_rows(search_config))


def _in_flight(collections: Sequence[str]) -> list[str]:
    from agent.knowledge import learned_revisions

    try:
        pending = learned_revisions.in_flight_files(list(collections))
    except Exception:  # noqa: BLE001 — a status read never costs the listing
        return []
    return list(dict.fromkeys(name for names in pending.values() for name in names))


declare(
    ToolDeclaration(
        name="list_files",
        nat_type="list_files",
        chat=False,
        evidence=Source(source="knowledge_layer"),
        corpus="documents",
        status=None,
        step="documents",
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.IN_THE_RUN,
        restricted=Restricted(
            RestrictedKind.REPORTS,
            "tests/knowledge_layer_tests/test_restricted_reads.py::test_list_files_reports_meine_ablage_when_asked_for_it",
        ),
    )
)


class ListFilesConfig(FunctionBaseConfig, name="list_files"):
    knowledge_search: FunctionRef = Field(
        default=FunctionRef("knowledge_search"),
        description="The `knowledge_retrieval` instance whose collection scope this browser shares.",
    )


@register_function(config_type=ListFilesConfig)
async def list_files(config: ListFilesConfig, _builder: Builder):
    search_config = _builder.get_function_config(config.knowledge_search)

    async def _list(
        folder: str | None = None,
        name_contains: str | None = None,
        doc_class: str | None = None,
        added_since: str | None = None,
        shelf: ListShelf | None = None,
        sort: Literal["folder", "name", "newest"] | None = None,
        offset: int | str | None = None,
        limit: int | str | None = None,
        topic: str | None = None,
        revisions_of: str | None = None,
        compare_to: str | None = None,
        view: Literal["files", "tree"] | None = None,
        depth: int | str | None = None,
    ) -> str:
        return await listing(
            search_config,
            folder=folder,
            name_contains=name_contains,
            doc_class=doc_class,
            added_since=added_since,
            shelf=shelf,
            sort=sort,
            offset=offset,
            limit=limit,
            topic=topic,
            revisions_of=revisions_of,
            compare_to=compare_to,
            view=view,
            depth=depth,
        )

    yield FunctionInfo.from_fn(_list, description=_LIST_FILES_DESCRIPTION)


async def listing(
    search_config: Any,
    *,
    folder: str | None = None,
    name_contains: str | None = None,
    doc_class: str | None = None,
    added_since: str | None = None,
    shelf: str | None = None,
    sort: str | None = None,
    offset: int | str | None = None,
    limit: int | str | None = None,
    topic: str | None = None,
    revisions_of: str | None = None,
    compare_to: str | None = None,
    view: Literal["files", "tree"] | None = None,
    depth: int | str | None = None,
) -> str:
    outcome = ActionOutcome()
    row = ActionRow(
        "list",
        target=(revisions_of or "").strip() or (folder or "").strip().strip("/"),
        query=name_contains,
        shelf=shelf,
    )
    try:
        with noting_unread() as unread:
            result = await _list_body(
                search_config,
                outcome,
                folder,
                name_contains,
                doc_class,
                added_since,
                shelf,
                sort,
                offset,
                limit,
                topic,
                revisions_of,
                compare_to,
                view,
                depth,
            )
    except BaseException:
        row.finish("error")
        raise
    asked_shelf = _check_shelf(shelf)[0] or shelf_and_folder(folder)[0]
    if missing := unread_here(unread.values(), asked_shelf, default_shelves=USER_SHELVES):
        result = with_unread_note(result, missing)
        outcome.incomplete = True
        outcome.failed = not (outcome.files or outcome.folders)
    outcome.settle(row, default="ok" if outcome.completed else "error", target=outcome.target)
    return note_evidence(result) if outcome.completed else result


async def _list_body(
    search_config: Any,
    outcome: ActionOutcome,
    folder: str | None,
    name_contains: str | None,
    doc_class: str | None,
    added_since: str | None,
    shelf: str | None,
    sort: str | None,
    offset: int | str | None,
    limit: int | str | None,
    topic: str | None,
    revisions_of: str | None,
    compare_to: str | None,
    view: Literal["files", "tree"] | None,
    depth: int | str | None,
) -> str:
    shelf, refusal = _check_shelf(shelf)
    if refusal:
        return refusal
    mount_shelf, folder = shelf_and_folder(folder)
    if mount_shelf and shelf and shelf != mount_shelf:
        return f"`folder` lies on the {mount_shelf} shelf and `shelf` names {shelf}: give one of them."
    shelf = shelf or mount_shelf
    if (revisions_of or "").strip():
        return await _revisions_answer(search_config, outcome, shelf, revisions_of, compare_to, folder)
    sort = (sort or "folder").strip().lower()
    if sort not in ("folder", "name", "newest"):
        return "`sort` must be folder, name or newest."
    added_since = (added_since or "").strip() or None
    if added_since and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", added_since):
        return "`added_since` must be a date written YYYY-MM-DD."
    doc_class, refusal = _canonical_doc_class(doc_class)
    if refusal:
        return refusal

    view = (view or "files").strip().lower()
    if view not in ("files", "tree"):
        return "`view` must be files or tree."
    turn = await _shelf_rows(search_config, shelf)
    if isinstance(turn, str):
        return turn
    rows = turn.rows
    tree = view == "tree"
    listing = select_files(
        rows,
        default_shelves=turn.own_shelves,
        shelf=shelf,
        folder=folder,
        name_contains=(name_contains or "").strip() or None,
        doc_class=doc_class,
        added_since=added_since,
        topic=(topic or "").strip() or None,
        sort=sort,
        offset=0 if tree else _coerce_int(offset, 0, low=0, high=100_000),
        limit=len(rows) + 1 if tree else _coerce_int(limit, DEFAULT_PAGE_SIZE, low=1, high=MAX_PAGE_SIZE),
    )
    return await _listing_answer(outcome, turn, listing, shelf=shelf, view=view, depth=depth)


async def _shelf_rows(search_config: Any, shelf: str | None) -> TurnRows | str:
    if shelf == "personal":
        allowed = turn_shelves()
        if allowed is not None and "personal" not in allowed:
            return shelf_restricted_message("personal", allowed)
        listed = await personal_shelf_rows(search_config)
        if listed is None:
            return PERSONAL_SHELF_CLOSED
    else:
        listed = await _turn_rows(search_config)
    turn = restrict_rows_to_turn(listed)
    if shelf and turn.allowed is not None and shelf not in turn.allowed:
        return shelf_restricted_message(shelf, turn.allowed)
    return turn


async def _revisions_answer(
    search_config: Any,
    outcome: ActionOutcome,
    shelf: str | None,
    revisions_of: str | None,
    compare_to: str | None,
    folder: str | None,
) -> str:
    turn = await _shelf_rows(search_config, shelf)
    if isinstance(turn, str):
        return turn
    if compare_to is not None:
        pair, refusal = resolve_compare(
            turn.rows, revisions_of or "", compare_to, shelf=shelf, default_shelves=turn.own_shelves, folder=folder
        )
        if pair is None:
            return refusal
        return await compare_files(pair, outcome)
    outcome.completed = True
    text = render_revisions(turn.rows, revisions_of or "", shelf=shelf, default_shelves=turn.own_shelves, folder=folder)
    members, refusal = _resolve_chain(
        turn.rows, revisions_of or "", shelf=shelf, default_shelves=turn.own_shelves, folder=folder
    )
    if refusal or not members:
        return text
    versions = await version_blocks(members)
    return "\n".join([text, *versions]) if versions else text


def _canonical_doc_class(doc_class: str | None) -> tuple[str | None, str | None]:
    doc_class = (doc_class or "").strip() or None
    if doc_class is None:
        return None, None
    from agent.knowledge.document_classification import DOCUMENT_CLASSES
    from agent.knowledge.document_classification import canonical_doc_class

    current_doc_class = canonical_doc_class(doc_class)
    if current_doc_class is None:
        return None, f"Invalid doc_class {doc_class!r}. Valid values: {', '.join(DOCUMENT_CLASSES)}."
    return current_doc_class, None


async def _listing_answer(
    outcome: ActionOutcome,
    turn: TurnRows,
    listing: Listing,
    *,
    shelf: str | None,
    view: str,
    depth: int | str | None,
) -> str:
    rows = turn.rows
    tree = view == "tree"
    collections = sorted({row.collection for row in rows if row.shelf in listing.shelves and row.collection})
    in_flight = await asyncio.to_thread(_in_flight, collections) if collections else []
    logger.info("list_files: %d of %d row(s) selected, view=%s", listing.total, len(rows), view)
    outcome.completed = True
    outcome.target = listing.folder
    outcome.files = len(listing.rows)
    if not tree:
        outcome.folders = len(listing.subfolders)
        return render_listing(listing, in_flight=in_flight)
    from agent.knowledge.folder_cards import listing_abstracts

    tree_depth = _coerce_int(depth, DEFAULT_TREE_DEPTH, low=1, high=MAX_TREE_DEPTH)
    series_rows = on_shelves(rows, shelf=shelf, default_shelves=turn.own_shelves)
    found = await listing_abstracts(collections)
    groups = _shelf_groups(listing, series_rows, found, depth=tree_depth)
    outcome.folders = sum(len(group.cards) for group in groups)
    return render_shelf_trees(
        groups,
        total_rows=listing.total,
        notes=listing.notes,
        scope=_scope_of(listing),
        in_flight=in_flight,
    )


def _rows_by_shelf(listing: Listing) -> dict[str | None, list[FileRow]]:
    if len(listing.shelves) <= 1:
        return {None: list(listing.rows)}
    by_shelf: dict[str | None, list[FileRow]] = {listed: [] for listed in listing.shelves}
    for row in listing.rows:
        by_shelf.setdefault(row.shelf if row.shelf in listing.shelves else "", []).append(row)
    return by_shelf


def _shelf_groups(
    listing: Listing, series_rows: Sequence[FileRow], found: Mapping[tuple[str, str], Any], *, depth: int
) -> list[ShelfCards]:
    groups: list[ShelfCards] = []
    for group_shelf, members in _rows_by_shelf(listing).items():
        keys = {row.key for row in members}
        held = {row.collection for row in members}
        series = (
            series_rows
            if group_shelf is None
            else [row for row in series_rows if row.shelf == group_shelf or row.key in keys]
        )
        cards = folder_cards(members, root=listing.folder, depth=depth, series_rows=series)
        abstracts = {key: card for key, card in found.items() if group_shelf is None or key[0] in held}
        groups.append(ShelfCards(group_shelf, tuple(cards), len(members), abstract_lines(abstracts)))
    return groups
