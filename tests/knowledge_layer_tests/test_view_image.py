from __future__ import annotations

import base64

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import StandIn
from agent_testing.file_service import jpeg
from agent_testing.file_service import stand_in_file_service
from agent_testing.file_service import words
from knowledge_layer import view_image as view_image_module
from knowledge_layer import vision_credentials
from knowledge_layer.view_image import View
from knowledge_layer.view_image import ViewLimits
from knowledge_layer.view_image import _corpus_file
from knowledge_layer.view_image import _is_enabled
from knowledge_layer.view_image import _is_standalone_image
from knowledge_layer.view_image import render_view
from knowledge_layer.view_rendering import _normalize_image_to_jpeg

from agent.common.stored_file import StoredFile

CORPUS_FILE = StoredFile("platform", "5b0d2f0e-3c1a-5e6f-8a7b-9c0d1e2f3a4b")


def _patch_env(monkeypatch, *, enabled: bool = True, vlm_key: str = "sk-test") -> None:
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true" if enabled else "false")
    monkeypatch.setattr(vision_credentials, "vlm_configured", lambda: bool(vlm_key))


async def _invoke(
    monkeypatch,
    *,
    file_name: str = "OIB-3.pdf",
    page_number: int = 3,
    collection: str = "",
    corpus_file: StoredFile | None = None,
    enabled: bool = True,
    vlm_key: str = "sk-test",
) -> View | str:
    _patch_env(monkeypatch, enabled=enabled, vlm_key=vlm_key)
    monkeypatch.setattr(view_image_module, "_corpus_file", lambda _name: corpus_file)
    return await render_view(file_name, page_number, collection, limits=ViewLimits())


def _corpus(monkeypatch, **held) -> StandIn:
    service = stand_in_file_service(monkeypatch)
    service.hold(CORPUS_FILE.file_id, organisation=CORPUS_FILE.organization_id, **held)
    return service


@pytest.mark.asyncio
async def test_a_whole_page_of_a_base_corpus_pdf_is_the_file_services_picture_of_the_platforms_file(
    monkeypatch,
) -> None:
    picture = jpeg(100, 50)
    service = _corpus(monkeypatch, data=_pdf(), pictures={3: picture}, words={3: words()})

    result = await _invoke(monkeypatch, corpus_file=CORPUS_FILE)

    assert isinstance(result, View)
    text, image = result.blocks()
    assert text["type"] == "text"
    assert "Rendered page 3 of 'OIB-3.pdf' (100x50px)" in text["text"]
    assert "from collection" not in text["text"]
    assert image["type"] == "image_url"
    url = image["image_url"]["url"]
    assert url.startswith("data:image/jpeg;base64,")
    assert base64.b64decode(url.split(",", 1)[1]) == picture
    (asked,) = service.asked_of(PICTURE)
    assert (asked.path, asked.query) == (f"/v1/files/{CORPUS_FILE.file_id}/pages/3/picture", {"long_side": "2048"})
    assert {asked.headers["x-organization-id"] for asked in service.asked} == {"platform"}
    assert sorted(service.routes) == [PICTURE, WORDS] and service.reads == 0
    assert service.off_contract == []


@pytest.mark.asyncio
async def test_a_region_of_a_base_corpus_pdf_is_the_file_services_picture_of_that_part(monkeypatch) -> None:
    service = _corpus(monkeypatch, data=_pdf(), pictures={2: jpeg(100, 100)}, words={2: words()})
    _patch_env(monkeypatch)
    monkeypatch.setattr(view_image_module, "_corpus_file", lambda _name: CORPUS_FILE)

    result = await render_view("OIB-3.pdf", 2, region=[0.1, 0.1, 0.4, 0.4], limits=ViewLimits())

    assert isinstance(result, View)
    assert "of page 2 of 'OIB-3.pdf' (" in result.text
    assert sorted((asked.route, asked.query) for asked in service.asked) == [
        (PICTURE, {**BOX, "long_side": "2048"}),
        (WORDS, BOX),
    ]
    assert {asked.headers["x-organization-id"] for asked in service.asked} == {"platform"}


@pytest.mark.asyncio
async def test_a_base_corpus_file_is_read_before_any_collection_of_the_turn(monkeypatch) -> None:
    _corpus(monkeypatch, data=_pdf(), pictures={3: jpeg()})

    async def never(*_args, **_kwargs):
        raise AssertionError("a base-corpus file is not looked up in an office's collection")

    monkeypatch.setattr(view_image_module, "locate", never)
    monkeypatch.setattr(view_image_module, "_may_read", lambda _collection: True)

    result = await _invoke(monkeypatch, corpus_file=CORPUS_FILE, collection="proj_1")

    assert isinstance(result, View) and "from collection" not in result.text


