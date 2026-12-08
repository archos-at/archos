from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
import time
from dataclasses import asdict
from pathlib import Path
from typing import Any

from oib_retrieval import corpus
from oib_retrieval.search_eval import index
from oib_retrieval.search_eval import scoring
from oib_retrieval.search_eval import stages
from oib_retrieval.search_eval.queryset import Query
from oib_retrieval.search_eval.queryset import load_queries

logger = logging.getLogger(__name__)

MODES = ("retrieval", "production")
JUDGE_MODEL = "openai/gpt-6-luna"
EMBEDDINGS_FILE = "query_embeddings.json"
EVAL_OFFICE = "search-eval"
EVAL_COUNTRIES = frozenset({"AT"})


def dev_retrieval_settings() -> dict[str, int]:
    payload = json.loads(index.manifest_path().read_text(encoding="utf-8"))
    return {key: int(value) for key, value in payload["dev_retrieval_settings"].items() if not key.startswith("$")}


def _pin_dev_settings() -> None:
    from agent.common import retrieval_settings

    retrieval_settings._cache = retrieval_settings._CacheEntry(dev_retrieval_settings(), ttl=10**9)


def _config(mode: str, home: Path) -> Any:
    from knowledge_layer.register import KnowledgeRetrievalConfig

    node = corpus._knowledge_retrieval_node(
        corpus._load_config(corpus.repo_root() / "configs" / "config_oib_openrouter.yml")
    )
    fields = {key: value for key, value in (node or {}).items() if key in KnowledgeRetrievalConfig.model_fields}
    fields.update(
        collection_name=index.BASE_COLLECTION,
        include_session_collection=False,
        project_collections=[index.PROJECT_COLLECTION],
        summary_db=index.environment(home)["SUMMARY_DB"],
        generate_summary=False,
    )
    if mode == "retrieval":
        fields.update(rerank_llm=None, requery_llm=None, reranker_provider="none")
    return KnowledgeRetrievalConfig(**fields)


def _judge_llm() -> Any:
    from langchain_openai import ChatOpenAI

    from agent.common.openrouter import PLATFORM_FIXED
    from agent.common.openrouter import pin_chat_model

    llm = ChatOpenAI(
        model=os.environ.get("DEFAULT_MODEL", JUDGE_MODEL),
        base_url=os.environ.get("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1"),
        api_key=os.environ["OPENROUTER_API_KEY"],
        temperature=0,
        seed=1,
        top_p=1.0,
        max_tokens=2048,
        max_retries=2,
    )
    return pin_chat_model(llm, PLATFORM_FIXED)


def build_engine(mode: str, home: Path) -> Any:
    from knowledge_layer.register import _cross_encoder
    from knowledge_layer.register import _get_retriever
    from knowledge_layer.search.knowledge_search import KnowledgeSearch

    from agent.knowledge.factory import configure_summary_db
    from agent.knowledge.factory import set_search_retriever
    from agent.knowledge.norm_store import configure_norm_store

    config = _config(mode, home)
    configure_summary_db(config.summary_db)
    configure_norm_store(config.summary_db)
    retriever = _get_retriever(config)
    set_search_retriever(retriever)
    if mode == "retrieval":
        os.environ["DECISIONS_ENABLED"] = "false"
        return KnowledgeSearch(config, retriever)
    llm = _judge_llm()
    return KnowledgeSearch(config, retriever, rerank_llm=llm, requery_llm=llm, cross_encoder=_cross_encoder(config))


class EmbeddingStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.vectors: dict[str, dict[str, list[float]]] = (
            json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        )
        self.added = 0

    def seed(self, retriever: Any) -> None:
        retriever._ensure_initialized()
        for query, vector in self.vectors.get(retriever.embed_model_name, {}).items():
            retriever._query_embeddings.seed((retriever.embed_model_name, query), vector)

    def recording(self, retriever: Any):
        from knowledge_layer.search.retriever import LlamaIndexRetriever

        known = self.vectors.setdefault(retriever.embed_model_name, {})
        original = LlamaIndexRetriever._embed_query_cached

        def embed(this: Any, query: str) -> list[float]:
            vector = original(this, query)
            if query not in known:
                known[query] = list(vector)
                self.added += 1
            return vector

        return stages._patched(LlamaIndexRetriever, "_embed_query_cached", embed)

    def save(self) -> None:
        if self.added:
            self.path.write_text(json.dumps(self.vectors), encoding="utf-8")


