from __future__ import annotations

import re
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

from knowledge_layer import register as register_module
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import knowledge_retrieval

from agent.common.grounding_block import get_grounding_block
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult

BASE = "base_corpus"
MEMBERS = {
    "2": "oib-rl_2_ausgabe_mai_2023.pdf",
    "2.1": "oib-rl_2.1_ausgabe_mai_2023.pdf",
    "2.2": "oib-rl_2.2_ausgabe_mai_2023.pdf",
    "2.3": "oib-rl_2.3_ausgabe_mai_2023.pdf",
}
FAMILY_QUERY = "was weißt du über die OIB 2"


def clause_chunk(file_name: str, clause: str, depth: int, title: str, page: int, content: str = "") -> Chunk:
    return Chunk(
        chunk_id=f"{file_name}:{clause}",
        content=content or f"{clause} {title} — Text",
        score=0.71,
        file_name=file_name,
        page_number=page,
        display_citation=f"{file_name}, p.{page}",
        content_type=ContentType.TEXT,
        metadata={
            "chunking": "clause",
            "clause_id": clause,
            "clause_depth": depth,
            "clause_title": title,
            "page_label": str(page),
        },
    )


def marked_chunk(file_name: str, clause: str, page: int, marked: str, against: str = "Ausgabe April 2019") -> Chunk:
    content, marks = "", []
    for piece in re.split(r"(\[[+~].*?[+~]\])", marked, flags=re.DOTALL):
        if piece[:2] in ("[+", "[~"):
            kind = "content" if piece[1] == "+" else "editorial"
            marks.append({"start": len(content), "end": len(content) + len(piece) - 4, "kind": kind})
            piece = piece[2:-2]
        content += piece
    chunk = clause_chunk(file_name, clause, clause.count(".") + 1, "", page, content=content)
    chunk.metadata.update(change_marks=marks, changes_against=against, doc_class="oib_amendment")
    return chunk


def outline_of(number: str, file_name: str) -> list[Chunk]:
    return [
        clause_chunk(file_name, "0", 1, "Vorbemerkungen", 2, content=f"Teil {number} gilt für …"),
        clause_chunk(file_name, "1", 1, "Begriffsbestimmungen", 3),
        clause_chunk(file_name, "2", 1, "Anforderungen", 4),
        clause_chunk(file_name, "2.1", 2, "Abstände", 4),
    ]


def ranked_hits() -> list[Chunk]:
    return [
        clause_chunk(MEMBERS["2"], "3.5.2", 3, "Fluchtwege", 12, content="Die Fluchtweglänge …"),
        clause_chunk(MEMBERS["2.3"], "4.1", 2, "Hochhäuser", 5, content="Für Hochhäuser gilt …"),
    ]


def outline_file(filters) -> str | None:
    clauses = (filters or {}).get("$and") or []
    names = [clause["file_name"]["$eq"] for clause in clauses if "file_name" in clause]
    depths = [clause for clause in clauses if "$or" in clause]
    return names[0] if names and depths else None


def selected_file(filters: Any) -> str | None:
    if isinstance(filters, dict):
        named = filters.get("file_name")
        if isinstance(named, dict) and "$eq" in named:
            return named["$eq"]
        found = (selected_file(value) for value in filters.values() if isinstance(value, (dict, list)))
        return next((name for name in found if name), None)
    if isinstance(filters, list):
        return next((name for name in map(selected_file, filters) if name), None)
    return None


class FamilyStore:
    backend_name = "fake"
    embed_model_name = "fake-embedder"

    def __init__(self, outlines: dict[str, list[Chunk]], ranked: list[Chunk]):
        self.outlines = outlines
        self.documents: dict[str, list[Chunk]] = {}
        self.ranked = ranked
        self.calls: list[dict] = []
        self.search_error: str | None = None

    async def retrieve(self, query, collection_name, top_k, filters=None):
        self.calls.append({"query": query, "collection": collection_name, "filters": filters, "top_k": top_k})
        file_name = outline_file(filters)
        if self.search_error and not file_name:
            raise RuntimeError(self.search_error)
        chunks = self.outlines.get(file_name, []) if file_name else self.ranked
        chunks = self.documents.get(selected_file(filters), chunks)
        return RetrievalResult(
            chunks=[chunk.model_copy(deep=True) for chunk in chunks],
            query=query,
            backend="fake",
            success=True,
        )


def install_corpus(
    monkeypatch: Any,
    members: dict[str, str],
    ranked: list[Chunk] | None = None,
    stored: dict[str, tuple[str, str]] | None = None,
    companions: tuple[SimpleNamespace, ...] = (),
) -> FamilyStore:
    store = FamilyStore(
        {file_name: outline_of(number, file_name) for number, file_name in members.items()}, ranked or ranked_hits()
    )

    async def _documents(collection: str):
        return [
            SimpleNamespace(
                file_name=name,
                display_title=(stored or {}).get(name, (None, None))[1],
                doc_class=(stored or {}).get(name, (None, None))[0],
            )
            for name in members.values()
        ] + list(companions)

    monkeypatch.setattr(register_module, "_get_retriever", lambda config: store)
    monkeypatch.setattr(register_module, "_initialize_ingestor", lambda config, llm: None)
    monkeypatch.setattr("agent.knowledge.factory.get_active_retriever", lambda: store)
    monkeypatch.setattr("agent.knowledge.factory.get_available_documents_async", _documents)
    monkeypatch.setattr("agent.knowledge.factory.configure_summary_db", lambda url: None)
    monkeypatch.setattr("agent.knowledge.norm_store.configure_norm_store", lambda url: None)
    for name in ("get_document_doc_classes", "get_document_display_titles", "get_document_folder_paths"):
        monkeypatch.setattr(f"agent.knowledge.factory.{name}", lambda _c, _f: {})
    monkeypatch.delenv("INTERNAL_API_TOKEN", raising=False)
    return store


def search_config(**overrides) -> KnowledgeRetrievalConfig:
    return KnowledgeRetrievalConfig(
        collection_name=BASE,
        include_base_collection=True,
        include_session_collection=False,
        generate_summary=False,
        top_k=8,
        max_chunks_per_document=0,
        **overrides,
    )


async def family_search(query: str = FAMILY_QUERY, **kwargs) -> str:
    async with knowledge_retrieval(search_config(), MagicMock()) as info:
        return await info.single_fn(info.input_schema(query=query, **kwargs))


def citations(out: str) -> list[str]:
    block = get_grounding_block(out)
    assert block is not None
    return [hit.citation_key for hit in block.hits]
