#!/usr/bin/env python3

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import sys
from collections import Counter
from collections import defaultdict
from collections.abc import Awaitable
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "apps" / "agent-host" / "src"))

RIGHT = "right"
SEED = 1
UNREACHABLE_IN_A_ROW = 5
Case = dict[str, Any]
Ask = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]


class EvalUnreachable(RuntimeError): ...


def kind_of(case: Case) -> str:
    return case["mistake"] or RIGHT


def sample(cases: list[Case], each: int | None) -> list[Case]:
    """Every hand-written case, up to `each` derived ones of a mistake, and the released version of their entries."""
    if each is None:
        return cases
    pick = random.Random(SEED)
    by_mistake: dict[str, list[Case]] = defaultdict(list)
    hand_written = [case for case in cases if case["handWritten"]]
    for case in cases:
        if case["handWritten"]:
            continue
        by_mistake[kind_of(case)].append(case)
    wrong = [
        case
        for mistake, found in sorted(by_mistake.items())
        if mistake != RIGHT
        for case in pick.sample(found, min(each, len(found)))
    ]
    entries = {case["entry"]["id"] for case in wrong}
    return [case for case in by_mistake[RIGHT] if case["entry"]["id"] in entries] + wrong + hand_written


def share(part: int, whole: int) -> float | None:
    return round(part / whole, 3) if whole else None


def score(rows: list[dict[str, Any]]) -> dict[str, Any]:
    read = [row for row in rows if row["verdict"]]
    right = [row for row in read if row["kind"] == RIGHT]
    wrong = [row for row in read if row["kind"] != RIGHT]
    blocked = [row for row in right if row["verdict"] == "doubt"]
    passed = {row["id"] for row in right if row["verdict"] == "follows"}
    caught = [row for row in wrong if row["verdict"] == "doubt"]
    telling = [row for row in wrong if row["id"] in passed]
    mistakes = {}
    for kind in sorted({row["kind"] for row in wrong}):
        of_kind = [row for row in wrong if row["kind"] == kind]
        found = sum(row["verdict"] == "doubt" for row in of_kind)
        mistakes[kind] = {"wrong": len(of_kind), "caught": found, "missed": len(of_kind) - found}
    return {
        "not_read": len(rows) - len(read),
        "right": {"read": len(right), "blocked": len(blocked), "share": share(len(blocked), len(right))},
        "wrong": {"read": len(wrong), "caught": len(caught), "share": share(len(caught), len(wrong))},
        "wrong_where_the_right_one_passed": {
            "read": len(telling),
            "caught": sum(row["verdict"] == "doubt" for row in telling),
        },
        "mistakes": mistakes,
        "why_right_ones_were_blocked": dict(
            Counter(f"{doubt['claim']}: {doubt['kind']}" for row in blocked for doubt in row["doubts"]).most_common()
        ),
    }


def group_lines(title: str, result: dict[str, Any], rows: list[dict[str, Any]]) -> list[str]:
    right, wrong = result["right"], result["wrong"]
    telling = result["wrong_where_the_right_one_passed"]
    return [
        f"## {title}",
        "",
        f"Wrong entries caught: {wrong['caught']} of {wrong['read']}",
        f"Of those whose right version passed: {telling['caught']} of {telling['read']}",
        f"Right entries blocked: {right['blocked']} of {right['read']}",
        f"No reading came about: {result['not_read']}",
        "",
        "| mistake | wrong | caught | missed |",
        "|---|---|---|---|",
        *(f"| {kind} | {n['wrong']} | {n['caught']} | {n['missed']} |" for kind, n in result["mistakes"].items()),
        "",
        "Missed:",
        *(f"- {row['kind']}: {row['id']}" for row in rows if row["kind"] != RIGHT and row["verdict"] == "follows"),
        "",
        "Why right entries were blocked:",
        *(f"- {why}: {times}" for why, times in result["why_right_ones_were_blocked"].items()),
        "",
        *(
            f"- {row['id']} | {doubt['claim']} | {doubt['kind']} | {doubt['detail']}"
            for row in rows
            if row["kind"] == RIGHT
            for doubt in row["doubts"]
        ),
        "",
    ]


