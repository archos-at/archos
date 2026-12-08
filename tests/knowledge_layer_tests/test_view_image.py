from __future__ import annotations

import base64

import pytest
from agent_testing.file_service import FILE_ID
from agent_testing.file_service import ORGANISATION
from agent_testing.file_service import StandIn
from agent_testing.file_service import jpeg
from agent_testing.file_service import stand_in_file_service
from knowledge_layer import view_image as view_image_module
from knowledge_layer import vision_credentials
from knowledge_layer.view_image import ViewLimits
from knowledge_layer.view_image import _find_pdf
from knowledge_layer.view_image import _is_enabled
from knowledge_layer.view_image import _is_standalone_image
from knowledge_layer.view_image import view_image
from knowledge_layer.view_rendering import _normalize_image_to_jpeg
from knowledge_layer.view_rendering import _render_page
from knowledge_layer.view_rendering import _render_pdf_page

from agent.common.stored_file import StoredFile

_JPEG_BYTES = b"\xff\xd8\xff\xe0test-jpeg-payload"


def _patch_env(monkeypatch, *, enabled: bool = True, vlm_key: str = "sk-test") -> None:
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true" if enabled else "false")
    monkeypatch.setattr(vision_credentials, "vlm_configured", lambda: bool(vlm_key))


async def _invoke(
    monkeypatch,
    tmp_path,
    *,
    file_name: str = "OIB-3.pdf",
    page_number: int = 3,
    collection: str = "",
    pdf_path: str | None = None,
    render_result=(_JPEG_BYTES, 100, 50),
    render_raises: Exception | None = None,
    enabled: bool = True,
    vlm_key: str = "sk-test",
) -> list[dict] | str:
    _patch_env(monkeypatch, enabled=enabled, vlm_key=vlm_key)

    if render_raises is not None:

        def _boom(*_args, **_kwargs):
            raise render_raises

        monkeypatch.setattr(view_image_module, "_render_page", _boom)
    else:
        monkeypatch.setattr(
            view_image_module,
            "_render_page",
            lambda _pdf_path, _page_number, _max_dim: render_result,
        )

    monkeypatch.setattr(
        view_image_module,
        "_find_pdf",
        lambda _name: pdf_path,
    )

    return await view_image(file_name, page_number, collection, limits=ViewLimits())


@pytest.mark.asyncio
async def test_returns_image_blocks(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, pdf_path=str(tmp_path / "OIB-3.pdf"))

    assert isinstance(result, list)
    assert len(result) == 2
    assert result[0]["type"] == "text"
    assert "Rendered page 3" in result[0]["text"]
    assert result[1]["type"] == "image_url"
    url = result[1]["image_url"]["url"]
    assert url.startswith("data:image/jpeg;base64,")
    assert base64.b64decode(url.split(",", 1)[1]) == _JPEG_BYTES


@pytest.mark.asyncio
async def test_missing_pdf_returns_text_only(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, pdf_path=None)

    assert isinstance(result, str)
    assert result.startswith("[look] Could not find the source PDF")


@pytest.mark.asyncio
async def test_render_failure_returns_text_only(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, pdf_path="x.pdf", render_raises=RuntimeError("boom"))

    assert isinstance(result, str)
    assert "Could not render page 3" in result
    assert "boom" in result


@pytest.mark.asyncio
async def test_invalid_page_number_returns_text_only(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, pdf_path="x.pdf", page_number=0)

    assert isinstance(result, str)
    assert result.startswith("[look] Invalid page number")


@pytest.mark.asyncio
async def test_disabled_flag_returns_text_only(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, enabled=False)

    assert isinstance(result, str)
    assert "Image viewing is disabled" in result


@pytest.mark.asyncio
async def test_no_vlm_key_returns_text_only(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, vlm_key="")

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


def test_render_page_round_trips_jpeg(monkeypatch, tmp_path) -> None:
    import sys
    from types import ModuleType

    pdf_path = tmp_path / "page.pdf"
    pdf_path.write_bytes(b"pdf")

    class _FakeBitmap:
        def to_pil(self):
            from PIL import Image

            return Image.new("RGB", (10, 20), "white")

    class _FakePage:
        def __init__(self):
            self._closed = False

        def get_size(self):
            return (100.0, 200.0)

        def render(self, *, scale):
            assert abs(scale - 2048 / 200.0) < 1e-9
            return _FakeBitmap()

        def close(self):
            self._closed = True

    class _FakeDoc:
        def __init__(self, page):
            self._page = page
            self._closed = False

        def __getitem__(self, index):
            assert index == 0
            return self._page

        def close(self):
            self._closed = True

    fake_page = _FakePage()
    fake_doc = _FakeDoc(fake_page)
    fake_pdfium = ModuleType("pypdfium2")
    fake_pdfium.PdfDocument = lambda _path: fake_doc
    monkeypatch.setitem(sys.modules, "pypdfium2", fake_pdfium)

    jpeg_bytes, width, height = _render_page(str(pdf_path), 1, 2048)

    assert width == 10
    assert height == 20
    assert jpeg_bytes.startswith(b"\xff\xd8")
    assert fake_doc._closed and fake_page._closed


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


