from __future__ import annotations

from unittest.mock import MagicMock
from unittest.mock import patch

import pytest
from agent_testing.turn_decision import SECRET
from agent_testing.turn_decision import signed_decision
from knowledge_layer.browse import ListFilesConfig
from knowledge_layer.browse import list_files
from knowledge_layer.estate.backend import EstateBackend
from knowledge_layer.register import KnowledgeRetrievalConfig

from agent.common.tool_facts import collecting_facts
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import reset_turn_decision
from agent.knowledge import restricted_use as ru
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.turn_inventory import set_turn_documents

OFFICE = "office_org_1"
OWN = "personal_org_1__user_1"
ANOTHERS = "personal_org_1__user_2"
RESTRICTED = "proj_p1_r0123456789ab"
SHELVES = {OFFICE: "office_shelf", OWN: "personal", ANOTHERS: "personal", RESTRICTED: "project"}
FILES = {
    OFFICE: ("Vorlage.pdf", "Vorlagen"),
    OWN: ("Notizen.pdf", "Wettbewerb"),
    ANOTHERS: ("Tagebuch.pdf", "Privat"),
    RESTRICTED: ("Gehalt.pdf", "Personal"),
}


def _entries(collections: tuple[str, ...]) -> list[dict[str, str]]:
    return [{"collection": name, "shelf": SHELVES[name]} for name in collections]


class _Index:
    async def find_text(self, collection, pattern, **_given):
        return [
            Chunk(
                chunk_id=collection,
                content="Die Traufhöhe ist mit 9,5 m vereinbart.",
                score=1.0,
                file_name=FILES[collection][0],
                page_number=1,
                display_citation=f"{FILES[collection][0]}, p.1",
                content_type=ContentType.TEXT,
                metadata={"collection": collection},
            )
        ]


@pytest.fixture(autouse=True)
def _files(monkeypatch):
    async def documents(collection):
        name, folder = FILES.get(collection, (None, None))
        return [AvailableDocument(file_name=name, folder_path=folder)] if name else []

    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    monkeypatch.setattr("agent.knowledge.get_available_documents_async", documents)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", documents)
    monkeypatch.setattr("agent.knowledge.learned_revisions.in_flight_files", lambda _collections: {})
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _collection, _files: {})
    set_turn_documents(None)
    yield
    set_turn_documents(None)


@pytest.fixture
def from_outside():
    """A call no chat stands behind, signed for these collections."""
    patches = []

    def sign(*collections: str) -> None:
        request = MagicMock(envelope_signature="sig", collection_scope_entries=_entries(collections))
        patches.append(patch("agent.project_context.get_signed_request_context", return_value=request))
        patches[-1].start()

    yield sign
    for each in patches:
        each.stop()


@pytest.fixture
def in_a_chat():
    """The person's own chat outside a project, which may draw on their shelf."""
    decision = signed_decision(may={"shelves": _entries((OFFICE, OWN)), "restrictedCollections": [OWN]})
    use = ru.restricted_use_from_decision(decision, MagicMock(organization_id="org_1", user_id="user_1"))
    bound, drawn = bind_turn_decision(decision), ru.bind_restricted_use(use)
    yield
    ru.reset_restricted_use(drawn)
    reset_turn_decision(bound)


def _estate() -> EstateBackend:
    async def read_pages(*_args, **_given):
        return None

    return EstateBackend(KnowledgeRetrievalConfig(), page_reader=read_pages, retriever=_Index())


async def _listed(**given: str) -> str:
    builder = MagicMock()
    builder.get_function_config = MagicMock(return_value=KnowledgeRetrievalConfig())
    async with list_files(ListFilesConfig(), builder) as info:
        return await info.single_fn(info.input_schema(**given))


async def _every_way() -> str:
    estate = _estate()
    answers = [
        await estate.ls("/"),
        await estate.ls("/personal/", depth=3),
        await estate.glob("*.pdf*"),
        await estate.glob("*.pdf*", "/personal/"),
        await estate.grep("Traufhöhe"),
        await estate.grep("Traufhöhe", path="/personal/"),
    ]
    return "\n".join([*(answer.text for answer in answers), await _listed(), await _listed(shelf="personal")])


