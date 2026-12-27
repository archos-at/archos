import pytest
from fastapi import APIRouter
from fastapi import FastAPI
from httpx import ASGITransport
from httpx import AsyncClient
from knowledge_layer.page_image import PageImageUnavailable

from agent.common.decisions import Decision
from agent.knowledge.revision_geometry import compare_pages
from agent.knowledge.schema import AvailableDocument
from agent_host.routes import revision_compare as compared
from agent_host.routes.revision_recheck import add_revision_recheck_routes

COLLECTION = "proj_a"
OLDER = "Grundriss_EG_Index_B.pdf"
NEWER = "Grundriss_EG_Index_C.pdf"
URL = f"/v1/collections/{COLLECTION}/revision-recheck"


def _floor_plan(width_label: str = "3,51") -> bytes:
    from knowledge_layer_testing.sheet_fixtures import SheetPage
    from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf
    from knowledge_layer_testing.sheet_fixtures import dimension

    page, unit = SheetPage(), 72 / 25.4 * 10

    def p(x, y):
        return 120.0 + x * unit, 120.0 + y * unit

    page.style(width=0.7)
    page.rect(*p(0, 0), 10 * unit, 6 * unit)
    page.line(*p(4.0, 0), *p(4.0, 6))
    page.line(*p(7.0, 0), *p(7.0, 6))
    for x, name in ((-0.8, "A"), (4.0, "B"), (7.0, "C"), (10.8, "D")):
        page.text(*p(x, -1.0), name, size=9)
    for x, y, name in ((1.2, 3.0, "1.01 Wohnen"), (5.0, 3.0, "1.02 Zimmer"), (8.0, 1.5, "1.03 Küche")):
        page.text(*p(x, y), name, size=7)
    dimension(page, p(0, -2.0), p(3.51, -2.0), width_label)
    dimension(page, p(0, 7.0), p(10, 7.0), "10,00")
    return build_sheet_pdf([page])


@pytest.fixture(autouse=True)
def ingested(monkeypatch):
    async def available(collection):
        return [AvailableDocument(file_name=name, summary="") for name in (OLDER, NEWER)]

    monkeypatch.setattr(compared, "get_available_documents_async", available)


@pytest.fixture(autouse=True)
def licence(monkeypatch):
    state = {"value": None}
    monkeypatch.setattr(
        "agent.tools.look.place.document_licence", lambda collection, name, document_id=None: state["value"]
    )
    return state


@pytest.fixture(autouse=True)
def stored(monkeypatch):
    files = {OLDER: _floor_plan(), NEWER: _floor_plan(width_label="3,26")}

    async def load(collection, file_name, organization_id, document_id=None):
        if file_name not in files:
            raise PageImageUnavailable("not_stored")
        return files[file_name]

    monkeypatch.setattr(compared, "_load_pdf", load)
    return files


@pytest.fixture(autouse=True)
def looked(monkeypatch):
    calls: dict = {"states": [], "answers": [], "offices": []}

    async def decide_many(states, questions, **kwargs):
        calls["states"].append(states)
        calls["offices"].append(kwargs.get("organization_id"))
        return calls["answers"][: len(states)] or [None] * len(states)

    monkeypatch.setattr("agent.knowledge.revision_recheck.decisions.decide_many", decide_many)
    return calls


def _marks(stored) -> list[dict]:
    changed = compare_pages(stored[OLDER], stored[NEWER], 1).regions[0]
    return [
        {
            "id": "m-dim",
            "page": 1,
            "x": changed["x"],
            "y": changed["y"],
            "w": changed["w"],
            "h": changed["h"],
            "text": "zu knapp",
        },
        {"id": "m-pin", "page": 1, "x": 0.9, "y": 0.9, "text": "Legende ergänzen"},
    ]


def _marks_on_a_blank_sheet() -> list[dict]:
    return [{"id": "m-lost", "page": 1, "x": 0.4, "y": 0.4, "w": 0.05, "h": 0.05, "text": "Tür?"}]


async def _post(body: dict, office: str | None = None):
    app = FastAPI()
    router = APIRouter()
    add_revision_recheck_routes(router)
    app.include_router(router)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        return await client.post(URL, json=body, headers={"x-organization-id": office} if office else {})


async def test_the_marks_are_judged_for_the_office_that_asks(stored, looked):
    from knowledge_layer_testing.sheet_fixtures import SheetPage
    from knowledge_layer_testing.sheet_fixtures import build_sheet_pdf

    await _post({"older": OLDER, "newer": NEWER, "marks": _marks(stored)}, office="org_1")
    stored[OLDER] = stored[NEWER] = build_sheet_pdf([SheetPage()])
    await _post({"older": OLDER, "newer": NEWER, "marks": _marks_on_a_blank_sheet()}, office="org_1")

    assert looked["offices"] == ["org_1", "org_1"]


async def test_each_mark_comes_back_with_its_place_and_what_became_of_it(stored, looked):
    looked["answers"].append(
        Decision(answers={"verdict": {"type": "choice", "choice": "fixed", "probabilities": {"fixed": 0.82}}})
    )

    response = await _post({"older": OLDER, "newer": NEWER, "marks": _marks(stored)})

    assert response.status_code == 200
    body = response.json()
    assert body["withheld"] is False
    dim, pin = body["marks"]
    assert (dim["id"], dim["verdict"], dim["sure"], dim["method"], dim["changed"]) == (
        "m-dim",
        "fixed",
        0.82,
        "decision",
        True,
    )
    assert (pin["id"], pin["verdict"], pin["method"], pin["changed"]) == ("m-pin", "still", "geometry", False)
    assert pin["placed"]["page"] == 1
    assert len(looked["states"]) == 1 and len(looked["states"][0]) == 1


async def test_a_licensed_copy_not_confirmed_for_ai_gets_geometry_verdicts_only(stored, looked, licence):
    from agent.common.licensed_text import LicenceTerms

    licence["value"] = LicenceTerms(licence_class="licensed", ai_processing=False)

    body = (await _post({"older": OLDER, "newer": NEWER, "marks": _marks(stored)})).json()

    assert looked["states"] == []
    assert body["withheld"] is True
    assert [m["verdict"] for m in body["marks"]] == ["changed", "still"]
    assert all(m["method"] == "geometry" for m in body["marks"])


async def test_files_that_are_not_stored_pdfs_say_so_for_every_mark(stored, looked):
    stored.pop(OLDER)

    body = (
        await _post({"older": OLDER, "newer": NEWER, "marks": _marks({OLDER: _floor_plan(), NEWER: stored[NEWER]})})
    ).json()

    assert [(m["verdict"], m["reason"]) for m in body["marks"]] == [(None, "not_a_drawing")] * 2


async def test_a_file_not_ingested_is_a_409():
    response = await _post({"older": "Anderes.pdf", "newer": NEWER, "marks": []})

    assert response.status_code == 409


@pytest.mark.parametrize(
    "marks",
    [
        [{"id": "a", "page": 1, "x": 0.1, "y": 0.1}, {"id": "a", "page": 1, "x": 0.2, "y": 0.2}],
        [{"id": "a", "page": 1, "x": 1.5, "y": 0.1}],
        [{"id": "a", "page": 1, "x": 0.1, "y": 0.1, "colour": "red"}],
    ],
)
async def test_the_marks_are_validated(marks):
    response = await _post({"older": OLDER, "newer": NEWER, "marks": marks})

    assert response.status_code == 422
