from __future__ import annotations

import asyncio
import logging
import re

logger = logging.getLogger(__name__)

_CHANGE_WORDS = re.compile(
    r"\b(?:änder(?:ung|ungen|t|te|ten)|geändert\w*|neuerung\w*|unterschied\w*|unterscheide[nt]|anders|novell\w*"
    r"|was ist neu|neu (?:in|seit|bei|an)|changes?|changed|what'?s new|differ\w*|amend\w*|new in)\b",
    re.IGNORECASE,
)
_WORK_ON_A_BUILDING = re.compile(
    r"\b(?:bauliche[nr]?\s+)?änderung(?:en)?\s+(?:an|von|bei|in)\s+(?:einem\s+|einer\s+)?bestehend\w*"
    r"|\bchanges?\s+(?:to|of)\s+(?:an?\s+)?existing\b|\bchange of use\b",
    re.IGNORECASE,
)
_EDITION_WORDS = re.compile(
    r"\b(?:ausgabe\w*|fassung\w*|version\w*|edition\w*|novelle|vorgänger\w*|vorherige\w*|frühere\w*|alte[nrms]?"
    r"|letzte[nrms]?|gegenüber|vergleich\w*|verglichen|previous|earlier|older|compared)\b",
    re.IGNORECASE,
)
_YEAR = re.compile(r"\b(?:19|20)\d{2}\b")
_GUIDE_WORDS = re.compile(r"leitfaden|guide\b", re.IGNORECASE)
_TABLE_WORDS = re.compile(r"\b(?:tabellen?|tables?)\b|\btab\.", re.IGNORECASE)
MARKED_REACH = 600
_OTHER_TIER = 4
MARKS_READ_PARTLY = "marks_read_partly"


def asks_for_changes(query: str | None) -> bool:
    text = _WORK_ON_A_BUILDING.sub(" ", query or "")
    if not _CHANGE_WORDS.search(text):
        return False
    return bool(_YEAR.search(text) or _EDITION_WORDS.search(text))


def stored_change_classes() -> list[str]:
    from agent.knowledge.doc_class_vocabulary import CHANGE_DOC_CLASSES
    from agent.knowledge.doc_class_vocabulary import qdrant_doc_class

    return [qdrant_doc_class(name) for name in CHANGE_DOC_CLASSES]


def only_change_documents(file_names) -> bool:
    from agent.common.norm_registry import guess_doc_class
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    names = [name for name in file_names or () if name]
    return bool(names) and all(is_change_doc_class(guess_doc_class(name)) for name in names)


def reads_changes(query: str | None, *, doc_class: str | None = None, file_name: str | None = None) -> bool:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    return is_change_doc_class(doc_class) or only_change_documents([file_name]) or asks_for_changes(query)


def is_change_document(chunk) -> bool:
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    return is_change_doc_class((getattr(chunk, "metadata", None) or {}).get("doc_class"))


def asked_guidelines(query: str) -> frozenset[str]:
    from agent.common.family_query import guideline_numbers

    return guideline_numbers(query)


def _tier(chunk, asked: frozenset[str], guides: bool, tables: bool) -> int:
    from agent.common.change_documents import is_guide
    from agent.common.change_documents import names_guideline
    from agent.common.change_marks import CONTENT

    name = chunk.file_name or ""
    if not is_change_document(chunk) or (asked and not names_guideline(name, asked)):
        return _OTHER_TIER
    kinds = marked_kinds(chunk)
    editorial_only = kinds is not None and CONTENT not in kinds and not (tables and is_table(chunk))
    unmarked_in_tables = tables and not kinds
    return (2 if asked and is_guide(name) and not guides else 0) + int(editorial_only or unmarked_in_tables)


def changes_first(chunks, query: str) -> list:
    if not asks_for_changes(query):
        return list(chunks)
    asked = asked_guidelines(query)
    guides = bool(_GUIDE_WORDS.search(query))
    tables = bool(_TABLE_WORDS.search(query))
    tiers = [_tier(chunk, asked, guides, tables) for chunk in chunks]
    first: dict[tuple[int, str], int] = {}
    for at, chunk in enumerate(chunks):
        first.setdefault((tiers[at], chunk.file_name or ""), at)

    def place(at: int) -> tuple[int, int, int, int, int]:
        chunk, tier = chunks[at], tiers[at]
        if tier == _OTHER_TIER:
            return tier, at, False, 0, 0
        ordinal = (getattr(chunk, "metadata", None) or {}).get("chunk_ordinal")
        page = getattr(chunk, "page_number", None) or 0
        order = _table_order(chunk, tables)
        return tier, first[(tier, chunk.file_name or "")], order, page, ordinal if isinstance(ordinal, int) else 0

    return [chunks[at] for at in sorted(range(len(chunks)), key=place)]


def _table_order(chunk, tables: bool) -> int:
    from agent.common.change_marks import CONTENT

    if not tables:
        return 0
    kinds = marked_kinds(chunk)
    if not kinds:
        return 3
    if not is_table(chunk):
        return 2
    return 0 if CONTENT in kinds else 1


def is_table(chunk) -> bool:
    clause = str((getattr(chunk, "metadata", None) or {}).get("clause_id") or "")
    return getattr(chunk, "content_type", None) == "table" or clause.startswith("Tabelle")


def marked_kinds(chunk) -> frozenset[str] | None:
    from agent.common.change_marks import stored_marks

    marks = stored_marks(getattr(chunk, "metadata", None))
    if marks is None:
        return None
    text = getattr(chunk, "content", None) or ""
    return frozenset(mark.kind for mark in marks if text[mark.start : mark.end].strip())