@pytest.mark.asyncio
async def test_a_page_a_base_corpus_file_does_not_have_is_said(monkeypatch) -> None:
    _corpus(monkeypatch, data=_pdf(), pictures={1: jpeg()})

    assert await _invoke(monkeypatch, corpus_file=CORPUS_FILE) == "[look] 'OIB-3.pdf' has no page 3 to show."


@pytest.mark.asyncio
async def test_a_base_corpus_file_the_service_cannot_show_is_said(monkeypatch) -> None:
    service = _corpus(monkeypatch, data=_pdf(), pictures={3: jpeg()})
    service.down = True

    result = await _invoke(monkeypatch, corpus_file=CORPUS_FILE)

    assert isinstance(result, str) and "Could not fetch the picture of page 3" in result


@pytest.mark.asyncio
async def test_missing_pdf_returns_text_only(monkeypatch) -> None:
    result = await _invoke(monkeypatch)

    assert isinstance(result, str)
    assert result.startswith("[look] Could not find the source PDF")


@pytest.mark.asyncio
async def test_invalid_page_number_returns_text_only(monkeypatch) -> None:
    result = await _invoke(monkeypatch, corpus_file=CORPUS_FILE, page_number=0)

    assert isinstance(result, str)
    assert result.startswith("[look] Invalid page number")


@pytest.mark.asyncio
async def test_disabled_flag_returns_text_only(monkeypatch) -> None:
    result = await _invoke(monkeypatch, enabled=False)

    assert isinstance(result, str)
    assert "Image viewing is disabled" in result


@pytest.mark.asyncio
async def test_no_vlm_key_returns_text_only(monkeypatch) -> None:
    result = await _invoke(monkeypatch, vlm_key="")

    assert isinstance(result, str)
    assert "no vision-model API key is configured" in result


def test_is_enabled_respects_flag(monkeypatch) -> None:
    monkeypatch.delenv("VIEW_IMAGES_ENABLED", raising=False)
    assert _is_enabled() is True

    for off in ("0", "false", "no", "off", "OFF"):
        monkeypatch.setenv("VIEW_IMAGES_ENABLED", off)
        assert _is_enabled() is False

    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    assert _is_enabled() is True


def test_is_standalone_image() -> None:
    assert _is_standalone_image("plan.PNG") is True
    assert _is_standalone_image("photo.jpeg") is True
    assert _is_standalone_image("OIB-3.pdf") is False
    assert _is_standalone_image("no-extension") is False
    assert _is_standalone_image(".hidden") is False


def test_normalize_image_to_jpeg_round_trip() -> None:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (4000, 1000), "red").save(buf, format="PNG")

    jpeg_bytes, width, height = _normalize_image_to_jpeg(buf.getvalue(), 2048)

    assert jpeg_bytes.startswith(b"\xff\xd8")
    assert (width, height) == (2048, 512)


PICTURE = "GET /v1/files/{id}/pages/{number}/picture"
BYTES = "GET /v1/files/{id}/bytes"
WORDS = "GET /v1/files/{id}/pages/{number}/words"
BOX = {"x": "0.1", "y": "0.1", "width": "0.4", "height": "0.4"}


def _png(width: int = 200, height: int = 100) -> bytes:
    import io

    from PIL import Image

    held = io.BytesIO()
    Image.new("RGB", (width, height), "white").save(held, format="PNG")
    return held.getvalue()


def _pdf(pages: int = 3) -> bytes:
    import io

    import pypdfium2 as pdfium

    doc = pdfium.PdfDocument.new()
    for _ in range(pages):
        doc.new_page(595, 842)
    held = io.BytesIO()
    doc.save(held)
    return held.getvalue()


def _stored(monkeypatch, *, located: bool = True, **held) -> StandIn:
    service = stand_in_file_service(monkeypatch)
    if held:
        service.hold(**held)

    async def locate(_collection, _file_name, organization_id=None, document_id=None, version=None, strict=False):
        return StoredFile(ORGANISATION, FILE_ID, {"versionId": "ver-1"}) if located else None

    monkeypatch.setattr(view_image_module, "locate", locate)
    return service


@pytest.mark.asyncio
async def test_an_uploaded_image_is_shown_from_its_own_bytes(monkeypatch) -> None:
    service = _stored(monkeypatch, data=_png(), media="image/png")
    result = await _invoke(monkeypatch, file_name="plan.png", collection="proj_1")

    assert isinstance(result, View)
    assert "Uploaded image 'plan.png'" in result.text
    assert "proj_1" in result.text and "200x100px" in result.text
    assert [(asked.route, asked.query) for asked in service.asked] == [(BYTES, {})]
    assert service.off_contract == []


