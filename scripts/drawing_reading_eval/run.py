#!/usr/bin/env python3

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import httpx

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT))

from scripts.drawing_reading_eval import ask  # noqa: E402
from scripts.drawing_reading_eval import labels  # noqa: E402
from scripts.drawing_reading_eval import pictures  # noqa: E402
from scripts.drawing_reading_eval import stored  # noqa: E402
from scripts.drawing_reading_eval.report import render  # noqa: E402
from scripts.drawing_reading_eval.scoring import PROD  # noqa: E402
from scripts.drawing_reading_eval.scoring import PageReads  # noqa: E402

MODELS = {"luna": "openai/gpt-6-luna", "terra": "openai/gpt-6.1-terra"}
JUDGE = "anthropic/claude-sonnet-5.5"
DEFAULT_MAX_COST = 10.0
FAILURES = (RuntimeError, ValueError, KeyError, httpx.HTTPError)


def _arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Drawing-reading eval: picture facts in stored reads and in fresh reads, against hand labels"
    )
    parser.add_argument("--out", type=Path, default=Path("/tmp/drawing_reading_eval") / time.strftime("%Y%m%d-%H%M%S"))
    parser.add_argument("--stored", type=Path, help="stored.jsonl of an earlier --fetch")
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="read the stored pages from the files database (KUBECONFIG names the cluster)",
    )
    parser.add_argument("--kubectl", default=os.environ.get("KUBECTL", "kubectl"))
    parser.add_argument("--pod", metavar="NAMESPACE/POD", help="the Postgres pod --fetch reads from")
    parser.add_argument(
        "--documents", type=Path, help="a folder holding each labelled document as <id>/<file> or <id>.<ext>"
    )
    parser.add_argument(
        "--model", action="append", default=[], metavar="NAME=MODEL", help="a model to ask; default luna and terra"
    )
    parser.add_argument("--judge", default=JUDGE)
    parser.add_argument("--key-file", type=Path, help="a file with an OPENROUTER_API_KEY= or OPENROUTER_KEY= line")
    parser.add_argument("--max-cost", type=float, default=DEFAULT_MAX_COST)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--only", nargs="*", default=[], help="document id prefixes")
    parser.add_argument("--report", type=Path, help="re-render a results.json, no model")
    return parser.parse_args()


def _cached(path: Path, make: Any) -> Any:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    made = make()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding="utf-8")
    return made


def _fresh(
    asker: ask.Asker, model: str, document: Path, page: labels.Page, row: dict[str, Any] | None, lettered: bool
) -> dict[str, Any]:
    jpeg = pictures.page_jpeg(document, page.page)
    transcribing = ((row or {}).get("read") or {}).get("look", {}).get("reading") == "transcribe"
    try:
        if transcribing:
            return {"reading": "transcribe", "transcript": ask.transcribe(asker, model, jpeg)}
        return {"reading": "describe", "lettered": lettered, "depiction": ask.describe(asker, model, jpeg, lettered)}
    except FAILURES as error:
        return {"error": f"{type(error).__name__}: {error}"}


def _ask_all(
    args: argparse.Namespace, asker: ask.Asker, models: dict[str, str], pages: list[PageReads], rows: dict[str, Any]
) -> list[str]:
    errors: list[str] = []
    jobs = [(name, reads) for name in models for reads in pages if reads.page.picture_facts]

    def one(job: tuple[str, PageReads]) -> None:
        name, reads = job
        page = reads.page
        target = args.out / "reads" / name / f"{page.doc}_p{page.page}.json"
        made = _cached(
            target,
            lambda: _fresh(
                asker,
                models[name],
                pictures.document(args.documents, page.doc),
                page,
                rows.get(page.key),
                stored.lettered(reads.own),
            ),
        )
        if "error" in made:
            target.unlink()
            errors.append(f"{name} {page.short}: {made['error']}")
            reads.texts[name] = None
            return
        reads.texts[name] = stored.read_text(made.get("depiction"), made.get("transcript"), stored.lettered(reads.own))

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(one, jobs))
    return errors


