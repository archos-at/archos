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
from scripts.drawing_reading_eval import gate  # noqa: E402
from scripts.drawing_reading_eval import labels  # noqa: E402
from scripts.drawing_reading_eval import pictures  # noqa: E402
from scripts.drawing_reading_eval import source  # noqa: E402
from scripts.drawing_reading_eval import stored  # noqa: E402
from scripts.drawing_reading_eval.report import Replay  # noqa: E402
from scripts.drawing_reading_eval.report import render  # noqa: E402
from scripts.drawing_reading_eval.scoring import PROD  # noqa: E402
from scripts.drawing_reading_eval.scoring import PageReads  # noqa: E402

READING_MODEL = source.string_constant(source.MODEL, "DEFAULT_READING_MODEL")
MODELS = {"luna": READING_MODEL, "terra": "openai/gpt-6.1-terra"}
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
    parser.add_argument(
        "--replay",
        action="store_true",
        help="replay the gate of this checkout on every labelled page and read what it reads (needs --documents)",
    )
    parser.add_argument(
        "--looking-from",
        type=float,
        default=gate.NEEDS_LOOKING_FROM,
        help="the Look likelihood the replayed gate describes from",
    )
    parser.add_argument(
        "--picture-kinds",
        nargs="*",
        default=list(gate.PICTURE_KINDS),
        help="the kinds the replayed gate describes whatever Look's likelihood",
    )
    parser.add_argument("--report", type=Path, help="re-render a results.json, no model")
    return parser.parse_args()


def _cached(path: Path, make: Any) -> Any:
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    made = make()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(made, ensure_ascii=False, indent=1), encoding="utf-8")
    return made


def _fresh(asker: ask.Asker, model: str, document: Path, number: int, reading: str, lettered: bool) -> dict[str, Any]:
    jpeg = pictures.page_jpeg(document, number)
    try:
        with asker.tab() as spent:
            if reading == "transcribe":
                made = {"reading": reading, "transcript": ask.transcribe(asker, model, jpeg)}
            else:
                made = {
                    "reading": "describe",
                    "lettered": lettered,
                    "depiction": ask.describe(asker, model, jpeg, lettered),
                }
        return made | {"calls": spent.calls, "cost_usd": spent.cost_usd}
    except FAILURES as error:
        return {"error": f"{type(error).__name__}: {error}"}


def _read(
    args: argparse.Namespace, asker: ask.Asker, name: str, model: str, reads: PageReads, reading: str
) -> dict[str, Any]:
    page = reads.page
    target = args.out / "reads" / name / f"{page.doc}_p{page.page}_{reading}.json"
    document = pictures.document(args.documents, page.doc)
    made = _cached(target, lambda: _fresh(asker, model, document, page.page, reading, stored.lettered(reads.own)))
    if "error" in made:
        target.unlink()
        return made | {"error": f"{name} {page.short}: {made['error']}"}
    return made | {"text": stored.read_text(made.get("depiction"), made.get("transcript"), stored.lettered(reads.own))}


def _ask_all(args: argparse.Namespace, asker: ask.Asker, models: dict[str, str], pages: list[PageReads]) -> list[str]:
    errors: list[str] = []
    jobs = [(name, reads) for name in models for reads in pages if reads.page.picture_facts]

    def one(job: tuple[str, PageReads]) -> None:
        name, reads = job
        reading = "transcribe" if reads.look.get("reading") == "transcribe" else "describe"
        made = _read(args, asker, name, models[name], reads, reading)
        reads.texts[name] = made.get("text")
        if "error" in made:
            errors.append(made["error"])

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(one, jobs))
    return errors


def _prod_name(models: dict[str, str]) -> str:
    named = next((name for name, model in models.items() if model == READING_MODEL), None)
    if named is None:
        raise SystemExit(f"--replay needs {READING_MODEL}, the model prod reads with, among --model")
    return named


def _look(asker: ask.Asker, jpeg: bytes) -> dict[str, Any]:
    with asker.tab() as spent:
        answers = ask.look(asker, ask.DECISION_MODEL, jpeg)
    return {"answers": answers, "cost_usd": spent.cost_usd}


def _replay_all(
    args: argparse.Namespace, asker: ask.Asker, pages: list[PageReads], rows: dict[str, Any]
) -> tuple[dict[str, Replay], list[str]]:
    policy = gate.Policy(args.looking_from, tuple(args.picture_kinds))
    replays: dict[str, Replay] = {}
    errors: list[str] = []

    def one(reads: PageReads) -> None:
        page = reads.page
        looked: dict[str, Any] = {}

        def ask_look(jpeg: bytes) -> dict[str, Any]:
            looked.update(_cached(args.out / "looks" / f"{page.doc}_p{page.page}.json", lambda: _look(asker, jpeg)))
            return looked["answers"]

        try:
            document = pictures.document(args.documents, page.doc)
            replayed = gate.replay(rows.get(page.key), document, page.page, ask_look, policy)
        except FAILURES as error:
            errors.append(f"replay of {page.short}: {type(error).__name__}: {error}")
            return
        replays[page.key] = Replay(replayed.look, replayed.why, replayed.looked, float(looked.get("cost_usd") or 0.0))

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(one, pages))
    return replays, errors


