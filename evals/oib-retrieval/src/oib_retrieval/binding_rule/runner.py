from __future__ import annotations

import argparse
import json
import logging
import os
import re
import sys
from collections.abc import Sequence
from datetime import date
from pathlib import Path
from typing import Any

from oib_retrieval import metrics
from oib_retrieval.binding_rule import corpus
from oib_retrieval.binding_rule import questions as labelled
from oib_retrieval.binding_rule import search
from oib_retrieval.binding_rule.questions import Question
from oib_retrieval.binding_rule.search import Ranking
from oib_retrieval.qdrant_parity import stores
from oib_retrieval.qdrant_parity.vectors import Embedder

CACHE = Path(__file__).resolve().parents[3] / ".cache" / "binding_rule"
WRITER = Path(__file__).resolve().parents[5] / "packages" / "knowledge-layer" / "testing"


SHOWN = 6


def report(
    asked: Sequence[Question],
    ranked: Sequence[Ranking],
    changes: frozenset[str],
    marks: dict[str, str] | None = None,
    titles: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    return [
        {
            "id": question.id,
            "kind": question.kind,
            "site": question.site,
            "query": question.query,
            "pool_rank": labelled.first_rank(ranking.pool, question.answers),
            "rank": labelled.first_rank(ranking.answer, question.answers),
            "change_rank": labelled.first_rank(ranking.answer, changes),
            "answer": ranking.answer,
            "shown_marks": [marks.get(chunk) for chunk in ranking.answer_ids[:SHOWN]] if marks else None,
            "other_guideline": _other_guideline(question.query, ranking.answer_ids, titles or {}),
        }
        for question, ranking in zip(asked, ranked, strict=True)
    ]


_GUIDELINE = re.compile(
    r"\b(?:oib(?:\s*-?\s*(?:rl|richtlinie))?|richtlinie|rl)\s*[-]?\s*(\d+(?:\.\d+)*)\b",
    re.IGNORECASE,
)


def _families(text: str) -> frozenset[str]:
    return frozenset(match.split(".")[0] for match in _GUIDELINE.findall(text))


def _other_guideline(query: str, chunks: Sequence[str], titles: dict[str, str]) -> bool | None:
    asked = _families(query)
    if not asked or not titles:
        return None
    named = (_families(titles[chunk]) for chunk in chunks if chunk in titles)
    return any(families and not families & asked for families in named)


def _shown_share(rows: Sequence[dict[str, Any]], state: str) -> float | None:
    shares = [row["shown_marks"].count(state) / SHOWN for row in rows if row.get("shown_marks") is not None]
    return metrics.mean(shares) if shares else None


def _other_share(rows: Sequence[dict[str, Any]]) -> float | None:
    naming = [float(row["other_guideline"]) for row in rows if row.get("other_guideline") is not None]
    return metrics.mean(naming) if naming else None


def _change_above(row: dict[str, Any]) -> bool:
    change, rank = row.get("change_rank"), row["rank"]
    return row["kind"] != "change" and change is not None and (rank is None or change < rank)


def summary(rows: Sequence[dict[str, Any]]) -> dict[str, float | None]:
    ranks = [row["rank"] for row in rows]
    return {
        "questions": len(rows),
        "in_pool": metrics.mean([float(row["pool_rank"] is not None) for row in rows]),
        "hit@3": metrics.mean([float(rank is not None and rank <= 3) for rank in ranks]),
        "hit@6": metrics.mean([float(rank is not None and rank <= 6) for rank in ranks]),
        "mrr": metrics.mean([1.0 / rank if rank else 0.0 for rank in ranks]),
        "change_above": metrics.mean([float(_change_above(row)) for row in rows]),
        "content@6": _shown_share(rows, "content"),
        "unchanged@6": _shown_share(rows, "unchanged"),
        "other_guideline": _other_share(rows),
    }


def _share(value: float | None) -> str:
    return "–" if value is None else f"{value:.2f}"


def render(rows: Sequence[dict[str, Any]]) -> str:
    lines = [
        "| questions | n | in pool | hit@3 | hit@6 | MRR | change document above "
        "| content-marked in top 6 | unmarked in top 6 | another guideline |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    for kind in labelled.KINDS:
        of_kind = [row for row in rows if row["kind"] == kind]
        if not of_kind:
            continue
        numbers = summary(of_kind)
        lines.append(
            f"| {kind} | {numbers['questions']} | {numbers['in_pool']:.2f} | {numbers['hit@3']:.2f} "
            f"| {numbers['hit@6']:.2f} | {numbers['mrr']:.3f} | {numbers['change_above']:.2f} "
            f"| {_share(numbers['content@6'])} | {_share(numbers['unchanged@6'])} "
            f"| {_share(numbers['other_guideline'])} |"
        )
    return "\n".join(lines)


def run(arguments: argparse.Namespace) -> list[dict[str, Any]]:
    fixture = labelled.load()
    asked = labelled.questions(fixture)
    changed = labelled.change_documents(fixture)
    files = [
        *corpus.law_files(arguments.passages),
        *corpus.change_files(arguments.passages, changed),
        *corpus.project_files(labelled.project_passages(fixture)),
    ]
    embedder = Embedder(arguments.embedder, CACHE)
    texts = [passage.embedded for file in files for passage in file.passages]
    vectors = dict(zip(texts, embedder.embed("passage", texts).tolist(), strict=True))
    identity = stores.identity(embedder.model, embedder.base_url)
    queries = list(dict.fromkeys(expanded for question in asked for expanded in _spellings(question.query)))
    with stores.isolated_qdrant(arguments.qdrant_url):
        corpus.write(files, vectors, identity)
        stores.wait_until_indexed()
        retriever = stores.retriever(embedder.model, embedder.base_url, queries, embedder.embed("query", queries))
        engine = search.engine(
            retriever, corpus.keys_by_chunk(files), top_k=arguments.top_k, reranks=not arguments.no_rerank
        )
        changes = frozenset(labelled.change_key(name) for name in changed)
        with corpus.known_documents(files):
            ranked = search.rankings(engine, asked, arguments.on)
            return report(asked, ranked, changes, corpus.marks_by_chunk(files), corpus.titles_by_chunk(files))


def _spellings(query: str) -> tuple[str, str]:
    from agent.common.query_expansion import augmented_query

    return query, augmented_query(query)


def main() -> None:
    parser = argparse.ArgumentParser(description="Does a plain question return the binding rule first?")
    parser.add_argument("--passages", type=Path, required=True, help="the released texts as the file service cut them")
    parser.add_argument("--qdrant-url", default=os.environ.get("QDRANT_TEST_URL", "http://127.0.0.1:6333"))
    parser.add_argument("--embedder", choices=("production", "hashed"), default="production")
    parser.add_argument("--no-rerank", action="store_true")
    parser.add_argument("--top-k", type=int, default=16)
    parser.add_argument("--on", type=date.fromisoformat, default=date.today())
    parser.add_argument("--out", type=Path)
    arguments = parser.parse_args()
    logging.basicConfig(level=logging.WARNING)
    sys.path.insert(0, str(WRITER))
    rows = run(arguments)
    if arguments.out:
        arguments.out.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    for row in rows:
        print(
            f"{row['kind']:14} {row['site']} {row['id']:28} pool={row['pool_rank'] or '-':>3} "
            f"rank={row['rank'] or '-':>3} change={row['change_rank'] or '-'}"
        )
    print()
    print(render(rows))


if __name__ == "__main__":
    main()
