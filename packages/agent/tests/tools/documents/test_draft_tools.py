from __future__ import annotations

import pytest
from langgraph.store.memory import InMemoryStore

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.tools.documents import tools as draft_tools_module
from agent.tools.documents.cards import draft_title
from agent.tools.documents.cards import emit_draft_card
from agent.tools.documents.draft_store import DRAFT_ROOT
from agent.tools.documents.draft_store import DraftBackend
from agent.tools.documents.tools import _CHAT_PERMISSIONS
from agent.tools.documents.tools import chat_filesystem
from agent.tools.documents.tools import turn_drafts

DRAFT = f"{DRAFT_ROOT}aktenvermerk.md"


@pytest.fixture
def backend() -> DraftBackend:
    return DraftBackend(store=InMemoryStore(), conversation_id="conv-1")


@pytest.fixture
def cards():
    registry = CardRegistry()
    token = set_card_registry(registry)
    try:
        yield registry
    finally:
        reset_card_registry(token)


def _tool(backend, name: str):
    return next(tool for tool in chat_filesystem(backend, evict_tokens=20_000).tools if tool.name == name)


class TestTheRootPermissions:
    def test_the_drafts_are_writable_with_or_without_slash(self) -> None:
        from deepagents.middleware.filesystem import _check_fs_permission

        assert _check_fs_permission(_CHAT_PERMISSIONS, "write", DRAFT_ROOT) == "allow"
        assert _check_fs_permission(_CHAT_PERMISSIONS, "write", DRAFT_ROOT.rstrip("/")) == "allow"

    def test_outside_the_root_is_not_written(self) -> None:
        from deepagents.middleware.filesystem import _check_fs_permission

        assert _check_fs_permission(_CHAT_PERMISSIONS, "write", "/etc/passwd") == "deny"

    def test_traversal_never_reaches_the_gate(self) -> None:
        from deepagents.backends.utils import validate_path

        with pytest.raises(ValueError):
            validate_path(f"{DRAFT_ROOT}../secrets.md")


class TestEveryVerbRunsOnTheAsyncPath:
    @pytest.mark.asyncio
    async def test_read_file_returns_the_draft(self, backend: DraftBackend, cards: CardRegistry) -> None:
        from types import SimpleNamespace

        await backend.awrite(DRAFT, "# Vermerk\n\n## 3. Fluchtweg\nLang.\n")
        read = _tool(backend, "read_file")

        message = await read.coroutine(DRAFT, SimpleNamespace(tool_call_id="call-1"), offset=0, limit=100)

        assert message.status != "error", message.content
        assert "## 3. Fluchtweg" in message.content

    def test_no_protocol_method_is_narrowed(self) -> None:
        import inspect

        from deepagents.backends.protocol import BackendProtocol

        for name, member in vars(DraftBackend).items():
            stock = getattr(BackendProtocol, name, None)
            if name.startswith("_") or not callable(member) or stock is None:
                continue
            ours = set(inspect.signature(member).parameters)
            assert set(inspect.signature(stock).parameters) <= ours, f"DraftBackend.{name} narrows the protocol"


class TestTheTurnsDrafts:
    async def test_no_conversation_id_means_no_directory(self, monkeypatch) -> None:
        monkeypatch.setattr(draft_tools_module, "get_conversation_id_from_context", lambda: None)
        assert await turn_drafts() is None

    async def test_a_conversation_id_gets_its_own_directory(self, monkeypatch, backend: DraftBackend) -> None:
        seen: dict[str, str] = {}

        async def _backend(conversation_id: str):
            seen["conversation_id"] = conversation_id
            return backend

        monkeypatch.setattr(draft_tools_module, "get_conversation_id_from_context", lambda: "conv-7")
        monkeypatch.setattr(draft_tools_module, "get_draft_backend", _backend)

        assert await turn_drafts() is backend
        assert seen == {"conversation_id": "conv-7"}

    async def test_an_unreachable_store_costs_the_drafting_not_the_turn(self, monkeypatch, caplog) -> None:
        async def _boom(_conversation_id: str):
            raise RuntimeError("no database here")

        monkeypatch.setattr(draft_tools_module, "get_conversation_id_from_context", lambda: "conv-7")
        monkeypatch.setattr(draft_tools_module, "get_draft_backend", _boom)

        with caplog.at_level("WARNING"):
            assert await turn_drafts() is None
        assert "Working directory unavailable" in caplog.text


