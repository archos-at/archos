from __future__ import annotations

import time
from typing import Any

from shapely.geometry import box

from agent.common import decisions
from agent.common.decisions import Decision
from agent.drawings import room_referee
from agent.drawings import sheet_rooms
from agent.drawings.page_rooms import room_labels
from agent.drawings.room_referee import Dispute
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request
from agent.drawings.sheet_reading import Label
from agent.drawings.sheet_reading import SheetReading
from agent.drawings.sheet_types import Segment
from agent.drawings.sheet_types import SegmentTable
from agent.drawings.sheet_types import Sheet

A1_PT = (2384.0, 1684.0)


def _sheet(segments: list[Segment]) -> Sheet:
    return Sheet(*A1_PT, 841.0, 594.0, "A1", 0, 1.0, SegmentTable.of(segments), (), (), False)


def _hatch(count: int) -> list[Segment]:
    places = [(100 + (n % 200) * 0.5, 100 + (n // 200) * 0.5) for n in range(count)]
    return [Segment(x, y, x + 1, y, 0.25, False, False, 0) for x, y in places]


def test_a_page_too_dense_to_read_for_rooms_is_refused_within_seconds():
    sheet = _sheet(_hatch(41_000))

    started = time.process_time()
    answer = sheet_rooms.detect_rooms(sheet, Request())
    elapsed = time.process_time() - started

    assert isinstance(answer, NoNumber) and answer.cause == "too_dense"
    assert "click inside one room" in answer.remedy
    assert elapsed < 3.0


def _label(text: str) -> Label:
    return Label(text, ((0.0, 0.0),), 0.9, ())


def test_on_a_page_of_numbered_rooms_a_word_label_names_a_part_of_a_room():
    reading = SheetReading(tuple(_label(text) for text in ("1.01", "1.02", "1.03", "Dusche")), ())

    assert [label.text for label in room_labels(reading)] == ["1.01", "1.02", "1.03"]


def test_on_a_page_of_named_rooms_every_name_labels_a_room_and_a_printed_area_none():
    reading = SheetReading(tuple(_label(text) for text in ("Küche", "Bad", "WC 1", "ZF: 49.7m2")), ())

    assert [label.text for label in room_labels(reading)] == ["Küche", "Bad", "WC 1"]


def _referee(picks: dict[str, tuple[str, float]]):
    def decide(state: Any, questions: dict[str, dict], **_: Any) -> Decision:
        answers = {
            key: {"type": "choice", "choice": picks[key][0], "probabilities": {picks[key][0]: picks[key][1]}}
            for key in questions
        }
        return Decision(answers=answers, model="referee")

    return decide


def _disputes(count: int) -> list[Dispute]:
    return [Dispute(str(n), box(0, 0, 100, 100), box(0, 0, 100, 60)) for n in range(count)]


def test_the_referee_names_the_reading_whose_panel_it_picked_and_leaves_an_unsure_pick_unsettled(monkeypatch):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(room_referee, "_pair_png", lambda *_: b"png")
    picks = {"room1": ("A", 0.9), "room2": ("A", 0.9), "room3": ("B", 0.6)}
    monkeypatch.setattr(decisions, "decide_blocking", _referee(picks))

    assert room_referee.settle(_sheet([]), _disputes(3)) == ["walls", "weights", None]


def test_without_the_decision_model_every_disputed_room_keeps_both_outlines():
    assert room_referee.settle(_sheet([]), _disputes(2)) == [None, None]


def test_the_referee_is_asked_once_a_sheet_and_again_only_after_a_call_that_failed(monkeypatch):
    monkeypatch.setenv("DECISIONS_ENABLED", "true")
    monkeypatch.setattr(room_referee, "_pair_png", lambda *_: b"png")
    answer = _referee({"room1": ("A", 0.9), "room2": ("A", 0.9)})
    calls: list[list[str]] = []

    def decide(state: Any, questions: dict[str, dict], **options: Any) -> Decision:
        calls.append(sorted(questions))
        if len(calls) == 1:
            raise TimeoutError("no answer")
        return answer(state, questions, **options)

    monkeypatch.setattr(decisions, "decide_blocking", decide)
    sheet = _sheet([])

    assert room_referee.settle(sheet, _disputes(2)) == [None, None]
    assert room_referee.settle(sheet, _disputes(2)) == ["walls", "weights"]
    assert room_referee.settle(sheet, _disputes(2)) == ["walls", "weights"]
    assert len(calls) == 2
