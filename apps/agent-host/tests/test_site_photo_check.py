import io
from uuid import uuid4

import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient
from knowledge_layer.page_image import PageImage
from knowledge_layer.page_image import PageImageUnavailable

from agent.common.decisions import Decision
from agent_host.routes import site_photo_check as route

URL = "/v1/site-photo-check"
PHOTO_ID = str(uuid4())
PLAN_ID = str(uuid4())
LICENSED_ID = str(uuid4())


def _jpeg(width: int, height: int) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (width, height), "white").save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture(autouse=True)
def stored(monkeypatch):
    files = {PHOTO_ID: _jpeg(1200, 900)}
    pages = {(PLAN_ID, 1): _jpeg(3000, 2000), (LICENSED_ID, 1): _jpeg(3000, 2000)}

    async def load_bytes(collection, file_name, *, organization_id=None, document_id=None, timeout=30.0):
        if document_id not in files:
            raise PageImageUnavailable("not_stored")
        return files[document_id]

    async def load_page(collection, file_name, page, *, organization_id=None, document_id=None, max_dim=None):
        if (document_id, page) not in pages:
            raise PageImageUnavailable("page_not_found")
        return PageImage(jpeg=pages[(document_id, page)], width=3000, height=2000)

    monkeypatch.setattr("knowledge_layer.page_image.load_stored_bytes", load_bytes)
    monkeypatch.setattr("knowledge_layer.page_image.load_page_jpeg", load_page)
    return files


@pytest.fixture(autouse=True)
def licence(monkeypatch):
    from agent.common.licensed_text import LicenceTerms

    terms = {LICENSED_ID: LicenceTerms(licence_class="licensed", ai_processing=False)}
    monkeypatch.setattr(
        "agent.tools.look.place.document_licence",
        lambda collection, name, document_id=None: terms.get(document_id),
    )
    return terms


@pytest.fixture(autouse=True)
def asked(monkeypatch):
    calls: dict = {"which": [], "verdict": [], "pick": "none", "verdicts": [], "offices": []}

    async def decide(state, questions, **kwargs):
        calls["which"].append(list(questions["mark"]["criteria"]))
        calls["offices"].append(kwargs.get("organization_id"))
        pick = calls["pick"]
        return Decision(answers={"mark": {"type": "choice", "choice": pick, "probabilities": {pick: 0.8}}})

    async def decide_many(states, questions, **kwargs):
        calls["verdict"].append(states)
        calls["offices"].append(kwargs.get("organization_id"))
        return calls["verdicts"][: len(states)] or [None] * len(states)

    monkeypatch.setattr("agent.knowledge.site_photo_check.decisions.decide", decide)
    monkeypatch.setattr("agent.knowledge.site_photo_check.decisions.decide_many", decide_many)
    return calls


def _mark(mark_id: str, document_id: str = PLAN_ID, page: int = 1) -> dict:
    return {
        "id": mark_id,
        "collection": "proj_a",
        "file_name": "Grundriss_EG.pdf",
        "document_id": document_id,
        "page": page,
        "x": 0.4,
        "y": 0.4,
        "w": 0.05,
        "h": 0.05,
        "text": "Brandschutztür fehlt",
    }


def _body(*marks: dict) -> dict:
    return {"photo": {"collection": "proj_a", "file_name": "Foto.jpg", "document_id": PHOTO_ID}, "marks": list(marks)}


async def _post(body: dict, office: str | None = None):
    app = FastAPI()
    router = APIRouter()
    route.add_site_photo_check_routes(router)
    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(URL, json=body, headers={"x-organization-id": office} if office else {})


async def test_the_mark_the_photo_shows_comes_back_with_its_verdict(asked):
    asked["pick"] = "m1"
    asked["verdicts"] = [
        Decision(answers={"verdict": {"type": "choice", "choice": "fixed", "probabilities": {"fixed": 0.86}}})
    ]

    response = await _post(_body(_mark("a"), _mark("b")))

    assert response.status_code == 200
    assert response.json() == {
        "marks": [{"id": "b", "concerns": 0.8, "verdict": "fixed", "sure": 0.86}],
        "asked": 2,
        "decided": True,
        "withheld": [],
        "unread": [],
        "photo_unread": False,
    }
    assert asked["which"] == [["m0", "m1", "none"]]


async def test_the_photo_is_judged_for_the_office_that_asks(asked):
    asked["pick"] = "m0"

    await _post(_body(_mark("a")), office="org_1")

    assert asked["offices"] == ["org_1", "org_1"]


async def test_a_licensed_plan_not_confirmed_for_ai_is_never_shown(asked):
    body = (await _post(_body(_mark("a"), _mark("lic", LICENSED_ID)))).json()

    assert body["withheld"] == ["lic"]
    assert asked["which"] == [["m0", "none"]]


async def test_a_page_that_cannot_be_read_is_said_as_unread(asked):
    body = (await _post(_body(_mark("a"), _mark("gone", page=7)))).json()

    assert body["unread"] == ["gone"] and body["asked"] == 1


async def test_a_photo_that_cannot_be_read_shows_nothing_to_the_model(asked, stored):
    stored[PHOTO_ID] = b"not a picture"

    body = (await _post(_body(_mark("a")))).json()

    assert body["photo_unread"] is True and body["decided"] is False
    assert asked["which"] == []


async def test_a_licensed_photo_not_confirmed_for_ai_is_never_shown(asked, licence):
    from agent.common.licensed_text import LicenceTerms

    licence[PHOTO_ID] = LicenceTerms(licence_class="licensed", ai_processing=False)

    body = (await _post(_body(_mark("a")))).json()

    assert body["photo_unread"] is True
    assert asked["which"] == []


async def test_a_mark_is_named_once():
    response = await _post(_body(_mark("a"), _mark("a")))

    assert response.status_code == 422


async def test_the_check_is_one_trace_named_after_its_surface(asked, monkeypatch):
    from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

    from agent.observability import direct_trace
    from agent.observability.decision_trace import emit_decision_span

    monkeypatch.delenv(direct_trace.ENDPOINT_ENV, raising=False)
    direct_trace.reset_tracer_provider()
    memory = InMemorySpanExporter()
    direct_trace.install_tracer_provider(None, env={}, exporter=memory)

    async def decide(state, questions, *, slot, **kwargs):
        emit_decision_span(slot, {"questions": list(questions), "states": 1}, {"decided": 0, "skipped": "test"})

    monkeypatch.setattr("agent.knowledge.site_photo_check.decisions.decide", decide)
    try:
        await _post(_body(_mark("a"), _mark("b")))
        direct_trace._provider.force_flush()
        spans = memory.get_finished_spans()
    finally:
        direct_trace.reset_tracer_provider()

    [root] = [span for span in spans if span.parent is None]
    assert root.attributes["langfuse.trace.name"] == "site-photo-check"
    assert [span.name for span in spans if span.parent is not None] == ["decide.photo:which"]