def _after(
    args: argparse.Namespace,
    asker: ask.Asker,
    models: dict[str, str],
    pages: list[PageReads],
    replays: dict[str, Replay],
) -> tuple[list[PageReads], list[str]]:
    prod_name = _prod_name(models)
    after: dict[str, PageReads] = {}
    errors: list[str] = []

    def one(reads: PageReads) -> None:
        replay = replays.get(reads.page.key)
        if replay is None:
            return
        reading = replay.look.get("reading") or "none"
        texts: dict[str, str | None] = {PROD: None} | {name: None for name in models if name != prod_name}
        if reading != "none":
            prod_read = _read(args, asker, prod_name, models[prod_name], reads, reading)
            unchanged = reads.unread is None and reads.look.get("reading") == reading
            texts[PROD] = reads.texts[PROD] if unchanged else prod_read.get("text")
            replay.cost[prod_name] = float(prod_read.get("cost_usd") or 0.0)
            errors.extend([prod_read["error"]] if "error" in prod_read else [])
            for name in texts.keys() - {PROD}:
                made = _read(args, asker, name, models[name], reads, reading) if reading == "describe" else prod_read
                texts[name] = made.get("text") if reading == "describe" else texts[PROD]
                replay.cost[name] = float(made.get("cost_usd") or 0.0)
                errors.extend([made["error"]] if "error" in made and made is not prod_read else [])
        unread = gate.unread(replay.look, gate.Policy(args.looking_from, tuple(args.picture_kinds)))
        after[reads.page.key] = PageReads(reads.page, reads.own, replay.look, unread, texts)

    with ThreadPoolExecutor(args.workers) as pool:
        list(pool.map(one, pages))
    return [after[reads.page.key] for reads in pages if reads.page.key in after], errors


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
        target = args.out / "judged" / f"{reads.page.doc}_p{reads.page.page}_{digest}.json"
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


def _page_reads_of(saved: list[dict[str, Any]]) -> list[PageReads]:
    by_key = {page.key: page for page in labels.load()}
    return [
        PageReads(by_key[item["key"]], item["own"], item["look"], item["unread"], item["texts"], item["judged"])
        for item in saved
    ]


def _saved(all_reads: list[PageReads]) -> list[dict[str, Any]]:
    return [
        {
            "key": reads.page.key,
            "own": reads.own,
            "look": reads.look,
            "unread": reads.unread,
            "texts": reads.texts,
            "judged": reads.judged,
        }
        for reads in all_reads
    ]


def _rerender(path: Path) -> int:
    results = json.loads(path.read_text(encoding="utf-8"))
    after = _page_reads_of(results["after"]) if results.get("after") else None
    replays = {key: Replay(**replay) for key, replay in (results.get("replays") or {}).items()}
    print(render(_page_reads_of(results["pages"]), list(results["meta"]["models"]), results["meta"], after, replays))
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
    if args.replay and not args.documents:
        raise SystemExit("--replay needs --documents")
    asker = ask.Asker(key, args.max_cost)
    errors = _ask_all(args, asker, models, pages) if args.documents else ["no --documents: no model asked"]
    errors += _judge_all(args, asker, [PROD, *models], pages)
    after: list[PageReads] | None = None
    replays: dict[str, Replay] = {}
    if args.replay:
        replays, replay_errors = _replay_all(args, asker, pages, rows)
        after, after_errors = _after(args, asker, models, pages, replays)
        errors += replay_errors + after_errors
        errors += _judge_all(args, asker, [PROD, *models], after)
    meta = {
        "models": models,
        "judge": args.judge,
        "stored": source_name,
        "looking_from": args.looking_from,
        "picture_kinds": args.picture_kinds,
        "prod": _prod_name(models) if args.replay else None,
        "errors": errors,
        "spend": {model: vars(spent) for model, spent in asker.spend.items()},
    }
    results = {
        "meta": meta,
        "pages": _saved(pages),
        "after": _saved(after) if after is not None else None,
        "replays": {key: vars(replay) for key, replay in replays.items()},
    }
    (args.out / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
    report = render(pages, list(models), meta, after, replays)
    (args.out / "report.md").write_text(report, encoding="utf-8")
    print(report)
    print(f"\nwritten to {args.out}")
    return 3 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
