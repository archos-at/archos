from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import math
import os
import random
import statistics
import time
import uuid
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace
from typing import Any

EMBED_MODEL = "openai/text-embedding-3-large"
BASE_URL = "https://openrouter.ai/api/v1"
JUDGE_MODEL = os.environ.get("BENCH_JUDGE_MODEL", "openai/gpt-6-luna")
GOLDEN = Path(__file__).resolve().parents[4] / "evals/oib-retrieval/fixtures/oib_retrieval_golden.json"
CLAUSES = Path(__file__).resolve().parents[4] / "evals/oib-retrieval/fixtures/clause_index.json"
OFFICE = "org_bench"
USAGE_DESCRIPTION = (
    "Where a search's time goes, measured piece by piece with the production code. From the repository root,\n"
    "with PYTHONPATH=packages/knowledge-layer/testing:\n"
    "\n"
    "    uv run python -m knowledge_layer_testing.search_latency chunks --pdfs DIR --out chunks.jsonl\n"
    "    uv run python -m knowledge_layer_testing.search_latency remote --chunks chunks.jsonl --calls 15\n"
    "    uv run python -m knowledge_layer_testing.search_latency rerank-quality --chunks C --vectors V\n"
    "    uv run python -m knowledge_layer_testing.search_latency qdrant --chunks C --vectors V --url URL\n"
    "    uv run python -m knowledge_layer_testing.search_latency pipeline --chunks C --vectors V --url URL\n"
    "\n"
    "`pipeline` runs the whole knowledge_search, built as production builds it, and prints each step's span.\n"
    "`remote`, `rerank-quality` and `pipeline` spend real model calls (OPENROUTER_API_KEY): query embeddings, the\n"
    "cross-encoder and the LLM rerank judge. `qdrant` and `pipeline` write `bench_*` collections into the Qdrant\n"
    "at --url and delete them at the end; point them at a server of your own, never a shared one.\n"
)


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    k = (len(ordered) - 1) * p
    low = int(k)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (k - low)


def line(label: str, values: list[float]) -> str:
    if not values:
        return f"{label:<44} n=0"
    return (
        f"{label:<44} n={len(values):<3} p50={pct(values, 0.5):8.1f} ms  p90={pct(values, 0.9):8.1f} ms  "
        f"max={max(values):8.1f} ms"
    )


def load_chunks(path: str) -> list[dict[str, Any]]:
    return [json.loads(row) for row in Path(path).read_text().splitlines() if row.strip()]


def questions() -> list[dict[str, Any]]:
    return [entry for entry in json.loads(GOLDEN.read_text())["entries"] if entry["language"] == "de"]


def as_chunk(row: dict[str, Any], score: float = 0.0) -> SimpleNamespace:
    return SimpleNamespace(
        content=row["text"],
        file_name=row["file_name"],
        page_number=row["page"],
        metadata={},
        score=score,
        chunk_id=f"{row['file_name']}#{row['page']}#{row['text'][:20]}",
    )


def cut_pdfs(args: argparse.Namespace) -> None:
    import pdfplumber

    rows = []
    for pdf_path in sorted(Path(args.pdfs).glob("*.pdf")):
        with pdfplumber.open(pdf_path) as pdf:
            for number, page in enumerate(pdf.pages, start=1):
                text = " ".join((page.extract_text() or "").split())
                for start in range(0, len(text), args.size - 400):
                    piece = text[start : start + args.size]
                    if len(piece) > 200:
                        rows.append({"file_name": pdf_path.name, "page": number, "text": piece})
    Path(args.out).write_text("\n".join(json.dumps(row, ensure_ascii=False) for row in rows))
    print(f"{len(rows)} chunks, {statistics.mean(len(r['text']) for r in rows):.0f} chars on average")


def embed_model() -> Any:
    from knowledge_layer.embedding import QUERY_EMBED_TIMEOUT_SECONDS
    from knowledge_layer.embedding import make_embed_model

    return make_embed_model(
        base_url=BASE_URL,
        model=EMBED_MODEL,
        api_key=os.environ["OPENROUTER_API_KEY"],
        embed_batch_size=64,
        timeout=QUERY_EMBED_TIMEOUT_SECONDS,
        max_retries=2,
    )


