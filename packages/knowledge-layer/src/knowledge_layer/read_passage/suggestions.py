from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from typing import Any

from agent.common.action_outcome import ActionOutcome
from agent.common.door_calls import PASSAGE_READ
from agent.common.door_calls import door_call
from agent.common.quoted_lines import named
from agent.common.quoted_lines import one_line

from .designation import designated
from .designation import held_works
from .models import PassageTarget
from .models import ReadPassageInput
from .ranges import _locus_label
from .targets import _document_names

_MAX_DID_YOU_MEAN = 3

_DID_YOU_MEAN_CUTOFF = 0.6

_NOT_READABLE_IS_NOT_ABSENT = (
    "Not readable here is not the same as not in the project: a file whose read failed is listed under "
    "`documents_unreadable:` in the project context — say it could not be read, never that it is missing."
)


def _suggestion_names(wanted: str, documents: list[Any], *, limit: int = _MAX_DID_YOU_MEAN) -> list[str]:
    import difflib

    from knowledge_layer.document_address import citation_form

    folded = (wanted or "").strip().casefold()
    if not folded:
        return []
    if near := designated(held_works(documents, _document_names), wanted).near:
        return sorted(str(getattr(document, "display_title", None) or document.file_name) for document in near)[:limit]
    with_folder = "/" in folded
    scored: list[tuple[float, str, Any]] = []
    for document in documents or ():
        folder = _folder_of(document)
        best_name = ""
        best_ratio = 0.0
        for name in _document_names(document):
            candidate = name.strip()
            if not candidate:
                continue
            spellings = [candidate, citation_form(folder, candidate)] if with_folder else [candidate]
            ratio = max(difflib.SequenceMatcher(None, folded, spelled.casefold()).ratio() for spelled in spellings)
            if ratio > best_ratio:
                best_name, best_ratio = candidate, ratio
        if best_name and best_ratio >= _DID_YOU_MEAN_CUTOFF:
            scored.append((best_ratio, best_name, document))
    shared = Counter(name.casefold() for _ratio, name, _document in scored)
    named = [
        (ratio, _guess(document, name, with_folder or shared[name.casefold()] > 1)) for ratio, name, document in scored
    ]
    named.sort(key=lambda item: (-item[0], item[1]))
    return list(dict.fromkeys(name for _ratio, name in named))[:limit]


def _folder_of(document: Any) -> str:
    return str(getattr(document, "folder_path", None) or "").strip().strip("/")


def _guess(document: Any, name: str, in_citation_form: bool) -> str:
    from knowledge_layer.document_address import citation_form

    folder = _folder_of(document)
    return citation_form(folder, name) if folder or in_citation_form else name


def _unknown_document_message(document: str, known: int, suggestions: Sequence[str] | None = None) -> str:
    from knowledge_layer.document_address import document_id_named

    if document_id := document_id_named(document):
        return _unknown_document_id_message(document_id)
    names = [name for name in (suggestions or []) if str(name).strip()]
    shown = names[:_MAX_DID_YOU_MEAN]
    remaining = len(names) - len(shown)
    if known <= 0:
        base = (
            f"No document in scope is named {document!r}. No documents are readable this turn — "
            "the inventory is empty. List the files for what is filed, "
            "or call `knowledge_search` with the topic when you do not yet know "
            "which document holds it. Do not invent a citation. " + _NOT_READABLE_IS_NOT_ABSENT
        )
    else:
        base = (
            f"No document in scope is named {document!r}. This tool never guesses a name: it opens "
            "the document you name or nothing.\n"
            f"{known} document(s) are readable this turn. Take the id or the name from a hit's document "
            "line, or the name from the knowledge-base inventory, and call again — or call "
            "`knowledge_search` with the topic when you do not yet know which document holds it. "
            "Do not invent a citation. " + _NOT_READABLE_IS_NOT_ABSENT
        )
    if not shown:
        return base
    guesses = "\n".join(f"- {one_line(name)}" for name in shown)
    message = (
        base + "\nDid you mean (guesses — pass one back verbatim as `document=` if it is the file "
        "you want, do not modify it):\n" + guesses
    )
    if remaining > 0:
        message += f"\n(+{remaining} more candidate(s) not shown — refine the name to narrow it down.)"
    return message


def _unknown_document_id_message(document_id: str) -> str:
    return (
        f"No document readable this turn has the id {document_id!r}: it may be in the bin, deleted, "
        "unreadable or outside this turn's scope. Do not cite it, and do not look for it by name. "
        + _NOT_READABLE_IS_NOT_ABSENT
    )


def _no_passage_message(
    document: str,
    clause: str | None,
    page: int | None,
    pages: tuple[int, int] | None = None,
    similar: Sequence[str] = (),
) -> str:
    asked = _locus_label(document, clause, page, pages)
    if similar:
        others = f" It also has {', '.join(named(each) for each in similar[1:])}." if similar[1:] else ""
        nearest = door_call(PASSAGE_READ, document=document, clause=similar[0])
        return f"No passage at {asked}. The nearest clause this document has: {nearest}{others}"
    hint = (
        "The clause must be the number alone as a hit prints it ('3.5.2'), and "
        "a parent heading is not a chunk of its own — read the clause below it instead. "
        if clause
        else ""
    )
    return (
        f"No passage at {asked}. "
        + hint
        + "Search the topic with `knowledge_search` rather than citing a clause you could not open."
    )


def _empty_document_message(document: str) -> str:
    return (
        f"{named(document)} is registered but no passage of it could be read — the store holds no "
        "chunk of this document. Search the topic with `knowledge_search` rather than citing a "
        "document you could not open."
    )


def _store_silent_message(query: str) -> str:
    from agent.common.tool_calls import FETCH_FAILED_MARKER

    return (
        f"{FETCH_FAILED_MARKER} Could not read {query}: the knowledge store did not answer. "
        "Retry once; if it fails again, say so and do not invent a citation."
    )


def _nameable(targets: Sequence[PassageTarget]) -> PassageTarget | None:
    from agent.knowledge.restricted_use import may_name

    return next((target for target in targets if may_name(target.collection)), None)


def _note_target(outcome: ActionOutcome, targets: Sequence[PassageTarget]) -> None:
    target = _nameable(targets)
    outcome.target = target.file_name if target is not None else None


def _read_row_fields(arguments: ReadPassageInput) -> dict[str, str | None]:
    clause = str(arguments.clause if arguments.clause is not None else "").strip().strip(".")
    page = str(arguments.page if arguments.page is not None else "").strip()
    pages = str(arguments.pages if arguments.pages is not None else "").strip()
    return {
        "target": (arguments.document or "").strip(),
        "pages": f"Pkt. {clause}" if clause else (pages or page or None),
    }


def _count(outcome: ActionOutcome, hits: int, targets: Sequence[PassageTarget]) -> None:
    outcome.record(hits, collections=[target.collection for target in targets])
