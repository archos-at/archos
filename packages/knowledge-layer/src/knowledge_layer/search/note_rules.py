from __future__ import annotations

import asyncio
import logging

from .binding_edition import CLAUSE_FIELD
from .binding_edition import held_clauses
from .binding_edition import is_table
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
    missing = rules_missing(chunks, query)
    wanted = {edition: [*held, *missing.get(edition, [])] for edition, held in held_clauses(chunks, query).items()}
    wanted = {**missing, **wanted}
    if fetch is None or not wanted:
        return []
    found = await asyncio.gather(
        *(_rule_passages(fetch, collection, filters, edition, clauses) for edition, clauses in wanted.items())
    )
    held = {chunk.chunk_id for chunk in chunks}
    return [chunk for passages in found for chunk in passages if chunk.chunk_id not in held]


async def _rule_passages(fetch, collection: str, filters: dict | None, edition: str, clauses: list[str]) -> list:
    from agent.knowledge.base import READING_ORDER
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    within = [{KNOWLEDGE_EDITION_FIELD: {"$eq": edition}}, {CLAUSE_FIELD: {"$in": clauses}}]
    try:
        passages = await fetch(
            collection_name=collection,
            filters={"$and": [*([filters] if filters else []), *within]},
            limit=PASSAGES_PER_RULE * len(clauses),
            order_by=READING_ORDER,
        )
    except Exception:  # noqa: BLE001 - the ranked passages are still the answer
        logger.warning("The rules %s of edition %s were not fetched", clauses, edition, exc_info=True)
        return []
    texts = [chunk for chunk in passages or () if not is_table(chunk)]
    written = {_clause(chunk) for chunk in texts}
    tables = {_clause(chunk): chunk for chunk in reversed(passages or ()) if _clause(chunk) not in written}
    return [*texts, *tables.values()]


def _clause(chunk) -> str:
    return str((chunk.metadata or {}).get(CLAUSE_FIELD))
