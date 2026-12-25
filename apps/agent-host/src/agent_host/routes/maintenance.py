import asyncio
import logging
import os
from typing import Any

import psycopg
from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel

from agent.tools.documents.draft_store import delete_conversation_drafts
from agent.tools.execute.tool_data import delete_conversation_tool_data

from .internal_auth import _DEV_APP_ENVS  # noqa: F401 - re-export for backwards compatibility
from .internal_auth import _DEV_DEFAULT_TOKEN  # noqa: F401 - re-export for backwards compatibility
from .internal_auth import _require_internal_token

logger = logging.getLogger(__name__)


class PurgeProjectResourcesRequest(BaseModel):
    collection_name: str | None = None
    conversation_ids: list[str] = []


def _jobs_dsn() -> str | None:
    dsn = os.environ.get("SUMMARY_DB")
    return dsn.replace("+psycopg", "") if dsn else None


async def _purge_jobs(collection_name: str) -> int:
    dsn = _jobs_dsn()
    if dsn is None:
        return 0
    escaped = collection_name.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"
    async with await psycopg.AsyncConnection.connect(dsn) as conn:
        async with conn.cursor() as cur:
            await cur.execute(
                "SELECT DISTINCT job_id FROM job_events WHERE event_data LIKE %s ESCAPE '\\'",
                (pattern,),
            )
            job_ids = [row[0] for row in await cur.fetchall()]
            if not job_ids:
                return 0
            await cur.execute("DELETE FROM job_events WHERE job_id = ANY(%s)", (job_ids,))
            await cur.execute("DELETE FROM job_access WHERE job_id = ANY(%s)", (job_ids,))
            await cur.execute("DELETE FROM job_info WHERE job_id = ANY(%s)", (job_ids,))
        await conn.commit()
    return len(job_ids)


async def _purge_checkpoints(conversation_ids: list[str]) -> None:
    dsn = os.environ.get("CHECKPOINT_DB")
    if not dsn or not conversation_ids:
        return
    async with await psycopg.AsyncConnection.connect(dsn) as conn:
        async with conn.cursor() as cur:
            for table in ("checkpoint_writes", "checkpoint_blobs", "checkpoints"):
                await cur.execute(
                    f"DELETE FROM {table} WHERE thread_id = ANY(%s)",  # nosec B608 - fixed table names
                    (conversation_ids,),
                )
        await conn.commit()


async def _purge_working_directories(conversation_ids: list[str]) -> None:
    for conversation_id in conversation_ids:
        await delete_conversation_tool_data(conversation_id)
        await delete_conversation_drafts(conversation_id)


async def list_tenant_scopes() -> dict[str, Any]:
    try:
        from knowledge_layer.vector_store import Physical
        from knowledge_layer.vector_store import physical_for_scope
    except ImportError as exc:  # the knowledge layer's store extra is not installed here
        raise HTTPException(status_code=409, detail="this deployment has no Qdrant store") from exc
    from agent.knowledge import factory as knowledge_factory

    ingestor = knowledge_factory.get_active_ingestor()
    if ingestor is None:
        raise HTTPException(status_code=503, detail="No active ingestor; scopes cannot be listed")
    try:
        collections = await asyncio.to_thread(ingestor.list_collections)
    except Exception as exc:
        logger.warning("tenant-scopes: could not list vector-store collections: %s", exc)
        raise HTTPException(status_code=503, detail="Vector store unavailable") from exc
    scopes = sorted(
        info.name for info in collections if info.chunk_count > 0 and physical_for_scope(info.name) is Physical.OFFICE
    )
    return {"status": "ok", "scopes": scopes}


def add_tenant_scope_routes(router: APIRouter) -> None:

    @router.get(
        "/v1/maintenance/tenant-scopes",
        tags=["maintenance"],
        summary="List every office scope that holds chunks (internal)",
    )
    async def tenant_scopes_route(request: Request) -> dict:
        _require_internal_token(request)
        return await list_tenant_scopes()


def add_maintenance_routes(router: APIRouter) -> None:

    @router.post(
        "/v1/maintenance/purge-project-resources",
        tags=["maintenance"],
        summary="Purge Python-side resources of a deleted project (internal)",
    )
    async def purge_project_resources(
        body: PurgeProjectResourcesRequest,
        request: Request,
    ) -> dict:
        _require_internal_token(request)

        collection_deleted = False
        collection_status = "not_found"
        jobs_deleted = 0

        if body.collection_name:
            from agent.knowledge.factory import clear_collection_summaries
            from agent.knowledge.factory import get_active_ingestor

            ingestor = get_active_ingestor()
            try:
                exists = ingestor is not None and await asyncio.to_thread(ingestor.get_collection, body.collection_name)
            except Exception as e:
                logger.warning(
                    "Purge of '%s' could not reach the vector store: %s", body.collection_name, type(e).__name__
                )
                raise HTTPException(status_code=503, detail="Vector store unavailable") from e
            if exists:
                collection_deleted = await asyncio.to_thread(ingestor.delete_collection, body.collection_name)
                collection_status = "deleted" if collection_deleted else "failed"
            await asyncio.to_thread(clear_collection_summaries, body.collection_name)
            jobs_deleted = await _purge_jobs(body.collection_name)

        await _purge_checkpoints(body.conversation_ids)
        await _purge_working_directories(body.conversation_ids)

        return {
            "status": "failed" if collection_status == "failed" else "ok",
            "collection_status": collection_status,
            "collection_deleted": collection_deleted,
            "jobs_deleted": jobs_deleted,
            "checkpoints_purged_for": len(body.conversation_ids),
        }