class TestTheSkillsRideTheSameReadFile:
    @pytest.fixture
    def skills(self):
        from agent.skills.models import Skill
        from agent.skills.runtime import SkillRuntime

        return SkillRuntime((Skill(name="building-class", description="Die GK.", body="# GK\n\nZuerst."),))

    async def test_a_skill_reads_beside_the_drafts_and_activates(self, backend: DraftBackend, skills) -> None:
        from types import SimpleNamespace

        from deepagents.backends import CompositeBackend

        mounted = CompositeBackend(default=backend, routes={"/skills/": skills.backend})
        message = await _tool(mounted, "read_file").coroutine(
            "/skills/building-class/SKILL.md", SimpleNamespace(tool_call_id="call-1"), offset=0, limit=1000
        )
        assert message.status != "error", message.content
        assert "Zuerst." in message.content
        assert skills.activated == ("building-class",)


class TestTheDraftCard:
    def test_the_title_is_the_documents_own_first_heading(self) -> None:
        assert draft_title(DRAFT, "# Aktenvermerk Brandschutz\n\nText\n") == "Aktenvermerk Brandschutz"

    async def test_a_presented_title_stays_on_later_versions(self, backend: DraftBackend, cards: CardRegistry) -> None:
        await backend.awrite(DRAFT, "# Aktenvermerk\n\nPunkt 3\n")
        await backend.apresent(DRAFT, "Vermerk MA 37")
        await backend.aedit(DRAFT, "Punkt 3", "Punkt 4")
        assert [card["title"] for card in cards.snapshot()] == ["Vermerk MA 37"]

    async def test_an_edit_in_a_later_turn_updates_a_card_presented_earlier(self, backend: DraftBackend) -> None:
        earlier, later = CardRegistry(), CardRegistry()
        token = set_card_registry(earlier)
        try:
            await backend.awrite(DRAFT, "# Aktenvermerk\n\nPunkt 3\n")
            await backend.apresent(DRAFT)
        finally:
            reset_card_registry(token)
        token = set_card_registry(later)
        try:
            await backend.aedit(DRAFT, "Punkt 3", "Punkt 4")
        finally:
            reset_card_registry(token)
        assert [card["version"] for card in later.snapshot()] == [2]

    def test_two_paths_keep_two_cards_in_their_order(self, cards: CardRegistry) -> None:
        emit_draft_card(path="/drafts/a.xlsx", content="", version=1, size=10)
        emit_draft_card(path="/drafts/b.docx", content="", version=1, size=20)
        emit_draft_card(path="/drafts/a.xlsx", content="", version=2, size=12)
        assert [(card["path"], card["version"]) for card in cards.snapshot()] == [
            ("/drafts/a.xlsx", 2),
            ("/drafts/b.docx", 1),
        ]

    async def test_a_refused_verb_puts_up_nothing(self, backend: DraftBackend, cards: CardRegistry) -> None:
        await backend.awrite(DRAFT, "# Aktenvermerk\n")
        await backend.apresent(DRAFT)
        await backend.awrite(DRAFT, "# Noch einmal\n")
        await backend.aedit(DRAFT, "gibt es nicht", "x")
        assert len(cards.snapshot()) == 1

    async def test_no_card_channel_is_not_a_failed_write(self, backend: DraftBackend) -> None:
        assert emit_draft_card(path=DRAFT, content="# Vermerk\n", version=1) is False
        assert (await backend.awrite(DRAFT, "# Vermerk\n")).error is None
