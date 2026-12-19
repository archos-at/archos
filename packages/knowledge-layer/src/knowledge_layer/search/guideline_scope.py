from __future__ import annotations

from collections.abc import Mapping


def guideline_families(text: str | None) -> frozenset[str]:
    from agent.common.family_query import listed_guideline_numbers

    return frozenset(number.split(".")[0] for number in listed_guideline_numbers(text or ""))


def _shelf(chunk) -> str:
    return str((getattr(chunk, "metadata", None) or {}).get("shelf") or "")


def _a_knowledge_entry(chunk, classes: dict) -> bool:
    from agent.knowledge.doc_class_vocabulary import DEFAULT_DOC_CLASS
    from agent.knowledge.doc_class_vocabulary import canonical_doc_class

    from .hit_metadata import hit_doc_class

    return canonical_doc_class(hit_doc_class(chunk, classes)) not in (None, DEFAULT_DOC_CLASS)


def _bears_on(chunk, title: str | None, asked: frozenset[str], classes: dict) -> bool:
    from agent.knowledge.schema import ContentType

    if _a_knowledge_entry(chunk, classes) or guideline_families(f"{title or ''} {chunk.file_name or ''}") & asked:
        return True
    named = guideline_families(getattr(chunk, "content", None))
    drawing = str(getattr(chunk, "content_type", "") or "") == ContentType.DRAWING
    return not drawing and bool(named) and named <= asked


def _narrowed_by_the_caller(args) -> bool:
    return bool(args is not None and (args.file_name or args.folder or args.title_contains))


def other_guidelines(chunks, query: str, args=None) -> tuple[list, dict[str, tuple]]:
    from agent.common.source_kinds import Shelf

    asked = guideline_families(query)
    if not asked or _narrowed_by_the_caller(args):
        return list(chunks), {}
    from .document_groups import document_key
    from .hit_metadata import hit_display_title
    from .hit_metadata import resolve_display_titles
    from .hit_metadata import resolve_doc_classes

    shelves = (Shelf.BASE, Shelf.OFFICE_SHELF)
    scoped = [chunk for chunk in chunks if _shelf(chunk) in shelves]
    office = [chunk for chunk in scoped if _shelf(chunk) == Shelf.OFFICE_SHELF]
    titles = resolve_display_titles(scoped) if scoped else {}
    classes = resolve_doc_classes(office) if office else {}
    kept, left_out = [], {}
    for at, chunk in enumerate(chunks):
        shelf = _shelf(chunk)
        title = hit_display_title(chunk, titles) if shelf in shelves else None
        named = guideline_families(title)
        another = shelf == Shelf.BASE and bool(named) and not named & asked
        if another or shelf == Shelf.OFFICE_SHELF and not _bears_on(chunk, title, asked, classes):
            left_out[getattr(chunk, "chunk_id", None) or f"{chunk.file_name}#{at}"] = document_key(chunk)
        else:
            kept.append(chunk)
    return kept, left_out


def other_guidelines_notice(left_out: Mapping[str, object], query: str) -> str:
    if not left_out or not guideline_families(query):
        return ""
    passages, documents = len(left_out), len(set(left_out.values()))
    return (
        f"Left out {passages} passage{'s' * (passages != 1)} of {documents} document{'s' * (documents != 1)} "
        "that name another guideline, or office files that name none of those asked. "
        "To search them too, name their guideline in the question, or pass file_name or folder."
    )


def names_an_asked_guideline(text: str, query: str) -> bool:
    asked = guideline_families(query)
    return not asked or bool(guideline_families(text) & asked)