def _passage(chunk: Any) -> scoring.Passage:
    metadata = getattr(chunk, "metadata", None) or {}
    page = getattr(chunk, "page_number", None)
    return scoring.Passage(
        file_name=str(getattr(chunk, "file_name", "") or ""),
        text=str(getattr(chunk, "content", "") or ""),
        clause=str(metadata.get("clause_id") or ""),
        page=page if isinstance(page, int) else None,
    )


def _search_arguments(query: Query) -> dict[str, Any]:
    arguments: dict[str, Any] = {
        "filters": None,
        "doc_class": None,
        "title_contains": None,
        "file_name": None,
        "folder": None,
        "match": "meaning",
        "context": None,
        "group_by": None,
        "stemmed": False,
        "shelf": None,
        "document_type": None,
        "refers_to": None,
    }
    arguments.update(query.args)
    return arguments


async def run_query(engine: Any, query: Query) -> scoring.Outcome:
    from knowledge_layer.search.requery import reset_requery_slot

    engine.retriever._result_cache.clear()
    engine.retriever._result_cache_order.clear()
    reset_requery_slot()
    trace = stages.Trace()
    stages.CURRENT.set(trace)
    started = time.perf_counter()
    rendered = await engine.search(query.query, **_search_arguments(query))
    trace.add("total", started, time.perf_counter())
    final = [_passage(chunk) for chunk in trace.final or []]
    return scoring.Outcome(
        query=query,
        results=final,
        pool=[_passage(chunk) for chunk in trace.pool or []],
        coverage_gap=trace.coverage_gap,
        refusal=None if trace.final is not None else rendered[:300],
        stages_ms=trace.milliseconds(),
    )


async def run_all(engine: Any, queries: list[Query], concurrency: int) -> list[scoring.Outcome]:
    from knowledge_layer.vector_store.reading_office import reading_as

    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import set_turn_knowledge_context

    gate = asyncio.Semaphore(concurrency)
    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=EVAL_COUNTRIES))

    async def one(query: Query) -> scoring.Outcome:
        async with gate:
            return await run_query(engine, query)

    with reading_as(EVAL_OFFICE):
        await run_query(engine, queries[0])
        return list(await asyncio.gather(*(one(query) for query in queries)))


def _fmt(value: float | None) -> str:
    return "–" if value is None else f"{value:.2f}"


