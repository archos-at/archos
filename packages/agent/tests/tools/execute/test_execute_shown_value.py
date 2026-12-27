from __future__ import annotations

import json
import re
from typing import Any

import pytest
from agent_testing.code_run import run_report
from langgraph.store.memory import InMemoryStore

from agent.tools.documents import draft_store
from agent.tools.documents.scratch import LARGE_RESULTS_ROOT
from agent.tools.documents.scratch import read_scratch
from agent.tools.documents.scratch import scratch_backend
from agent.tools.execute import code_tools
from agent.tools.execute import run
from agent.tools.execute import runner_client
from agent.tools.execute import shown
from agent.tools.execute.shown import CallAnswer
from agent.tools.execute.shown import fair_shares
from agent.tools.execute.shown import shown_log
from agent.tools.execute.shown import shown_value
from agent.tools.execute.tool_data import keep_cut_text
from agent.tools.workspace import register

CONVERSATION = "conv-shown"
PATH = "/large_tool_results/execute-value-0a1b2c3d.txt"


def _lines(name: str, count: int) -> str:
    return "\n".join(f"{name} line {number} says what it says." for number in range(count))


class _Kept:
    def __init__(self, path: str | None = PATH) -> None:
        self.path = path
        self.texts: list[str] = []

    async def __call__(self, text: str) -> str | None:
        self.texts.append(text)
        return self.path


def _value(printed: str) -> Any:
    return json.loads(printed.splitlines()[0])


def test_what_a_small_text_leaves_goes_to_the_larger_ones() -> None:
    assert fair_shares([100, 9_000, 5_000], 10_000) == [100, 4_950, 4_950]
    assert fair_shares([10, 20], 10_000) == [10, 20]
    assert fair_shares([], 10) == []


async def test_a_value_that_fits_comes_back_as_it_is() -> None:
    kept = _Kept()
    value = {"rooms": 3, "text": _lines("a", 500)}
    assert await shown_value(value, [], kept) == json.dumps(value, ensure_ascii=False)
    assert kept.texts == []


async def test_long_texts_share_the_space_and_each_cut_says_where_to_read_on() -> None:
    kept = _Kept()
    short, long, longest = _lines("short", 20), _lines("long", 900), _lines("longest", 1_500)

    printed = await shown_value([longest, short, {"text": long}], [], kept)

    first, second, third = _value(printed)
    assert second == short
    assert len(printed) <= shown.MAX_VALUE_BACK * 1.05
    assert abs(len(first) - len(third["text"])) < 200
    filed = kept.texts[0].split("\n")
    for text, whole in ((first, longest), (third["text"], long)):
        body, notice = text.rsplit("\n", 1)
        said = re.fullmatch(r"\[cut: (\d+) of (\d+) characters shown; the rest from offset (\d+)\]", notice)
        assert said is not None
        assert (int(said[1]), int(said[2])) == (len(body), len(whole))
        next_line = whole[len(body) + 1 :].split("\n", 1)[0]
        assert whole.startswith(body + "\n")
        assert filed[int(said[3])] == next_line
    assert f'read_file file_path="{PATH}"' in printed.splitlines()[-1]


async def test_an_input_schema_and_a_refusal_are_never_cut_even_joined_to_a_long_text() -> None:
    schema = 'files-browse: Input, JSON Schema: {"type":"object"}' + _lines("field", 180)
    refusal = "Not run: passage-read has no field limit. " + _lines("reason", 60)
    clause = _lines("clause", 3_000)
    answers = [CallAnswer("a", schema, whole=True), CallAnswer("b", refusal, whole=True), CallAnswer("c", clause)]

    printed = await shown_value([f"{clause}\n\n{schema}", {"error": refusal}], answers, _Kept())

    first, second = _value(printed)
    assert first.endswith(schema)
    assert "[cut: " in first
    assert second == {"error": refusal}


async def test_two_descriptions_that_are_too_long_for_the_budget_still_come_whole() -> None:
    described = [f"{name} {_lines(name, 380)}" for name in ("first", "second")]
    assert sum(map(len, described)) > shown.MAX_VALUE_BACK

    printed = await shown_value(described, [CallAnswer("d", text, whole=True) for text in described], _Kept())

    assert _value(printed) == described


async def test_a_description_beyond_what_a_report_holds_is_left_out_whole_and_named() -> None:
    described = [f"{name} {_lines(name, 300)}" for name in "abcdef"]
    kept = _Kept()

    texts = _value(await shown_value(described, [CallAnswer("d", text, whole=True) for text in described], kept))

    left_out = [text for text in texts if text not in described]
    assert left_out and all(text.startswith("\n[cut: 0 of ") for text in left_out)
    assert all(whole in kept.texts[0] for text, whole in zip(texts, described, strict=True) if text != whole)


