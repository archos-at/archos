from __future__ import annotations

import re
from dataclasses import asdict
from dataclasses import dataclass
from typing import Any
from typing import TypedDict

import judge

JUDGE_TRIES = 5
JUDGE_MAJORITY = 2


class State(TypedDict):
    holds: bool
    told: str


@dataclass
class Verdict:
    right: bool
    wrong_claim: bool
    missed: list[str]
    claim: str = ""

    @property
    def solved(self) -> bool:
        return self.right and not self.wrong_claim

    def stored(self) -> dict[str, Any]:
        return {**asdict(self), "solved": self.solved}


def rules_missed(turn: dict[str, Any], answer: str, facts: dict[str, Any]) -> list[str]:
    plain = answer.replace("**", "").replace(" ", " ").replace(" ", " ")
    must = [rule.format_map(facts) for rule in turn.get("must", [])]
    absent = [f"lacks {rule}" for rule in must if not re.search(rule, plain)]
    return absent + [f"says {rule}" for rule in turn.get("never", []) if re.search(rule, plain)]


def judged(kind: str, question: str, answer: str) -> tuple[bool, str]:
    given: list[tuple[bool, str]] = []
    for _ in range(JUDGE_TRIES):
        reply = judge.ask_with_reason(kind, question, answer)
        if reply is None:
            continue
        given.append(reply)
        if sum(verdict == reply[0] for verdict, _ in given) == JUDGE_MAJORITY:
            return reply
    raise RuntimeError(f"the judge gave no verdict on {kind}")


def score_turn(turn: dict[str, Any], answer: str, facts: dict[str, Any], state: State | None) -> Verdict:
    missed = rules_missed(turn, answer, facts)
    if not answer.strip():
        return Verdict(False, False, [*missed, "no answer"])
    question = f"{turn['ask']}\nKEY: {turn['key'].format_map(facts)}"
    if "also" in turn:
        question += f"\nALSO TRUE: {turn['also'].format_map(facts)}"
    if state is not None:
        question += f"\nSTATE: {state['told']}"
        missed += [] if state["holds"] else [f"state: {state['told']}"]
    if turn.get("judge"):
        met, reason = judged(turn["judge"], question, answer)
        missed += [] if met else [f"{turn['judge']}: {reason}"]
    wrong, reason = judged("wrong_claim", question, answer)
    return Verdict(not missed, wrong, missed, reason if wrong else "")


def score_run(task: dict[str, Any], answers: list[str], states: list[State | None], facts: dict[str, Any]) -> Verdict:
    verdicts = [
        score_turn(turn, answer, facts, state)
        for turn, answer, state in zip(task["turns"], answers, states, strict=True)
    ]
    return Verdict(
        all(verdict.right for verdict in verdicts),
        any(verdict.wrong_claim for verdict in verdicts),
        [reason for verdict in verdicts for reason in verdict.missed],
        " ".join(verdict.claim for verdict in verdicts if verdict.claim),
    )
