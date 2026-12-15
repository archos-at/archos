from __future__ import annotations

import base64
import io

import knowledge_layer.view_image as view
import pypdfium2 as pdfium
import pytest
from agent_testing.bff import fake_bff
from langgraph.store.memory import InMemoryStore
from PIL import Image

from agent.common import image_view_budget
from agent.common.image_view_budget import MAX_IMAGE_VIEWS_PER_TURN
from agent.common.image_view_budget import MAX_OVERVIEW_VIEWS_PER_TURN
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.draft_store import draft_namespace
from agent.tools.documents.draft_store import run_file_value
from agent.tools.look import draft
from agent.tools.look import register
from agent.tools.look.register import run_look

CONVERSATION = "s_conv_1"


def _pdf(pages: int = 2) -> bytes:
    document = pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(595, 842)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _picture(kind: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (400, 300), (200, 30, 30)).save(buffer, format=kind)
    return buffer.getvalue()


def _rendition(pdf: bytes) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {
            "content": [
                {"type": "text", "text": "Returned application/pdf as the attached resource."},
                {
                    "type": "resource",
                    "resource": {
                        "uri": "workspace://operation/conversation-draft-rendition-get/Bericht.pdf",
                        "mimeType": "application/pdf",
                        "blob": base64.b64encode(pdf).decode("ascii"),
                    },
                },
            ]
        },
    }


def _refused(status: int, reason: str | None = None) -> dict:
    problem: dict = {"type": "urn:problem-type:x", "title": "x", "status": status, "detail": "x", "code": "X"}
    if reason is not None:
        problem["details"] = {"reason": reason}
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {
            "isError": True,
            "content": [{"type": "text", "text": f"x (HTTP {status})"}],
            "structuredContent": {"problem": problem},
        },
    }


@pytest.fixture
def drafts(monkeypatch: pytest.MonkeyPatch) -> InMemoryStore:
    memory = InMemoryStore()

    async def backend(conversation_id: str, dsn: str | None = None) -> DraftBackend:
        return DraftBackend(store=memory, conversation_id=conversation_id)

    async def sees() -> bool:
        return True

    monkeypatch.setattr(draft, "get_draft_backend", backend)
    monkeypatch.setattr(view, "turn_sees", sees)
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setenv("VLM_API_KEY", "sk-test")
    return memory


@pytest.fixture
def budget():
    token = image_view_budget.begin_image_view_budget()
    yield image_view_budget.get_image_view_budget()
    image_view_budget.end_image_view_budget(token)


def _keep(store: InMemoryStore, path: str, data: bytes) -> None:
    store.put(draft_namespace(CONVERSATION), path, run_file_value(path, data))


def _shown(result: list[dict] | str) -> Image.Image:
    assert isinstance(result, list), result
    url = result[1]["image_url"]["url"]
    return Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1])))


class TestWhichDraft:
    @pytest.mark.parametrize(
        ("named", "path"),
        [
            ("/drafts/Bericht.pdf", "/drafts/Bericht.pdf"),
            ("/workspace/Bericht.pdf", "/drafts/Bericht.pdf"),
            ("/entwuerfe/Bericht.pdf", "/drafts/Bericht.pdf"),
        ],
    )
    async def test_a_draft_is_named_by_its_path_in_the_chat_or_in_the_run(self, drafts, named, path) -> None:
        _keep(drafts, path, _pdf())

        result = await run_look(named)

        assert isinstance(result, list) and result[0]["text"].startswith(f"Page 1 of 2 of your draft '{path}'")

    async def test_an_inventory_name_is_not_taken_for_a_draft(self) -> None:
        assert not draft.names_draft("Bericht.pdf")
        assert not draft.names_draft("11111111-0000-4000-8000-000000000001")
        assert draft.names_draft("/drafts/Bericht.pdf")

    async def test_a_draft_that_is_not_there_is_named_without_spending_a_look(self, drafts, budget) -> None:
        result = await run_look("/drafts/Fehlt.pdf")

        assert result == draft.NO_FILE.format(path="/drafts/Fehlt.pdf")
        assert budget.remaining == MAX_IMAGE_VIEWS_PER_TURN

    async def test_a_path_outside_the_working_directory_is_refused(self, drafts) -> None:
        assert await run_look("/drafts/../geheim.pdf") == draft.NOT_A_DRAFT.format(path="/drafts/../geheim.pdf")


