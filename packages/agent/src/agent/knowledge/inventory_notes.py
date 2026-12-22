from __future__ import annotations

from collections.abc import Sequence

from agent.common.source_kinds import SHELF_QUALIFIERS
from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf
from agent.knowledge.turn_inventory import get_turn_documents

INVENTORY_ORDER: tuple[Shelf, ...] = (Shelf.OFFICE_SHELF, Shelf.PROJECT, Shelf.SESSION, Shelf.BASE)

_IN_FLIGHT_MAX_NAMED = 5
_ATTACHED_MAX_NAMED = 12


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


def still_reading_paragraph(still_reading: Sequence[str] | None) -> str | None:
    reading = [name for name in (still_reading or []) if name]
    if not reading:
        return None
    shown = reading[:_IN_FLIGHT_MAX_NAMED]
    rest = len(reading) - len(shown)
    tail = f", and {rest} more" if rest > 0 else ""
    return (
        "**Searchable, still being read.** A search already finds the text of these files, but their "
        f"drawings and pictures are still being read and they are not yet in the inventory above: "
        f"{', '.join(f'`{name}`' for name in shown)}{tail}. If the question depends on what a drawing in one "
        "of them shows and the search returns nothing from it, say that its drawings are still being read; "
        "do not conclude that the drawing does not show it."
    )


def _value(doc: object, field: str) -> object:
    return doc.get(field) if isinstance(doc, dict) else getattr(doc, field, None)


def attached_files_paragraph(open_file: str | None) -> str | None:
    rows = [doc for doc in get_turn_documents() if parse_shelf(_value(doc, "shelf")) is Shelf.SESSION]
    names = list(dict.fromkeys(str(name) for doc in rows if (name := _value(doc, "file_name"))))
    if not names or names == [open_file]:
        return None
    shown = names[:_ATTACHED_MAX_NAMED]
    rest = len(names) - len(shown)
    tail = f", and {rest} more" if rest > 0 else ""
    return (
        f"**Files attached to this chat** ({len(names)}): {', '.join(f'`{name}`' for name in shown)}{tail}. "
        "A question about „die Dateien“, „beide“ or one of these names means these files, not only the open one. "
        "The names are an index, no source: read a file before you say what it contains."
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
        "`document-list` with `shelf: personal` lists them and "
        "`knowledge-search` with `shelf: personal` reads them. When the user asks about their own files or "
        "„meine Ablage“, look there before saying a file does not exist."
    )
