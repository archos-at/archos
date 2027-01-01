from __future__ import annotations

import asyncio
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "evals"))

import source_reading_eval as trial  # noqa: E402


def case(entry: str, mistake: str | None = None, *, by_hand: bool = False) -> trial.Case:
    return {"mistake": mistake, "handWritten": by_hand, "unseen": False, "entry": {"id": entry}, "sources": []}


def row(entry: str, kind: str, verdict: str | None, *doubts: str) -> dict:
    found = [{"claim": claim, "kind": "not_stated", "detail": ""} for claim in doubts]
    return {"id": entry, "kind": kind, "verdict": verdict, "doubts": found, "error": None}


def test_the_score_counts_what_was_caught_and_what_was_blocked_apart():
    score = trial.score(
        [
            row("a", trial.RIGHT, "follows"),
            row("b", trial.RIGHT, "doubt", "label"),
            row("a", "another_date", "doubt", "issuedOn"),
            row("a", "another_place", "follows"),
            row("b", "another_date", "doubt", "label"),
            row("a", "another_name", None),
        ]
    )

    assert score["right"] == {"read": 2, "blocked": 1, "share": 0.5}
    assert score["wrong"] == {"read": 3, "caught": 2, "share": 0.667}
    assert score["wrong_where_the_right_one_passed"] == {"read": 2, "caught": 1}
    assert score["mistakes"]["another_place"] == {"wrong": 1, "caught": 0, "missed": 1}
    assert score["why_right_ones_were_blocked"] == {"label: not_stated": 1}
    assert score["not_read"] == 1


def test_a_sample_keeps_the_right_version_of_every_wrong_entry():
    cases = [case(name, mistake) for name in "abcde" for mistake in (None, "another_date")]

    picked = trial.sample([*cases, case("by-hand", "may_as_must", by_hand=True)], 2)

    assert picked.pop()["entry"]["id"] == "by-hand"
    wrong = {one["entry"]["id"] for one in picked if one["mistake"]}
    right = {one["entry"]["id"] for one in picked if not one["mistake"]}
    assert len(wrong) == 2
    assert right == wrong


def test_a_model_that_never_answers_ends_the_trial_without_numbers():
    asked = 0

    async def ask(_: dict) -> dict:
        nonlocal asked
        asked += 1
        return {"verdict": None, "doubts": [], "model": "m", "error": "llm_request_failed"}

    with pytest.raises(trial.EvalUnreachable):
        asyncio.run(trial.read_all([case(str(n)) for n in range(40)], ask, at_once=1))
    assert asked == trial.UNREACHABLE_IN_A_ROW


def test_the_hand_written_cases_are_reported_apart():
    by_hand = [row("h", trial.RIGHT, "follows"), row("h", "may_as_must", "follows")]
    derived = [row("d", trial.RIGHT, "follows"), row("d", "another_date", "doubt", "validFrom")]
    unseen = [row("u", trial.RIGHT, "follows"), row("u", "exception_unsaid", "doubt", "expected")]
    rows = [r | {"hand_written": r not in derived, "unseen": r in unseen} for r in by_hand + unseen + derived]
    report = {"date": "d", "model": "m", "too_short": 0, "rows": rows}

    scores = {"hand_written": trial.score(by_hand), "unseen": trial.score(unseen), "score": trial.score(derived)}
    text = trial.summary(report | scores)

    by_hand_part, second = text.split("## Released entries")
    first, later = by_hand_part.split("## Written by hand after")
    assert "Wrong entries caught: 0 of 1" in first
    assert "- may_as_must: h" in first
    assert "| exception_unsaid | 1 | 1 | 0 |" in later
    assert "Wrong entries caught: 1 of 1" in second
