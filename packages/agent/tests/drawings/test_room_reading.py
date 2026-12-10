from __future__ import annotations

from typing import Any

import pytest
from agent_testing import drawing_sheets
from agent_testing.sheets import plan_sheet

from agent.common import decisions
from agent.common.decisions import Decision
from agent.drawings import sheet_rooms
from agent.drawings.sheet_measure import Request

STAMPED = {
    "0.01 Wohnen": 30.69,
    "0.02 Küche": 17.77,
    "0.03 Schlafen": 20.98,
    "0.04 Flur": 21.25,
    "0.05 Bad": 11.84,
    "0.06 Abstellraum": 8.58,
    "0.07 Büro": 28.10,
}


def _yes_to_everything(state: Any, questions: dict[str, dict], **_: Any) -> Decision:
    answers: dict[str, dict] = {}
    for key in questions:
        if key.startswith(("label", "space")):
            answers[key] = {"type": "noul", "noul": 0.9}
        elif key.startswith("use"):
            answers[key] = {"type": "choice", "choice": "office", "probabilities": {"office": 0.9}}
        else:
            answers[key] = {"type": "choice", "choice": "none", "probabilities": {"none": 0.9}}
    return Decision(answers=answers)


def test_a_reading_that_takes_every_text_and_space_for_a_room_still_finds_only_the_stamped_rooms(tmp_path, monkeypatch):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(decisions, "decide_blocking", _yes_to_everything)
    sheet = plan_sheet(drawing_sheets.floor_plan(tmp_path, "C"))

    found = sheet_rooms.detect_rooms(sheet, Request(page=1))

    assert found.read
    measured = {room.name: room.answer.value for room in found.rooms if room.outlined}
    assert measured == pytest.approx(STAMPED, abs=0.01)
    assert len(found.rooms) == len(STAMPED)


def _rooms_but_not_marks(state: Any, questions: dict[str, dict], **_: Any) -> Decision:
    answers = _yes_to_everything(state, questions).answers
    for key, question in questions.items():
        if key.startswith("label") and "WD " in str(question):
            answers[key] = {"type": "noul", "noul": 0.1}
    return Decision(answers=answers)


def test_rooms_whose_windows_are_drawn_as_bare_gaps_in_the_wall_are_measured_whole(tmp_path, monkeypatch):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(decisions, "decide_blocking", _rooms_but_not_marks)
    sheet = plan_sheet(drawing_sheets.engineer_plan(tmp_path))

    found = sheet_rooms.detect_rooms(sheet, Request(page=1))

    measured = {room.name: room.answer.value for room in found.rooms if room.outlined}
    assert measured == pytest.approx(STAMPED, abs=0.01)
    assert len(found.rooms) == len(STAMPED)
