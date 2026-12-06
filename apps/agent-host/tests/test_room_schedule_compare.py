import io
import uuid

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient
from knowledge_layer.page_image import PageImageUnavailable
from knowledge_layer_testing.sheet_fixtures import SheetPage
from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
from openpyxl import Workbook

from agent_host.routes.room_schedule_compare import add_room_schedule_compare_routes

COLLECTION = "proj_a"
URL = f"/v1/collections/{COLLECTION}/room-schedule-compare"
PLAN_ID, SCHEDULE_ID = str(uuid.uuid4()), str(uuid.uuid4())


def _plan() -> bytes:
    page = SheetPage()
    for index, line in enumerate(["1.01", "Büro", "12,40 m²"]):
        page.text(100, 700 - 10 * index, line, size=8)
    return build_sheet_pdf([page])


def _schedule() -> bytes:
    workbook = Workbook()
    for row in (["Raum-Nr.", "Bezeichnung", "Fläche"], ["1.01", "Büro", 14.2]):
        workbook.active.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.fixture
def stored(monkeypatch):
    files = {"Grundriss.pdf": _plan(), "Raumbuch.xlsx": _schedule()}
    asked: list[tuple[str, str | None]] = []

    async def load(collection, file_name, *, organization_id=None, document_id=None):
        assert collection == COLLECTION
        asked.append((file_name, document_id))
        if file_name not in files:
            raise PageImageUnavailable("not_stored")
        return files[file_name]

    monkeypatch.setattr("knowledge_layer.page_image.load_stored_bytes", load)
    return files, asked


def _body(**plan) -> dict:
    return {
        "plans": [{"document_id": PLAN_ID, "file_name": "Grundriss.pdf", **plan}],
        "schedule": {"document_id": SCHEDULE_ID, "file_name": "Raumbuch.xlsx"},
    }


async def _post(body: dict):
    app = FastAPI()
    router = APIRouter()
    add_room_schedule_compare_routes(router)
    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(URL, json=body)


async def test_the_area_that_differs_is_named_with_its_place(stored):
    response = await _post(_body())

    assert response.status_code == 200
    room = response.json()["rooms"][0]
    assert room["status"] == "differs" and room["checks"]["area"] == "differs"
    assert room["plan"]["source"] == PLAN_ID and room["plan"]["page"] == 1 and room["row"]["row"] == 2
    assert room["area_difference"] == pytest.approx(-1.8)
    assert ("Grundriss.pdf", PLAN_ID) in stored[1]


async def test_a_plan_that_is_not_stored_is_named_not_dropped(stored):
    del stored[0]["Grundriss.pdf"]

    response = await _post(_body())

    assert response.status_code == 200
    assert response.json()["unread"][0] == {"source": PLAN_ID, "page": None, "reason": "unreadable"}


async def test_a_missing_schedule_is_a_404(stored):
    del stored[0]["Raumbuch.xlsx"]

    assert (await _post(_body())).status_code == 404


async def test_no_plan_is_refused():
    body = _body()
    body["plans"] = []

    assert (await _post(body)).status_code == 422
