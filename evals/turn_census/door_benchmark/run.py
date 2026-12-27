from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]

import yaml  # noqa: E402
from client import MODEL  # noqa: E402
from client import Conversation  # noqa: E402
from door import CHANNELS  # noqa: E402
from door import Door  # noqa: E402
from facts import all_facts  # noqa: E402
from identity import mint  # noqa: E402
from report import compare  # noqa: E402
from report import report  # noqa: E402
from score import State  # noqa: E402
from score import Verdict  # noqa: E402
from score import score_run  # noqa: E402
from seed import SEEDED  # noqa: E402
from seed import App  # noqa: E402
from seed import load_office  # noqa: E402
from seed import office_id  # noqa: E402
from seed import user_id  # noqa: E402
from state import OfficeState  # noqa: E402

TIMES = 3
READERS = 3
ALONE = {"write", "ask"}

Task = dict[str, Any]


def load_tasks(only: list[str] | None) -> list[Task]:
    tasks = yaml.safe_load((HERE / "tasks.yaml").read_text(encoding="utf-8"))
    unknown = set(only or []) - {task["id"] for task in tasks}
    if unknown:
        raise SystemExit(f"no such task: {', '.join(sorted(unknown))}")
    return [task for task in tasks if not only or task["id"] in only]


class Bench:
    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.stack = Path(os.environ["LOCAL_STACK_DIR"])
        self.app = App(f"http://localhost:{os.environ['LOCAL_STACK_UI_PORT']}", "anna")
        self.seeded = json.loads((self.stack / SEEDED).read_text(encoding="utf-8"))
        self.office = load_office()
        self.facts = all_facts(self.app, self.office)
        self.key = os.environ.get("OPENROUTER_API_KEY") or os.environ["OPENROUTER_KEY"]

    def door(self) -> Door:
        audience = os.environ["MCP_RESOURCE_URL"]
        issuer = f"https://{os.environ['WORKOS_AUTHKIT_DOMAIN']}"
        token = mint(self.stack, issuer=issuer, audience=audience, user=user_id("anna"), office=office_id())
        return Door(audience, token, self.args.channel)

    def run(self, task: Task, number: int) -> dict[str, Any]:
        talk = Conversation(self.door(), self.key, self.args.model)
        office = OfficeState(self.app, self.seeded) if task["kind"] in ALONE else None
        states: list[State | None] = []
        answers: list[str] = []
        try:
            for turn in task["turns"]:
                answers.append(talk.say(turn["ask"]))
                states.append(getattr(office, turn["state"])() if "state" in turn else None)
        finally:
            if office:
                office.restore()
        verdict = score_run(task, answers, states, self.facts)
        tell(task["id"], number, verdict)
        run = {
            "task": task["id"],
            "number": number,
            "verdict": verdict.stored(),
            "answers": answers,
            "states": states,
            "calls": talk.calls,
            "spent": asdict(talk.spent),
            "messages": talk.messages[1:],
        }
        store(self.args.label, f"{task['id']}-{number}", run)
        return run

    def run_all(self, tasks: list[Task]) -> list[dict[str, Any]]:
        planned = [(task, number) for task in tasks for number in range(1, self.args.times + 1)]
        reading = [plan for plan in planned if plan[0]["kind"] not in ALONE]
        with ThreadPoolExecutor(READERS) as pool:
            runs = list(pool.map(lambda plan: self.run(*plan), reading))
        return runs + [self.run(*plan) for plan in planned if plan[0]["kind"] in ALONE]

    def record(self, tasks: list[Task]) -> dict[str, Any]:
        runs = self.run_all(tasks)
        if all_facts(self.app, self.office) != self.facts:
            raise SystemExit("the office changed during the run; office.sh wipe starts over")
        head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=HERE, check=True, capture_output=True, text=True)
        return {
            "label": self.args.label,
            "commit": head.stdout.strip(),
            "started": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "model": self.args.model,
            "channel": self.args.channel,
            "facts": self.facts,
            "runs": runs,
        }


def tell(task: str, number: int, verdict: Verdict) -> None:
    claim = f"; wrong claim: {verdict.claim}" if verdict.wrong_claim else ""
    said = "solved" if verdict.solved else f"not solved {verdict.missed}{claim}"
    print(f"{task} {number}: {said}", file=sys.stderr)


def rescore(label: str) -> None:
    record = load(label)
    tasks = {task["id"]: task for task in load_tasks(None)}
    for run in record["runs"]:
        verdict = score_run(tasks[run["task"]], run["answers"], run["states"], record["facts"])
        tell(run["task"], run["number"], verdict)
        run["verdict"] = verdict.stored()
        store(label, f"{run['task']}-{run['number']}", run)
    store(label, "record", record)


def store(label: str, name: str, content: dict[str, Any]) -> None:
    target = Path(os.environ["DOOR_HOME"]) / "results" / label / f"{name}.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(content, ensure_ascii=False, indent=1), encoding="utf-8")


def load(label: str) -> dict[str, Any]:
    return json.loads((Path(os.environ["DOOR_HOME"]) / "results" / label / "record.json").read_text(encoding="utf-8"))


def parse() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Measure how many office tasks an agent solves through /api/mcp.")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="run the tasks and write one record")
    run.add_argument("label", help="the name of the record, e.g. baseline")
    run.add_argument("--times", type=int, default=TIMES, help="runs of each task")
    run.add_argument("--task", action="append", help="only this task; repeat for more")
    run.add_argument("--model", default=MODEL)
    run.add_argument(
        "--channel", choices=CHANNELS, default=CHANNELS[0], help="which half of a result the client shows its model"
    )
    show = commands.add_parser("report", help="print a record")
    show.add_argument("label")
    again = commands.add_parser("rescore", help="score the stored answers of a record again, after a key changed")
    again.add_argument("label")
    beside = commands.add_parser("compare", help="print two records side by side")
    beside.add_argument("before")
    beside.add_argument("after")
    return parser.parse_args()


def main() -> None:
    args = parse()
    if args.command == "compare":
        print(compare(load(args.before), load(args.after)))
        return
    if args.command == "run":
        store(args.label, "record", Bench(args).record(load_tasks(args.task)))
    if args.command == "rescore":
        rescore(args.label)
    print(report(load(args.label)))


if __name__ == "__main__":
    main()