@pytest.mark.asyncio
async def test_an_image_with_braces_in_its_name_is_shown(monkeypatch) -> None:
    _stored(monkeypatch, data=_png(), media="image/png")
    result = await _invoke(monkeypatch, file_name="Foto {Nord}.jpg", collection="proj_1")

    assert isinstance(result, View)
    assert "Uploaded image 'Foto {Nord}.jpg'" in result.text and "200x100px" in result.text


@pytest.mark.asyncio
async def test_standalone_image_requires_collection(monkeypatch) -> None:
    result = await _invoke(monkeypatch, file_name="plan.png")

    assert isinstance(result, str)
    assert "none of this turn's collections" in result


@pytest.mark.asyncio
async def test_standalone_image_lookup_failure_returns_text_only(monkeypatch) -> None:
    service = _stored(monkeypatch, located=False)
    result = await _invoke(monkeypatch, file_name="plan.png", collection="proj_1")

    assert isinstance(result, str)
    assert "Could not locate the stored file" in result
    assert service.asked == []


@pytest.mark.asyncio
async def test_standalone_image_fetch_failure_returns_text_only(monkeypatch) -> None:
    _stored(monkeypatch)
    result = await _invoke(monkeypatch, file_name="plan.png", collection="proj_1")

    assert isinstance(result, str)
    assert "Could not fetch the stored bytes" in result


@pytest.mark.asyncio
async def test_a_whole_page_of_a_project_pdf_is_the_file_services_picture(monkeypatch) -> None:
    picture = jpeg(100, 50)
    service = _stored(monkeypatch, data=_pdf(), pictures={3: picture}, words={3: words()})
    result = await _invoke(monkeypatch, collection="proj_1")

    assert isinstance(result, View)
    assert "Rendered page 3 of 'OIB-3.pdf' from collection 'proj_1' (100x50px)" in result.text
    assert result.jpeg == picture
    (asked,) = service.asked_of(PICTURE)
    assert (asked.path, asked.query) == (f"/v1/files/{FILE_ID}/pages/3/picture", {"long_side": "2048"})
    assert asked.headers["x-organization-id"] == ORGANISATION
    assert sorted(service.routes) == [PICTURE, WORDS] and service.reads == 0
    assert service.off_contract == []


@pytest.mark.asyncio
async def test_a_page_of_an_office_file_is_shown_too(monkeypatch) -> None:
    service = _stored(
        monkeypatch, data=b"PK docx", media="application/msword", pictures={3: jpeg(100, 141)}, words={3: words()}
    )
    result = await _invoke(monkeypatch, file_name="Baubeschreibung.docx", collection="proj_1")

    assert isinstance(result, View)
    assert "Rendered page 3 of 'Baubeschreibung.docx'" in result.text
    assert sorted(service.routes) == [PICTURE, WORDS]


@pytest.mark.asyncio
async def test_a_region_of_an_office_file_is_the_file_services_picture_of_that_part(monkeypatch) -> None:
    service = _stored(
        monkeypatch, data=b"PK docx", media="application/msword", pictures={2: jpeg(100, 100)}, words={2: words()}
    )
    _patch_env(monkeypatch)
    monkeypatch.setattr(view_image_module, "_corpus_file", lambda _name: None)

    result = await render_view("Baubeschreibung.docx", 2, "proj_1", region=[0.1, 0.1, 0.4, 0.4], limits=ViewLimits())

    assert isinstance(result, View)
    assert "of page 2 of 'Baubeschreibung.docx' from collection 'proj_1'" in result.text
    assert sorted((asked.route, asked.query) for asked in service.asked) == [
        (PICTURE, {**BOX, "long_side": "2048"}),
        (WORDS, BOX),
    ]


@pytest.mark.asyncio
async def test_project_pdf_lookup_failure_returns_text_only(monkeypatch) -> None:
    _stored(monkeypatch, located=False)
    result = await _invoke(monkeypatch, collection="proj_1")

    assert isinstance(result, str)
    assert "Could not locate the stored file" in result


@pytest.mark.asyncio
async def test_a_page_the_file_does_not_have_is_said(monkeypatch) -> None:
    _stored(monkeypatch, data=_pdf(), pictures={1: jpeg()})
    result = await _invoke(monkeypatch, collection="proj_1")

    assert result == "[look] 'OIB-3.pdf' has no page 3 to show."


