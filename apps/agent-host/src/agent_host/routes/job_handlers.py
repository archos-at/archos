from __future__ import annotations

import asyncio
import json
import logging
from typing import Any

from fastapi import HTTPException
from fastapi import Request

from agent.common.data_source_registry import get_all_sources

from ..jobs.access import JobCaller
from ..jobs.access import require_verified_principal
from ..jobs.access import signed_job_scope
from ..jobs.job_status import _update_status_if_not_terminal
from .internal_auth import _require_internal_token
from .job_kill import kill_every_active_job
from .job_kill import stop_interrupted_job
from .job_models import DataSource
from .job_models import DataSourcesResponse
from .job_models import InternalJobOutcomeResponse
from .job_models import report_cards

logger = logging.getLogger(__name__)


def _job_caller(request: Request) -> JobCaller:
    principal = require_verified_principal()
    return JobCaller(principal=principal, scope=signed_job_scope(request.headers, principal))


def _job_status_value(status: Any) -> str:
    return str(getattr(status, "value", status)).lower()


async def internal_job_outcome(
    job_store: Any, db_url: str, job_id: str, organization_id: str
) -> InternalJobOutcomeResponse:
    from ..jobs.access import get_job_access
    from ..jobs.conversation_output import run_message_for_outcome

    job = await job_store.get_job(job_id)
    access = await asyncio.get_running_loop().run_in_executor(None, get_job_access, job_id, db_url) if job else None
    if not job or not access or access.get("organization_id") != organization_id:
        raise HTTPException(404, f"Job not found: {job_id}")

    status = _job_status_value(job.status)
    output: dict[str, Any] | None = None
    if job.output:
        try:
            parsed = json.loads(job.output) if isinstance(job.output, str) else job.output
            output = parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError, TypeError:
            output = None

    report = output.get("report") if output and status == "success" else None
    return InternalJobOutcomeResponse(
        job_id=job_id,
        status=status,
        error=job.error if status in ("failure", "interrupted") else None,
        report=report if isinstance(report, str) and report else None,
        cards=report_cards(output.get("cards")) if output and report else None,
        message=run_message_for_outcome(job_id=job_id, status=status, output=output),
    )


async def list_data_sources() -> DataSourcesResponse:
    try:
        from knowledge_layer.vision_credentials import vlm_configured

        vlm_available = await asyncio.to_thread(vlm_configured)
    except Exception:  # noqa: BLE001 — capability probe must never break the listing
        logger.warning("VLM capability probe failed; reporting vlm_available=False", exc_info=True)
        vlm_available = False

    return DataSourcesResponse(
        data_sources=[
            DataSource(
                id=source.id,
                name=source.name,
                description=source.description,
                requires_auth=source.requires_auth,
            )
            for source in get_all_sources()
        ],
        vlm_available=vlm_available,
    )


class JobRouteHandlers:
    def __init__(self, job_store: Any, db_url: str) -> None:
        self.job_store = job_store
        self.db_url = db_url

    async def cancel_job(self, job_id: str, request: Request) -> dict:
        from nat.front_ends.fastapi.async_jobs.job_store import JobStatus

        from ..jobs.access import authorize_job_access

        job = await authorize_job_access(self.job_store, self.db_url, job_id, _job_caller(request))

        if job.status not in (JobStatus.RUNNING.value, JobStatus.SUBMITTED.value):
            raise HTTPException(400, f"Job not cancellable: {job_id} (status: {job.status})")

        written = await _update_status_if_not_terminal(
            self.job_store, job_id, JobStatus.INTERRUPTED, error="cancelled by user"
        )
        if not written:
            raise HTTPException(400, f"Job not cancellable: {job_id} (already finished)")

        await stop_interrupted_job(self.db_url, job_id, reason="cancelled by user")
        logger.info("Cancel requested for job %s: status updated", job_id)

        return {"job_id": job_id, "status": JobStatus.INTERRUPTED.value}

    async def kill_active_jobs(self, request: Request) -> dict:
        _require_internal_token(request)
        return await kill_every_active_job(self.job_store, self.db_url)

    async def get_internal_job_outcome(
        self, job_id: str, organization_id: str, request: Request
    ) -> InternalJobOutcomeResponse:
        _require_internal_token(request)
        return await internal_job_outcome(self.job_store, self.db_url, job_id, organization_id)
