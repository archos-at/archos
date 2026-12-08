from __future__ import annotations

from collections.abc import Sequence

from agent.common.source_kinds import SHELF_QUALIFIERS
from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf

INVENTORY_ORDER: tuple[Shelf, ...] = (Shelf.OFFICE_SHELF, Shelf.PROJECT, Shelf.SESSION, Shelf.BASE)

_IN_FLIGHT_MAX_NAMED = 5


def in_flight_paragraph(in_flight: Sequence[str] | None) -> str | None:
    pending = [name for name in (in_flight or []) if name]
    if not pending:
        return None
    shown = pending[:_IN_FLIGHT_MAX_NAMED]
    rest = len(pending) - len(shown)
    tail = f", und {rest} weitere" if rest > 0 else ""
    return (
        "**Still being read.** These files were uploaded but their indexing has not "
        f"finished, so they are NOT in the inventory above and a search will not find "
        f"them yet: {', '.join(f'`{name}`' for name in shown)}{tail}. If the question "
        "depends on one of them, say plainly that it is still being processed and "
        "answer what you can without it — do not present an answer that omits it as "
        "though the file had been read."
    )


def focus_paragraph(focus_shelf: Shelf | str | None) -> str | None:
    focused = parse_shelf(focus_shelf)
    if focused is None:
        return None
    other = [SHELF_QUALIFIERS[s] for s in INVENTORY_ORDER if s != focused]
    return (
        f"This question asked only about **{SHELF_QUALIFIERS[focused]}**. "
        f"Other shelves ({', '.join(other)}) exist on this request but are not listed."
    )


def personal_shelf_drawable() -> bool:
    from agent.common.turn_decision import current_turn_decision
    from agent.knowledge.restricted_collections import is_personal_shelf_collection

    decision = current_turn_decision()
    return decision is not None and any(map(is_personal_shelf_collection, decision.restricted_collections))


def personal_shelf_paragraph() -> str | None:
    if not personal_shelf_drawable():
        return None
    return (
        "**Meine Ablage** (personal). "
        "The user's own files. This chat may draw on them because it is theirs alone and outside any project. "
        '`list_files(shelf="personal")` lists them and '
        '`knowledge_search(shelf="personal")` reads them. When the user asks about their own files or '
        "„meine Ablage“, look there before saying a file does not exist."
    )
