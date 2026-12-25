import asyncio
import logging
from collections.abc import Mapping
from collections.abc import Sequence
from typing import Any

from knowledge_layer.search import fusion
from knowledge_layer.search import hit_metadata
from knowledge_layer.search import hyde
from knowledge_layer.search import results as search_results
from knowledge_layer.search import scope as search_scope
from knowledge_layer.search import span as search_span
from knowledge_layer.search import superseded as revisions

from .base_channels import BaseChannels
from .binding_edition import binding_editions_first
from .chunk_noise import drawings_after_text
from .chunk_noise import noise_notice
from .chunk_noise import readable_and_hollow
from .document_groups import GROUP_OVERFETCH
from .document_groups import group_by_document
from .document_groups import render_document_groups
from .edition_changes import reads_changes
from .explained_rules import with_explained_rules
from .focus import turn_focus
from .folder_channel import folder_lines
from .page_furniture import page_furniture
from .passage_pieces import in_reading_order
from .table_parts import whole_tables
from .unread import UnreadCollections

logger = logging.getLogger(__name__)

AGENT_FILTER_OVERFETCH = 3


class RankedSearch:
    def __init__(
        self,
        engine: Any,
        outcome: Any,
        args: Any,
        targets: list,
        base_collection: str,
        budgets: tuple,
        *,
        folder_keys: Mapping[str, Sequence[str]] | None = None,
    ):
        from knowledge_layer.vector_store import plan as qdrant_plan
        from knowledge_layer.vector_store import post_filtered as qdrant_post_filtered

        self.engine = engine
        self.outcome = outcome
        self.args = args
        self.targets = targets
        self.base_collection = base_collection
        configured_top_k, self.max_per_document = budgets
        self.answer_k = args.limit or configured_top_k
        self.top_k = max(configured_top_k, self.answer_k)
        self.pushdown = qdrant_plan(
            doc_class=args.doc_class,
            folder=args.folder,
            file_name=args.file_name,
            document_type=args.document_type,
            refers_to=args.refers_to,
        )
        self.candidate_k = self._candidate_k(
            qdrant_post_filtered(title_contains=args.title_contains, file_name=args.file_name)
        )
        self.reads_changes = reads_changes(doc_class=args.doc_class, file_name=args.file_name)
        self.folder_keys = folder_keys or {}
        self.unread = UnreadCollections()
        self.base = BaseChannels(self)
        self.folder_task = None
        self.requery_skipped_reason: str | None = None
        self.requery_queries: list[str] = []
        self.requery_fired = False
        self.noise_left_out: frozenset[str] = frozenset()
        self.dropped_by_cap = 0
        self.dropped_by_floor = 0

    def _candidate_k(self, narrowed: bool) -> int:
        candidate_k = self.top_k * AGENT_FILTER_OVERFETCH if narrowed else self.top_k
        if self.engine.reranks:
            candidate_k = max(candidate_k, self.engine.config.rerank_candidates)
        if self.engine.drop_noise:
            candidate_k = max(candidate_k, self.top_k * AGENT_FILTER_OVERFETCH)
        if self.args.grouping:
            candidate_k = max(candidate_k, self.top_k * GROUP_OVERFETCH)
        return candidate_k

    @property
    def narrowed(self) -> bool:
        args = self.args
        return any(
            (args.doc_class, args.title_contains, args.file_name, args.folder, args.document_type, args.refers_to)
        )

    @property
    def query(self) -> str:
        return self.args.query

    @property
    def dropped_as_noise(self) -> int:
        return len(self.noise_left_out)

    @property
    def user_collections(self) -> list[str]:
        return [entry.collection for entry in self.targets if entry.collection != self.base_collection]

    async def answer(self) -> str:
        await self._prepare()
        try:
            return await self._ranked()
        except Exception as e:
            logger.error(f"Knowledge search failed: {e}")
            self.outcome.failed = True
            return self._failed(e)
        finally:
            if self.folder_task is not None and not self.folder_task.done():
                self.folder_task.cancel()

    def _failed(self, detail: object) -> str:
        from agent.common.tool_calls import FETCH_FAILED_MARKER

        return (
            f"{FETCH_FAILED_MARKER} Knowledge search failed for query={self.query!r}. "
            "Retry once with the same query; if it fails again, say you "
            "could not search the knowledge base and do not invent a citation. "
            f"Technical detail: {detail}"
        )

    async def _prepare(self) -> None:
        self.superseded = await revisions.superseded_files(self.user_collections)
        self.hidden_revisions = {} if self.args.file_name else self.superseded
        self.retrieval_query = _cross_lingual_query(self.query)
        logger.info(
            "Knowledge search: query='%s...' collections=%s",
            self.query[:100],
            [(entry.collection, entry.shelf) for entry in self.targets],
        )
        self._start_side_reads()
        self.span_round = search_span.current_span_round()
        try:
            from knowledge_layer.search.requery import reset_requery_slot_for_turn

            reset_requery_slot_for_turn(self.span_round)
        except Exception:
            logger.debug("Requery slot reset skipped", exc_info=True)

    def _start_side_reads(self) -> None:
        from .folder_channel import folder_matches

        args = self.args
        if not (args.file_name or args.title_contains):
            self.folder_task = asyncio.create_task(
                folder_matches(self.engine.retriever, self.user_collections, self.retrieval_query, folder=args.folder)
            )

    async def _ranked(self) -> str:
        results, hyde_results = await self._first_retrieval()
        merged = self._fused([*results, *hyde_results])
        merged, self.noise_left_out = fusion.pool_without_noise(merged, enabled=self.engine.drop_noise)
        reranked, verdict = await asyncio.gather(self._reranked(merged.chunks), self._judged(merged.chunks))
        if verdict is not None and verdict.wants_requery:
            merged, reranked = await self._requery(verdict, results, merged, reranked)
        merged = self.unread.said_in(merged)
        pool = list(merged.chunks)
        furniture = await asyncio.to_thread(page_furniture, reranked, base_only=True)
        readable, hollow = readable_and_hollow(reranked, furniture)
        ordered = drawings_after_text(binding_editions_first(readable))
        merged = merged.model_copy(update={"chunks": ordered + hollow})
        merged, groups_trailer = await self._answer(merged, pool)
        coverage = await search_results.coverage_gap(
            self.query, merged, verdict, self.engine.config, widened=self.requery_fired
        )
        search_span.emit(self, merged, coverage)
        return await self._rendered(merged, coverage, groups_trailer)

    async def _first_retrieval(self) -> tuple[list, list]:
        config = self.engine.config
        gathered = await asyncio.gather(
            *(self._retrieve_collection(entry) for entry in self.targets),
            hyde.draft_hyde_text(
                self.engine.rerank_llm,
                self.query,
                enabled=config.hyde_enabled,
                timeout_seconds=config.hyde_timeout_seconds,
            ),
            return_exceptions=True,
        )
        *per_collection, hyde_text = gathered
        results = _channels(per_collection)
        if isinstance(hyde_text, Exception) or not hyde_text:
            return results, []
        try:
            hyde_results = await asyncio.gather(
                *(self._retrieve_collection(entry, hyde_text) for entry in self.targets),
                return_exceptions=True,
            )
            logger.info("HyDE channel widened the pool with a %d-char draft for %r", len(hyde_text), self.query[:60])
            return results, _channels(hyde_results)
        except Exception:  # noqa: BLE001 - the first ranking is always a valid answer
            logger.warning("HyDE fan-out failed; keeping the first pool", exc_info=True)
            return results, []

    async def _retrieve_collection(self, entry, search_query: str | None = None):
        coll = entry.collection
        retriever = self.engine.retriever
        coll_filters = (
            search_scope.base_collection_filters(self.args.filters, changes=self.reads_changes)
            if coll == self.base_collection
            else None
        )
        if coll == self.base_collection and self.args.file_name:
            name_filter = {"file_name": {"$eq": self.args.file_name}}
            coll_filters = {"$and": [coll_filters, name_filter]} if coll_filters else name_filter
        pushdown = self.pushdown.in_folders(self.folder_keys.get(coll, ()))
        coll_filters = pushdown.narrow(coll_filters, user_shelf=coll != self.base_collection)
        result = await self.unread.watching(
            entry,
            retriever.retrieve(
                query=search_query or self.retrieval_query,
                collection_name=coll,
                top_k=self.candidate_k,
                filters=coll_filters,
            ),
        )
        result = self.without_hidden(coll, result)
        hit_metadata.tag_with_collection(result, entry)
        if coll == self.base_collection:
            if search_query is None:
                return [result, *await self.base.within(entry, search_query, coll_filters)]
            return [result]
        named = await self._named_file(entry)
        return [result] if named is None else [result, named]

    def without_hidden(self, coll: str, result):
        if not (self.hidden_revisions.get(coll) and getattr(result, "chunks", None)):
            return result
        return result.model_copy(
            update={"chunks": revisions.without_replaced(result.chunks, self.hidden_revisions[coll])}
        )

    def _named_selector(self) -> dict | None:
        if self.args.file_name:
            return {"file_name": {"$eq": self.args.file_name}}
        focus = turn_focus()
        return focus.selector() if focus else None

    async def _named_file(self, entry):
        selector = self._named_selector()
        if not selector:
            return None
        try:
            named = await self.engine.retriever.retrieve(
                query=self.query,
                collection_name=entry.collection,
                top_k=self.candidate_k,
                filters=selector,
            )
        except Exception:
            logger.debug("Named-file retrieve skipped for %s", entry.collection, exc_info=True)
            return None
        hit_metadata.tag_with_collection(named, entry)
        return named

    def _fused(self, channels: list):
        merged = fusion.merge_results(
            channels, self.query, self.candidate_k, self.engine.retriever.backend_name, max_per_document=0
        )
        args = self.args
        if args.doc_class or args.title_contains or args.file_name or args.folder:
            narrowed = hit_metadata.apply_agent_filters(
                merged.chunks,
                doc_class=args.doc_class,
                title_contains=args.title_contains,
                file_name=args.file_name,
                folder=args.folder,
            )
            return merged.model_copy(update={"chunks": narrowed})
        return merged

    async def _reranked(self, chunks):
        if not self.engine.reranks:
            return chunks
        from knowledge_layer.search.rerank import rerank_chunks

        rerank_top_n = max(self.top_k, self.engine.config.rerank_candidates)
        ranked = await rerank_chunks(
            self.engine.rerank_llm,
            self.query,
            chunks,
            cross_encoder=self.engine.cross_encoder,
        )
        return ranked[:rerank_top_n]

    async def _judged(self, chunks):
        if self.engine.requery_llm is None or self.args.file_name:
            if self.args.file_name:
                self.requery_skipped_reason = "file_pinned"
            return None
        try:
            reason = await self._judge_skip_reason(chunks)
            if reason is not None:
                self.requery_skipped_reason = reason
                logger.info("Retrieval loop judge skipped (%s) for %r", reason, self.query[:60])
                return None
        except Exception:
            logger.debug("Requery gate failed open to the judge", exc_info=True)
        from knowledge_layer.search.requery import judge_sufficiency

        config = self.engine.config
        return await judge_sufficiency(
            self.engine.requery_llm,
            self.query,
            chunks,
            max_queries=config.requery_max_queries,
            decider=config.requery_decider,
            decision_threshold=config.decision_sufficiency_threshold,
        )

    async def _judge_skip_reason(self, chunks) -> str | None:
        from knowledge_layer.search.requery import requery_already_fired
        from knowledge_layer.search.requery import should_skip_judge

        if requery_already_fired():
            return "already_fired"
        args = self.args
        skip, reason = should_skip_judge(
            self.query,
            chunks,
            file_name=args.file_name,
            doc_class=args.doc_class,
            title_contains=args.title_contains,
            folder=args.folder,
            embedding_model=getattr(self.engine.retriever, "embed_model_name", None),
        )
        return reason if skip else None

    async def _requery(self, verdict, results, merged, reranked):
        try:
            from knowledge_layer.search.requery import claim_requery_slot

            if not claim_requery_slot():
                self.requery_skipped_reason = "already_fired"
                logger.info(
                    "Retrieval loop requery suppressed (already_fired): "
                    "one firing per turn already spent, keeping the first pool"
                )
                return merged, reranked
            from agent.common.retrieval_status import emit_retrieval_requery

            emit_retrieval_requery(query_count=len(verdict.queries))
            extra = _channels(
                await asyncio.gather(
                    *(
                        self._retrieve_collection(entry, alternative)
                        for alternative in verdict.queries
                        for entry in self.targets
                    ),
                    return_exceptions=True,
                )
            )
            widened = self._fused([*results, *extra])
            widened, widened_noise = fusion.pool_without_noise(widened, enabled=self.engine.drop_noise)
            reranked = await self._reranked(widened.chunks)
            self.noise_left_out = self.noise_left_out | widened_noise
            self.requery_queries = list(verdict.queries)
            self.requery_fired = True
            logger.info(
                "Retrieval loop widened the pool with %d alternative quer(y/ies) to %d candidate(s)",
                len(self.requery_queries),
                len(widened.chunks),
            )
            return widened, reranked
        except Exception:  # noqa: BLE001 - the first ranking is always a valid answer
            logger.warning("Retrieval loop fan-out failed; keeping the first pool", exc_info=True)
            return merged, reranked

    async def _answer(self, merged, pool) -> tuple[Any, str]:
        merged, groups_trailer = self._answer_budget(merged, pool)
        merged = self._relevance_floor(merged)
        ordered = list(merged.chunks)
        if not (self.narrowed or self.args.grouping):
            ordered = (await with_explained_rules(self.engine.retriever, ordered))[: self.args.limit]
        tables = await whole_tables(self.engine.retriever, ordered, self.query)
        return merged.model_copy(update={"chunks": in_reading_order(tables)}), groups_trailer

    def _answer_budget(self, merged, pool) -> tuple[Any, str]:
        pre_cap_count = len(merged.chunks)
        groups_trailer = ""
        ordered = fusion.open_file_first(merged.chunks, self.max_per_document, reserve=pool)
        if self.args.grouping:
            every_group = group_by_document(ordered, pool)
            groups = every_group[: self.answer_k]
            capped = [group.best for group in groups]
            groups_trailer = render_document_groups(groups, sum(group.passages for group in every_group))
        else:
            capped = fusion.apply_diversity_cap(ordered, self.answer_k, self.max_per_document)
        self.dropped_by_cap = max(0, pre_cap_count - len(capped))
        return merged.model_copy(update={"chunks": capped}), groups_trailer

    def _relevance_floor(self, merged):
        from agent.common.retrieval_settings import get_retrieval_setting

        floor_pct = get_retrieval_setting("knowledge.relevance_floor_pct", 0)
        if floor_pct <= 0:
            return merged
        floor = floor_pct / 100.0
        kept = [chunk for chunk in merged.chunks if chunk.score >= floor]
        if len(kept) != len(merged.chunks):
            best = max((chunk.score for chunk in merged.chunks), default=0.0)
            logger.info(
                "Relevance floor %.2f dropped %d/%d chunks (best score %.2f)",
                floor,
                len(merged.chunks) - len(kept),
                len(merged.chunks),
                best,
            )
            self.dropped_by_floor = len(merged.chunks) - len(kept)
        return merged.model_copy(update={"chunks": kept})

    def _notice(self, merged) -> str:
        from knowledge_layer.search.requery import requery_notice

        return (
            revisions.hidden_revisions_notice(self.hidden_revisions)
            + revisions.named_older_revision_notice(self.args.file_name, self.superseded)
            + requery_notice(self.requery_queries)
            + noise_notice(self.dropped_as_noise)
        )

    async def _rendered(self, merged, coverage, groups_trailer: str) -> str:
        from agent.common.passage_excerpts import places_only
        from agent.common.tool_calls import KNOWLEDGE_SEARCH_TOOL
        from agent.common.turn_status import lane_tool_scope

        notice = self._notice(merged)
        found = await self.folder_task if self.folder_task is not None else []
        folders_trailer = await asyncio.to_thread(folder_lines, found, self.query, merged.chunks)
        self.outcome.record_chunks(merged.chunks)
        degraded = not merged.success or bool(getattr(merged, "error_message", None))
        self.outcome.failed = not merged.chunks and degraded
        if not merged.success and self.unread.entries:
            return self._failed(merged.error_message)
        if not merged.chunks:
            if degraded:
                with lane_tool_scope(KNOWLEDGE_SEARCH_TOOL):
                    degraded_result = notice + search_results.format_results(merged, self.query)
                return degraded_result
            args = self.args
            empty = search_results.empty_search_message(
                self.query,
                file_name=args.file_name,
                doc_class=args.doc_class,
                title_contains=args.title_contains,
                folder=args.folder,
            )
            return "\n\n".join(part for part in (notice + empty, folders_trailer) if part)
        trailer = "\n\n".join(part for part in (groups_trailer, folders_trailer) if part)
        with lane_tool_scope(KNOWLEDGE_SEARCH_TOOL), places_only(coverage is not None):
            formatted = await asyncio.to_thread(
                search_results.format_results,
                merged,
                self.query,
                notice,
                trailer,
                "",
                frozenset(),
                coverage_gap=coverage.reason() if coverage is not None else None,
                searched=search_results.searched_places(entry.shelf for entry in self.unread.without(self.targets)),
            )
        logger.info(f"Knowledge search returned {len(merged.chunks)} chunks")
        logger.debug(f"Formatted result for LLM:\n{formatted[:500]}...")
        return formatted


def _channels(gathered) -> list:
    return [channel for item in gathered for channel in (item if isinstance(item, list) else [item])]


def _cross_lingual_query(query: str) -> str:
    from agent.common.query_expansion import augmented_query

    retrieval_query = augmented_query(query)
    if retrieval_query != query:
        logger.info("Query expanded for retrieval: %r -> %r", query[:60], retrieval_query[:80])
    return retrieval_query
