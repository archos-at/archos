from __future__ import annotations

import json
import pathlib

from agent.common.answer_envelope import AnswerMeta
from agent.common.envelope_gates import gate_answer_meta

FIXTURE = json.loads(
    pathlib.Path(__file__).resolve().parents[4].joinpath("tests/fixtures/answer_meta/work_payload.json").read_text()
)


def _gate(envelope: dict) -> dict | None:
    return gate_answer_meta(AnswerMeta.model_validate({"answer": "x", **envelope}))


def test_the_gated_work_report_matches_the_shared_fixture() -> None:
    work = {"proposed": FIXTURE["work"]["proposed"]}
    assert _gate({"kind": "work", "topic": FIXTURE["topic"], "work": work}) == {**FIXTURE, "work": work}


def test_a_work_report_survives_only_on_a_work_turn() -> None:
    work = {"proposed": [{"text": "Ordner anlegen", "ref": "p1"}]}
    assert "work" not in (_gate({"kind": "walkthrough", "work": work}) or {})
    assert "work" not in (_gate({"work": work}) or {})
    assert _gate({"kind": "work", "work": work}) == {"v": 1, "kind": "work", "work": work}


def test_a_work_turn_never_keeps_a_verdict() -> None:
    payload = _gate({"kind": "work", "verdict": {"value": "REI 60", "subject": "x"}})
    assert payload == {"v": 1, "kind": "work"}
