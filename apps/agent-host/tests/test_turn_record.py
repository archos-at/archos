from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import TurnResult
from agent_host.turn_record import MAX_STEP_ROWS
from agent_host.turn_record import TurnFrames
from agent_host.turn_record import touches_steps
from agent_host.turn_record import turn_row_metadata

WIRE = Path(__file__).resolve().parents[3] / "contracts" / "wire" / "v2"


def _frames(name: str) -> list[dict]:
    return [json.loads(line) for line in (WIRE / name).read_text(encoding="utf-8").splitlines() if line.strip()]


def _frame(seq: int, **body: Any) -> dict[str, Any]:
    return {"v": 2, "conversation_id": "conv_1", "turn_id": "turn-1", "seq": seq, **body}


def _tool(seq: int, kind: str, status: str) -> dict[str, Any]:
    return _frame(seq, type=kind, step={"kind": "tool", "id": "tool:1", "tool": "search", "status": status})


def _skill(seq: int, phase: str, title: str | None = None) -> dict[str, Any]:
    step = {"kind": "skill", "id": "skill:a", "skill": "a", "phase": phase, **({"title": title} if title else {})}
    return _frame(seq, type="STEP_FINISHED", step=step)


def test_keeps_every_step_and_steering_frame_of_a_recorded_turn_and_nothing_else():
    kept = {
        frame["type"] if frame["type"] != "CUSTOM" else f"CUSTOM:{frame['name']}"
        for name in ("turn-steered.jsonl", "turn-note-withdrawn.jsonl", "turn-answered.jsonl")
        for frame in _frames(name)
        if touches_steps(frame)
    }

    assert kept == {
        "STEP_STARTED",
        "STEP_FINISHED",
        "CUSTOM:steer_received",
        "CUSTOM:steer_applied",
        "CUSTOM:steer_withdrawn",
    }


def test_keeps_per_row_the_first_the_newest_titled_and_the_newest_frame():
    frames = TurnFrames(maxlen=3)
    sent = [
        _frame(1, type="RUN_STARTED", message_id="answer-1"),
        _tool(2, "STEP_STARTED", "ok"),
        *(_tool(3 + index, "STEP_STARTED", "ok") for index in range(20)),
        _tool(23, "STEP_FINISHED", "error"),
        _skill(24, "offered"),
        _skill(25, "activated", "Brandschutznachweis"),
        _skill(26, "loaded"),
        _frame(27, type="CUSTOM", name="steer_received", value={"steer_id": "st_1", "text": "die Treppe"}),
        _frame(28, type="CUSTOM", name="steer_applied", value={"steer_id": "st_1", "round": 2}),
    ]
    for frame in sent:
        frames.append(frame)

    assert [frame["seq"] for frame in frames] == [26, 27, 28]  # the replay window
    assert [frame["seq"] for frame in frames.steps] == [2, 23, 24, 25, 26, 27, 28]


def test_keeps_the_rows_the_stored_derivation_reads_and_no_more():
    frames = TurnFrames(maxlen=10)
    for seq in range(1, MAX_STEP_ROWS + 6):
        frames.append(_frame(seq, type="STEP_STARTED", step={"kind": "tool", "id": f"tool:{seq}", "tool": "search"}))
    frames.append(_frame(MAX_STEP_ROWS + 6, type="STEP_FINISHED", step={"kind": "tool", "id": "tool:1", "tool": "s"}))

    kept = frames.steps
    assert len(kept) == MAX_STEP_ROWS + 1
    assert kept[0]["seq"] == 1 and kept[-1]["seq"] == MAX_STEP_ROWS + 6  # a kept row still takes its end


def test_a_refused_and_a_failed_turn_say_so_beside_their_text():
    refused = RunFinishedBody(outcome="refused", result=TurnResult(message_id="m-1", text="Kontingent erreicht."))
    failed = RunFinishedBody(
        outcome="answered", result=TurnResult(message_id="m-2", text="Das ging nicht.", routing_decision="error")
    )

    assert (turn_row_metadata(refused) or {})["refused"] is True
    metadata = turn_row_metadata(failed) or {}
    assert (metadata["routing_decision"], "refused" in metadata) == ("error", False)
