from __future__ import annotations

import logging
from typing import Any

from knowledge_layer.search import hit_metadata

from .binding_edition import searched_editions

logger = logging.getLogger(__name__)


class BaseChannels:
    def __init__(self, search: Any) -> None:
        self.search = search

    async def within(self, entry, search_query: str | None, filters: dict | None) -> list:
        search = self.search
        editions = searched_editions()
        if not editions:
            return []
        in_editions = {"knowledge_edition_id": {"$in": editions}}
        try:
            result = await search.engine.retriever.retrieve(
                query=search_query or search.retrieval_query,
                collection_name=entry.collection,
                top_k=search.candidate_k,
                filters={"$and": [filters, in_editions]} if filters else in_editions,
            )
        except Exception:
            logger.warning("Binding edition retrieve skipped for %s", entry.collection, exc_info=True)
            return []
        result = search.without_hidden(entry.collection, result)
        hit_metadata.tag_with_collection(result, entry)
        return [result]
