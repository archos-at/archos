from __future__ import annotations

import io

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import StandIn
from agent_testing.file_service import jpeg
from agent_testing.file_service import stand_in_file_service
from knowledge_layer import page_image
from knowledge_layer import view_image
from PIL import Image

from agent.common.stored_file import StoredFile

COLLECTION = "proj_a"
PICTURE = "GET /v1/files/{id}/pages/{number}/picture"
BYTES = "GET /v1/files/{id}/bytes"


@pytest.fixture
def service(monkeypatch) -> StandIn:
    service = stand_in_file_service(monkeypatch)
    service.hold(data=b"%PDF-1.7 two pages", pictures={1: jpeg(400, 283), 2: jpeg(283, 400)})
    service.located = []  # type: ignore[attr-defined]
    service.stored = StoredFile("org-1", FILE_ID)  # type: ignore[attr-defined]

    async def locate(collection, file_name, organization_id=None, document_id=None):
        service.located.append((collection, file_name, organization_id, document_id))
        return service.stored

    monkeypatch.setattr(view_image, "locate", locate)
    return service


async def _reason(**kwargs) -> str:
    with pytest.raises(page_image.PageImageUnavailable) as raised:
        await page_image.load_page_jpeg(**{"collection": COLLECTION, "file_name": "Grundriss.pdf", "page": 1, **kwargs})
    return raised.value.reason


async def test_a_page_is_the_picture_the_file_service_draws_at_the_wanted_long_side(service):
    image = await page_image.load_page_jpeg(
        COLLECTION, "Grundriss.pdf", 2, organization_id="org-1", document_id="doc-1", max_dim=400
    )

    assert image.jpeg.startswith(b"\xff\xd8")
    assert (image.width, image.height) == (283, 400)
    assert service.located == [(COLLECTION, "Grundriss.pdf", "org-1", "doc-1")]
    (asked,) = service.asked
    assert (asked.route, asked.path) == (PICTURE, f"/v1/files/{FILE_ID}/pages/2/picture")
    assert asked.query == {"long_side": "400"}
    assert asked.headers["x-organization-id"] == "org-1"
    assert service.off_contract == []


async def test_a_page_of_an_office_file_is_asked_the_same_way(service):
    service.hold(data=b"PK docx", media="application/msword", pictures={1: jpeg(300, 424)})

    image = await page_image.load_page_jpeg(COLLECTION, "Baubeschreibung.docx", 1, max_dim=424)

    assert (image.width, image.height) == (300, 424)
    assert service.routes == [PICTURE]


async def test_an_uploaded_image_is_its_own_single_page_from_its_own_bytes(service):
    buf = io.BytesIO()
    Image.new("RGB", (3000, 1000), "white").save(buf, format="PNG")
    service.hold(data=buf.getvalue(), media="image/png")

    image = await page_image.load_page_jpeg(COLLECTION, "Foto.png", 1, max_dim=1500)

    assert (image.width, image.height) == (1500, 500)
    assert service.routes == [BYTES]
    assert await _reason(file_name="Foto.png", page=2) == "page_not_found"


async def test_the_stored_bytes_of_a_file_come_from_the_file_service(service):
    data = await page_image.load_stored_bytes(COLLECTION, "Grundriss.pdf", organization_id="org-1")

    assert data == b"%PDF-1.7 two pages"
    assert [(asked.route, asked.path) for asked in service.asked] == [(BYTES, f"/v1/files/{FILE_ID}/bytes")]


async def test_a_page_past_the_end_is_not_found(service):
    assert await _reason(page=3) == "page_not_found"


async def test_a_page_below_one_is_invalid_and_nothing_is_looked_up(service):
    assert await _reason(page=0) == "invalid_page"
    assert service.located == [] and service.asked == []


async def test_a_file_the_bff_does_not_know_is_not_stored(service):
    service.stored = None

    assert await _reason() == "not_stored"
    assert service.asked == []


async def test_a_file_service_that_is_down_is_a_failed_fetch(service):
    service.down = True

    assert await _reason() == "fetch_failed"
    with pytest.raises(page_image.PageImageUnavailable) as raised:
        await page_image.load_stored_bytes(COLLECTION, "Grundriss.pdf")
    assert raised.value.reason == "fetch_failed"


async def test_an_image_no_reader_can_decode_is_not_found_as_a_page(service):
    service.hold(data=b"this is not an image", media="image/png")

    assert await _reason(file_name="Foto.png") == "page_not_found"


async def test_the_office_is_the_turns_when_no_route_names_one(service, monkeypatch):
    monkeypatch.undo()
    service = stand_in_file_service(monkeypatch)
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal-token")
    service.hold(pictures={1: jpeg()})
    monkeypatch.setattr(view_image.bff_http, "get_json", lambda path, **_kw: {"fileId": FILE_ID})

    await page_image.load_page_jpeg(COLLECTION, "Grundriss.pdf", 1)

    assert [asked.headers["x-organization-id"] for asked in service.asked] == [ORGANISATION]