def embed_texts(args: argparse.Namespace) -> dict[str, Any]:
    path = Path(args.vectors)
    if path.exists():
        return json.loads(path.read_text())
    model = embed_model()
    chunks = load_chunks(args.chunks)
    stored = {
        "chunks": model.get_text_embedding_batch([row["text"] for row in chunks]),
        "questions": {entry["id"]: model.get_query_embedding(entry["question"]) for entry in questions()},
    }
    path.write_text(json.dumps(stored))
    return stored


async def timed_rerank(reranker: Any, query: str, chunks: list[Any], top_n: int) -> tuple[float, dict[str, Any], Any]:
    from knowledge_layer.search import timing

    started = time.perf_counter()
    with timing.search_step("bench.cross_encoder") as out:
        ranked = await reranker.rerank(query, chunks, top_n=top_n)
    return 1000 * (time.perf_counter() - started), dict(out), ranked


async def judge(query: str, chunks: list[Any], client: Any) -> tuple[float, list[Any] | None, dict[str, Any]]:
    from knowledge_layer.search import rerank

    from agent.common.openrouter import PLATFORM_FIXED

    body = PLATFORM_FIXED.apply(
        {
            "model": JUDGE_MODEL,
            "messages": [
                {"role": "system", "content": rerank._SYSTEM_PROMPT},
                {"role": "user", "content": rerank._build_user_prompt(query, chunks)},
            ],
        }
    )
    started = time.perf_counter()
    response = await client.post(
        f"{BASE_URL}/chat/completions",
        headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
        json=body,
        timeout=60,
    )
    elapsed = 1000 * (time.perf_counter() - started)
    payload = response.json()
    raw = payload["choices"][0]["message"]["content"] or ""
    scores = rerank._validated_scores(rerank._parse_scores(raw), len(chunks))
    ranked = rerank._ranked_order(chunks, scores) if scores else None
    return elapsed, ranked, payload.get("usage") or {}


def pool_for(entry: dict[str, Any], chunks: list[dict[str, Any]], vectors: dict[str, Any], size: int) -> list[Any]:
    query = vectors["questions"][entry["id"]]
    scored = [
        (sum(a * b for a, b in zip(query, vector, strict=True)), row)
        for row, vector in zip(chunks, vectors["chunks"], strict=True)
    ]
    scored.sort(key=lambda pair: -pair[0])
    return [as_chunk(row, score) for score, row in scored[:size]]


def sized_rows(chunks: list[dict[str, Any]], size: int, candidates: int) -> list[dict[str, Any]]:
    return [dict(chunks[i % len(chunks)], text=(chunks[i % len(chunks)]["text"] * 2)[:size]) for i in range(candidates)]


async def embedding_latency(entries: list[dict[str, Any]]) -> None:
    from knowledge_layer.search.query_embeddings import QueryEmbeddingCache

    model = embed_model()
    misses, hits = [], []
    for entry in entries:
        text = f"{entry['question']} {uuid.uuid4().hex[:6]}"
        started = time.perf_counter()
        await asyncio.to_thread(model.get_query_embedding, text)
        misses.append(1000 * (time.perf_counter() - started))
    print(line("query embedding, API call (cache miss)", misses))
    cache = QueryEmbeddingCache()
    cache.seed((EMBED_MODEL, "q"), [0.0])
    for _ in entries:
        started = time.perf_counter()
        cache.embed((EMBED_MODEL, "q"), lambda: [0.0])
        hits.append(1000 * (time.perf_counter() - started))
    print(line("query embedding, in-process cache hit", hits))


