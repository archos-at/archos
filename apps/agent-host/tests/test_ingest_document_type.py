from unittest.mock import MagicMock

import httpx
import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.knowledge.document_classification import DISCIPLINE_TAGS
from agent.knowledge.document_classification import DOCUMENT_TYPE_TAGS
from agent.knowledge.factory import clear_active_ingestor
from agent.knowledge.factory import set_active_ingestor
from agent_host.routes.ingest import add_ingest_routes

BODY = {
    "file_ref": "http://seaweedfs.test/bucket/letter.pdf?X-Amz-Signature=abc",
    "collection": "proj_test123",
    "document_id": "doc-1",
}


@pytest.fixture
def mock_ingestor():
    ingestor = MagicMock()
    ingestor.backend_name = "test"
    ingestor.submit_job.return_value = "job_type_1"
    set_active_ingestor(ingestor)
    yield ingestor
    clear_active_ingestor()


@pytest.fixture
def app(mock_ingestor, monkeypatch):
    monkeypatch.setenv("SEAWEED_PUBLIC_ENDPOINT", "http://seaweedfs.test")
    monkeypatch.setenv("SEAWEED_ENDPOINT", "http://seaweedfs.test")
    app = FastAPI()
    router = APIRouter()
    add_ingest_routes(router)
    app.include_router(router)
    return app


async def _ingest(app, body: dict) -> httpx.Response:
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post("/v1/ingest", json=body)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "outside",
    [
        "not-a-type",
        DISCIPLINE_TAGS[0],
        DOCUMENT_TYPE_TAGS[0].upper(),
        "",
    ],
)
async def test_a_type_outside_the_vocabulary_is_refused_before_a_job_exists(app, mock_ingestor, outside):
    response = await _ingest(app, {**BODY, "document_type": outside})

    assert response.status_code == 422
    mock_ingestor.submit_job.assert_not_called()