def test_a_pdf_page_is_rendered_to_a_jpeg(monkeypatch) -> None:
    import sys
    from types import ModuleType

    class _FakeBitmap:
        def to_pil(self):
            from PIL import Image

            return Image.new("RGB", (8, 8), "white")

    class _FakePage:
        def get_size(self):
            return (50.0, 50.0)

        def render(self, *, scale):
            return _FakeBitmap()

        def close(self):
            pass

    class _FakeDoc:
        def __init__(self, payload):
            assert payload == b"fake-pdf-bytes"

        def __getitem__(self, index):
            return _FakePage()

        def close(self):
            pass

    fake_pdfium = ModuleType("pypdfium2")
    fake_pdfium.PdfDocument = _FakeDoc
    monkeypatch.setitem(sys.modules, "pypdfium2", fake_pdfium)

    jpeg_bytes, width, height = _render_pdf_page(b"fake-pdf-bytes", 1, 2048)

    assert (width, height) == (8, 8)
    assert jpeg_bytes.startswith(b"\xff\xd8")


def test_render_page_makes_every_pdfium_call_under_the_process_lock(monkeypatch) -> None:
    import sys
    from types import ModuleType

    from knowledge_layer.ingest import pdfium_guard as lock_module
    from PIL import Image

    held = lock_module._LOCK._is_owned
    calls: list[tuple[str, bool]] = []

    class _FakeBitmap:
        def to_pil(self):
            calls.append(("to_pil", held()))
            return Image.new("RGB", (8, 8), "white")

        def close(self):
            calls.append(("bitmap.close", held()))

    class _FakePage:
        def get_size(self):
            calls.append(("get_size", held()))
            return (50.0, 50.0)

        def render(self, *, scale):
            calls.append(("render", held()))
            return _FakeBitmap()

        def close(self):
            calls.append(("page.close", held()))

    class _FakeDoc:
        def __init__(self, _source):
            calls.append(("open", held()))

        def __getitem__(self, index):
            return _FakePage()

        def close(self):
            calls.append(("doc.close", held()))

    fake_pdfium = ModuleType("pypdfium2")
    fake_pdfium.PdfDocument = _FakeDoc
    monkeypatch.setitem(sys.modules, "pypdfium2", fake_pdfium)

    original_save = Image.Image.save

    def _save(self, *args, **kwargs):
        calls.append(("encode", held()))
        return original_save(self, *args, **kwargs)

    monkeypatch.setattr(Image.Image, "save", _save)

    _render_pdf_page(b"pdf", 1, 2048)

    assert [name for name, _ in calls] == [
        "open",
        "get_size",
        "render",
        "to_pil",
        "bitmap.close",
        "page.close",
        "doc.close",
        "encode",
    ]
    assert all(locked for name, locked in calls if name != "encode")
    assert dict(calls)["encode"] is False


PICTURE = "GET /v1/files/{id}/pages/{number}/picture"
BYTES = "GET /v1/files/{id}/bytes"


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

    async def locate(_collection, _file_name, organization_id=None, document_id=None):
        return StoredFile(ORGANISATION, FILE_ID, {"versionId": "ver-1"}) if located else None

    monkeypatch.setattr(view_image_module, "locate", locate)
    return service


@pytest.mark.asyncio
async def test_an_uploaded_image_is_shown_from_its_own_bytes(monkeypatch, tmp_path) -> None:
    service = _stored(monkeypatch, data=_png(), media="image/png")
    result = await _invoke(monkeypatch, tmp_path, file_name="plan.png", collection="proj_1")

    assert isinstance(result, list)
    assert "Uploaded image 'plan.png'" in result[0]["text"]
    assert "proj_1" in result[0]["text"] and "200x100px" in result[0]["text"]
    assert [(asked.route, asked.query) for asked in service.asked] == [(BYTES, {})]
    assert service.off_contract == []


@pytest.mark.asyncio
async def test_standalone_image_requires_collection(monkeypatch, tmp_path) -> None:
    result = await _invoke(monkeypatch, tmp_path, file_name="plan.png")

    assert isinstance(result, str)
    assert "none of this turn's collections" in result


