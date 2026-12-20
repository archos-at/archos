from __future__ import annotations

import base64
import logging
import os
from typing import Any

from starlette.datastructures import Headers

from agent.project_context import ORGANIZATION_ID_HEADER
from agent.project_context import PROJECT_ID_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_HEADER
from agent.project_context import REQUEST_CONTEXT_ENVELOPE_SIG_HEADER
from agent.project_context import USER_ID_HEADER

logger = logging.getLogger(__name__)

JOB_DEGRADED_EVENT_TYPE = "job.degraded"

_DEGRADED_EVENT_FIELDS = ("research_truncated", "truncation_reason", "degraded_reasons")

WORKER_IDENTITY_HEADERS: tuple[str, ...] = (PROJECT_ID_HEADER, ORGANIZATION_ID_HEADER, USER_ID_HEADER)

WORKER_ENVELOPE_HEADERS: tuple[str, ...] = (REQUEST_CONTEXT_ENVELOPE_HEADER, REQUEST_CONTEXT_ENVELOPE_SIG_HEADER)


def _identity_values(identity: dict) -> tuple[object, object, object]:
    return (identity.get("project_id"), identity.get("organization_id"), identity.get("user_id"))


def _normalize_trace_id(trace_id: int | str | None) -> int | None:
    if trace_id is None:
        return None
    if isinstance(trace_id, int):
        return trace_id
    try:
        return int(trace_id, 16)
    except ValueError:
        return int(trace_id)


def _b64url_encode_text(value: str) -> str:
    return base64.urlsafe_b64encode(value.encode()).rstrip(b"=").decode()


def _inject_worker_headers(context_state: Any, headers: dict[str, str]) -> None:
    request_attrs = context_state.metadata.get()
    existing = dict(request_attrs.headers) if request_attrs and request_attrs.headers else {}
    request_attrs._request.headers = Headers(headers={**existing, **headers})
    context_state.metadata.set(request_attrs)


def _run_user_info(user_info: dict | None, envelope_headers: dict[str, str] | None) -> dict | None:
    if user_info is not None or not envelope_headers:
        return user_info
    from agent.project_context import RequestContext
    from agent.turn.context import user_info_for

    request = RequestContext.from_headers(envelope_headers, secret=os.environ.get("INTERNAL_API_TOKEN"))
    return user_info_for(request)
