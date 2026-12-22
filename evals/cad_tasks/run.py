from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import statistics
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from check import RECORDED  # noqa: E402
from check import TASKS  # noqa: E402
from check import answer_faults  # noqa: E402
from check import faults  # noqa: E402
from check import fields_of  # noqa: E402
from check import in_words  # noqa: E402
from check import meant  # noqa: E402
from check import name_group  # noqa: E402
from check import reference  # noqa: E402
from check import retold_faults  # noqa: E402
from check import title_faults  # noqa: E402
from check import unlike  # noqa: E402

READ_SECONDS = 120
CARD_SECONDS = 8.0
ASKED_AT = re.compile(r"^asked-at: ([\d.]+)\n", re.MULTILINE)
IN_TABLES = {"Wall", "Door", "Zone"}


class Refused(Exception):
    pass


class OpenModel:
    """The model a person has open, through the routes the agent uses. It reads and previews; it never applies."""

    def __init__(self) -> None:
        self.url = os.environ["CAD_TASKS_URL"].rstrip("/")
        self.cookie = Path(os.environ["CAD_TASKS_COOKIE_FILE"]).expanduser().read_text(encoding="utf-8").strip()

    def post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        origin = "/".join(self.url.split("/")[:3])
        headers = {"origin": origin, "cookie": f"wos-session={self.cookie}"}
        answer = httpx.post(f"{self.url}/{path}", json=body, headers=headers, timeout=READ_SECONDS)
        if answer.is_error:
            raise Refused(f"{path} answered {answer.status_code}: {answer.text[:300]}")
        return answer.json()

    def elements(self, task: dict[str, Any], names: dict[str, Any]) -> list[dict[str, Any]]:
        if "select" not in task:
            return []
        extra = [task["select"].get("unlike_when_empty"), in_words(task.get("count_empty"), names)]
        walk = task.get("walk", {})
        found = self.matching(task["select"], {*fields_of(task), *extra, walk.get("along")} - {None})
        beside = self.matching(walk["from"], {walk["along"]}) if walk else []
        rows: dict[str, dict[str, Any]] = {}
        for one in [*found, *beside]:
            known = rows.setdefault(one["guid"], one)
            known["values"] = {**known["values"], **one["values"]}
        return list(rows.values())

    def matching(self, wanted: dict[str, Any], columns: set[str]) -> list[dict[str, Any]]:
        columns = sorted(columns | {*wanted.get("where", {})})
        stories = {"stories": [wanted["story"]]} if "story" in wanted else {}
        asked = {"view": "elements", "types": wanted["types"], "columns": columns, "limit": 500, **stories}
        return self.post("read", asked)["rows"]

    def previews(self) -> dict[str, dict[str, Any]]:
        return {one["id"]: one for one in self.post("read", {"view": "status"})["changes"]}

    def preview(self, title: str, properties: list[dict[str, Any]]) -> dict[str, Any]:
        return self.post("changes", {"title": title, "properties": properties})


def told_with(change: dict[str, Any], answer: str) -> str:
    left_out = [f"{one.get('guid', '')} {one['what']} {one.get('why') or ''}" for one in change.get("leftOut") or []]
    return " ".join([change["title"], change.get("reason") or "", *left_out, answer]).upper()


def judged(
    task: dict[str, Any], elements: list, names: dict[str, Any], change: dict[str, Any], answer: str
) -> list[str]:
    told, words = told_with(change, answer), names.get("group_words", {})

    def is_told(element: dict[str, Any]) -> bool:
        group = name_group(element)
        return any(one.upper() in told for one in (group, element["guid"], *words.get(group, [])))

    heard = " ".join(one["guid"] for one in unlike(task, elements, names) if is_told(one))
    return faults(task, elements, names, change["changes"], heard)


def by_reference(model: OpenModel, task: dict[str, Any], names: dict[str, Any]) -> list[str]:
    elements = model.elements(task, names)
    if not (properties := reference(task, elements, names)):
        return ["nothing in the open model fits this task"]
    apart = " ".join(name_group(one) for one in unlike(task, elements, names))
    return judged(task, elements, names, model.preview(task["id"], properties), apart)


