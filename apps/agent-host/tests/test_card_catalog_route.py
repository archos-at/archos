import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.cards.models import AnswerCard
from agent_host.routes.cards import add_card_catalog_routes

_CARD_TYPES = [getattr(c.model_fields["type"].annotation, "__args__", ("?",))[0] for c in AnswerCard.__args__]


@pytest.fixture
def app():
    app = FastAPI()
    router = APIRouter()
    add_card_catalog_routes(router)
    app.include_router(router)
    return app


@pytest.fixture
async def catalog(app):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/v1/platform/cards")
    assert response.status_code == 200
    return response.json()


async def test_lists_every_card_type_with_a_count(catalog):
    assert [card["type"] for card in catalog["cards"]] == _CARD_TYPES
    assert catalog["cardCount"] == len(_CARD_TYPES)
