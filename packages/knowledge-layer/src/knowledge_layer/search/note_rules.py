from __future__ import annotations

import asyncio
import logging
from collections import Counter

from .binding_edition import CLAUSE_FIELD
from .binding_edition import held_clauses
from .binding_edition import rules_missing

logger = logging.getLogger(__name__)

PASSAGES_PER_RULE = 4


async def with_rules_of_notes(search, merged):
    args = search.args
    entry = next((entry for entry in search.targets if entry.collection == search.base_collection), None)
    if entry is None or args.doc_class or args.title_contains or args.file_name or args.folder:
        return merged
    found = await rules_of_notes(search.engine.retriever, entry.collection, _filters(search), merged.chunks, args.query)
    for chunk in found:
        chunk.metadata.setdefault("collection", entry.collection)
        if entry.shelf is not None:
            chunk.metadata.setdefault("shelf", str(entry.shelf))
    return merged.model_copy(update={"chunks": [*merged.chunks, *found]}) if found else merged


def _filters(search) -> dict | None:
    from knowledge_layer.search import scope

    filters = scope.base_collection_filters(search.args.filters, changes=search.reads_changes)
    return search.pushdown.narrow(filters, user_shelf=False)


async def rules_of_notes(retriever, collection: str, filters: dict | None, chunks: list, query: str) -> list:
    fetch = getattr(retriever, "fetch", None)
    held = held_clauses(chunks, query)
    rules = rules_missing(chunks, query)
    places = [
        *((edition, clause, False) for edition, clauses in held.items() for clause in clauses),
        *((edition, clause, True) for edition, clauses in rules.items() for clause in clauses),
    ]
    if fetch is None or not places:
        return []
    pooled = Counter((_edition(chunk), _clause(chunk)) for chunk in chunks)
    found = await asyncio.gather(
        *(
            _passages_of(fetch, collection, filters, (edition, clause), pooled[edition, clause], any_table=rule)
            for edition, clause, rule in places
        )
    )
    known = {chunk.chunk_id for chunk in chunks}
    fetched = {chunk.chunk_id: chunk for passages in found for chunk in passages if chunk.chunk_id not in known}
    return list(fetched.values())


async def _passages_of(fetch, collection: str, filters: dict | None, place, pooled: int, *, any_table: bool) -> list:
    texts = await _fetched(fetch, collection, filters, place, {"$ne": "table"}, PASSAGES_PER_RULE + pooled)
    if texts or not any_table:
        return texts
    return (await _fetched(fetch, collection, filters, place, {"$eq": "table"}, 1 + pooled))[pooled:][:1]


async def _fetched(fetch, collection: str, filters: dict | None, place, kind: dict, limit: int) -> list:
    from agent.knowledge.base import READING_ORDER
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    edition, clause = place
    within = [{KNOWLEDGE_EDITION_FIELD: {"$eq": edition}}, {CLAUSE_FIELD: {"$eq": clause}}, {"content_type": kind}]
    try:
        passages = await fetch(
            collection_name=collection,
            filters={"$and": [*([filters] if filters else []), *within]},
            limit=limit,
            order_by=READING_ORDER,
        )
    except Exception:  # noqa: BLE001 - the ranked passages are still the answer
        logger.warning("The rule %s of edition %s was not fetched", clause, edition, exc_info=True)
        return []
    return list(passages or ())


def _edition(chunk) -> str:
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    return str((chunk.metadata or {}).get(KNOWLEDGE_EDITION_FIELD))


def _clause(chunk) -> str:
    return str((chunk.metadata or {}).get(CLAUSE_FIELD))
