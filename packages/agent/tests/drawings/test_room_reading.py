from __future__ import annotations

import dataclasses
import io

import pytest
from agent_testing.room_plans import RoomPlan
from agent_testing.sheets import sheet_of
from PIL import Image

from agent.common.decisions import Decision
from agent.drawings import room_reading
from agent.drawings import sheet_rooms
from agent.drawings.sheet_answers import NoNumber
from agent.drawings.sheet_measure import Request


@pytest.fixture(scope="module")
def found():
    drawn = RoomPlan()
    sheet = sheet_of(drawn.page)
    return sheet, sheet_rooms.detect_rooms(sheet, Request(calibrations=drawn.calibrations()))


def _saw(use: str, room: float = 0.95, several: float = 0.05) -> Decision:
    return Decision(
        answers={
            "use": {"type": "choice", "choice": use, "probabilities": {use: 0.8}},
            "room": {"type": "noul", "noul": room},
            "several": {"type": "noul", "noul": several},
        }
    )


class TestTheCrop:
    def test_each_room_is_shown_tinted_within_the_size_the_model_takes(self, found):
        sheet, rooms = found
        for room in rooms.rooms:
            image = Image.open(io.BytesIO(room_reading.crop_png(sheet, room.points)))
            assert 280 <= min(image.size) and max(image.size) <= room_reading.CROP_LONG_SIDE_PX
            assert image.histogram()[room_reading.TINT] > 0


class TestTheReading:
    def test_every_room_gets_its_reading_and_keeps_its_measurement(self, found, monkeypatch):
        sheet, rooms = found
        seen: list = []

        def decide(states, questions, **kwargs):
            seen.append((states, kwargs["slot"]))
            return [_saw("bathroom", several=0.7)] + [_saw("living")] * (len(states) - 1)

        monkeypatch.setattr(room_reading.decisions, "decide_many_blocking", decide)

        read = room_reading.with_readings(sheet, rooms)

        ((states, slot),) = seen
        assert slot == room_reading.SLOT and len(states) == len(rooms.rooms)
        assert states[0][0]["type"] == "text" and states[0][1]["type"] == "image_url"
        assert [room.answer for room in read.rooms] == [room.answer for room in rooms.rooms]
        assert read.rooms[0].reading == room_reading.RoomReading("bathroom", 0.8, 0.95, 0.7)
        assert "May hold more than one room" in sheet_rooms.render_rooms(read)

    def test_a_room_the_model_did_not_answer_is_still_measured(self, found, monkeypatch):
        sheet, rooms = found
        monkeypatch.setattr(room_reading.decisions, "decide_many_blocking", lambda states, q, **k: [None] * len(states))

        read = room_reading.with_readings(sheet, rooms)

        assert all(room.reading is None for room in read.rooms) and len(read.rooms) == len(rooms.rooms)

    def test_a_failing_model_leaves_the_rooms_as_they_were(self, found, monkeypatch):
        sheet, rooms = found

        def broken(*args, **kwargs):
            raise RuntimeError("endpoint down")

        monkeypatch.setattr(room_reading.decisions, "decide_many_blocking", broken)

        assert room_reading.with_readings(sheet, rooms) is rooms

    def test_an_answer_outside_the_uses_is_no_reading(self):
        assert room_reading.verdict(_saw("ballroom")) is None
        assert room_reading.verdict(None) is None


def test_the_total_leaves_out_what_the_reading_calls_probably_no_room_and_says_so(found):
    _, rooms = found
    first, second, *rest = rooms.rooms
    not_room = dataclasses.replace(first, reading=room_reading.RoomReading("other", 0.9, 0.1, 0.0))
    unmeasured = dataclasses.replace(
        second, answer=NoNumber("no scale", "calibrate", rooms.page, cause="uncalibrated"), reading=None
    )
    read = dataclasses.replace(rooms, rooms=(not_room, unmeasured, *rest))

    text = sheet_rooms.render_rooms(read)

    kept = sum(room.answer.value for room in rest)
    assert f"Total of the {len(rest)} measured room(s): {kept:.3f} m²" in text
    assert "1 room(s) without a number are not in the total." in text
    assert "1 outline(s) the reading calls probably not a room are not in the total." in text