async def cross_encoder_sizes(entries: list[dict[str, Any]], chunks: list[dict[str, Any]], reranker: Any) -> None:
    for size, candidates in ((4000, 60), (2500, 60), (4000, 20)):
        rows = sized_rows(chunks, size, candidates)
        times, reasons, out = [], [], {}
        for entry in entries:
            random.shuffle(rows)
            elapsed, out, _ = await timed_rerank(reranker, entry["question"], [as_chunk(r) for r in rows], 60)
            times.append(elapsed)
            reasons.append(out.get("reason", "ranked"))
        failed = [r for r in reasons if r != "ranked"]
        label = f"cross-encoder {candidates} docs x {size} chars"
        print(line(label, times), f"failed={len(failed)} {set(failed) or ''}")
        print("  usage, last call:", out.get("usage"))


async def kept_alive_cross_encoder(
    entries: list[dict[str, Any]], rows: list[dict[str, Any]], model: str, client
) -> None:
    import httpx

    from agent.common.openrouter import PLATFORM_FIXED

    times = []
    for entry in entries:
        body = {"model": model, "query": entry["question"], "documents": [r["text"] for r in rows], "top_n": 60}
        started = time.perf_counter()
        try:
            response = await client.post(
                f"{BASE_URL}/rerank",
                headers={"Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}"},
                json=PLATFORM_FIXED.apply(body),
            )
            response.raise_for_status()
        except httpx.HTTPError as error:
            print("  kept-alive call failed:", type(error).__name__)
        times.append(1000 * (time.perf_counter() - started))
    print(line("cross-encoder 60x4000, kept-alive client", times))


async def remote(args: argparse.Namespace) -> None:
    import httpx
    from knowledge_layer.search.cross_encoder import CrossEncoderReranker

    entries = questions()[: args.calls]
    await embedding_latency(entries)
    chunks = load_chunks(args.chunks)
    reranker = CrossEncoderReranker(api_key=os.environ["OPENROUTER_API_KEY"], timeout_seconds=args.timeout)
    await cross_encoder_sizes(entries, chunks, reranker)
    rows = sized_rows(chunks, 4000, 60)
    async with httpx.AsyncClient(timeout=args.timeout) as client:
        await kept_alive_cross_encoder(entries, rows, reranker.model, client)
        judged, usage = [], []
        for entry in entries[: args.judge_calls]:
            elapsed, _, used = await judge(entry["question"], [as_chunk(r) for r in rows], client)
            judged.append(elapsed)
            usage.append(used)
        print(line(f"LLM rerank judge ({JUDGE_MODEL}), 60 candidates", judged))
        if usage:
            print("  judge usage, last call:", usage[-1])


def labels() -> dict[str, dict[tuple[str, int], int]]:
    clauses = json.loads(CLAUSES.read_text())
    graded: dict[str, dict[tuple[str, int], int]] = {}
    for entry in questions():
        units: dict[tuple[str, int], int] = {}
        for label in entry["relevant"]:
            clause = clauses.get(label["richtlinie"], {}).get(label["punkt"])
            if not clause:
                continue
            for page in clause["pages"]:
                key = (clause["file_name"], page)
                units[key] = max(units.get(key, 0), label["grade"])
        graded[entry["id"]] = units
    return graded


def ndcg(ranked: list[Any], gains: dict[tuple[str, int], int], k: int) -> float:
    seen: set[tuple[str, int]] = set()
    dcg = 0.0
    for position, chunk in enumerate(ranked[:k]):
        unit = (chunk.file_name, chunk.page_number)
        if unit in gains and unit not in seen:
            dcg += (2 ** gains[unit] - 1) / math.log2(position + 2)
        seen.add(unit)
    ideal = sorted(gains.values(), reverse=True)[:k]
    best = sum((2**grade - 1) / math.log2(position + 2) for position, grade in enumerate(ideal))
    return dcg / best if best else 0.0


