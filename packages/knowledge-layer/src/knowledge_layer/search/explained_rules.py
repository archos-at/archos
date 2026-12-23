from __future__ import annotations

import asyncio
import logging
from typing import Any

from .binding_edition import CLAUSE_FIELD
from .binding_edition import clause_of
from .binding_edition import edition_of
from .binding_edition import explained_editions

logger = logging.getLogger(__name__)

LEADING_HITS = 12
PARTS_PER_CLAUSE = 4


async def with_explained_rules(retriever: Any, chunks: list) -> list:
    if getattr(retriever, "fetch", None) is None:
        return chunks
    lone = _commentary_without_its_rule(chunks)
    fetched = await asyncio.gather(*(_rules(retriever, source, notes) for source, notes in lone.items()))
    rules = {(edition_of(rule), clause_of(rule)): rule for found in fetched for rule in found}
    explained = explained_editions()
    shown = []
    for chunk in chunks:
        rule = rules.pop((explained.get(edition_of(chunk)), clause_of(chunk)), None)
        shown += [chunk] if rule is None else [rule, chunk]
    return shown


def _commentary_without_its_rule(chunks: list) -> dict[tuple[str, str], dict[str, Any]]:
    explained = explained_editions()
    found = {(edition_of(chunk), clause_of(chunk)) for chunk in chunks}
    lone: dict[tuple[str, str], dict[str, Any]] = {}
    for chunk in chunks[:LEADING_HITS]:
        rule, clause = explained.get(edition_of(chunk)), clause_of(chunk)
        collection = (chunk.metadata or {}).get("collection")
        if rule and clause and collection and (rule, clause) not in found:
            lone.setdefault((collection, rule), {}).setdefault(clause, chunk)
    return lone


async def _rules(retriever: Any, source: tuple[str, str], commentary: dict[str, Any]) -> list:
    from agent.knowledge.base import READING_ORDER
    from knowledge_layer.vector_store import KNOWLEDGE_EDITION_FIELD

    collection, edition = source
    try:
        parts = await retriever.fetch(
            collection_name=collection,
            filters={
                "$and": [{KNOWLEDGE_EDITION_FIELD: {"$eq": edition}}, {CLAUSE_FIELD: {"$in": sorted(commentary)}}]
            },
            limit=PARTS_PER_CLAUSE * len(commentary),
            order_by=READING_ORDER,
        )
    except Exception:  # noqa: BLE001 - the commentary alone is still a hit
        logger.warning("The rules a commentary of %s explains were not fetched", edition, exc_info=True)
        return []
    first = {clause_of(part): part for part in reversed(list(parts or ()))}
    return [_beside(first[clause], note) for clause, note in commentary.items() if clause in first]


def _beside(rule: Any, commentary: Any) -> Any:
    tags = {key: commentary.metadata[key] for key in ("collection", "shelf") if key in commentary.metadata}
    return rule.model_copy(update={"score": commentary.score, "metadata": {**(rule.metadata or {}), **tags}})