@pytest.mark.asyncio
async def test_standalone_image_lookup_failure_returns_text_only(monkeypatch, tmp_path) -> None:
    service = _stored(monkeypatch, located=False)
    result = await _invoke(monkeypatch, tmp_path, file_name="plan.png", collection="proj_1")

    assert isinstance(result, str)
    assert "Could not locate the stored file" in result
    assert service.asked == []


@pytest.mark.asyncio
async def test_standalone_image_fetch_failure_returns_text_only(monkeypatch, tmp_path) -> None:
    _stored(monkeypatch)
    result = await _invoke(monkeypatch, tmp_path, file_name="plan.png", collection="proj_1")

    assert isinstance(result, str)
    assert "Could not fetch the stored bytes" in result


@pytest.mark.asyncio
async def test_a_whole_page_of_a_project_pdf_is_the_file_services_picture(monkeypatch, tmp_path) -> None:
    picture = jpeg(100, 50)
    service = _stored(monkeypatch, data=_pdf(), pictures={3: picture})
    result = await _invoke(monkeypatch, tmp_path, pdf_path=None, collection="proj_1")

    assert isinstance(result, list)
    assert "Rendered page 3 of 'OIB-3.pdf' from collection 'proj_1' (100x50px)" in result[0]["text"]
    assert base64.b64decode(result[1]["image_url"]["url"].split(",", 1)[1]) == picture
    (asked,) = service.asked_of(PICTURE)
    assert (asked.path, asked.query) == (f"/v1/files/{FILE_ID}/pages/3/picture", {"long_side": "2048"})
    assert asked.headers["x-organization-id"] == ORGANISATION
    assert [asked.query for asked in service.asked_of(BYTES)] == [{"form": "pdf"}]
    assert service.off_contract == []


@pytest.mark.asyncio
async def test_a_page_of_an_office_file_is_shown_too(monkeypatch, tmp_path) -> None:
    service = _stored(
        monkeypatch, data=b"PK docx", media="application/msword", pdf=_pdf(), pictures={3: jpeg(100, 141)}
    )
    result = await _invoke(monkeypatch, tmp_path, file_name="Baubeschreibung.docx", pdf_path=None, collection="proj_1")

    assert isinstance(result, list)
    assert "Rendered page 3 of 'Baubeschreibung.docx'" in result[0]["text"]
    assert sorted(service.routes) == [BYTES, PICTURE]


@pytest.mark.asyncio
async def test_a_region_of_an_office_file_is_cut_from_its_pdf_form(monkeypatch, tmp_path) -> None:
    service = _stored(monkeypatch, data=b"PK docx", media="application/msword", pdf=_pdf())
    _patch_env(monkeypatch)
    monkeypatch.setattr(view_image_module, "_find_pdf", lambda _name: None)

    result = await view_image("Baubeschreibung.docx", 2, "proj_1", region=[0.1, 0.1, 0.4, 0.4], limits=ViewLimits())

    assert isinstance(result, list)
    assert "of page 2 of 'Baubeschreibung.docx' from collection 'proj_1'" in result[0]["text"]
    assert [(asked.route, asked.query) for asked in service.asked] == [(BYTES, {"form": "pdf"})]


@pytest.mark.asyncio
async def test_project_pdf_lookup_failure_returns_text_only(monkeypatch, tmp_path) -> None:
    _stored(monkeypatch, located=False)
    result = await _invoke(monkeypatch, tmp_path, pdf_path=None, collection="proj_1")

    assert isinstance(result, str)
    assert "Could not locate the stored file" in result


@pytest.mark.asyncio
async def test_a_page_the_file_does_not_have_is_said(monkeypatch, tmp_path) -> None:
    _stored(monkeypatch, data=_pdf(), pictures={1: jpeg()})
    result = await _invoke(monkeypatch, tmp_path, pdf_path=None, collection="proj_1")

    assert result == "[look] 'OIB-3.pdf' has no page 3 to show."


@pytest.mark.asyncio
async def test_a_file_service_that_is_down_is_said_and_nothing_is_drawn_here(monkeypatch, tmp_path) -> None:
    service = _stored(monkeypatch, data=_pdf(), pictures={3: jpeg()})
    service.down = True
    result = await _invoke(monkeypatch, tmp_path, pdf_path=None, collection="proj_1")

    assert isinstance(result, str)
    assert "Could not fetch the picture of page 3" in result


