from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Iterator
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from datetime import date
from typing import Any
from unittest import mock

from oib_retrieval.binding_rule import corpus
from oib_retrieval.binding_rule import release
from oib_retrieval.binding_rule.questions import Question

RERANK_TIMEOUT_SECONDS = 60.0


@dataclass
class Ranking:
    pool: list[str] = field(default_factory=list)
    answer: list[str] = field(default_factory=list)
    answer_ids: list[str] = field(default_factory=list)


class _Watched:
    def __init__(self, inner: Any, keys: dict[str, str]):
        self.inner = inner
        self.keys = keys
        self.ranking = Ranking()

    async def rerank(self, query: str, chunks: list[Any], *, top_n: int | None = None) -> list[Any] | None:
        self.ranking.pool = [self.keys[chunk.chunk_id] for chunk in chunks]
        if self.inner is None:
            return list(chunks)
        ranked = await self.inner.rerank(query, chunks, top_n=top_n)
        if ranked is None:
            raise RuntimeError("the reranker gave no order; its warning names the reason")
        return ranked


def engine(retriever: Any, keys: dict[str, str], *, top_k: int, reranks: bool) -> Any:
    from knowledge_layer.register import KnowledgeRetrievalConfig
    from knowledge_layer.search import KnowledgeSearch
    from knowledge_layer.search import resolve_cross_encoder

    config = KnowledgeRetrievalConfig(
        collection_name=corpus.BASE, top_k=top_k, max_chunks_per_document=5, rerank_candidates=60
    )
    encoder = resolve_cross_encoder("openrouter", timeout_seconds=RERANK_TIMEOUT_SECONDS) if reranks else None
    if reranks and encoder is None:
        raise SystemExit("No reranker key: set OPENROUTER_API_KEY, or pass --no-rerank")
    return KnowledgeSearch(config, retriever, cross_encoder=_Watched(encoder, keys))


@contextlib.contextmanager
def _in_project() -> Iterator[None]:
    from knowledge_layer.search import reading_as

    from agent.common.source_kinds import Shelf
    from agent.knowledge import scoping
    from agent.knowledge.scoping import ScopedCollection

    scope = [ScopedCollection(corpus.BASE, Shelf.BASE), ScopedCollection(corpus.PROJECT, Shelf.PROJECT)]
    with mock.patch.object(scoping, "get_scoped_collections_from_context", lambda: scope), reading_as(corpus.OFFICE):
        yield


async def _ask(search: Any, question: Question, on: date) -> Ranking:
    from agent.common.action_outcome import ActionOutcome
    from agent.common.knowledge_context import set_turn_knowledge_context

    outcome = ActionOutcome()
    watched: _Watched = search.cross_encoder
    watched.ranking = Ranking()
    record = outcome.record_chunks

    def listed(chunks: Sequence[Any]) -> None:
        watched.ranking.answer = [watched.keys[chunk.chunk_id] for chunk in chunks]
        watched.ranking.answer_ids = [chunk.chunk_id for chunk in chunks]
        record(chunks)

    outcome.record_chunks = listed
    set_turn_knowledge_context(release.site_context(question.site, on, dict(question.building)))
    await search._answer(outcome, **_arguments(question.query))
    if outcome.failed:
        raise RuntimeError(f"{question.id}: the search failed")
    return watched.ranking


def _arguments(query: str) -> dict[str, Any]:
    unset = dict.fromkeys(
        (
            "filters",
            "doc_class",
            "title_contains",
            "file_name",
            "folder",
            "context",
            "group_by",
            "shelf",
            "document_type",
            "refers_to",
        )
    )
    return {**unset, "query": query, "match": "meaning", "stemmed": False}


def rankings(search: Any, questions: Sequence[Question], on: date) -> list[Ranking]:
    async def every() -> list[Ranking]:
        return [await _ask(search, question, on) for question in questions]

    with _in_project():
        return asyncio.run(every())
