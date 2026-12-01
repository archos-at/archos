from __future__ import annotations

from agent.tools.documents import register as filing_tools
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import PRESENTED_KEY
from agent.tools.documents.draft_store import DraftBackend

from .conftest import CONVERSATION
from .conftest import DRAFT
from .conftest import _bind_context
from .conftest import _draft_cards
from .conftest import _edit
from .conftest import _file
from .conftest import _stored
from .conftest import _version
from .conftest import _write


class TestAWrittenDraftStaysPrivate:
    async def test_writing_and_editing_put_up_no_card(self, _one_store, registry) -> None:
        await _write(_one_store)
        await _edit(_one_store, "42 m", "40 m")
        assert _draft_cards(registry) == []

    async def test_a_file_a_run_keeps_puts_up_no_card(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        assert await backend.awrite_run_file(f"{DRAFT_ROOT}tueren-teil1.json", b'{"rows": []}') is None
        assert _draft_cards(registry) == []

    async def test_a_working_file_a_run_deletes_leaves_no_card(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        await backend.awrite_run_file(f"{DRAFT_ROOT}tueren-teil1.json", b"{}")
        assert await backend.aremove(f"{DRAFT_ROOT}tueren-teil1.json")
        assert _draft_cards(registry) == []


class TestPresentingADraft:
    async def test_it_puts_the_card_up(self, _one_store, registry) -> None:
        await _write(_one_store)

        answer = await filing_tools.run_present_draft(DRAFT)

        assert answer.startswith("Shown to the person")
        [card] = _draft_cards(registry)
        assert (card["path"], card["title"], card["version"]) == (DRAFT, "Aktenvermerk – Fluchtweg", 1)
        assert _stored(_one_store)[PRESENTED_KEY] is True

    async def test_a_given_title_names_the_card(self, _one_store, registry) -> None:
        await _write(_one_store)
        await filing_tools.run_present_draft(DRAFT, "Vermerk Fluchtweg")
        assert _draft_cards(registry)[-1]["title"] == "Vermerk Fluchtweg"

    async def test_an_edit_after_presenting_updates_the_card(self, _one_store, registry) -> None:
        await _write(_one_store)
        await filing_tools.run_present_draft(DRAFT)
        await _edit(_one_store, "42 m", "40 m")
        [card] = _draft_cards(registry)
        assert card["version"] == 2
        assert card["bytes"] == len(_stored(_one_store)["content"].encode("utf-8"))

    async def test_a_file_a_run_made_shows_its_size_and_a_later_run_updates_it(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        path = f"{DRAFT_ROOT}Flaechen.xlsx"
        await backend.awrite_run_file(path, b"PK-one")
        await filing_tools.run_present_draft(path)
        await backend.awrite_run_file(path, b"PK-two-longer")
        [card] = _draft_cards(registry)
        assert (card["version"], card["bytes"]) == (2, len(b"PK-two-longer"))

    async def test_a_presented_file_a_run_deletes_says_so_on_its_card(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        path = f"{DRAFT_ROOT}Flaechen.xlsx"
        await backend.awrite_run_file(path, b"PK")
        await filing_tools.run_present_draft(path)
        assert await backend.aremove(path)
        assert _draft_cards(registry)[-1]["removed"] is True

    async def test_the_runs_own_path_names_the_same_draft(self, _one_store, registry) -> None:
        backend = DraftBackend(store=_one_store, conversation_id=CONVERSATION)
        await backend.awrite_run_file(f"{DRAFT_ROOT}summe.csv", "Raum;Fläche\n".encode())
        answer = await filing_tools.run_present_draft("/workspace/summe.csv")
        assert answer.startswith("Shown to the person")
        assert _draft_cards(registry)[-1]["path"] == f"{DRAFT_ROOT}summe.csv"

    async def test_a_missing_path_says_so_and_shows_nothing(self, registry) -> None:
        answer = await filing_tools.run_present_draft(f"{DRAFT_ROOT}gibt-es-nicht.md")
        assert answer.startswith(f"Error: There is no file at `{DRAFT_ROOT}gibt-es-nicht.md`")
        assert "ls" in answer
        assert _draft_cards(registry) == []

    async def test_a_path_outside_the_working_directory_is_refused(self, registry) -> None:
        answer = await filing_tools.run_present_draft("/projekt/plan.pdf")
        assert "not in the working directory" in answer
        assert _draft_cards(registry) == []

    async def test_without_a_conversation_nothing_is_shown(self, monkeypatch, registry) -> None:
        _bind_context(monkeypatch, headers={}, conversation_id=None)
        answer = await filing_tools.run_present_draft(DRAFT)
        assert "no conversation" in answer
        assert _draft_cards(registry) == []


class TestFilingShowsTheDraft:
    async def test_filing_puts_the_card_up_without_presenting(self, _one_store, monkeypatch, calls, registry) -> None:
        await _write(_one_store)
        await _file(monkeypatch, [{"documentId": "doc-1", "version": _version("ver-1", "draft", "h1")}], calls)
        assert _draft_cards(registry)[-1]["document_id"] == "doc-1"

    async def test_an_edit_of_a_filed_draft_updates_its_card(self, _one_store, monkeypatch, calls, registry) -> None:
        await _write(_one_store)
        await _file(monkeypatch, [{"documentId": "doc-1", "version": _version("ver-1", "draft", "h1")}], calls)
        await _edit(_one_store, "42 m", "40 m")
        card = _draft_cards(registry)[-1]
        assert (card["version"], card["document_id"]) == (2, "doc-1")