@pytest.mark.asyncio
async def test_a_region_whose_pdf_form_the_service_does_not_give_is_said(monkeypatch, tmp_path) -> None:
    _stored(monkeypatch, data=b"PK docx", media="application/msword")
    _patch_env(monkeypatch)
    monkeypatch.setattr(view_image_module, "_find_pdf", lambda _name: None)

    result = await view_image("Baubeschreibung.docx", 1, "proj_1", region=[0.1, 0.1, 0.4, 0.4], limits=ViewLimits())

    assert result == "[look] Could not fetch 'Baubeschreibung.docx' as a PDF from the file service."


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
async def test_per_turn_cap_stops_the_tool_before_any_work(monkeypatch, tmp_path) -> None:
    from agent.common.image_view_budget import begin_image_view_budget
    from agent.common.image_view_budget import end_image_view_budget

    calls: list[str] = []

    def _counting_render(_pdf_path, _page_number, _max_dim):
        calls.append("render")
        return (_JPEG_BYTES, 100, 50)

    token = begin_image_view_budget(limit=2)
    try:
        for _ in range(2):
            result = await _invoke(monkeypatch, tmp_path, pdf_path="x.pdf")
            monkeypatch.setattr(view_image_module, "_render_page", _counting_render)
            assert isinstance(result, list)
        monkeypatch.setattr(view_image_module, "_render_page", _counting_render)
        capped = await _invoke(monkeypatch, tmp_path, pdf_path="x.pdf")
    finally:
        end_image_view_budget(token)

    assert isinstance(capped, str)
    assert "cap reached" in capped
    assert "per turn" in capped
    assert calls == []

    assert isinstance(await _invoke(monkeypatch, tmp_path, pdf_path="x.pdf"), list)


@pytest.fixture
def _readable_in_xa():
    from agent.common.knowledge_context import KnowledgeContext
    from agent.common.knowledge_context import set_turn_knowledge_context

    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=frozenset({"XA"})))
    yield
    set_turn_knowledge_context(None)


def test_find_pdf_fetches_a_released_base_corpus_file_that_is_not_local(monkeypatch, tmp_path, _readable_in_xa) -> None:
    from agent import corpus_store
    from tests.object_corpus_fakes import install

    install(monkeypatch, tmp_path)
    corpus_store.put("OIB-3.pdf", b"%PDF from the object store")
    corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id="XA"))
    (tmp_path / "cache" / "OIB-3.pdf").unlink()  # another replica uploaded it

    found = _find_pdf("OIB-3.pdf")

    assert found == str(tmp_path / "cache" / "OIB-3.pdf")
    assert (tmp_path / "cache" / "OIB-3.pdf").read_bytes() == b"%PDF from the object store"


@pytest.mark.parametrize(
    "mark",
    [
        None,  # a draft upload: no release wrote a mark
        "ZZ",  # unreleased: the country no office is entitled to
        "XB",  # released, but to another country
    ],
    ids=["draft", "unreleased", "other-country"],
)
def test_find_pdf_refuses_a_file_not_released_to_the_turn(monkeypatch, tmp_path, _readable_in_xa, mark) -> None:
    from agent import corpus_store
    from tests.object_corpus_fakes import install

    install(monkeypatch, tmp_path)
    corpus_store.put("OIB-3.pdf", b"%PDF held back")
    if mark is not None:
        corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id=mark))

    assert _find_pdf("OIB-3.pdf") is None


def test_find_pdf_reads_nothing_without_a_request(monkeypatch, tmp_path) -> None:
    from agent import corpus_store
    from tests.object_corpus_fakes import install

    install(monkeypatch, tmp_path)
    corpus_store.put("OIB-3.pdf", b"%PDF")
    corpus_store.set_mark("OIB-3.pdf", corpus_store.FileMark(country_id="XA"))

    assert _find_pdf("OIB-3.pdf") is None


def test_find_pdf_for_a_file_the_corpus_does_not_list_is_none(monkeypatch, tmp_path) -> None:
    from tests.object_corpus_fakes import install

    install(monkeypatch, tmp_path)

    assert _find_pdf("unknown.pdf") is None


def test_find_pdf_is_fail_open_when_the_corpus_lookup_breaks(monkeypatch, _readable_in_xa) -> None:
    from agent import corpus_store

    def broken(_name):
        raise RuntimeError("database down")

    monkeypatch.setattr(corpus_store, "ensure_local", broken)
    monkeypatch.setattr(corpus_store, "released_to", lambda _name, _countries: True)

    assert _find_pdf("OIB-3.pdf") is None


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
    from tests.object_corpus_fakes import install

    install(monkeypatch, tmp_path)
    corpus_store.put("OIB-3.pdf", b"%PDF")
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
