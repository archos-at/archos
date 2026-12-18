from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from knowledge_layer import register as register_module
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval
from knowledge_layer.search import folder_channel
from knowledge_layer.vector_store import FolderHit
from knowledge_layer.vector_store import render_folder_hits

from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.grounding_block import get_grounding_block
from agent.common.source_kinds import Shelf
from agent.knowledge.inventory import set_turn_documents
from agent.knowledge.schema import AvailableDocument
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

PROJECT = "proj_1"
BASE = "base_corpus"
HIT = FolderHit(PROJECT, "Einreichung/Pläne", "Einreichpläne Index C, Grundrisse und Schnitte.", "fresh", 0.81)


class TestTheLines:
    def test_a_folder_line_names_the_path_the_abstract_and_the_way_in(self):
        text = render_folder_hits([HIT], "Grundriss EG")

        assert '\nfolder "Einreichung/Pläne"\n> Einreichpläne Index C, Grundrisse und Schnitte.\n' in text
        assert '"query":"Grundriss EG","folder":"Einreichung/Pläne"' in text
        assert "not a source" in text

    def test_a_stale_card_says_so_and_a_long_abstract_is_cut(self):
        hit = FolderHit(PROJECT, "A", "x" * 400, "stale", 0.5)

        [_head, name, abstract, *_rest] = render_folder_hits([hit]).splitlines()

        assert name == 'folder "A" (card may be out of date)'
        assert abstract.startswith("> xxx") and abstract.endswith("…") and len(abstract) < 330

    def test_no_hits_no_lines(self):
        assert render_folder_hits([]) == ""


class _Retriever:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self, chunks):
        self.chunks = chunks

    async def retrieve(self, query, collection_name, top_k, filters=None):
        chunks = [chunk.model_copy(deep=True) for chunk in self.chunks] if collection_name == PROJECT else []
        return RetrievalResult(chunks=chunks, query=query, backend="fake", success=True)


def _chunk(file_name: str) -> Chunk:
    return Chunk(
        chunk_id=f"{file_name}-1",
        content="Grundriss Erdgeschoss, Maßstab 1:100.",
        score=0.9,
        file_name=file_name,
        page_number=1,
        display_citation=f"{file_name}, p.1",
        content_type=ContentType.TEXT,
        metadata={"collection": PROJECT, "page_label": "1"},
    )


@pytest.fixture
def channel(monkeypatch):
    monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
    monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
    monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
    monkeypatch.setattr("agent.knowledge.get_superseded_files", lambda collection: {})
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    monkeypatch.setattr(
        "agent.knowledge.scoping.get_scoped_collections_from_context",
        lambda: [ScopedCollection(BASE, Shelf.BASE), ScopedCollection(PROJECT, Shelf.PROJECT)],
    )
    set_turn_documents(
        [
            AvailableDocument(
                file_name="Grundriss_EG.pdf", collection=PROJECT, shelf="project", folder_path="Einreichung"
            )
        ]
    )
    retriever = _Retriever([_chunk("Grundriss_EG.pdf")])
    monkeypatch.setattr(register_module, "_get_retriever", lambda config: retriever)
    from agent.knowledge.folder_cards import gate

    gate.forget()
    monkeypatch.setattr(gate, "_fetch", lambda organization_id: True)
    monkeypatch.setattr("agent.project_context.get_organization_id_from_context", lambda: "org_1")
    asked: list[dict] = []

    def routes(retriever_, scopes, query_text, folder, hint):
        asked.append({"retriever": retriever_, "scopes": scopes, "query": query_text, "folder": folder})
        return render_folder_hits([HIT], hint)

    monkeypatch.setattr(folder_channel, "_routes", routes)
    yield asked
    set_turn_documents(None)


async def _search(**kwargs) -> str:
    config = KnowledgeRetrievalConfig(
        collection_name=BASE, include_base_collection=True, include_session_collection=False, top_k=5
    )
    async with knowledge_retrieval(config, MagicMock()) as info:
        return await info.single_fn(info.input_schema(**kwargs))


class TestThroughTheTool:
    async def test_the_folder_follows_the_passages_and_is_no_citation(self, channel):
        token = begin_grounding_capture()
        try:
            out = await _search(query="Grundriss EG")
            block = get_grounding_block(out)
        finally:
            end_grounding_capture(token)

        assert '\nfolder "Einreichung/Pläne"\n' in out
        assert out.index("\n[1] p.1\n") < out.index('\nfolder "Einreichung/Pläne"\n')
        assert block is not None
        assert [hit.file_name for hit in block.hits] == ["Grundriss_EG.pdf"]

    async def test_only_the_office_scopes_are_asked_with_the_folder_the_search_is_in(self, channel):
        await _search(query="Grundriss EG", folder="Einreichung")

        [asked] = channel
        assert asked["scopes"] == [PROJECT]
        assert asked["folder"] == "Einreichung"

    async def test_a_named_file_asks_no_folder(self, channel):
        out = await _search(query="Grundriss EG", file_name="Grundriss_EG.pdf")

        assert channel == []
        assert '\nfolder "' not in out

    async def test_a_title_filter_asks_no_folder(self, channel):
        out = await _search(query="Grundriss EG", title_contains="Grundriss")

        assert channel == []
        assert '\nfolder "' not in out

    async def test_off_without_the_organizations_flag(self, channel, monkeypatch):
        from agent.knowledge.folder_cards import gate

        gate.forget()
        monkeypatch.setattr(gate, "_fetch", lambda organization_id: False)

        out = await _search(query="Grundriss EG")

        assert channel == []
        assert '\nfolder "' not in out

    async def test_a_store_that_fails_costs_the_lines_not_the_search(self, channel, monkeypatch):
        def broken(*_args):
            raise RuntimeError("qdrant down")

        monkeypatch.setattr(folder_channel, "_routes", broken)

        out = await _search(query="Grundriss EG")

        assert 'document "Grundriss_EG.pdf"' in out
        assert '\nfolder "' not in out

    async def test_an_empty_search_still_points_at_the_folder(self, channel, monkeypatch):
        monkeypatch.setattr(register_module, "_get_retriever", lambda config: _Retriever([]))

        out = await _search(query="Grundriss EG")

        assert '\nfolder "Einreichung/Pläne"\n' in out