def report(mode: str, outcomes: list[scoring.Outcome], worst_count: int) -> str:
    lines = [f"## Search eval, {mode} mode, {len(outcomes)} queries", ""]
    lines += [
        "| category | n | recall@5 | recall@10 | MRR | pool recall | doc hit@10 | empty (answerable) "
        "| abstained (no_answer) | p50 ms | p95 ms |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for row in scoring.by_category(outcomes):
        lines.append(
            f"| {row.name} | {row.queries} | {_fmt(row.recall_at_5)} | {_fmt(row.recall_at_10)} | {_fmt(row.mrr)} | "
            f"{_fmt(row.pool_recall)} | {_fmt(row.document_hit_at_10)} | {_fmt(row.empty_rate)} | "
            f"{_fmt(row.abstain_rate)} | {row.total_ms_p50:.0f} | {row.total_ms_p95:.0f} |"
        )
    lines += ["", "| stage | calls | p50 ms | p95 ms | max ms |", "|---|---|---|---|---|"]
    for stage, row in scoring.stage_percentiles(outcomes).items():
        lines.append(f"| {stage} | {row['calls']} | {row['p50']:.1f} | {row['p95']:.1f} | {row['max']:.1f} |")
    pairs = scoring.pair_agreement(outcomes)
    if pairs:
        lines += ["", "| pair | everyday RR | terms RR |", "|---|---|---|"]
        lines += [f"| {pair} | {everyday:.2f} | {terms:.2f} |" for pair, everyday, terms in pairs]
    lines += ["", f"### Worst {worst_count}", ""]
    for outcome in scoring.worst(outcomes, worst_count):
        query = outcome.query
        lines.append(
            f"- **{query.id}** ({query.category}) `{query.query}` {json.dumps(query.args, ensure_ascii=False)}"
        )
        if query.answerable:
            ranks = ", ".join(str(rank) if rank else "missing" for rank in outcome.unit_ranks())
            lines.append(f"  - wanted: {'; '.join(unit.describe() for unit in query.relevant)} (rank {ranks})")
        else:
            lines.append("  - wanted: nothing, or a flagged coverage gap")
        got = outcome.refusal or "; ".join(passage.label() for passage in outcome.results[:5]) or "(empty)"
        lines.append(f"  - got: {got}")
    return "\n".join(lines)


def check_labels(queries: list[Query]) -> list[str]:
    from knowledge_layer.vector_store.config import qdrant_url
    from knowledge_layer.vector_store.schema import ALIASES
    from knowledge_layer.vector_store.schema import physical_for_scope
    from qdrant_client import QdrantClient
    from qdrant_client import models

    client = QdrantClient(url=qdrant_url(), timeout=60)
    wanted = {name for query in queries for unit in query.relevant for name in unit.files}
    texts: dict[str, list[str]] = {}
    for scope in (index.BASE_COLLECTION, index.PROJECT_COLLECTION):
        physical = ALIASES[physical_for_scope(scope)]
        if not client.collection_exists(physical):
            continue
        condition = models.Filter(must=[models.FieldCondition(key="scope", match=models.MatchValue(value=scope))])
        offset = None
        while True:
            points, offset = client.scroll(
                physical, scroll_filter=condition, limit=512, offset=offset, with_payload=["file_name", "text"]
            )
            for point in points:
                payload = point.payload or {}
                if payload.get("file_name") in wanted:
                    texts.setdefault(payload["file_name"], []).append(str(payload.get("text") or ""))
            if offset is None:
                break
    problems, widths = [], []
    for query in queries:
        for unit in query.relevant:
            matching = sum(unit.answered_by(name, text) for name in unit.files for text in texts.get(name, []))
            indexed = sum(len(texts.get(name, [])) for name in unit.files)
            widths.append(f"{query.id}: {matching} of {indexed} passages answer {unit.describe()}")
            if not matching:
                problems.append(
                    f"{query.id}: no indexed passage answers {unit.describe()} ({indexed} chunks of its files)"
                )
    logger.info("Label widths:\n%s", "\n".join(widths))
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Recall, MRR, empty results and stage latency of knowledge search")
    parser.add_argument("--home", type=Path, default=index.DEFAULT_HOME)
    parser.add_argument("--mode", choices=MODES, default="retrieval")
    parser.add_argument("--only", nargs="*", help="query ids or categories to run")
    parser.add_argument("--concurrency", type=int, default=1)
    parser.add_argument("--worst", type=int, default=15)
    parser.add_argument("--out", type=Path, help="write every query's outcome as JSON here")
    parser.add_argument("--check-labels", action="store_true", help="prove each label matches an indexed passage")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    home = args.home.resolve()
    index.apply_environment(home)
    queries = load_queries()
    if args.only:
        queries = [q for q in queries if q.id in args.only or q.category in args.only]
    if args.check_labels:
        problems = check_labels(queries)
        print("\n".join(problems) or f"all {sum(len(q.relevant) for q in queries)} labels match an indexed passage")
        return 1 if problems else 0
    _pin_dev_settings()
    engine = build_engine(args.mode, home)
    embeddings = EmbeddingStore(home / EMBEDDINGS_FILE)
    embeddings.seed(engine.retriever)
    started = time.monotonic()
    with stages.instrumented(), embeddings.recording(engine.retriever):
        outcomes = asyncio.run(run_all(engine, queries, args.concurrency))
    embeddings.save()
    print(report(args.mode, outcomes, args.worst))
    print(
        f"\n{len(outcomes)} queries in {time.monotonic() - started:.0f} s; "
        f"{embeddings.added} query embeddings were not cached and were computed live"
    )
    if args.out:
        rows = [
            {
                "id": o.query.id,
                "category": o.query.category,
                "query": o.query.query,
                "unit_ranks": o.unit_ranks(),
                "recall_at_5": o.recall_at(5),
                "recall_at_10": o.recall_at(10),
                "reciprocal_rank": o.reciprocal_rank(),
                "pool_recall": o.pool_recall(),
                "empty": o.empty,
                "coverage_gap": o.coverage_gap,
                "refusal": o.refusal,
                "stages_ms": o.stages_ms,
                "results": [asdict(p) | {"text": p.text[:300]} for p in o.results[:10]],
            }
            for o in outcomes
        ]
        args.out.write_text(
            json.dumps({"mode": args.mode, "outcomes": rows}, ensure_ascii=False, indent=1), encoding="utf-8"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
