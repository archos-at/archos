from __future__ import annotations

from typing import Any

import pytest

from agent.tools.documents import filing_door
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import FILED_DOCUMENT_KEY
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.presenters import PresenterRefusal

from .conftest import CONVERSATION
from .conftest import DRAFT
from .conftest import _bind_context
from .conftest import _draft_cards
from .conftest import _edit
from .conftest import _write

OP = filing_door.DRAFT_FILE_OPERATION


def _call(**body: Any) -> dict[str, Any]:
    return {"name": OP, "input": {"params": {"id": "anything"}, "body": {"path": DRAFT, **body}}}


def _filed(**fields: Any) -> ToolResult:
    structured = {
        "documentId": "doc-1",
        "versionId": "ver-1",
        "state": "published",
        "outcome": "filed",
        "draftVersion": 1,
        "revisionOf": None,
        **fields,
    }
    return ToolResult(text="ok", structured=structured)


def _problem(reason: str, **details: Any) -> ToolResult:
    problem = {"status": 409, "details": {"reason": reason, **details}}
    return ToolResult(text="Error: nope", is_error=True, problem=problem)


class TestPrepare:
    async def test_it_files_the_turns_own_conversation_with_the_drafts_heading_as_title(self, _one_store) -> None:
        await _write(_one_store)

        prepared = await filing_door.prepare(_call())

        assert prepared["input"]["params"] == {"id": CONVERSATION}
        assert prepared["input"]["body"]["title"] == "Aktenvermerk – Fluchtweg"

    async def test_a_given_title_and_folder_are_tidied(self, _one_store) -> None:
        await _write(_one_store)

        body = (await filing_door.prepare(_call(title="  Mein \n Vermerk ", folder="  Einreichung ")))["input"]["body"]

        assert (body["title"], body["folder"]) == ("Mein Vermerk", "Einreichung")

    async def test_a_legacy_root_is_modernised(self, _one_store) -> None:
        await _write(_one_store)

        body = (await filing_door.prepare(_call(path="/entwuerfe/aktenvermerk.md")))["input"]["body"]

        assert body["path"] == DRAFT

    async def test_a_drawing_goes_into_the_project_as_dxf(self, _one_store) -> None:
        path = f"{DRAFT_ROOT}planwechsel.dxf"
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert (await backend.awrite(path, "0\nEOF\n")).error is None

        assert (await filing_door.prepare(_call(path=path)))["input"]["body"]["path"] == path

    @pytest.mark.parametrize("path", ["/tmp/x.md", f"{DRAFT_ROOT}../x.md", f"{DRAFT_ROOT}x.csv"])
    async def test_a_path_that_cannot_be_filed_is_refused_before_the_door(self, path) -> None:
        with pytest.raises(PresenterRefusal):
            await filing_door.prepare(_call(path=path))

    async def test_a_missing_draft_is_refused(self) -> None:
        with pytest.raises(PresenterRefusal, match="no draft"):
            await filing_door.prepare(_call())

    async def test_a_run_without_a_project_is_refused(self, monkeypatch, _one_store) -> None:
        await _write(_one_store)
        _bind_context(monkeypatch, headers={}, conversation_id=CONVERSATION)

        with pytest.raises(PresenterRefusal, match="no project"):
            await filing_door.prepare(_call())


class TestPresent:
    async def _prepared(self, store) -> dict[str, Any]:
        await _write(store)
        return await filing_door.prepare(_call())

    async def test_filing_puts_the_card_up_without_presenting(self, _one_store, registry) -> None:
        arguments = await self._prepared(_one_store)

        answer = await filing_door.present(_filed(), arguments, {})

        assert answer.startswith("Filed in the project: „Aktenvermerk – Fluchtweg“.")
        card = _draft_cards(registry)[-1]
        assert (card["document_id"], card["version_id"], card["version_state"]) == ("doc-1", "ver-1", "published")

    async def test_an_edit_of_a_filed_draft_updates_its_card(self, _one_store, registry) -> None:
        arguments = await self._prepared(_one_store)
        await filing_door.present(_filed(), arguments, {})
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        await backend.arecord_filing(DRAFT, {FILED_DOCUMENT_KEY: "doc-1"}, draft_version=1)
        await _edit(_one_store, "42 m", "40 m")

        card = _draft_cards(registry)[-1]

        assert card["version"] == 2

    async def test_a_refiling_and_a_revision_say_what_happened(self, _one_store) -> None:
        arguments = await self._prepared(_one_store)

        updated = await filing_door.present(_filed(outcome="updated"), arguments, {})
        revised = await filing_door.present(
            _filed(outcome="revised", revisionOf={"documentId": "doc-9", "name": "Raumbuch"}), arguments, {}
        )

        assert "current version of the draft" in updated
        assert "new version of „Raumbuch“" in revised

    async def test_a_folder_on_a_filed_document_is_said_not_to_move_it(self, _one_store) -> None:
        await _write(_one_store)
        arguments = await filing_door.prepare(_call(folder="Einreichung"))

        answer = await filing_door.present(_filed(outcome="updated"), arguments, {})

        assert "was not applied" in answer

    @pytest.mark.parametrize(
        ("reason", "details", "expected"),
        [
            ("changed-in-project", {"versionNumber": 3}, "now Fassung 3"),
            ("in-review", {}, "in review"),
            ("folder-unknown", {"folder": "X", "folders": ["A", "B"]}, "„A“, „B“"),
            ("same-name", {}, "`force`"),
        ],
    )
    async def test_a_named_refusal_tells_the_model_what_to_do(self, _one_store, reason, details, expected) -> None:
        arguments = await self._prepared(_one_store)

        answer = await filing_door.present(_problem(reason, **details), arguments, {})

        assert expected in answer
        assert answer.startswith("Error")

    async def test_another_failure_says_the_draft_stays(self, _one_store) -> None:
        arguments = await self._prepared(_one_store)

        answer = await filing_door.present(ToolResult(text="Error: boom", is_error=True), arguments, {})

        assert "Nothing was filed" in answer

    async def test_a_server_failure_never_says_nothing_was_filed(self, _one_store) -> None:
        arguments = await self._prepared(_one_store)
        failed = ToolResult(text="Error: no answer", is_error=True, problem={"status": 500})

        answer = await filing_door.present(failed, arguments, {})

        assert "Nothing was filed" not in answer
        assert "may have been filed" in answer
