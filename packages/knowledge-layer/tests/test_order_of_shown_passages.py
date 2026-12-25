from __future__ import annotations

import pytest
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import KnowledgeSearch
from knowledge_layer.search.binding_edition import with_relevance

from agent.common.action_outcome import ActionOutcome
from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context
from agent.common.source_kinds import Shelf
from agent.knowledge import scoping
from agent.knowledge.schema import Chunk
from agent.knowledge.schema import ContentType
from agent.knowledge.schema import RetrievalResult
from agent.knowledge.scoping import ScopedCollection

LAW = "base_corpus"
RULE, NOTES, PARTICULAR = "edition:rl2", "edition:rl2-notes", "edition:rl2-3"
FIGURE = "[DRAWING from page 45] diagram · Figure 25: on 5.1.4 and 5.1.5, shared escape routes in a dwelling block"


def _passage(edition: str, clause: str | None, text: str, likeness: float) -> Chunk:
    name = f"{edition.removeprefix('edition:')} {clause or 'figure'}"
    return Chunk(
        chunk_id=name,
        content=text,
        score=likeness,
        file_name=f"{edition.removeprefix('edition:')}.pdf",
        page_number=5,
        display_citation=name,
        content_type=ContentType.TEXT if clause else ContentType.DRAWING,
        metadata={
            "knowledge_edition_id": edition,
            "document_id": edition,
            "collection": LAW,
            **({"clause_id": clause} if clause else {}),
        },
    )


class _Ranked:
    backend_name = "test"
    embed_model_name = "test"

    def __init__(self, *rows: tuple[str, str | None, str, float], figure_likeness: float = 0.5) -> None:
        self.scores = [score for *_, score in rows]
        self.chunks = [
            _passage(edition, clause, text, 0.5 if clause else figure_likeness) for edition, clause, text, _ in rows
        ]

    async def retrieve(self, query, collection_name, top_k=10, filters=None):
        chunks = [chunk.model_copy(deep=True) for chunk in self.chunks]
        return RetrievalResult(chunks=chunks, query=query, backend="test", success=True)

    async def rerank(self, query, chunks, *, top_n=None):
        scores = {chunk.chunk_id: score for chunk, score in zip(self.chunks, self.scores, strict=True)}
        scored = [with_relevance(chunk, scores[chunk.chunk_id]) for chunk in chunks]
        return sorted(scored, key=lambda chunk: -scores[chunk.chunk_id])


@pytest.fixture(autouse=True)
def _law_of_one_site(monkeypatch):
    monkeypatch.setattr(scoping, "get_scoped_collections_from_context", lambda: [ScopedCollection(LAW, Shelf.BASE)])
    uses = (
        EditionUse(work_id="work:rl2", edition_id=RULE, role="binding", via="territory"),
        EditionUse(
            work_id="work:rl2-notes",
            edition_id=NOTES,
            role="interpretation",
            via="none",
            related_edition_id=RULE,
        ),
        EditionUse(work_id="work:rl2-3", edition_id=PARTICULAR, role="binding", via="territory", scope_unsettled=True),
    )
    context = KnowledgeContext(gate="core", retrieval_countries=frozenset({"AT"}), uses=uses)
    set_turn_knowledge_context(context)
    yield
    set_turn_knowledge_context(None)


async def _shown(ranked: _Ranked) -> list[str]:
    config = KnowledgeRetrievalConfig(collection_name=LAW, top_k=10, rerank_candidates=10)
    outcome, shown = ActionOutcome(), []
    outcome.record_chunks = lambda chunks: shown.extend(chunk.chunk_id for chunk in chunks)
    unset = ("filters", "doc_class", "title_contains", "file_name", "folder", "context", "group_by", "shelf")
    await KnowledgeSearch(config, ranked, cross_encoder=ranked)._answer(
        outcome,
        **dict.fromkeys((*unset, "document_type", "refers_to")),
        query="longest escape route",
        match="meaning",
        stemmed=False,
    )
    return shown


NOTES_ON_SHARED = (NOTES, "5.1.5", "On 5.1.5: the shared part of two escape routes is limited.", 0.98)
SHARED = (RULE, "5.1.5", "5.1.5 Escape routes may share at most 25 m.", 0.97)
IN_A_TOWER = (PARTICULAR, "4.1.3", "4.1.3 In a tower the shared part may be 15 m long.", 0.985)
GENERAL = (RULE, "5.1.1", "5.1.1 The exit is reached within 40 m from every point.", 0.98)


@pytest.mark.parametrize(
    ("figure_likeness", "with_figure"),
    [(0.5, lambda texts: [*texts, "rl2-notes figure"]), (0.9, lambda texts: ["rl2-notes figure", *texts])],
    ids=["a figure like the text goes behind it", "a figure far more alike stays in front"],
)
@pytest.mark.parametrize(
    ("found", "shown"),
    [
        ((NOTES_ON_SHARED, SHARED), ["rl2 5.1.5", "rl2-notes 5.1.5"]),
        ((IN_A_TOWER, GENERAL), ["rl2 5.1.1", "rl2-3 4.1.3"]),
    ],
    ids=["the rule before its commentary", "the general rule before the particular one"],
)
async def test_a_figure_in_front_changes_nothing_in_the_order_of_the_text(found, shown, figure_likeness, with_figure):
    assert await _shown(_Ranked(*found)) == shown
    ranked = _Ranked((NOTES, None, FIGURE, 0.99), *found, figure_likeness=figure_likeness)
    assert await _shown(ranked) == with_figure(shown)


async def test_a_bare_heading_in_front_changes_nothing_in_the_order_of_the_text():
    heading = (RULE, "5.1", "Guideline 2 › 5 Escape › 5.1 Escape routes", 0.99)
    assert await _shown(_Ranked(heading, IN_A_TOWER, GENERAL)) == ["rl2 5.1.1", "rl2-3 4.1.3", "rl2 5.1"]
