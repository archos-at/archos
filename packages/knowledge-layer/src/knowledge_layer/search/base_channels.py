import asyncio
import logging
from typing import Any

from knowledge_layer.search import hit_metadata

from .binding_edition import named_editions
from .binding_edition import parts_out_of_scope
from .binding_edition import site_editions
from .edition_changes import asked_guidelines
from .edition_changes import asks_for_changes
from .edition_changes import change_documents_of
from .edition_changes import marked_passages
from .edition_changes import only_change_documents
from .edition_changes import stored_change_classes

logger = logging.getLogger(__name__)

PART_REACH = 3


class BaseChannels:
    def __init__(self, search: Any) -> None:
        self.search = search
        self.change_names_task = None

    async def within(self, entry, search_query: str | None, filters: dict | None) -> list:
        narrowings = await self._narrowings(entry.collection)
        found = await asyncio.gather(*(self._within(entry, search_query, filters, clause) for clause in narrowings))
        return [result for result in found if result is not None]

    async def marked_changes(self, entry, filters: dict | None) -> list:
        if not asks_for_changes(self.search.query):
            return []
        names = await self._named_changes(entry.collection)
        found = await marked_passages(self.search.engine.retriever, entry.collection, filters, names)
        hit_metadata.tag_chunks(found, entry)
        return found

    async def parts_out_of_scope(self, entry, filters: dict | None) -> list:
        search = self.search
        editions = parts_out_of_scope(search.query)
        if not editions:
            return []
        in_parts = {"knowledge_edition_id": {"$in": editions}}
        try:
            result = await search.engine.retriever.retrieve(
                query=search.retrieval_query,
                collection_name=entry.collection,
                top_k=PART_REACH * len(editions),
                filters={"$and": [filters, in_parts]} if filters else in_parts,
            )
        except Exception:
            logger.warning("Out-of-scope parts retrieve skipped for %s", entry.collection, exc_info=True)
            return []
        result = search.without_hidden(entry.collection, result)
        hit_metadata.tag_with_collection(result, entry)
        return list(getattr(result, "chunks", None) or [])

    async def _narrowings(self, collection: str) -> list[dict]:
        query, file_name = self.search.query, self.search.args.file_name
        editions, asked = site_editions(query), named_editions(query)
        changed = asks_for_changes(query)
        named = await self._named_changes(collection) if changed else []
        return [
            clause
            for clause in (
                {"knowledge_edition_id": {"$in": editions}} if editions else None,
                {"knowledge_edition_id": {"$in": asked}} if asked else None,
                {"doc_class": {"$in": stored_change_classes()}} if changed else None,
                {"file_name": {"$in": named}} if named else None,
                {"file_name": {"$eq": file_name}} if only_change_documents([file_name]) else None,
            )
            if clause
        ]

    async def _named_changes(self, collection: str) -> list[str]:
        if self.change_names_task is None:
            self.change_names_task = asyncio.ensure_future(
                change_documents_of(collection, asked_guidelines(self.search.query))
            )
        return await self.change_names_task

    async def _within(self, entry, search_query: str | None, filters: dict | None, clause: dict):
        search = self.search
        try:
            result = await search.engine.retriever.retrieve(
                query=search_query or search.retrieval_query,
                collection_name=entry.collection,
                top_k=search.candidate_k,
                filters={"$and": [filters, clause]} if filters else clause,
            )
        except Exception:
            logger.warning("Narrowed base retrieve %s skipped for %s", list(clause), entry.collection, exc_info=True)
            return None
        result = search.without_hidden(entry.collection, result)
        hit_metadata.tag_with_collection(result, entry)
        return result