@pytest.mark.asyncio
async def test_a_file_service_that_is_down_is_said_and_nothing_is_drawn_here(monkeypatch) -> None:
    service = _stored(monkeypatch, data=_pdf(), pictures={3: jpeg()})
    service.down = True
    result = await _invoke(monkeypatch, collection="proj_1")

    assert isinstance(result, str)
    assert "Could not fetch the picture of page 3" in result


@pytest.mark.asyncio
async def test_a_region_of_a_file_the_service_cannot_draw_is_said(monkeypatch) -> None:
    _stored(monkeypatch, data=b"PK docx", media="application/msword")
    _patch_env(monkeypatch)
    monkeypatch.setattr(view_image_module, "_corpus_file", lambda _name: None)

    result = await render_view("Baubeschreibung.docx", 1, "proj_1", region=[0.1, 0.1, 0.4, 0.4], limits=ViewLimits())

    assert result == "[look] 'Baubeschreibung.docx' has no page 1 to show."


@pytest.mark.asyncio
async def test_locating_a_stored_file_is_fail_open(monkeypatch) -> None:
    from knowledge_layer.view_image import locate

    from agent.common import bff_http

    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    assert await locate("proj_1", "plan.png", "org_2") is None

    seen: list[dict] = []
    answer: dict = {"value": {"fileId": FILE_ID}}

    def get_json(path, *, timeout, query=None, headers=None):
        assert path == "/api/internal/document-file"
        seen.append(dict(query or {}))
        if isinstance(answer["value"], Exception):
            raise answer["value"]
        return answer["value"]

    monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
    monkeypatch.setattr(bff_http, "get_json", get_json)
    monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: "org_turn")

    assert await locate("proj_1", "plan.png") == StoredFile("org_turn", FILE_ID, {"fileId": FILE_ID})
    assert seen[-1] == {"collection": "proj_1", "filename": "plan.png"}

    assert (await locate("archiv_org_1", "plan.png")).organization_id == "org_1"
    assert seen[-1] == {"collection": "archiv_org_1", "filename": "plan.png", "organizationId": "org_1"}

    assert (await locate("proj_1", "plan.png", organization_id="org_2")).organization_id == "org_2"
    assert seen[-1] == {"collection": "proj_1", "filename": "plan.png", "organizationId": "org_2"}

    answer["value"] = bff_http.BffRefusedError("404", status=404, body={})
    assert await locate("proj_1", "plan.png") is None

    answer["value"] = {"fileId": ""}
    assert await locate("proj_1", "plan.png") is None

    answer["value"] = {"fileId": FILE_ID}
    monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: None)
    assert await locate("proj_1", "plan.png") is None


@pytest.mark.asyncio
async def test_the_document_file_fetch_carries_the_turn_decision(monkeypatch) -> None:
    from agent_testing.turn_decision import signed_decision
    from knowledge_layer.view_image import locate

    from agent.common import bff_http
    from agent.common.turn_decision import bind_turn_decision
    from agent.common.turn_decision import reset_turn_decision

    monkeypatch.setenv("INTERNAL_API_TOKEN", "tok")
    sent: list[dict] = []

    class _Answer:
        status = 200
        headers = {"Content-Type": "application/json"}

        def read(self):
            return b'{"fileId": "0198a2f4-7c1e-7d3a-9b55-0c2f4e6a8b10"}'

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    def _open(request, timeout):
        sent.append({key.lower(): value for key, value in request.header_items()})
        return _Answer()

    decision = signed_decision()
    token = bind_turn_decision(decision)
    try:
        monkeypatch.setattr(bff_http._opener, "open", _open)
        assert (await locate("proj_1", "plan.png", "org_2")).file_id == FILE_ID
    finally:
        reset_turn_decision(token)
    assert sent[-1]["x-turn-decision"] == decision.header


@pytest.mark.asyncio
async def test_per_turn_cap_stops_the_tool_before_any_work(monkeypatch) -> None:
    from agent.common.image_view_budget import begin_image_view_budget
    from agent.common.image_view_budget import end_image_view_budget

    service = _corpus(monkeypatch, data=_pdf(), pictures={3: jpeg()})
    token = begin_image_view_budget(limit=2)
    try:
        for _ in range(2):
            assert isinstance(await _invoke(monkeypatch, corpus_file=CORPUS_FILE), View)
        asked_before_the_cap = len(service.asked)
        capped = await _invoke(monkeypatch, corpus_file=CORPUS_FILE)
    finally:
        end_image_view_budget(token)

    assert isinstance(capped, str)
    assert "cap reached" in capped
    assert "per turn" in capped
    assert len(service.asked) == asked_before_the_cap

    assert isinstance(await _invoke(monkeypatch, corpus_file=CORPUS_FILE), View)