def without_unchanged(chunks, query: str) -> list:
    if not asks_for_changes(query):
        return list(chunks)
    return [chunk for chunk in chunks if not (is_change_document(chunk) and marked_kinds(chunk) == frozenset())]


async def marked_passages(retriever, collection: str, filters: dict | None, names: list[str]) -> list:
    from agent.knowledge.base import READING_ORDER

    fetch = getattr(retriever, "fetch", None)
    if not names or fetch is None:
        return []

    async def of(name: str) -> list:
        within = {"file_name": {"$eq": name}}
        try:
            chunks = list(
                await fetch(
                    collection_name=collection,
                    filters={"$and": [filters, within]} if filters else within,
                    limit=MARKED_REACH,
                    order_by=READING_ORDER,
                )
                or ()
            )
        except Exception:  # noqa: BLE001 - the ranked passages are still the answer
            logger.warning("The marked passages of %s were not fetched", name, exc_info=True)
            return []
        marked = [chunk for chunk in chunks if marked_kinds(chunk)]
        if len(chunks) >= MARKED_REACH:
            logger.warning("Only the first %d passages of %s were read for marks", MARKED_REACH, name)
            for chunk in marked:
                chunk.metadata[MARKS_READ_PARTLY] = MARKED_REACH
        return marked

    return [chunk for found in await asyncio.gather(*(of(name) for name in names)) for chunk in found]


async def changed_excerpts(chunks, query: str) -> str:
    from agent.common.passage_excerpts import excerpts_of
    from knowledge_layer.read_passage import changed_among

    return "" if asks_for_changes(query) else await changed_among(chunks, excerpts_of(len(chunks)))


def changes_lead(chunks, query: str) -> str:
    from agent.common.door_calls import KNOWLEDGE_SEARCH
    from agent.common.door_calls import door_call
    from agent.common.quoted_lines import named

    lists = [chunk for chunk in chunks if is_change_document(chunk)]
    titles = list(dict.fromkeys(_title(chunk) for chunk in lists))
    if not titles or not asks_for_changes(query):
        return ""
    if asked_guidelines(query):
        return _named_list_lead(titles[0], [chunk for chunk in lists if _title(chunk) == titles[0]])
    example = next((title for title in titles if asked_guidelines(title) and not _GUIDE_WORDS.search(title)), titles[0])
    narrow = door_call(KNOWLEDGE_SEARCH, query=query, title_contains=example)
    return (
        f"What changed: each guideline has its own change list, here {', '.join(named(title) for title in titles)}; "
        f"{_how_marked(lists)}. Name the guideline, or narrow to one list: {narrow}\n\n"
    )


def _named_list_lead(title: str, passages: list) -> str:
    from agent.common.change_documents import changed_guideline
    from agent.common.door_calls import KNOWLEDGE_SEARCH
    from agent.common.door_calls import PASSAGE_READ
    from agent.common.door_calls import door_call
    from agent.common.quoted_lines import named

    document = next((_document_id(chunk) for chunk in passages if _marked(chunk) and _document_id(chunk)), None)
    if document is None:
        compare = door_call(KNOWLEDGE_SEARCH, query=changed_guideline(title) or title)
        return (
            f"What changed: {named(title)} is the change list; {_how_marked(passages)}. "
            f"Both editions' outlines side by side: {compare}\n\n"
        )
    changes = door_call(PASSAGE_READ, document=document, changes=True)
    partly = next((read for chunk in passages if (read := (chunk.metadata or {}).get(MARKS_READ_PARTLY))), None)
    reach = f" These hits hold the marks of its first {partly} passages only." if partly else ""
    return (
        f"What changed: {named(title)} is the change list; {_how_marked(passages)}.{reach} "
        f"Only its changes: {changes}\n\n"
    )


def _how_marked(passages: list) -> str:
    from agent.common.change_documents import COLOUR_MARKS
    from agent.common.change_marks import stored_against

    marked = next((chunk for chunk in passages if _marked(chunk)), None)
    if marked is None:
        return f"{COLOUR_MARKS}, so a passage of one reads like the guideline itself"
    return f"the passages mark each change against {stored_against(marked.metadata)}, as said under the list below"


def _marked(chunk) -> bool:
    from agent.common.change_marks import stored_marks

    return stored_marks(getattr(chunk, "metadata", None)) is not None


def _document_id(chunk) -> str | None:
    from knowledge_layer.vector_store import DOCUMENT_ID_FIELD

    found = (getattr(chunk, "metadata", None) or {}).get(DOCUMENT_ID_FIELD)
    return str(found) if found else None


def _title(chunk) -> str:
    from agent.common.norm_registry import guess_display_title

    name = chunk.file_name or ""
    return guess_display_title(name) or name


async def change_documents_of(collection: str, asked: frozenset[str]) -> list[str]:
    if not asked:
        return []
    from agent import knowledge
    from agent.common.change_documents import names_guideline
    from agent.knowledge.doc_class_vocabulary import is_change_doc_class

    try:
        rows = await knowledge.get_available_documents_async(collection)
    except Exception:  # noqa: BLE001 - the change documents are still searched by their class
        logger.warning("Could not list the change documents of %s", collection, exc_info=True)
        return []
    return sorted(
        row.file_name for row in rows if is_change_doc_class(row.doc_class) and names_guideline(row.file_name, asked)
    )