class TestFromOutside:
    async def test_the_own_shelf_is_one_of_the_places(self, from_outside):
        from_outside(OFFICE, OWN)
        text = (await _estate().ls("/")).text
        assert "/office/" in text
        assert any(line.startswith("/personal/") and "1 document" in line for line in text.splitlines())

    @pytest.mark.parametrize("path", ["/personal/", "/personal/Wettbewerb/"])
    async def test_its_folders_and_files_are_listed(self, from_outside, path):
        from_outside(OFFICE, OWN)
        text = (await _estate().ls(path, depth=2)).text
        assert "Wettbewerb" in text and "Vorlage" not in text

    @pytest.mark.parametrize("path", [None, "/personal/"])
    async def test_a_file_on_it_is_found_by_name_and_by_its_wording(self, from_outside, path):
        from_outside(OFFICE, OWN)
        estate = _estate()
        assert "/personal/Wettbewerb/Notizen.pdf.md" in (await estate.glob("*Notizen*", path)).text
        assert "/personal/Wettbewerb/Notizen.pdf.md" in (await estate.grep("Traufhöhe", path=path)).text

    async def test_the_file_listing_holds_it_with_and_without_naming_the_shelf(self, from_outside):
        from_outside(OFFICE, OWN)
        everywhere, own = await _listed(), await _listed(shelf="personal")
        assert "Notizen.pdf" in everywhere and "Vorlage.pdf" in everywhere
        assert "Notizen.pdf" in own and "Vorlage.pdf" not in own

    async def test_its_file_may_be_named_in_an_answer(self, from_outside):
        from_outside(OFFICE, OWN)
        assert ru.may_name(OWN)

    async def test_a_shelf_the_call_was_not_signed_for_shows_nowhere(self, from_outside):
        from_outside(OFFICE)
        text = await _every_way()
        assert "Vorlage.pdf" in text
        assert "Notizen" not in text and "Tagebuch" not in text
        assert not ru.may_name(OWN)

    async def test_a_folder_with_restricted_access_is_not_listed_like_the_own_shelf(self, from_outside):
        from_outside(OFFICE, OWN, RESTRICTED)
        estate = _estate()
        text = "\n".join([(await estate.ls("/project/")).text, (await estate.glob("*.pdf*")).text, await _listed()])
        assert "Notizen.pdf" in text and "Gehalt" not in text
        assert not ru.may_name(RESTRICTED)


class TestInTheirOwnChat:
    async def test_the_root_names_the_place_and_reads_nothing_on_it(self, in_a_chat):
        with collecting_facts() as facts:
            text = (await _estate().ls("/")).text
        assert "/personal/" in text and "Notizen" not in text
        assert facts.collections == []

    @pytest.mark.parametrize("how", ["ls", "glob"])
    async def test_a_path_that_names_it_lists_it_and_the_chat_records_that(self, in_a_chat, how):
        estate = _estate()
        with collecting_facts() as facts:
            answer = await (estate.ls("/personal/", depth=2) if how == "ls" else estate.glob("*.pdf*", "/personal/"))
        assert "Notizen.pdf" in answer.text
        assert facts.collections == [OWN]

    async def test_wording_on_it_is_found_with_its_path_and_the_chat_records_that(self, in_a_chat):
        with collecting_facts() as facts:
            answer = await _estate().grep("Traufhöhe")
        assert "/personal/Wettbewerb/Notizen.pdf.md" in answer.text
        assert OWN in facts.collections

    async def test_a_name_pattern_everywhere_leaves_it_out(self, in_a_chat):
        with collecting_facts() as facts:
            text = (await _estate().glob("*.pdf*")).text
        assert "Vorlage.pdf" in text and "Notizen" not in text
        assert facts.collections == []
