from __future__ import annotations

from collections.abc import Callable
from collections.abc import Mapping
from typing import Any

import pytest

from agent.common import decisions
from agent.common.decisions import Decision
from agent.drawings import sheet_kinds
from agent.drawings import symbol_views
from agent_testing.pictures import encoded_once

Said = tuple[str, float] | None


def namer(*counted: str, marks: tuple[str, ...] = ("dimension tick",)) -> sheet_kinds.Namer:
    return lambda _page, _language: ({kind: f"{kind}: as drawn" for kind in counted}, {mark: mark for mark in marks})


def _choice(kind: str, share: float) -> Decision:
    return Decision(answers={"kind": {"type": "choice", "choice": kind, "probabilities": {kind: share}}})


class Sorter:
    def __init__(
        self, said_of: Callable[[int], Said], means: Mapping[str, frozenset[str]], samples: frozenset[int]
    ) -> None:
        self.said_of = said_of
        self.means = means
        self.samples = samples
        self.sorted = 0
        self.slots: list[str] = []
        self.deadlines: list[float | None] = []

    def many(self, states: list, questions: dict, *, slot: str, deadline: float | None = None, **_: Any) -> list:
        self.slots.append(slot)
        self.deadlines.append(deadline)
        if slot == sheet_kinds.SAMPLE_SLOT:
            return [
                Decision(answers={"sample": {"type": "noul", "noul": float(number in self.samples)}})
                for number in range(len(states))
            ]
        said = [self.said_of(self.sorted + number) for number in range(len(states))]
        self.sorted += len(states)
        return [None if each is None else _choice(*each) for each in said]

    def one(self, state: Any, questions: dict, *, slot: str, **_: Any) -> Decision:
        self.slots.append(slot)
        asked = str(state["asked"]).casefold()
        meant = self.means.get(asked, frozenset({asked}))
        kinds = {key: str(question["instructions"]).split("«")[1].split("»")[0] for key, question in questions.items()}
        return Decision(answers={key: {"type": "noul", "noul": float(kind in meant)} for key, kind in kinds.items()})


def install(
    monkeypatch: pytest.MonkeyPatch,
    said_of: Callable[[int], Said],
    means: Mapping[str, frozenset[str]] | None = None,
    samples: frozenset[int] = frozenset(),
) -> Sorter:
    fake = Sorter(said_of, means or {}, samples)
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(decisions, "decide_many_blocking", fake.many)
    monkeypatch.setattr(decisions, "decide_blocking", fake.one)
    monkeypatch.setattr(symbol_views, "_encoded", encoded_once)
    return fake