@pytest.fixture
def _readable_in_xa():
    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import set_turn_knowledge_context

    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=frozenset({"XA"})))
    yield
    set_turn_knowledge_context(None)


def test_a_released_base_corpus_file_is_the_platforms_file_in_the_service(
    monkeypatch, tmp_path, _readable_in_xa
) -> None:
    from agent import corpus_store
    from tests.corpus_fakes import install
    from tests.corpus_fakes import list_file

    install(monkeypatch, tmp_path)
    row = list_file("OIB-3.pdf", b"%PDF in the file service")
    corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id="XA"))

    assert _corpus_file("OIB-3.pdf") == StoredFile("platform", row.file_id)


async def test_look_shows_a_released_base_corpus_page_from_the_file_service_alone(
    monkeypatch, tmp_path, _readable_in_xa
) -> None:
    from agent import corpus_store
    from tests.corpus_fakes import hold
    from tests.corpus_fakes import install

    install(monkeypatch, tmp_path)
    picture = jpeg(100, 141)
    service = stand_in_file_service(monkeypatch)
    row = hold(service, "OIB-3.pdf", _pdf(), pictures={2: picture}, words={2: words()})
    corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id="XA"))
    _patch_env(monkeypatch)

    result = await render_view("OIB-3.pdf", 2, limits=ViewLimits())

    assert isinstance(result, View) and "Rendered page 2 of 'OIB-3.pdf' (100x141px)" in result.text
    assert result.jpeg == picture
    assert {asked.path.split("/")[3] for asked in service.asked} == {row.file_id}
    assert {asked.headers["x-organization-id"] for asked in service.asked} == {"platform"}
    assert sorted(service.routes) == [PICTURE, WORDS] and service.off_contract == []


@pytest.mark.parametrize(
    "mark",
    [
        None,  # a draft upload: no release wrote a mark
        "ZZ",  # unreleased: the country no office is entitled to
        "XB",  # released, but to another country
    ],
    ids=["draft", "unreleased", "other-country"],
)
def test_a_file_not_released_to_the_turn_is_no_base_corpus_file(monkeypatch, tmp_path, _readable_in_xa, mark) -> None:
    from agent import corpus_store
    from tests.corpus_fakes import install
    from tests.corpus_fakes import list_file

    install(monkeypatch, tmp_path)
    list_file("OIB-3.pdf", b"%PDF held back")
    if mark is not None:
        corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id=mark))

    assert _corpus_file("OIB-3.pdf") is None


def test_no_base_corpus_file_is_read_without_a_request(monkeypatch, tmp_path) -> None:
    from agent import corpus_store
    from tests.corpus_fakes import install
    from tests.corpus_fakes import list_file

    install(monkeypatch, tmp_path)
    list_file("OIB-3.pdf", b"%PDF")
    corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id="XA"))

    assert _corpus_file("OIB-3.pdf") is None


def test_a_file_the_corpus_does_not_list_is_no_base_corpus_file(monkeypatch, tmp_path) -> None:
    from tests.corpus_fakes import install

    install(monkeypatch, tmp_path)

    assert _corpus_file("unknown.pdf") is None


def test_the_base_corpus_lookup_is_fail_open_when_it_breaks(monkeypatch, _readable_in_xa) -> None:
    from agent import corpus_store

    def broken(_name):
        raise RuntimeError("database down")

    monkeypatch.setattr(corpus_store, "get_file", broken)
    monkeypatch.setattr(corpus_store, "released_to", lambda _name, _countries: True)

    assert _corpus_file("OIB-3.pdf") is None


@pytest.mark.parametrize(
    ("mark", "readable"),
    [("XA", True), (None, False), ("ZZ", False), ("XB", False)],
    ids=["released", "draft", "unreleased", "other-country"],
)
async def test_look_resolves_a_base_corpus_name_only_when_released(
    monkeypatch, tmp_path, _readable_in_xa, mark, readable
) -> None:
    from agent import corpus_store
    from agent.tools.look import resolve
    from tests.corpus_fakes import install
    from tests.corpus_fakes import list_file

    install(monkeypatch, tmp_path)
    list_file("OIB-3.pdf", b"%PDF")
    if mark is not None:
        corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id=mark))

    async def not_in_any_collection(_name):
        return ""

    monkeypatch.setattr(resolve, "_probe", not_in_any_collection)

    resolved = await resolve.resolve_document("OIB-3.pdf")

    if readable:
        assert resolved == resolve.Resolved("OIB-3.pdf")
    else:
        assert resolved == resolve.NOT_FOUND.format(name="OIB-3.pdf")