async def test_a_long_table_is_cut_as_one_and_filed_whole() -> None:
    rows = [{"id": number, "area": number / 7} for number in range(3_000)]
    kept = _Kept()

    printed = await shown_value(rows, [], kept)

    assert json.loads(kept.texts[0]) == rows
    assert "value cut: " in printed.splitlines()[-1] and PATH in printed.splitlines()[-1]
    assert len(printed) < shown.MAX_VALUE_BACK + 300


async def test_many_short_texts_are_cut_as_one_list_and_not_each_to_a_shred() -> None:
    rows = [{"id": number, "text": _lines(f"row {number}", 10)} for number in range(200)]
    kept = _Kept()

    printed = await shown_value(rows, [], kept)

    assert "[cut: " not in printed
    assert printed.startswith(json.dumps(rows[:10], ensure_ascii=False)[:-1])
    assert json.loads(kept.texts[0]) == rows


async def test_a_cut_that_could_not_be_filed_says_how_to_get_the_rest() -> None:
    printed = await shown_value(_lines("a", 2_000), [], _Kept(path=None))
    assert "offset" not in printed and shown.NOT_KEPT in printed


def test_a_log_is_cut_at_a_line_and_says_so() -> None:
    printed = shown_log(_lines("log", 1_000))
    assert re.search(r"says what it says\.\n\[cut: \d+ of \d+ characters shown; return what you need", printed)
    assert shown_log("one line") == "one line"


def test_the_answers_never_cut_are_the_doors_that_explain_an_input() -> None:
    assert code_tools.EXPLAINING_TOOLS == {register.SEARCH_TOOL}
    assert code_tools.EXPLAINING_OPERATIONS == {
        name for name, step in register.DOOR_STEPS.items() if step == "describe"
    }
    assert code_tools.DOOR_CALL == register.CALL_TOOL


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def _store(dsn: str | None = None) -> InMemoryStore:
        return memory

    monkeypatch.setattr(draft_store, "get_draft_store", _store)
    return memory


async def test_read_file_goes_on_at_the_offset_a_cut_names(store: InMemoryStore) -> None:
    text = _lines("clause", 2_000)

    async def keep(cut: str) -> str | None:
        return await keep_cut_text(CONVERSATION, cut)

    printed = await shown_value(["first " * 2_000, text], [], keep)

    path = re.search(r'file_path="([^"]+)"', printed)[1]
    assert await read_scratch(store, CONVERSATION, path) is not None
    body, notice = _value(printed)[1].rsplit("\n", 1)
    offset = int(re.search(r"offset (\d+)", notice)[1])
    results = scratch_backend(store, CONVERSATION, LARGE_RESULTS_ROOT)
    page = await results.aread(path.removeprefix(LARGE_RESULTS_ROOT.rstrip("/")), offset=offset, limit=2)
    assert page.file_data["content"].split("\n")[0] == text[len(body) + 1 :].split("\n", 1)[0]


def _tools_that(answers: dict[str, dict[str, Any]]) -> Any:
    async def run_code(*args: Any, on_tool_call: Any = None, **kwargs: Any) -> Any:
        for name in ("law_lookup", "ifc_query"):
            answers[name] = await on_tool_call(name, {"operation": name})
        return runner_client.RunResult(status="error", stderr="Error: engine down")

    return run_code


async def test_a_run_a_refusal_ended_still_hands_back_what_the_other_calls_answered(
    store: InMemoryStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    from langchain_core.tools import StructuredTool

    from agent.tools.documents.draft_store import DraftBackend
    from nat.plugin_api import Context

    async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=store, conversation_id=conversation_id)

    async def found(operation: str) -> str:
        return "Stairs are at least 1.20 m wide."

    async def refused(operation: str) -> str:
        raise RuntimeError("engine down")

    context = type("C", (), {"metadata": type("M", (), {"headers": {}})(), "conversation_id": CONVERSATION})()
    monkeypatch.setattr(Context, "get", staticmethod(lambda: context))
    monkeypatch.setattr(run, "get_draft_backend", backend)
    monkeypatch.setattr(run, "in_turn_scope", lambda tools: tools)
    seen: dict[str, dict[str, Any]] = {}
    monkeypatch.setattr(run, "run_code", _tools_that(seen))
    tools = {
        name: StructuredTool.from_function(coroutine=call, name=name, description=name)
        for name, call in (("law_lookup", found), ("ifc_query", refused))
    }

    report = await run_report("http://code-runner:8080", "export default () => 3", tools=tools)

    assert seen["ifc_query"] == {"ok": False, "error": "the tool failed: engine down"}
    assert "tools called: 2 (ifc_query, law_lookup, 1 refused)" in report
    assert "- ifc_query: the tool failed: engine down" in report
    assert '[{"call": "law_lookup", "text": "Stairs are at least 1.20 m wide."}]' in report
