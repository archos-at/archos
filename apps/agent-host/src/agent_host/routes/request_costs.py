from __future__ import annotations

from fastapi import Request

from agent.common.cost_tracking import CostTracker
from agent.common.cost_tracking import UsageEvent
from agent.common.cost_tracking import cost_tracker_var
from agent.project_context import ORGANIZATION_ID_HEADER
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import USER_ID_HEADER

from .document_search import request_office


class RequestCosts(CostTracker):
    def record(self, event: UsageEvent) -> None:
        super().record(event)
        self.flush(wait=False)


def _named(request: Request, header: str) -> str | None:
    return (request.headers.get(header) or "").strip() or None


async def book_model_calls_to_the_office(request: Request) -> None:
    office = request_office(request) or _named(request, ORGANIZATION_ID_HEADER)
    if office is None:
        return
    cost_tracker_var.set(
        RequestCosts(
            organization_id=office,
            user_id=_named(request, USER_ID_HEADER),
            project_id=_named(request, PROJECT_ID_HEADER),
        )
    )
