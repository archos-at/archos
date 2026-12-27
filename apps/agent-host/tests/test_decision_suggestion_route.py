import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient

from agent.common import decision_suggestion
from agent_host.routes.decision_suggestion import add_decision_suggestion_routes

TOKEN = "decision-suggestion-test-token"
BODY = {
    "statement": "Wir gehen auf Fernwärme",
    "folders": [{"name": "Haustechnik", "examples": ["Lüftung im Keller"]}],
    "held": [{"id": "d1", "statement": "Heizung über Wärmepumpe"}],
}


@pytest.fixture
def app(monkeypatch: pytest.MonkeyPatch) -> FastAPI:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    app = FastAPI()
    router = APIRouter()
    add_decision_suggestion_routes(router)
    app.include_router(router)
    return app


async def _post(app: FastAPI, body: dict, token: str = TOKEN):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        headers = {"x-internal-token": token, "x-organization-id": "org_1"}
        return await client.post("/v1/decision-suggestion", json=body, headers=headers)


async def test_it_asks_for_the_office_that_called_and_answers_what_was_found(app, monkeypatch) -> None:
    async def suggest(statement, folders, held, *, organization_id):
        assert (statement, folders[0].name, held[0].id, organization_id) == (
            BODY["statement"],
            "Haustechnik",
            "d1",
            "org_1",
        )
        return decision_suggestion.Suggestion(folder="Haustechnik", conflicts=("d1",))

    monkeypatch.setattr(decision_suggestion, "suggest", suggest)
    response = await _post(app, BODY)
    assert response.json() == {"folder": "Haustechnik", "conflicts": ["d1"]}


async def test_only_our_own_service_may_ask(app) -> None:
    assert (await _post(app, BODY, token="another")).status_code == 403


async def test_it_refuses_more_than_it_would_ask_about(app) -> None:
    many = [{"id": f"d{place}", "statement": "x"} for place in range(65)]
    assert (await _post(app, {**BODY, "held": many})).status_code == 422