class TestEachKind:
    async def test_a_pdf_draft_is_drawn_as_it_is_and_asks_no_bff(self, drafts, monkeypatch) -> None:
        bff = fake_bff(monkeypatch, _refused(500), token="t")
        _keep(drafts, "/drafts/Plan.pdf", _pdf(3))

        result = await run_look("/drafts/Plan.pdf", page=3)

        assert result[0]["text"].startswith("Page 3 of 3 of your draft '/drafts/Plan.pdf' (")
        assert max(_shown(result).size) == register._default_max_dim()
        assert bff.n == 0

    async def test_a_page_past_the_end_says_how_many_there_are(self, drafts) -> None:
        _keep(drafts, "/drafts/Plan.pdf", _pdf(2))

        result = await run_look("/drafts/Plan.pdf", page=5)

        assert result == "[look] Your draft '/drafts/Plan.pdf' has no page 5; it has 2."

    @pytest.mark.parametrize("name", ["Bericht.docx", "Raumbuch.xlsx", "Praesentation.pptx"])
    async def test_an_office_draft_is_drawn_from_its_rendition(self, drafts, monkeypatch, name) -> None:
        bff = fake_bff(monkeypatch, _rendition(_pdf(4)), token="t")
        _keep(drafts, f"/drafts/{name}", b"PK\x03\x04 office bytes")

        result = await run_look(f"/drafts/{name}")

        assert result[0]["text"].startswith(f"Page 1 of 4 of your draft '/drafts/{name}'")
        assert bff.n == 1 and bff.calls[0].path == "/api/mcp"
        assert bff.calls[0].headers["x-request-context-sig"] == "c0ffee"

    @pytest.mark.parametrize(("name", "kind"), [("Lageplan.png", "PNG"), ("Foto.jpg", "JPEG"), ("Foto.jpeg", "JPEG")])
    async def test_a_picture_draft_is_shown_directly(self, drafts, name, kind) -> None:
        _keep(drafts, f"/drafts/{name}", _picture(kind))

        result = await run_look(f"/drafts/{name}")

        assert result[0]["text"].startswith(f"Your draft '/drafts/{name}' (400x300px).")
        assert _shown(result).size == (400, 300)

    async def test_a_picture_has_no_second_page(self, drafts) -> None:
        _keep(drafts, "/drafts/Lageplan.png", _picture("PNG"))

        assert "has no page 2" in await run_look("/drafts/Lageplan.png", page=2)

    @pytest.mark.parametrize("name", ["Exposee.html", "Diagramm.svg"])
    async def test_a_draft_a_browser_draws_is_refused_with_what_to_do_instead(self, drafts, budget, name) -> None:
        _keep(drafts, f"/drafts/{name}", b"<svg/>")

        result = await run_look(f"/drafts/{name}")

        assert result == draft.NO_BROWSER.format(path=f"/drafts/{name}")
        assert "screenshot" in result and budget.remaining == MAX_IMAGE_VIEWS_PER_TURN

    async def test_a_region_of_a_draft_is_outlined_in_its_surroundings(self, drafts) -> None:
        _keep(drafts, "/drafts/Plan.pdf", _pdf(1))

        result = await run_look("/drafts/Plan.pdf", region=[0.1, 0.1, 0.2, 0.1])

        assert isinstance(result, list) and result[0]["text"].startswith("Region [x=0.100")
        assert "page 1 of 1 of your draft '/drafts/Plan.pdf'" in result[0]["text"]


class TestBudget:
    async def test_a_whole_page_of_a_draft_counts_as_a_whole_page(self, drafts, budget) -> None:
        _keep(drafts, "/drafts/Deck.pdf", _pdf(12))

        seen = [await run_look("/drafts/Deck.pdf", page=n) for n in range(1, MAX_OVERVIEW_VIEWS_PER_TURN + 2)]

        assert all(isinstance(result, list) for result in seen[:-1])
        assert seen[-1].startswith("[look] Whole-page cap reached")

    async def test_a_region_of_a_draft_counts_against_the_looks_of_the_turn(self, drafts, budget) -> None:
        _keep(drafts, "/drafts/Plan.pdf", _pdf(1))

        for _ in range(MAX_IMAGE_VIEWS_PER_TURN):
            assert isinstance(await run_look("/drafts/Plan.pdf", region=[0.1, 0.1, 0.2, 0.2]), list)
        result = await run_look("/drafts/Plan.pdf", region=[0.1, 0.1, 0.2, 0.2])

        assert result.startswith("[look] Look cap reached")


class TestRenditionFails:
    @pytest.mark.parametrize(
        ("answer", "said"),
        [
            (_refused(503), draft.NOT_NOW),
            (_refused(502, "rendition-failed"), draft.NOT_CONVERTIBLE),
            (_refused(502), draft.NOT_NOW),
            (_refused(404), draft.NO_FILE),
            (_refused(413), draft.TOO_LARGE),
        ],
    )
    async def test_a_refused_rendition_is_said_in_a_sentence(self, drafts, monkeypatch, answer, said) -> None:
        fake_bff(monkeypatch, answer, token="t")
        _keep(drafts, "/drafts/Bericht.docx", b"PK\x03\x04")

        assert await run_look("/drafts/Bericht.docx") == said.format(path="/drafts/Bericht.docx")

    async def test_an_unreachable_bff_cannot_show_the_page_right_now(self, drafts, monkeypatch) -> None:
        fake_bff(monkeypatch, error=OSError("refused"), token="t")
        _keep(drafts, "/drafts/Bericht.docx", b"PK\x03\x04")

        assert await run_look("/drafts/Bericht.docx") == draft.NOT_NOW.format(path="/drafts/Bericht.docx")

    async def test_a_rendition_over_the_inline_limit_is_too_large(self, drafts, monkeypatch) -> None:
        over = {"jsonrpc": "2.0", "id": 1, "result": {"content": [{"type": "text", "text": "over the limit"}]}}
        fake_bff(monkeypatch, over, token="t")
        _keep(drafts, "/drafts/Bericht.pptx", b"PK\x03\x04")

        assert await run_look("/drafts/Bericht.pptx") == draft.TOO_LARGE.format(path="/drafts/Bericht.pptx")


class TestObserved:
    async def test_a_look_at_a_draft_has_its_step_span(self, drafts, monkeypatch) -> None:
        spans: list[tuple] = []
        monkeypatch.setattr(register, "emit_step_span", lambda *args: spans.append(args))
        _keep(drafts, "/drafts/Plan.pdf", _pdf(1))

        await run_look("/drafts/Plan.pdf")

        assert spans == [
            (
                "look",
                {"page": 1, "region": False, "named": True, "question": False, "draft": True},
                {"viewed": True, "workspace": False},
            )
        ]