async def rerank_quality(args: argparse.Namespace) -> None:
    import httpx
    from knowledge_layer.search.cross_encoder import CrossEncoderReranker

    chunks = load_chunks(args.chunks)
    vectors = embed_texts(args)
    present = {(row["file_name"], row["page"]) for row in chunks}
    graded = labels()
    entries = [e for e in questions() if any(unit in present for unit in graded.get(e["id"], {}))]
    reranker = CrossEncoderReranker(api_key=os.environ["OPENROUTER_API_KEY"], timeout_seconds=30.0)
    arms: dict[str, list[float]] = {"dense order": [], "cross-encoder": [], "LLM judge": []}
    latency: dict[str, list[float]] = {"cross-encoder": [], "LLM judge": []}
    async with httpx.AsyncClient() as client:
        for entry in entries:
            gains = {unit: grade for unit, grade in graded[entry["id"]].items() if unit in present}
            pool = pool_for(entry, chunks, vectors, args.pool)
            elapsed, _, ranked = await timed_rerank(reranker, entry["question"], pool, len(pool))
            judged_ms, judged, _ = await judge(entry["question"], pool, client)
            arms["dense order"].append(ndcg(pool, gains, args.k))
            if ranked:
                arms["cross-encoder"].append(ndcg(ranked, gains, args.k))
                latency["cross-encoder"].append(elapsed)
            if judged:
                arms["LLM judge"].append(ndcg(judged, gains, args.k))
                latency["LLM judge"].append(judged_ms)
            print(
                f"{entry['id']:<40} dense={arms['dense order'][-1]:.2f} "
                f"ce={arms['cross-encoder'][-1] if ranked else float('nan'):.2f} "
                f"llm={arms['LLM judge'][-1] if judged else float('nan'):.2f}"
            )
    for name, values in arms.items():
        print(f"{name:<16} nDCG@{args.k} mean={statistics.mean(values):.3f} over {len(values)} questions")
    for name, values in latency.items():
        print(line(f"{name} latency", values))


def bench_records(rows, vectors, count: int, rng: random.Random, office: str | None):
    from knowledge_layer.vector_store import ChunkRecord

    records = []
    for _ in range(count):
        index = rng.randrange(len(rows))
        noisy = [value + rng.gauss(0, 0.01) for value in vectors[index]]
        norm = math.sqrt(sum(value * value for value in noisy))
        records.append(
            ChunkRecord(
                chunk_id=str(uuid.uuid4()),
                text=rows[index]["text"],
                embedding=[value / norm for value in noisy],
                metadata={
                    "file_name": f"{rng.randrange(40)}_{rows[index]['file_name']}",
                    "page_label": str(rows[index]["page"]),
                },
            )
        )
    return records


@contextlib.contextmanager
def bench_store(args: argparse.Namespace) -> Iterator[tuple[list[str], dict[str, Any], Any]]:
    from knowledge_layer.embedding import embed_fingerprint_metadata
    from knowledge_layer.search.retriever import LlamaIndexRetriever
    from knowledge_layer.vector_store import schema
    from knowledge_layer.vector_store import store as store_module
    from knowledge_layer.vector_store import writes

    os.environ["QDRANT_URL"] = args.url
    os.environ.pop("QDRANT_API_KEY", None)
    suffix = uuid.uuid4().hex[:8]
    schema.ALIASES[schema.Physical.CORPUS] = f"bench_corpus_{suffix}"
    schema.ALIASES[schema.Physical.OFFICE] = f"bench_office_{suffix}"
    store_module.reset_store()
    store = store_module.get_store(embed_fingerprint_metadata(EMBED_MODEL, BASE_URL))
    rows = load_chunks(args.chunks)
    vectors = embed_texts(args)
    rng = random.Random(7)
    scopes = [f"proj_bench{index:02d}" for index in range(args.scopes)]
    try:
        corpus = bench_records(rows, vectors["chunks"], args.corpus, rng, None)
        store.upsert("base_corpus", corpus, writes.enrichment("base_corpus"))
        for scope in scopes:
            records = bench_records(rows, vectors["chunks"], args.per_scope, rng, OFFICE)
            store.upsert(scope, records, writes.enrichment(scope, {"organization_id": OFFICE}))
        print(f"wrote base_corpus={args.corpus} and {len(scopes)} scopes x {args.per_scope} chunks")
        yield scopes, vectors, LlamaIndexRetriever({"embed_model": EMBED_MODEL, "embed_base_url": BASE_URL})
    finally:
        client = store_module.make_client()
        for alias in (schema.ALIASES[schema.Physical.CORPUS], schema.ALIASES[schema.Physical.OFFICE]):
            name = alias + schema.FIRST_VERSION
            if client.collection_exists(name):
                client.delete_collection(name)


