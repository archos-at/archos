from __future__ import annotations

from datetime import UTC
from datetime import date
from datetime import datetime

from agent.common.knowledge_context import turn_knowledge_context


def office_today(now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(turn_knowledge_context().time_zone or UTC).date()
