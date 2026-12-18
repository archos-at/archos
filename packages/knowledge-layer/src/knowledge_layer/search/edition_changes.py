from __future__ import annotations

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


def _answers(chunk, asked: frozenset[str]) -> bool:
    from agent.common.change_documents import names_guideline

    return is_change_document(chunk) and (not asked or names_guideline(chunk.file_name or "", asked))


def changes_first(chunks, query: str) -> list:
    if not asks_for_changes(query):
        return list(chunks)
    asked = asked_guidelines(query)
    first = [_answers(chunk, asked) for chunk in chunks]
    return [chunk for chunk, lead in zip(chunks, first, strict=True) if lead] + [
        chunk for chunk, lead in zip(chunks, first, strict=True) if not lead
    ]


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
