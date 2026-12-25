from __future__ import annotations

import ast
import difflib
import json
import re
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from typing import NamedTuple

import pytest
from agent_testing.measured_child import measured_once
from agent_testing.measured_child import run_python

from scripts.generate.model_facing_text import ROOT
from scripts.generate.model_facing_text import SNAPSHOT
from scripts.generate.model_facing_text import render

SCHEMA_ARGUMENT = {
    "strict_json_response_format": 0,
    "strict_response_format": 0,
    "with_structured_output": 0,
    "DeferredStructuredOutputMiddleware": 0,
    "ProviderStrategy": 0,
    "type_to_response_format_param": 0,
    "invoke_structured": 1,
    "structured_reply": 2,
    "structured_response": 2,
    "_ask": 3,
}
SOURCE_ROOTS = tuple(
    ROOT / "packages" / package / "src" for package in ("agent", "ris-adapter", "tavily-web-search", "knowledge-layer")
)
FORWARDED_SCHEMA_PARAMETERS = frozenset({"schema", "reply_model"})

_COLLECT = (
    "import asyncio, json\n"
    "from scripts.generate.model_facing_text import collect\n"
    "print('@@' + json.dumps(asyncio.run(collect()), ensure_ascii=False))\n"
)


@measured_once
def live(*, without_docstrings: bool = False) -> dict[str, dict[str, Any]]:
    optimize = ["-OO"] if without_docstrings else []
    done = run_python([*optimize, "-c", _COLLECT], cwd=ROOT, capture_output=True, text=True, check=False)
    assert done.returncode == 0, done.stderr[-4000:]
    line = next(row for row in done.stdout.splitlines() if row.startswith("@@"))
    return json.loads(line[2:])


class Live(NamedTuple):
    as_shipped: dict
    without_docstrings: dict


@pytest.fixture
def both() -> Live:
    with ThreadPoolExecutor() as pool:
        as_shipped = pool.submit(live)
        without_docstrings = pool.submit(live, without_docstrings=True)
        return Live(as_shipped.result(), without_docstrings.result())


@pytest.fixture
def entries(both: Live) -> dict:
    return both.as_shipped


def _lines(value: object) -> list[str]:
    text = value if isinstance(value, str) else json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False)
    return text.splitlines()


def _diff(stored: dict, current: dict) -> str:
    parts: list[str] = []
    for key in sorted(set(stored) | set(current)):
        before, after = stored.get(key), current.get(key)
        if before == after:
            continue
        if before is None or after is None:
            parts.append(f"{'added' if before is None else 'removed'}: {key}")
            continue
        for field in sorted(set(before) | set(after)):
            if before.get(field) != after.get(field):
                diff = difflib.unified_diff(
                    _lines(before.get(field)),
                    _lines(after.get(field)),
                    f"snapshot {key} {field}",
                    f"live {key} {field}",
                    lineterm="",
                )
                parts.append("\n".join(diff))
    return "\n\n".join(parts)


def test_what_the_model_reads_matches_the_snapshot(entries: dict) -> None:
    stored = SNAPSHOT.read_text(encoding="utf-8") if SNAPSHOT.exists() else "{}"
    assert stored == render(entries), (
        f"The text the model is sent changed.\n\n{_diff(json.loads(stored), entries)}\n\n"
        f"{SNAPSHOT.relative_to(ROOT)} is generated from code and no longer matches it. "
        "Run `task generate` and commit what it rewrites in this change."
    )


EXPLICIT_FIELDS = (
    "A text the model reads comes from a docstring, which `python -OO` strips. Set it explicitly: "
    "`description=` on the tool or a `*_DESCRIPTION` constant, `Field(description=...)` on a field, "
    '`model_config = ConfigDict(json_schema_extra={"description": ...})` on a schema, which a card\'s '
    "`card_description()` also reads."
)


def test_no_model_facing_text_comes_from_a_docstring(both: Live) -> None:
    entries, stripped = both
    assert entries == stripped, f"{EXPLICIT_FIELDS}\n\n{_diff(entries, stripped)}"


def test_every_mechanism_is_enumerated(entries: dict) -> None:
    prefixes = {key.rsplit(":", 1)[0] if key.startswith("tool:") else key.split(":")[0] for key in entries}
    assert {
        "tool:chat",
        "tool:chat.files.own",
        "tool:intake",
        "tool:web_search_without_key",
        "backend_tool",
        "response_format",
        "prompt",
        "card",
        "card_catalog",
    } <= prefixes
    assert len([key for key in entries if key.startswith("tool:chat:")]) >= 12
    assert len([key for key in entries if key.startswith("card:")]) >= 20


def _schema_names() -> set[tuple[str, str]]:
    found: set[tuple[str, str]] = set()
    for root in SOURCE_ROOTS:
        for path in sorted(root.rglob("*.py")):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if not isinstance(node, ast.Call):
                    continue
                func = node.func
                name = func.attr if isinstance(func, ast.Attribute) else getattr(func, "id", None)
                index = SCHEMA_ARGUMENT.get(name or "")
                if index is None or len(node.args) <= index:
                    continue
                argument = node.args[index]
                if isinstance(argument, ast.Name):
                    found.add((name or "", argument.id))
    return found


def test_every_structured_output_schema_is_in_the_snapshot(entries: dict) -> None:
    snapshotted = {key.split(":", 1)[1].split("[")[0] for key in entries if key.startswith("response_format:")}
    missing = sorted(
        (call, schema)
        for call, schema in _schema_names()
        if schema not in snapshotted and schema not in FORWARDED_SCHEMA_PARAMETERS
    )
    assert missing == [], (
        f"A structured-output schema the snapshot does not hold; add it to model_facing_text: {missing}"
    )


def test_only_the_chat_promises_passage_ids(entries: dict) -> None:
    promised = sorted(key for key, entry in entries.items() if key.startswith("tool:intake:") and "[S…]" in str(entry))
    assert not promised, f"only the chat's grounding middleware heads passages with [S…] ids: {promised}"


PLACE_BESIDE_THE_ANSWER = re.compile(
    r"\b(?:under|below|beneath|above|over)\s+(?:your|this|the)\s+answer\b", re.IGNORECASE
)


def _texts_in_source() -> list[tuple[str, str]]:
    found: list[tuple[str, str]] = []
    for root in SOURCE_ROOTS:
        for path in sorted(root.rglob("*.py")):
            for node in ast.walk(ast.parse(path.read_text(encoding="utf-8"))):
                if isinstance(node, ast.Constant) and isinstance(node.value, str):
                    found.append((f"{path.relative_to(root)}:{node.lineno}", node.value))
    return found


def test_no_text_the_model_reads_says_where_a_card_stands_beside_the_answer(entries: dict) -> None:
    said = [*_texts_in_source(), *((key, json.dumps(entry, ensure_ascii=False)) for key, entry in entries.items())]
    placed = sorted({where for where, text in said if PLACE_BESIDE_THE_ANSWER.search(text)})
    assert placed == [], (
        "A proposal leads the answer and a page or a view may follow it, so the model cannot know where a card "
        f"stands on the screen: say it is with the answer. {placed}"
    )
