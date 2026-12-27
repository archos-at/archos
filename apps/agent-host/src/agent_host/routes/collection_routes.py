import asyncio
import logging

from fastapi import APIRouter
from fastapi import Depends
from fastapi import HTTPException

from agent.knowledge.base import BaseIngestor
from agent.knowledge.schema import CollectionInfo

logger = logging.getLogger(__name__)


def _require_ingestor() -> BaseIngestor:
    from agent.knowledge.factory import get_active_ingestor

    ingestor = get_active_ingestor()
    if ingestor is None:
        raise HTTPException(status_code=503, detail="Knowledge API not configured")
    return ingestor


async def require_collection(ingestor: BaseIngestor, name: str) -> CollectionInfo:
    try:
        collection = await asyncio.to_thread(ingestor.get_collection, name)
    except Exception as e:
        logger.warning("Could not read collection '%s' from the vector store: %s", name, type(e).__name__)
        raise HTTPException(status_code=503, detail="Vector store unavailable") from e
    if collection is None:
        raise HTTPException(status_code=404, detail=f"Collection '{name}' not found")
    return collection


def add_collection_routes(router: APIRouter):

    @router.get(
        "/v1/collections/{name}",
        response_model=CollectionInfo,
        tags=["collections"],
        summary="Get collection details",
    )
    async def get_collection(
        name: str,
        ingestor: BaseIngestor = Depends(_require_ingestor),
    ) -> CollectionInfo:
        return await require_collection(ingestor, name)

    @router.delete(
        "/v1/collections/{name}",
        tags=["collections"],
        summary="Delete a collection",
    )
    async def delete_collection(
        name: str,
        ingestor: BaseIngestor = Depends(_require_ingestor),
    ) -> dict:
        try:
            success = await asyncio.to_thread(ingestor.delete_collection, name)
            if not success:
                raise HTTPException(status_code=500, detail=f"Failed to delete collection '{name}'")
            return {"success": True, "collection": name}
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Failed to delete collection '{name}': {e}")
            raise HTTPException(status_code=500, detail=str(e))