def qdrant(args: argparse.Namespace) -> None:
    from knowledge_layer.search import reading_as
    from knowledge_layer.vector_store import counted_round_trips
    from knowledge_layer.vector_store import round_trip_summary

    with bench_store(args) as (scopes, vectors, retriever), reading_as(OFFICE):
        retriever._initialized = True
        entries = questions()[: args.calls]
        for entry in entries:
            retriever._query_embeddings.seed((EMBED_MODEL, entry["question"]), vectors["questions"][entry["id"]])

        def one(scope: str, entry: dict[str, Any]) -> tuple[float, dict[str, Any]]:
            with counted_round_trips() as calls:
                started = time.perf_counter()
                retriever._retrieve_sync(entry["question"], scope, 60, None)
                return 1000 * (time.perf_counter() - started), round_trip_summary(calls)

        for _ in range(2):
            one("base_corpus", entries[0])
        results = [one("base_corpus", entry) for entry in entries]
        print(line("base_corpus, one hybrid search (top 60)", [r[0] for r in results]), results[-1][1])
        results = [one(scopes[0], entry) for entry in entries]
        print(line("one office scope, one hybrid search", [r[0] for r in results]), results[-1][1])

        async def fan_out(entry, width):
            return await asyncio.gather(
                *(retriever.retrieve(entry["question"], scope, 60, None) for scope in scopes[:width])
            )

        for width in sorted({1, 4, args.scopes}):
            times = []
            for entry in entries:
                with counted_round_trips() as calls:
                    started = time.perf_counter()
                    asyncio.run(fan_out(entry, width))
                    times.append(1000 * (time.perf_counter() - started))
            print(line(f"knowledge_search fan-out, {width} scopes", times), round_trip_summary(calls))
        times = []
        for entry in entries:
            with counted_round_trips() as calls:
                started = time.perf_counter()
                retriever._search_grouped_sync(entry["question"], scopes, 1, 60, {"superseded": {"$ne": True}}, None)
                times.append(1000 * (time.perf_counter() - started))
        print(line(f"web search, one grouped query over {len(scopes)} scopes", times), round_trip_summary(calls))


def quiet_patches(steps: list[tuple[str, dict[str, Any]]]) -> dict[str, Any]:
    return {
        "agent.knowledge.factory.configure_summary_db": lambda url: None,
        "agent.knowledge.norm_store.configure_norm_store": lambda url: None,
        "knowledge_layer.register._initialize_ingestor": lambda config, llm: None,
        "agent.knowledge.get_superseded_files": lambda collection: {},
        "agent.knowledge.get_superseded_ids": lambda collection: {},
        "agent.knowledge.factory.get_document_doc_classes": lambda _c, _f: {},
        "agent.knowledge.factory.get_document_display_titles": lambda _c, _f: {},
        "agent.knowledge.factory.get_document_folder_paths": lambda _c, _f: {},
        "knowledge_layer.search.timing._emit": lambda name, facts, body, *rest, **kw: steps.append((name, body)),
    }


def pipeline_config() -> Any:
    from knowledge_layer import register

    return register.KnowledgeRetrievalConfig(
        collection_name="base_corpus",
        include_base_collection=True,
        include_session_collection=False,
        generate_summary=False,
        top_k=16,
        max_chunks_per_document=5,
        rerank_candidates=60,
        reranker_provider="openrouter",
    )


