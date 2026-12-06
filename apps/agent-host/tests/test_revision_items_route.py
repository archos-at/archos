from __future__ import annotations

import json

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from knowledge_layer_testing.sheet_fixtures import dimension

from agent_host.routes.revision_items import REVISION_ITEMS_PATH
from agent_host.routes.revision_items import add_revision_items_routes

TOKEN = "real-secret"  # pragma: allowlist secret


def _sheet(label: str) -> bytes:
    page = SheetPage()
    page.style(width=0.7)
    page.rect(120, 120, 600, 300)
    page.line(300, 120, 300, 420)
    for x, name in ((120, "1"), (300, "2"), (720, "3")):
        page.text(x, 90, name, size=9)
    for x, y, name in ((140, 200, "Unit 1"), (400, 200, "Unit 2"), (600, 380, "Corridor")):
        page.text(x, y, name, size=8)
    dimension(page, (120, 460), (720, 460), "21,00")
    dimension(page, (120, 60), (300, 60), label)
    return build_sheet_pdf([page])


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    app, router = FastAPI(), APIRouter()
    add_revision_items_routes(router)
    app.include_router(router)
    return TestClient(app)


def _files(older: bytes, newer: bytes) -> dict:
    return {"older": ("older.pdf", older, "application/pdf"), "newer": ("newer.pdf", newer, "application/pdf")}


def test_the_route_refuses_a_caller_without_the_internal_token(client: TestClient):
    assert client.post(REVISION_ITEMS_PATH, files=_files(b"a", b"b")).status_code == 403


def test_the_route_answers_each_page_with_its_unasked_places(client: TestClient):
    response = client.post(
        REVISION_ITEMS_PATH,
        files=_files(_sheet("6,35"), _sheet("6,05")),
        data={"body": json.dumps({"marks": [], "picked": []})},
        headers={"x-internal-token": TOKEN},
    )

    assert response.status_code == 200, response.text
    (page,) = response.json()["pages"]
    assert page["state"] == "aligned"
    assert [item["guard"] for item in page["changes"]] == ["dimension"]


def test_a_body_that_does_not_fit_is_refused(client: TestClient):
    response = client.post(
        REVISION_ITEMS_PATH,
        files=_files(_sheet("6,35"), _sheet("6,05")),
        data={"body": json.dumps({"marks": [{"id": "m", "page": 1, "x": 2, "y": 0}]})},
        headers={"x-internal-token": TOKEN},
    )

    assert response.status_code == 422