def _judge_all(args: argparse.Namespace, asker: ask.Asker, systems: list[str], pages: list[PageReads]) -> list[str]:
    errors: list[str] = []
    jobs = [
        (system, reads)
        for system in systems
        for reads in pages
        if reads.texts.get(system) and any(fact.judged for fact in reads.page.facts)
    ]

    def one(job: tuple[str, PageReads]) -> None:
        system, reads = job
        claims = {fact.id: fact.claim for fact in reads.page.facts if fact.judged}
        text = reads.texts[system] or ""
        digest = hashlib.sha256(
            json.dumps([args.judge, ask.JUDGE_INSTRUCTIONS, text, claims], ensure_ascii=False).encode()
        ).hexdigest()[:16]
        target = args.out / "judged" / system / f"{reads.page.doc}_p{reads.page.page}_{digest}.json"
        try:
            reads.judged[system] = _cached(target, lambda: ask.judge(asker, args.judge, text, claims))
        except FAILURES as error:
            errors.append(f"judge of {system} {reads.page.short}: {type(error).__name__}: {error}")

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(one, jobs))
    return errors


def _stored_rows(args: argparse.Namespace, pages: list[labels.Page]) -> tuple[dict[str, Any], str]:
    if args.fetch:
        if not args.pod or "/" not in args.pod:
            raise SystemExit("--fetch needs --pod NAMESPACE/POD")
        namespace, pod = args.pod.split("/", 1)
        rows = stored.fetch((page.doc for page in pages), args.kubectl, namespace, pod)
        target = args.out / "stored.jsonl"
        target.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")
        return stored.load(target), f"files database, fetched {time.strftime('%Y-%m-%d %H:%M')}"
    if args.stored is None:
        raise SystemExit("name the stored reads: --fetch or --stored <stored.jsonl>")
    return stored.load(args.stored), str(args.stored)


def _page_reads(page: labels.Page, row: dict[str, Any] | None) -> PageReads:
    read = (row or {}).get("read") or {}
    own = stored.own_text(row) if row else ""
    text = stored.read_text(read.get("depiction"), read.get("transcript"), stored.lettered(own))
    return PageReads(page, own, read.get("look") or {}, stored.unread_because(row), {PROD: text or None})


def _rerender(path: Path) -> int:
    results = json.loads(path.read_text(encoding="utf-8"))
    by_key = {page.key: page for page in labels.load()}
    pages = [
        PageReads(by_key[item["key"]], item["own"], item["look"], item["unread"], item["texts"], item["judged"])
        for item in results["pages"]
    ]
    print(render(pages, list(results["meta"]["models"]), results["meta"]))
    return 0


def main() -> int:
    args = _arguments()
    if args.report:
        return _rerender(args.report)
    key = ask.key_from(args.key_file)
    if key is None:
        print("SKIPPED: no OpenRouter key (OPENROUTER_API_KEY, or --key-file)")
        return 2
    models = dict(item.split("=", 1) for item in args.model) or MODELS
    chosen = [page for page in labels.load() if not args.only or page.doc.startswith(tuple(args.only))]
    args.out.mkdir(parents=True, exist_ok=True)
    rows, source_name = _stored_rows(args, chosen)
    pages = [_page_reads(page, rows.get(page.key)) for page in chosen]
    asker = ask.Asker(key, args.max_cost)
    errors = _ask_all(args, asker, models, pages, rows) if args.documents else ["no --documents: no model asked"]
    errors += _judge_all(args, asker, [PROD, *models], pages)
    meta = {
        "models": models,
        "judge": args.judge,
        "stored": source_name,
        "errors": errors,
        "spend": {model: vars(spent) for model, spent in asker.spend.items()},
    }
    results = {
        "meta": meta,
        "pages": [
            {
                "key": reads.page.key,
                "own": reads.own,
                "look": reads.look,
                "unread": reads.unread,
                "texts": reads.texts,
                "judged": reads.judged,
            }
            for reads in pages
        ],
    }
    (args.out / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    report = render(pages, list(models), meta)
    (args.out / "report.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"\nwritten to {args.out}")
    return 3 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