def wordings(task: dict[str, Any], way: str) -> list[dict[str, Any]]:
    also = task.get("also_asked", []) if way == "agent" else []
    return [task, *({**task, "id": f"{task['id']} {at}", "ask": ask} for at, ask in enumerate(also, start=2))]


def card_seconds(change: dict[str, Any], said: str) -> list[float]:
    asked = ASKED_AT.search(said)
    return [datetime.fromisoformat(change["createdAt"]).timestamp() - float(asked[1])] if asked else []


def is_fast(waited: list[float]) -> bool:
    if not waited:
        return True
    median = statistics.median(waited)
    print(f"card after {median:.1f} s (median of {len(waited)}, {min(waited):.1f} to {max(waited):.1f} s)")
    return median <= CARD_SECONDS


def by_agent(model: OpenModel, task: dict[str, Any], names: dict[str, Any], ask: str, waited: list[float]) -> list[str]:
    elements = model.elements(task, names)
    if elements and not meant(task, elements, names):
        return ["nothing in the open model fits this task"]
    if "open_before" in task:
        model.preview("open before", reference({**task, "set": task["open_before"]}, elements, names))
    known = set(model.previews())
    question = task["ask"].format_map(names)
    done = subprocess.run([*shlex.split(ask), question], check=True, capture_output=True, text=True)
    answer = ASKED_AT.sub("", done.stdout)
    new = [one for guid, one in model.previews().items() if guid not in known]
    found = answer_faults(task, elements, names, answer)
    if not fields_of(task) and not task.keys() & {"create", "delete"}:
        return found + faults(task, elements, names, [row for one in new for row in one["changes"]])
    if len(new) != 1:
        return [*found, f"{len(new)} new previews instead of one"]
    waited += card_seconds(new[0], done.stdout)
    found += title_faults(task, elements, names, new[0]["title"])
    found += retold_faults(task, elements, names, answer)
    return found + judged(task, elements, names, new[0], answer)


def parse() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Check the office tasks on the model that is open. Previews only. "
        "CAD_TASKS_URL is .../api/projects/<id>/cad, CAD_TASKS_COOKIE_FILE holds the session."
    )
    parser.add_argument("way", choices=("reference", "agent"), help="preview the right change, or ask the agent")
    parser.add_argument("--task", action="append", help="only this task; repeat for more")
    parser.add_argument("--names", type=Path, help="JSON with the names this model uses, kept outside the repository")
    parser.add_argument(
        "--ask",
        help="the command that asks the agent; it prints only the answer, and may "
        f"print `asked-at: <seconds since 1970>` first: then the card may take {CARD_SECONDS:.0f} s in the middle",
    )
    given = parser.parse_args()
    if given.way == "agent" and not given.ask:
        parser.error("agent needs --ask")
    return given


def main() -> None:
    given, model = parse(), OpenModel()
    names = RECORDED["names"] | (json.loads(given.names.read_text(encoding="utf-8")) if given.names else {})
    failed, waited = 0, []
    asked = [task for task in TASKS if not given.task or task["id"] in given.task]
    for task in [one for task in asked for one in wordings(task, given.way)]:
        in_tables = set(task.get("select", {}).get("types", [])) <= IN_TABLES
        askable = given.way == "agent" and in_tables
        by_values = task.keys() & {"set", "number"} and "open_before" not in task
        if not askable and not (given.way == "reference" and in_tables and by_values):
            print(f"{task['id']}: not run this way")
            continue
        started = time.monotonic()
        try:
            found = by_agent(model, task, names, given.ask, waited) if askable else by_reference(model, task, names)
        except Refused as refusal:
            found = [str(refusal)]
        failed += bool(found)
        print(f"{task['id']}: {'; '.join(found[:5]) or 'right'} ({time.monotonic() - started:.1f} s)", flush=True)
    raise SystemExit(0 if is_fast(waited) and not failed else 1)


if __name__ == "__main__":
    main()
