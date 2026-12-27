from __future__ import annotations

import math
from collections import Counter
from collections.abc import Callable
from collections.abc import Iterable
from itertools import islice
from typing import Any

Run = dict[str, Any]
SOLVED_AFTER_DROP = 1


def mean(values: Iterable[float]) -> float:
    listed = list(values)
    return sum(listed) / len(listed) if listed else 0.0


def by_task(runs: list[Run]) -> dict[str, list[Run]]:
    grouped: dict[str, list[Run]] = {}
    for run in runs:
        grouped.setdefault(run["task"], []).append(run)
    return grouped


def solved(runs: list[Run]) -> int:
    return sum(run["verdict"]["solved"] for run in runs)


def margin(share: float, count: int) -> float:
    return 1.96 * math.sqrt(share * (1 - share) / count) if count else 0.0


def call_count(run: Run) -> int:
    return len(run["calls"])


def lookup_calls(run: Run) -> int:
    return sum(call["lookup"] for call in run["calls"])


def rounds(run: Run) -> list[list[dict[str, Any]]]:
    remaining = iter(run["calls"])
    asked = [len(message["tool_calls"]) for message in run["messages"] if message.get("tool_calls")]
    return [list(islice(remaining, count)) for count in asked]


def round_count(run: Run) -> int:
    return len(rounds(run))


def only_looks_up(calls: list[dict[str, Any]]) -> bool:
    return all(call["lookup"] for call in calls)


def rounds_summary(runs: list[Run]) -> dict[str, float]:
    taken = [calls for run in runs for calls in rounds(run)]
    return {
        "rounds": round(len(taken) / len(runs), 1),
        "calls_per_round": round(mean(map(len, taken)), 2),
        "rounds_with_one_call": round(mean(len(calls) == 1 for calls in taken), 3),
        "rounds_only_lookups": round(mean(map(only_looks_up, taken)), 3),
    }


def summary(runs: list[Run]) -> dict[str, Any]:
    share = solved(runs) / len(runs)
    right = [run for run in runs if run["verdict"]["solved"]]
    characters = sum(call["characters"] for run in runs for call in run["calls"])
    looked_up = sum(call["characters"] for run in runs for call in run["calls"] if call["lookup"])
    return {
        "runs": len(runs),
        "solved": solved(runs),
        "share": round(share, 3),
        "margin": round(margin(share, len(runs)), 3),
        "wrong_claims": sum(run["verdict"]["wrong_claim"] for run in runs),
        **rounds_summary(runs),
        "calls": round(mean(len(run["calls"]) for run in runs), 1),
        "calls_per_solved": round(mean(len(run["calls"]) for run in right), 1),
        "tokens": round(mean(tokens(run) for run in runs)),
        "tokens_per_solved": round(mean(tokens(run) for run in right)),
        "lookup_calls": round(mean(lookup_calls(run) for run in runs), 1),
        "lookup_share_of_results": round(looked_up / characters, 3) if characters else 0.0,
        "failed_calls": sum(call["error"] for run in runs for call in run["calls"]),
        "dollars": round(sum(run["spent"]["dollars"] for run in runs), 4),
    }


def tokens(run: Run) -> int:
    return run["spent"]["prompt"] + run["spent"]["completion"]


def table(header: list[str], rows: list[list[Any]]) -> str:
    lines = [header, ["---"] * len(header), *rows]
    return "\n".join(f"| {' | '.join(str(cell) for cell in line)} |" for line in lines)


def averaged(runs: list[Run], measure: Callable[[Run], float]) -> str:
    return f"{mean(map(measure, runs)):,.1f}" if runs else "–"


def task_row(task: str, runs: list[Run]) -> list[Any]:
    right = [run for run in runs if run["verdict"]["solved"]]
    claims = sum(run["verdict"]["wrong_claim"] for run in runs)
    measures = [averaged(right, measure) for measure in (round_count, call_count, lookup_calls, tokens)]
    return [task, f"{len(right)}/{len(runs)}", claims, *measures]


def per_task(runs: list[Run]) -> str:
    header = [
        "Task",
        "Solved",
        "Wrong claim",
        "Rounds per solved",
        "Calls per solved",
        "of them lookups",
        "Tokens per solved",
    ]
    return table(header, [task_row(task, group) for task, group in by_task(runs).items()])


def report(record: dict[str, Any]) -> str:
    numbers = summary(record["runs"])
    used = Counter(call["tool"] for run in record["runs"] for call in run["calls"])
    share = f"{numbers['share']:.0%} ± {numbers['margin']:.0%}"
    head = f"{record['label']}: {numbers['solved']} of {numbers['runs']} solved ({share})"
    facts = [[name, value] for name, value in numbers.items()]
    facts += [[f"calls: {tool}", count] for tool, count in used.most_common()]
    return "\n\n".join([head, per_task(record["runs"]), table(["Measure", "Value"], facts)])


def compare(before: dict[str, Any], after: dict[str, Any]) -> str:
    first, second = by_task(before["runs"]), by_task(after["runs"])
    rows = []
    for task in first:
        if task not in second:
            continue
        was, now = solved(first[task]), solved(second[task])
        dropped = was == len(first[task]) and now <= SOLVED_AFTER_DROP and len(second[task]) > SOLVED_AFTER_DROP
        rows.append(
            [task, f"{was}/{len(first[task])}", f"{now}/{len(second[task])}", "repeat five times" if dropped else ""]
        )
    one, two = summary(before["runs"]), summary(after["runs"])
    measures = [[name, one[name], two[name]] for name in one]
    moved = sum(row[1] != row[2] for row in rows)
    head = f"{one['share']:.0%} → {two['share']:.0%}; {moved} of {len(rows)} tasks differ"
    names = [before["label"], after["label"]]
    return "\n\n".join([head, table(["Task", *names, "Next step"], rows), table(["Measure", *names], measures)])
