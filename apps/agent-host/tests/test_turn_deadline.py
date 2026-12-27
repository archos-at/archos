from __future__ import annotations

from agent.common import turn_clock
from agent_host.chat_turn import TurnDeadline


async def test_the_graph_is_told_when_its_turn_ends():
    async with TurnDeadline(2700).running():
        clock = turn_clock.current()
        assert clock is not None and 2690 < clock.left() <= 2700

    assert turn_clock.current() is None


async def test_a_turn_without_a_deadline_has_no_clock():
    async with TurnDeadline(0).running():
        assert turn_clock.current() is None
