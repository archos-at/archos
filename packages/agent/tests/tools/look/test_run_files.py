from __future__ import annotations

import base64
import io

import knowledge_layer.view_image as view
import pypdfium2 as pdfium
import pytest
from agent_testing.bff import fake_bff
from PIL import Image

from agent import project_context
from agent.common import image_view_budget
from agent.tools.look import draft
from agent.tools.look.register import run_look

RUN_FILE = "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b"

SLIDE = (960, 540)


def _pdf(pages: int, size: tuple[int, int] = SLIDE) -> bytes:
    document = pdfium.PdfDocument.new()
    for _ in range(pages):
        document.new_page(*size)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (400, 300), (30, 30, 200)).save(buffer, format="PNG")
    return buffer.getvalue()


def _pages(data: bytes, mime: str) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {
            "content": [
                {"type": "text", "text": f"Returned {mime} as the attached resource."},
                {
                    "type": "resource",
                    "resource": {
                        "uri": f"workspace://operation/run-file-rendition-get/{RUN_FILE}",
                        "mimeType": mime,
                        "blob": base64.b64encode(data).decode("ascii"),
                    },
                },
            ]
        },
    }


def _refused(status: int) -> dict:
    problem = {"type": "urn:problem-type:x", "title": "x", "status": status, "detail": "x", "code": "X"}
    return {
        "jsonrpc": "2.0",
        "id": 1,
        "result": {
            "isError": True,
            "content": [{"type": "text", "text": "x"}],
            "structuredContent": {"problem": problem},
        },
    }


@pytest.fixture(autouse=True)
def _sees(monkeypatch: pytest.MonkeyPatch) -> None:
    async def sees() -> bool:
        return True

    monkeypatch.setattr(view, "turn_sees", sees)
    monkeypatch.setenv("VIEW_IMAGES_ENABLED", "true")
    monkeypatch.setenv("VLM_API_KEY", "sk-test")


@pytest.fixture
def budget():
    token = image_view_budget.begin_image_view_budget()
    yield image_view_budget.get_image_view_budget()
    image_view_budget.end_image_view_budget(token)


@pytest.fixture
def no_conversation(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(project_context, "get_conversation_id_from_context", lambda: None)


class TestRunFile:
    async def test_a_deck_a_run_returned_is_seen_whole_on_a_contact_sheet_without_a_conversation(
        self, monkeypatch, budget, no_conversation
    ) -> None:
        bff = fake_bff(monkeypatch, _pages(_pdf(9), "application/pdf"), token="t")

        sheet = await run_look(run_file=RUN_FILE, contact_sheet=True)

        assert isinstance(sheet, list), sheet
        assert sheet[0]["text"].startswith("Contact sheet of pages 1 to 9 of 9 of the file a script-run returned")
        assert bff.n == 1 and bff.calls[0].path == "/api/mcp"
        assert budget.sheets_used == 1

    async def test_it_asks_the_door_for_the_run_files_pages_by_their_staged_id(self, monkeypatch) -> None:
        asked: list[tuple[str, dict]] = []

        async def read(name: str, given: dict):
            asked.append((name, given))

        monkeypatch.setattr(draft, "read_operation_result", read)

        result = await run_look(run_file=RUN_FILE)

        assert asked == [("document-get", {"id": RUN_FILE, "view": "run-file"})]
        assert result == draft.NO_ENVELOPE.format(path=RUN_FILE)

    async def test_a_picture_a_run_returned_is_shown_as_it_is(self, monkeypatch) -> None:
        fake_bff(monkeypatch, _pages(_png(), "image/png"), token="t")

        result = await run_look(run_file=RUN_FILE)

        assert isinstance(result, list), result
        assert result[0]["text"].startswith("The file a script-run returned (400x300px)")
        url = result[1]["image_url"]["url"]
        assert Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).size[0] > 0

    @pytest.mark.parametrize(
        ("status", "said"),
        [(404, draft.RUN_FILE_GONE), (422, draft.RUN_FILE_NOT_DRAWN), (503, draft.NOT_NOW)],
    )
    async def test_a_file_that_is_gone_or_cannot_be_drawn_is_said_in_a_sentence(
        self, monkeypatch, budget, status, said
    ) -> None:
        fake_bff(monkeypatch, _refused(status), token="t")

        result = await run_look(run_file=RUN_FILE, contact_sheet=True)

        assert result == said.format(run_file=RUN_FILE, path=RUN_FILE)
        assert budget.used == 0

    async def test_a_file_of_the_office_s_server_is_called_by_its_path(self, monkeypatch) -> None:
        fake_bff(monkeypatch, _pages(_png(), "image/png"), token="t")

        result = await run_look(run_file=RUN_FILE, run_file_name="/server/School/Permit.pdf")

        assert isinstance(result, list), result
        assert result[0]["text"].startswith("/server/School/Permit.pdf (400x300px)")

    async def test_a_file_of_the_office_s_server_that_is_too_large_is_to_be_kept_first(self, monkeypatch) -> None:
        fake_bff(monkeypatch, _refused(413), token="t")

        result = await run_look(run_file=RUN_FILE, run_file_name="/server/School/Permit.pdf")

        assert result == draft.SERVER_FILE_TOO_LARGE.format(path="/server/School/Permit.pdf")

    async def test_what_is_no_staged_id_asks_the_door_nothing(self, monkeypatch) -> None:
        bff = fake_bff(monkeypatch, _pages(_pdf(1), "application/pdf"), token="t")

        result = await run_look(run_file="deck.pptx")

        assert result == draft.NOT_A_RUN_FILE.format(run_file="deck.pptx")
        assert bff.n == 0

    async def test_a_draft_without_a_conversation_names_the_run_file_way(self, no_conversation) -> None:
        result = await run_look("/drafts/Deck.pptx", contact_sheet=True)

        assert result == draft.NO_CONVERSATION
        assert "`run_file`" in draft.NO_CONVERSATION
