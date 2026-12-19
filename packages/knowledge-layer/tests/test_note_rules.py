from __future__ import annotations

from types import SimpleNamespace

import pytest
from knowledge_layer.search.note_rules import rules_of_notes
from knowledge_layer.search.note_rules import with_rules_of_notes

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

RULES, NOTES = "edition:rl2-2023", "edition:rl2-notes-2023"
SITE = (
    EditionUse(work_id="work:rl2", edition_id=RULES, role="binding", via="territory", title="Brandschutz"),
    EditionUse(
        work_id="work:rl2-notes",
        edition_id=NOTES,
        role="interpretation",
        via="none",
        title="Erläuternde Bemerkungen zu Richtlinie 2",
        related_edition_id=RULES,
    ),
)


@pytest.fixture(autouse=True)
def _site():
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=SITE))
    yield
    set_turn_knowledge_context(None)


def _at(edition: str, clause: str, part: int = 1, kind: str = "text") -> SimpleNamespace:
    name = f"{edition} {clause}/{part}"
    metadata = {"knowledge_edition_id": edition, "clause_id": clause, "content_type": kind}
    return SimpleNamespace(name=name, chunk_id=name, metadata=metadata)


POOL = [_at(NOTES, "5.1.4"), _at(NOTES, "5.1.5"), _at(RULES, "5.1.5")]


def _store(passages: list):
    asked = []

    def fits(chunk, condition) -> bool:
        if "$and" in condition:
            return all(fits(chunk, each) for each in condition["$and"])
        ((name, test),) = condition.items()
        value = chunk.metadata.get(name, True)
        if not isinstance(test, dict):
            return value == test
        ((operator, wanted),) = test.items()
        return {"$eq": value == wanted, "$ne": value != wanted, "$in": value in wanted}[operator]

    async def fetch(**arguments):
        asked.append(arguments)
        return [chunk for chunk in passages if fits(chunk, arguments["filters"])][: arguments["limit"]]

    return SimpleNamespace(fetch=fetch), asked


async def test_the_text_of_the_rules_the_notes_explain_and_of_the_rules_held_is_fetched_in_reading_order():
    passages = [_at(RULES, "5.1.5"), _at(RULES, "5.1.5", 2), _at(RULES, "5.1.5", 3, "table"), _at(RULES, "5.1.1")]
    passages += [_at(RULES, "5.1.1", 2), _at(RULES, "5.1.4", 1, "table"), _at(RULES, "5.1.4", 2, "table")]
    store, asked = _store(passages)

    found = await rules_of_notes(store, "base_corpus", {"released": True}, POOL, "Fluchtweg GK 4")

    expected = [f"{RULES} 5.1.5/2", f"{RULES} 5.1.1/1", f"{RULES} 5.1.1/2", f"{RULES} 5.1.4/1"]
    assert [chunk.name for chunk in found] == expected
    assert asked[0]["filters"] == {
        "$and": [
            {"released": True},
            {"knowledge_edition_id": {"$eq": RULES}},
            {"clause_id": {"$eq": "5.1.5"}},
            {"content_type": {"$ne": "table"}},
        ]
    }
    assert asked[0]["order_by"] == "reading_order"


async def test_a_clause_cut_in_many_parts_leaves_room_for_the_rule_of_a_note():
    table = [_at(RULES, "3.1.1", part, "table") for part in range(1, 13)]
    store, _ = _store([*table, _at(RULES, "3.1.2"), _at(RULES, "3.1.2", 2), _at(RULES, "5.1.1")])
    pool = [table[0], _at(RULES, "3.1.2"), _at(NOTES, "5.1.1")]

    found = await rules_of_notes(store, "base_corpus", None, pool, "Brandabschnitte")

    assert [chunk.name for chunk in found] == [f"{RULES} 3.1.2/2", f"{RULES} 5.1.1/1"]


async def test_a_failed_fetch_leaves_the_pool_as_it_was():
    async def fetch(**_arguments):
        raise RuntimeError("store down")

    assert await rules_of_notes(SimpleNamespace(fetch=fetch), "base_corpus", None, POOL, "Fluchtweg") == []
    assert await rules_of_notes(SimpleNamespace(), "base_corpus", None, POOL, "Fluchtweg") == []


class _Merged(SimpleNamespace):
    def model_copy(self, update):
        return _Merged(**{**vars(self), **update})


def _search(**narrowing) -> SimpleNamespace:
    async def fetch(**_arguments):
        return [_at(RULES, "5.1.1")]

    arguments = {"query": "Fluchtweg", "filters": None, "doc_class": None, "title_contains": None}
    return SimpleNamespace(
        args=SimpleNamespace(**{**arguments, "file_name": None, "folder": None, **narrowing}),
        targets=[SimpleNamespace(collection="base_corpus", shelf="base")],
        base_collection="base_corpus",
        engine=SimpleNamespace(retriever=SimpleNamespace(fetch=fetch)),
        reads_changes=False,
        pushdown=SimpleNamespace(narrow=lambda filters, user_shelf: filters),
    )


async def test_the_fetched_rules_join_the_pool_on_the_base_shelf():
    merged = await with_rules_of_notes(_search(), _Merged(chunks=list(POOL)))

    added = merged.chunks[len(POOL) :]
    assert [chunk.name for chunk in added] == [f"{RULES} 5.1.1/1"]
    assert added[0].metadata["shelf"] == "base"


async def test_a_search_narrowed_by_the_caller_fetches_no_rule():
    merged = await with_rules_of_notes(_search(file_name="a.pdf"), _Merged(chunks=list(POOL)))

    assert merged.chunks == POOL


async def test_the_pool_a_requery_widens_also_gets_the_rules_of_its_notes(monkeypatch):
    from knowledge_layer.search import requery
    from knowledge_layer.search.ranked_search import RankedSearch

    monkeypatch.setattr(requery, "claim_requery_slot", lambda: True)

    async def found(*_arguments):
        return []

    async def reranked(chunks):
        return list(chunks)

    search = _search()
    search.engine.drop_noise = False
    search.noise_left_out = frozenset()
    search._retrieve_collection = found
    search._fused = lambda _channels: _Merged(chunks=list(POOL))
    search._reranked = reranked
    verdict = SimpleNamespace(queries=["Fluchtweglänge"])

    widened, _ = await RankedSearch._requery(search, verdict, [], _Merged(chunks=[]), [])

    assert [chunk.name for chunk in widened.chunks[len(POOL) :]] == [f"{RULES} 5.1.1/1"]
