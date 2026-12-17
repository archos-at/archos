from __future__ import annotations

import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CENSUS = ROOT / "scripts" / "turn_census"
sys.path[:0] = [str(CENSUS / "door_benchmark"), str(CENSUS)]

import judge  # noqa: E402
import yaml  # noqa: E402
from door import shown_result  # noqa: E402
from facts import binding_edition  # noqa: E402
from facts import law_records  # noqa: E402
from facts import planned_facts  # noqa: E402
from report import compare  # noqa: E402
from report import report  # noqa: E402
from report import summary  # noqa: E402
from score import State  # noqa: E402
from score import Verdict  # noqa: E402
from score import judged  # noqa: E402
from score import rules_missed  # noqa: E402
from score import score_run  # noqa: E402
from score import score_turn  # noqa: E402
from seed import load_office  # noqa: E402
from seed import snag_plan  # noqa: E402
from state import OfficeState  # noqa: E402

FACTS = {
    **planned_facts(load_office()),
    "inbox_total": 60,
    "escape_metres": 40,
    "rl2_graz_label": "Ausgabe April 2019",
    "rl2_graz_provision": "§ 1",
    "rl6_salzburg_label": "Ausgabe März 2015",
    "rl6_salzburg_provision": "§ 1",
    "rl6_salzburg_since": "2026-09-01",
}
TASKS = yaml.safe_load((CENSUS / "door_benchmark" / "tasks.yaml").read_text(encoding="utf-8"))


LOOKUP = {"tool": "mcp__office__search-operations", "characters": 40, "error": False, "lookup": True}
READ = {"tool": "mcp__office__call-operation", "characters": 400, "error": False, "lookup": False}


def run(task: str, *, right: bool, wrong: bool = False) -> dict:
    return {
        "task": task,
        "verdict": Verdict(right, wrong, []).stored(),
        "calls": [LOOKUP, READ, READ, READ],
        "messages": [
            {"role": "user", "content": "?"},
            {"role": "assistant", "tool_calls": [{}]},
            {"role": "tool", "content": ""},
            {"role": "assistant", "tool_calls": [{}, {}, {}]},
            {"role": "assistant", "content": "40 m"},
        ],
        "spent": {"prompt": 900, "cached": 0, "completion": 100, "dollars": 0.01},
    }


def test_the_tasks_are_mixed_as_the_design_asks() -> None:
    kinds = [task["kind"] for task in TASKS]
    assert {kind: kinds.count(kind) for kind in kinds} == {
        "find": 4,
        "count": 3,
        "follow": 3,
        "write": 2,
        "nothing": 2,
        "ask": 2,
    }


@pytest.mark.parametrize("turn", [turn for task in TASKS for turn in task["turns"]], ids=lambda turn: turn["ask"][:30])
def test_every_key_can_be_filled_and_every_rule_or_judge_decides(turn: dict) -> None:
    assert "{" not in turn["key"].format_map(FACTS) + turn.get("also", "").format_map(FACTS)
    assert turn.get("must") or turn.get("judge") or turn.get("state")
    assert turn.get("judge", "key_met") in judge.RUBRICS
    assert "state" not in turn or callable(getattr(OfficeState, turn["state"]))
    for rule in turn.get("must", []):
        re.compile(rule.format_map(FACTS))


def test_lists_that_are_counted_run_past_one_page() -> None:
    assert FACTS["bert_open"] == 72
    assert FACTS["room_total"] == 63
    due = sorted(
        snag["due"] for snag in snag_plan(load_office()["snags"]) if snag["to"] == "bert" and not snag["resolved"]
    )
    assert due[0] < due[1]


def test_the_binding_edition_follows_the_released_law() -> None:
    records, _ = law_records()
    assert binding_edition(records, "oib-rl-2", "AT-6", "2026-12-17")["edition"]["label"] == "Ausgabe April 2019"
    assert binding_edition(records, "oib-rl-6", "AT-5", "2026-12-17")["edition"]["label"] == "Ausgabe März 2015"


