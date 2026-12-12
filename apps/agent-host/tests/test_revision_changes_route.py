from __future__ import annotations

import json

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from fastapi.testclient import TestClient
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from knowledge_layer_testing.sheet_fixtures import dimension

from agent_host.routes.revision_changes import REVISION_CHANGES_PATH
from agent_host.routes.revision_changes import add_revision_changes_routes

TOKEN = "real-secret"  # pragma: allowlist secret


def _sheet(label: str) -> SheetPage:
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
    return page


@pytest.fixture
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)
    monkeypatch.setenv("APP_ENV", "production")
    app, router = FastAPI(), APIRouter()
    add_revision_changes_routes(router)
    app.include_router(router)
    return TestClient(app)


def _files(older: bytes, newer: bytes) -> dict:
    return {"older": ("older.pdf", older, "application/pdf"), "newer": ("newer.pdf", newer, "application/pdf")}


def _post(client: TestClient, older: bytes, newer: bytes, body: dict):
    return client.post(
        REVISION_CHANGES_PATH,
        files=_files(older, newer),
        data={"body": json.dumps(body)},
        headers={"x-internal-token": TOKEN},
    )


def test_the_route_refuses_a_caller_without_the_internal_token(client: TestClient):
    assert client.post(REVISION_CHANGES_PATH, files=_files(b"a", b"b")).status_code == 403


def test_the_route_answers_the_slice_with_each_change_in_words_and_places(client: TestClient):
    response = _post(client, build_sheet_pdf([_sheet("6,35")]), build_sheet_pdf([_sheet("6,05")]), {})

    assert response.status_code == 200, response.text
    found = response.json()
    assert found["pairs"] == 1 and found["came"] == [] and found["went"] == []
    (page,) = found["pages"]
    assert page["state"] == "aligned" and (page["older_page"], page["newer_page"]) == (1, 1)
    (change,) = page["changes"]
    assert change["kind"] == "changed" and change["guard"] == "dimension"
    assert change["figures"] == [{"kind": "changed", "before": "6,35", "after": "6,05"}]
    assert change["found_at"] == 0 and change["older_box"]["w"] > 0


def test_a_later_slice_answers_only_its_pairs(client: TestClient):
    older = build_sheet_pdf([_sheet("6,35"), _sheet("6,35")])
    newer = build_sheet_pdf([_sheet("6,35"), _sheet("6,05")])

    found = _post(client, older, newer, {"start": 1, "count": 1}).json()

    assert found["pairs"] == 2 and [page["newer_page"] for page in found["pages"]] == [2]


def test_a_body_that_does_not_parse_is_refused(client: TestClient):
    pdf = build_sheet_pdf([_sheet("6,35")])

    assert _post(client, pdf, pdf, {"count": 13}).status_code == 422
