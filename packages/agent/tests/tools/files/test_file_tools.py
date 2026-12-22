import uuid
from unittest.mock import MagicMock

import pytest
from pydantic import ValidationError

import agent.project_context as pc
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.turn_inventory import set_turn_documents
from agent.tools import proposals_client
from agent.tools.files import resolve
from agent.tools.files.register import ProposeFileChangeConfig
from agent.tools.files.register import propose_file_change

INVENTORY = [
    AvailableDocument(
        file_name="Brandschutzkonzept.pdf",
        shelf="project",
        collection="proj_1",
        folder_path="Nachweise",
    ),
    AvailableDocument(
        file_name="Grundriss EG.pdf",
        shelf="project",
        collection="proj_1",
        folder_path="Einreichung/Pläne",
    ),
    AvailableDocument(file_name="Grundriss OG.pdf", shelf="project", collection="proj_1", folder_path=None),
    AvailableDocument(file_name="Musterbescheid.pdf", shelf="office_shelf", collection="archiv_1"),
    AvailableDocument(file_name="OIB-RL2.pdf", shelf="base", collection="oib"),
    AvailableDocument(file_name="Anhang.pdf", shelf="session", collection="s_1"),
]


@pytest.fixture
def registry():
    registry = CardRegistry()
    token = set_card_registry(registry)
    yield registry
    reset_card_registry(token)


@pytest.fixture(autouse=True)
def turn(monkeypatch):

    async def store(kind, payload, *, card_index=None):
        return str(uuid.uuid4())

    monkeypatch.setattr(pc, "get_project_id_from_context", lambda: "p1")
    monkeypatch.setattr(proposals_client, "create_proposal", store)
    set_turn_documents(INVENTORY)
    yield
    set_turn_documents(None)


async def _propose(operation: str, **params) -> str:
    async with propose_file_change(ProposeFileChangeConfig(), MagicMock()) as info:
        return await info.single_fn(info.input_schema(operation=operation, **params))


async def _move(**params) -> str:
    return await _propose("move", **params)


class TestResolution:
    def test_an_exact_name_resolves_with_its_shelf_and_folder(self):
        hit = resolve.resolve_document("Brandschutzkonzept.pdf")
        assert isinstance(hit, resolve.ResolvedDocument)
        assert (hit.source, hit.folder_path) == ("project", "Nachweise")

    def test_the_name_without_its_extension_is_the_same_name(self):
        hit = resolve.resolve_document("brandschutzkonzept")
        assert isinstance(hit, resolve.ResolvedDocument)
        assert hit.file_name == "Brandschutzkonzept.pdf"

    def test_a_partial_name_matching_two_files_is_a_question(self):
        refused = resolve.resolve_document("Grundriss")
        assert isinstance(refused, resolve.Refusal)
        assert "Ambiguous" in refused.message
        assert "Grundriss EG.pdf" in refused.message and "Grundriss OG.pdf" in refused.message

    def test_a_name_nobody_has_is_refused_with_an_instruction(self):
        refused = resolve.resolve_document("Statikbericht.pdf")
        assert isinstance(refused, resolve.Refusal)
        assert "Not found" in refused.message
        assert "do not guess" in refused.message

    def test_the_platform_corpus_and_this_chats_attachments_are_not_organisable(self):
        for name in ("OIB-RL2.pdf", "Anhang.pdf"):
            assert isinstance(resolve.resolve_document(name), resolve.Refusal)

    def test_the_folder_tree_includes_the_ancestors_of_a_filed_path(self):
        assert resolve.known_folders() == ["Einreichung", "Einreichung/Pläne", "Nachweise"]

    def test_a_folder_can_be_named_by_its_last_segment(self):
        assert resolve.resolve_folder("pläne") == "Einreichung/Pläne"

    def test_an_unknown_folder_names_the_ones_that_exist(self):
        refused = resolve.resolve_folder("Fotos")
        assert isinstance(refused, resolve.Refusal)
        assert "Einreichung" in refused.message and "create_folder" in refused.message