def summary(report: dict[str, Any]) -> str:
    rows = report["rows"]
    lines = [
        f"# Second reader, {report['date']} ({report['model']})",
        "",
        f"Released entries that go to a person before the reader, their quotes being too short: {report['too_short']}",
        "",
        *group_lines(
            "Written by hand: the quote is right, the statement is not",
            report["hand_written"],
            [row for row in rows if row["hand_written"] and not row["unseen"]],
        ),
        *group_lines(
            "Written by hand after the reader was adjusted", report["unseen"], [row for row in rows if row["unseen"]]
        ),
        *group_lines(
            "Released entries, one value changed", report["score"], [row for row in rows if not row["hand_written"]]
        ),
    ]
    return "\n".join(lines)


async def read_all(cases: list[Case], ask: Ask, at_once: int) -> tuple[list[dict[str, Any]], str | None]:
    gate = asyncio.Semaphore(at_once)
    failures = 0
    model: str | None = None

    async def read(case: Case) -> dict[str, Any]:
        nonlocal failures, model
        async with gate:
            if failures >= UNREACHABLE_IN_A_ROW:
                raise EvalUnreachable(f"{failures} calls in a row brought no reading")
            answer = await ask({"entry": case["entry"], "sources": case["sources"], "request_id": "eval"})
        failures = 0 if answer["verdict"] else failures + 1
        model = model or answer["model"]
        return {
            "id": case["entry"]["id"],
            "kind": kind_of(case),
            "hand_written": case["handWritten"],
            "unseen": case["unseen"],
            "verdict": answer["verdict"],
            "doubts": answer["doubts"],
            "error": answer["error"],
        }

    return await asyncio.gather(*(read(case) for case in cases)), model


async def run_eval(cases: list[Case], at_once: int) -> tuple[list[dict[str, Any]], str | None]:
    from fastapi import APIRouter
    from fastapi import FastAPI
    from httpx import ASGITransport
    from httpx import AsyncClient

    from agent_host.routes.source_reading import add_source_reading_routes

    router = APIRouter()
    add_source_reading_routes(router)
    app = FastAPI()
    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://eval", timeout=None) as client:

        async def ask(body: dict[str, Any]) -> dict[str, Any]:
            response = await client.post("/v1/source-reading", json=body)
            response.raise_for_status()
            return response.json()

        return await read_all(cases, ask, at_once)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Second-reader eval: wrong entries it catches, released entries it blocks."
    )
    parser.add_argument("cases", type=Path, help="What scripts/source-reading-cases.ts wrote.")
    parser.add_argument("--each", type=int, default=None, help="At most this many cases of every mistake.")
    parser.add_argument("--at-once", type=int, default=6)
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "tmp" / f"source_reading_{date.today()}.json")
    args = parser.parse_args(argv)
    if not os.environ.get("OPENROUTER_API_KEY"):
        print("source_reading_eval: set OPENROUTER_API_KEY; nothing to measure.")
        return 2
    made = json.loads(args.cases.read_text(encoding="utf-8"))
    try:
        rows, model = asyncio.run(run_eval(sample(made["cases"], args.each), args.at_once))
    except EvalUnreachable as exc:
        print(f"source_reading_eval: the model did not answer ({exc}). No report written.")
        return 1
    report = {
        "date": date.today().isoformat(),
        "model": model,
        "too_short": len(made["tooShort"]),
        "score": score([row for row in rows if not row["hand_written"]]),
        "hand_written": score([row for row in rows if row["hand_written"] and not row["unseen"]]),
        "unseen": score([row for row in rows if row["unseen"]]),
        "rows": rows,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(summary(report))
    print(f"\nwrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
