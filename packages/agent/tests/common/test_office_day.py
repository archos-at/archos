from __future__ import annotations

from dataclasses import replace
from datetime import UTC
from datetime import date
from datetime import datetime

import pytest

from agent.common.knowledge_context import UNAVAILABLE
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.office_day import office_today
from agent.common.wire_values import time_zone_of

AFTER_MIDNIGHT_IN_WINTER = datetime(2026, 12, 22, 23, 39, tzinfo=UTC)
AFTER_MIDNIGHT_IN_SUMMER = datetime(2026, 7, 14, 22, 1, tzinfo=UTC)


@pytest.fixture
def office_in():
    def move(zone: object) -> None:
        set_turn_knowledge_context(replace(UNAVAILABLE, time_zone=time_zone_of(zone)))

    yield move
    set_turn_knowledge_context(None)


@pytest.mark.parametrize(
    ("zone", "instant", "day"),
    [
        ("Europe/Vienna", datetime(2026, 12, 22, 22, 59, tzinfo=UTC), date(2026, 12, 22)),
        ("Europe/Vienna", AFTER_MIDNIGHT_IN_WINTER, date(2026, 12, 23)),
        ("Europe/Vienna", AFTER_MIDNIGHT_IN_SUMMER, date(2026, 7, 15)),
        ("Europe/Lisbon", AFTER_MIDNIGHT_IN_WINTER, date(2026, 12, 22)),
    ],
)
def test_today_is_the_day_on_the_offices_wall_and_not_the_servers(office_in, zone: str, instant: datetime, day: date):
    office_in(zone)
    assert office_today(instant) == day


@pytest.mark.parametrize("zone", [None, "", "Atlantis/Capital", "../etc/passwd", 7])
def test_a_zone_nobody_knows_falls_back_to_utc(office_in, zone: object):
    office_in(zone)
    assert office_today(AFTER_MIDNIGHT_IN_WINTER) == date(2026, 12, 22)
