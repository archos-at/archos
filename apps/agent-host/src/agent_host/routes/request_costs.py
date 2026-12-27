from __future__ import annotations

import os

from fastapi import Request

from agent.common.cost_tracking import CostTracker
from agent.common.cost_tracking import UsageEvent
from agent.common.cost_tracking import cost_tracker_var
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import USER_ID_HEADER
from agent.project_context import RequestContext

from .internal_auth import internal_office


class RequestCosts(CostTracker):
    starts_folder_cards = False

    def record(self, event: UsageEvent) -> None:
        super().record(event)
        self.flush(wait=False)


def _person_and_project(request: Request) -> tuple[str | None, str | None]:
    signed = RequestContext.from_envelope(
        request.headers.get(REQUEST_CONTEXT_ENVELOPE_HEADER),
        request.headers.get(REQUEST_CONTEXT_ENVELOPE_SIG_HEADER),
        os.environ.get("INTERNAL_API_TOKEN"),
    )
    if signed is not None:
        return signed.user_id, signed.project_id
    named = ((request.headers.get(header) or "").strip() or None for header in (USER_ID_HEADER, PROJECT_ID_HEADER))
    return next(named), next(named)


async def book_model_calls_to_the_office(request: Request) -> None:
    office = internal_office(request)
    if office is None:
        return
    user_id, project_id = _person_and_project(request)
    cost_tracker_var.set(RequestCosts(organization_id=office, user_id=user_id, project_id=project_id))