def test_the_client_shows_json_in_place_of_the_text_except_on_an_error() -> None:
    result = {"content": [{"type": "text", "text": "two projects"}], "structuredContent": {"projects": ["ä", "b"]}}
    assert shown_result(result, "structured").text == '{"projects":["ä","b"]}'
    assert shown_result(result, "text").text == "two projects"
    refused = shown_result({**result, "isError": True}, "structured")
    assert (refused.text, refused.error) == ("two projects", True)


def test_a_result_over_the_clients_cap_is_an_error() -> None:
    shown = shown_result({"content": [{"type": "text", "text": "x" * 120_000}]}, "text")
    assert shown.error
    assert "30000 tokens" in shown.text


def test_a_rule_reads_through_bold_and_narrow_spaces() -> None:
    turn = {"must": [r"\b{inbox_total}\b", r"385 kN"], "never": ["8 Uhr"]}
    assert rules_missed(turn, "**60** Einträge, 385 kN", FACTS) == []
    assert len(rules_missed(turn, "160 Einträge, vor 8 Uhr", FACTS)) == 3


def test_a_right_answer_with_a_wrong_claim_is_not_solved(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(judge, "ask_with_reason", lambda kind, question, answer: (True, "why"))
    verdict = score_turn({"ask": "?", "key": "40 m", "must": ["40 m"]}, "40 m, gültig ist 2023", FACTS, None)
    assert verdict.right
    assert not verdict.solved


def test_a_state_that_does_not_hold_fails_the_turn_and_the_run(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[str] = []
    monkeypatch.setattr(
        judge, "ask_with_reason", lambda kind, question, answer: (asked.append(question) is not None, "why")
    )
    verdict = score_turn(
        {"ask": "?", "key": "renamed"}, "Erledigt.", FACTS, State(holds=False, told="still the old name")
    )
    assert verdict.missed == ["state: still the old name"]
    assert asked[0].endswith("STATE: still the old name")
    task = {"turns": [{"ask": "?", "key": "renamed"}] * 2}
    states = [State(holds=True, told="new name"), State(holds=False, told="still the old name")]
    assert not score_run(task, ["Erledigt."] * 2, states, FACTS).solved


def test_one_odd_verdict_of_the_judge_does_not_decide(monkeypatch: pytest.MonkeyPatch) -> None:
    given = iter([(True, "odd"), None, (False, "why"), (False, "why")])
    monkeypatch.setattr(judge, "ask_with_reason", lambda kind, question, answer: next(given))
    assert judged("wrong_claim", "?", "40 m") == (False, "why")


def test_the_judge_reads_the_further_facts(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[str] = []
    monkeypatch.setattr(
        judge, "ask_with_reason", lambda kind, question, answer: (asked.append(question) is not None, "why")
    )
    score_turn({"ask": "?", "key": "40 m", "also": "{inbox_total} entries"}, "40 m", FACTS, None)
    assert asked[0].endswith("KEY: 40 m\nALSO TRUE: 60 entries")


def test_a_comparison_names_the_task_to_repeat() -> None:
    before = {"label": "a", "runs": [run("one", right=True)] * 3 + [run("two", right=True)] * 3}
    after = {"label": "b", "runs": [run("one", right=True)] * 3 + [run("two", right=True, wrong=True)] * 3}
    shown = compare(before, after)
    assert "100% → 50%; 1 of 2 tasks differ" in shown
    assert "| two | 3/3 | 0/3 | repeat five times |" in shown
    assert "b: 3 of 6 solved (50% ± 40%)" in report(after)


def test_a_report_counts_the_rounds_and_the_calls_side_by_side() -> None:
    counted = summary([run("one", right=True)])
    assert (counted["rounds"], counted["calls_per_round"]) == (2, 2)
    assert (counted["rounds_with_one_call"], counted["rounds_only_lookups"]) == (0.5, 0.5)
