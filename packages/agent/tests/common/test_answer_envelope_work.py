from __future__ import annotations

import json
import pathlib

from agent.common.answer_envelope import WORK_ITEMS_MAX
from agent.common.answer_envelope import WORK_TEXT_MAX_CHARS
from agent.common.answer_envelope import AnswerMeta
from agent.common.envelope_gates import gate_answer_meta

FIXTURE = json.loads(
    pathlib.Path(__file__).resolve().parents[4].joinpath("tests/fixtures/answer_meta/work_payload.json").read_text()
)


def _gate(envelope: dict) -> dict | None:
    return gate_answer_meta(AnswerMeta.model_validate({"answer": "x", **envelope}), prose_chars=200)


def test_the_gated_work_report_matches_the_shared_fixture() -> None:
    assert _gate({"kind": "work", "topic": FIXTURE["topic"], "work": FIXTURE["work"]}) == FIXTURE


def test_a_work_report_survives_only_on_a_work_turn() -> None:
    work = {"proposed": [{"text": "Ordner anlegen", "ref": "p1"}]}
    assert "work" not in (_gate({"kind": "walkthrough", "work": work}) or {})
    assert "work" not in (_gate({"work": work}) or {})
    assert _gate({"kind": "work", "work": work}) == {"v": 1, "kind": "work", "work": work}


def test_each_list_is_bounded_and_a_paragraph_is_not_a_line() -> None:
    lines = [{"text": f"Schritt {n}"} for n in range(WORK_ITEMS_MAX + 3)]
    paragraph = {"text": "x" * (WORK_TEXT_MAX_CHARS + 1)}
    long_ref = {"text": "Mitglied aufnehmen", "ref": "r" * 200, "who": "Lena Berger"}
    payload = _gate({"kind": "work", "work": {"next": [paragraph, *lines], "proposed": [long_ref], "done": []}})
    assert payload is not None
    assert len(payload["work"]["next"]) == WORK_ITEMS_MAX
    assert payload["work"]["next"][0] == {"text": "Schritt 0"}
    assert payload["work"]["proposed"] == [{"text": "Mitglied aufnehmen", "who": "Lena Berger"}]
    assert "done" not in payload["work"]


def test_a_work_turn_never_keeps_a_verdict() -> None:
    payload = _gate({"kind": "work", "verdict": {"value": "REI 60", "subject": "x"}})
    assert payload == {"v": 1, "kind": "work"}