def pipeline(args: argparse.Namespace) -> None:
    from unittest.mock import MagicMock
    from unittest.mock import patch

    from knowledge_layer import register
    from knowledge_layer.search import reading_as

    from agent.common.source_kinds import Shelf
    from agent.knowledge.scoping import ScopedCollection

    steps: list[tuple[str, dict[str, Any]]] = []
    config = pipeline_config()
    with bench_store(args) as (scopes, _vectors, retriever), contextlib.ExitStack() as stack:
        for target, replacement in quiet_patches(steps).items():
            stack.enter_context(patch(target, replacement))
        stack.enter_context(patch.object(register, "_get_retriever", lambda config: retriever))
        stack.enter_context(reading_as(OFFICE))
        widths = sorted({1, 4, args.scopes + 1})
        entries = questions()
        per_width = max(1, len(entries) // len(widths))
        report: dict[int, dict[str, list[float]]] = {}

        async def run() -> None:
            async with register.knowledge_retrieval(config, MagicMock()) as info:
                for slot, width in enumerate(widths):
                    scope = [ScopedCollection("base_corpus", Shelf.BASE)]
                    scope += [ScopedCollection(name, Shelf.PROJECT) for name in scopes[: width - 1]]
                    stack.enter_context(
                        patch("agent.knowledge.scoping.get_scoped_collections_from_context", lambda s=scope: s)
                    )
                    table = report.setdefault(width, {})
                    for entry in entries[slot * per_width : (slot + 1) * per_width][: args.calls]:
                        steps.clear()
                        started = time.perf_counter()
                        await info.single_fn(info.input_schema(query=entry["question"]))
                        table.setdefault("total", []).append(1000 * (time.perf_counter() - started))
                        for name, body in _critical(steps).items():
                            table.setdefault(name, []).append(body)

        asyncio.run(run())
    for width, table in report.items():
        print(f"\nknowledge_search over {width} collection(s)")
        for name, values in sorted(table.items(), key=lambda item: -pct(item[1], 0.5)):
            print(line(f"  {name}", values))


def _critical(steps: list[tuple[str, dict[str, Any]]]) -> dict[str, float]:
    longest: dict[str, float] = {}
    for name, body in steps:
        longest[name] = max(longest.get(name, 0.0), float(body.get("ms", 0.0)))
        if name == "search.embed":
            longest[f"search.embed[{body.get('cache')}]"] = max(
                longest.get(f"search.embed[{body.get('cache')}]", 0.0), body["ms"]
            )
        if name == "search.cross_encoder" and body.get("reason"):
            longest[f"search.cross_encoder[failed:{body['reason']}]"] = body["ms"]
        if body.get("qdrant_calls"):
            longest[f"{name}.qdrant_calls"] = longest.get(f"{name}.qdrant_calls", 0.0) + body["qdrant_calls"]
    return longest


def main() -> None:
    parser = argparse.ArgumentParser(
        description=USAGE_DESCRIPTION, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    commands = parser.add_subparsers(dest="command", required=True)
    cut = commands.add_parser("chunks")
    cut.add_argument("--pdfs", required=True)
    cut.add_argument("--out", required=True)
    cut.add_argument("--size", type=int, default=4000)
    far = commands.add_parser("remote")
    far.add_argument("--chunks", required=True)
    far.add_argument("--calls", type=int, default=15)
    far.add_argument("--judge-calls", type=int, default=5)
    far.add_argument("--timeout", type=float, default=30.0)
    quality = commands.add_parser("rerank-quality")
    quality.add_argument("--chunks", required=True)
    quality.add_argument("--vectors", required=True)
    quality.add_argument("--pool", type=int, default=60)
    quality.add_argument("--k", type=int, default=5)
    local = commands.add_parser("qdrant")
    local.add_argument("--chunks", required=True)
    local.add_argument("--vectors", required=True)
    local.add_argument("--url", required=True)
    local.add_argument("--scopes", type=int, default=33)
    local.add_argument("--per-scope", type=int, default=300)
    local.add_argument("--corpus", type=int, default=6000)
    local.add_argument("--calls", type=int, default=20)
    whole = commands.add_parser("pipeline")
    for action in local._actions[1:]:
        whole._add_action(action)
    args = parser.parse_args()
    if args.command == "chunks":
        cut_pdfs(args)
    elif args.command == "remote":
        asyncio.run(remote(args))
    elif args.command == "rerank-quality":
        asyncio.run(rerank_quality(args))
    elif args.command == "pipeline":
        pipeline(args)
    else:
        qdrant(args)


if __name__ == "__main__":
    main()