class TestProposalsNeverWrite:
    async def test_a_move_emits_one_card_and_claims_nothing(self, registry):
        result = await _move(document="Brandschutzkonzept.pdf", target_folder="Einreichung")

        (card,) = registry.snapshot()
        assert card["type"] == "file_operation_proposal"
        assert card["operation"] == "move"
        assert card["operations"] == [
            {
                "document": "Brandschutzkonzept.pdf",
                "source": "project",
                "current": "Nachweise",
                "target_folder": "Einreichung",
            }
        ]
        assert "NOTHING has been changed YET" in result
        assert "do not say it is done" in result

    async def test_several_moves_are_several_cards(self, registry):
        await _move(document="Brandschutzkonzept.pdf", target_folder="Einreichung")
        await _move(document="Grundriss OG.pdf", target_folder="Einreichung")

        first, second = registry.snapshot()
        assert [item["document"] for item in first["operations"]] == ["Brandschutzkonzept.pdf"]
        assert [item["document"] for item in second["operations"]] == ["Grundriss OG.pdf"]
        assert first["proposal_id"] != second["proposal_id"]

    async def test_a_different_operation_opens_its_own_card(self, registry):
        await _move(document="Grundriss OG.pdf", target_folder="Einreichung")
        await _propose("rename", document="Grundriss OG.pdf", new_name="Grundriss Obergeschoss")

        assert [card["operation"] for card in registry.snapshot()] == ["move", "rename"]

    async def test_a_move_that_changes_nothing_is_not_proposed(self, registry):
        result = await _move(document="Grundriss EG.pdf", target_folder="Einreichung/Pläne")
        assert registry.snapshot() == []
        assert "is already in" in result

    async def test_an_unresolvable_name_proposes_nothing(self, registry):
        result = await _move(document="Grundriss", target_folder="Einreichung")
        assert registry.snapshot() == []
        assert "Ambiguous" in result

    async def test_a_missing_folder_is_refused_rather_than_created(self, registry):
        result = await _move(document="Grundriss OG.pdf", target_folder="Fotos")
        assert registry.snapshot() == []
        assert "create_folder" in result

    async def test_a_new_folder_carries_its_parent_and_its_full_path(self, registry):
        result = await _propose("create_folder", new_name="Fotos", target_folder="Einreichung")

        (card,) = registry.snapshot()
        assert card["operation"] == "create_folder"
        assert card["operations"][0]["folder_name"] == "Fotos"
        assert card["operations"][0]["parent_folder"] == "Einreichung"
        assert "Einreichung/Fotos" in result

    async def test_a_folder_name_is_one_segment(self, registry):
        result = await _propose("create_folder", new_name="Einreichung/Fotos")
        assert registry.snapshot() == []
        assert "without slashes" in result

    async def test_a_folder_that_exists_is_not_proposed_again(self, registry):
        result = await _propose("create_folder", new_name="Pläne", target_folder="Einreichung")
        assert registry.snapshot() == []
        assert "already exists" in result

    async def test_a_folder_proposed_in_this_turn_takes_a_move_that_makes_it_on_acceptance(self, monkeypatch, registry):
        stored: list[dict] = []

        async def store(kind, payload, *, card_index=None):
            stored.append(payload)
            return str(uuid.uuid4())

        monkeypatch.setattr(proposals_client, "create_proposal", store)
        await _propose("create_folder", new_name="Fotos", target_folder="Einreichung")
        result = await _move(document="Grundriss OG.pdf", target_folder="fotos")

        folder, move = registry.snapshot()
        assert move["operations"][0]["target_folder"] == "Einreichung/Fotos"
        assert stored[1]["new_folder"] == {"path": "Einreichung/Fotos"}
        assert "new_folder" not in stored[0]
        assert "also makes the proposed folder" in result

    async def test_a_move_into_a_folder_that_holds_files_creates_nothing(self, monkeypatch, registry):
        stored: list[dict] = []

        async def store(kind, payload, *, card_index=None):
            stored.append(payload)
            return str(uuid.uuid4())

        monkeypatch.setattr(proposals_client, "create_proposal", store)
        await _move(document="Grundriss OG.pdf", target_folder="Einreichung")
        assert "new_folder" not in stored[0]

    async def test_a_folder_proposed_twice_in_one_turn_is_one_card(self, registry):
        await _propose("create_folder", new_name="Fotos")
        result = await _propose("create_folder", new_name="fotos")
        assert len(registry.snapshot()) == 1
        assert "already proposed" in result

    async def test_an_office_shelf_document_does_not_move_into_a_proposed_project_folder(self, registry):
        await _propose("create_folder", new_name="Fotos")
        result = await _move(document="Musterbescheid.pdf", target_folder="Fotos")
        assert len(registry.snapshot()) == 1
        assert "Not found" in result


class TestRefusals:
    async def test_a_chat_without_a_project_has_nothing_to_organise(self, monkeypatch, registry):
        monkeypatch.setattr(pc, "get_project_id_from_context", lambda: None)
        result = await _move(document="Grundriss OG.pdf", target_folder="Einreichung")
        assert registry.snapshot() == []
        assert "no project" in result and "Do not retry" in result

    async def test_a_run_with_no_card_channel_says_so_instead_of_succeeding(self):
        result = await _move(document="Grundriss OG.pdf", target_folder="Einreichung")
        assert "could not be created" in result
        assert "Nothing was changed" in result

    async def test_a_turn_that_sees_no_files_says_that_instead_of_guessing(self, registry):
        set_turn_documents(None)
        result = await _move(document="Grundriss OG.pdf", target_folder="Einreichung")
        assert registry.snapshot() == []
        assert "no project or office-shelf files" in result


class TestOneToolFourOperations:
    async def test_an_unknown_operation_is_refused_and_names_the_four(self, registry):
        async with propose_file_change(ProposeFileChangeConfig(), MagicMock()) as info:
            schema = info.input_schema.model_json_schema()
            with pytest.raises(ValidationError, match="'move', 'rename', 'create_folder' or 'assign'"):
                info.input_schema(operation="delete", document="Grundriss OG.pdf")
        assert schema["properties"]["operation"]["enum"] == ["move", "rename", "create_folder", "assign"]
        assert registry.snapshot() == []
