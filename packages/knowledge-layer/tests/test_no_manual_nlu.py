from __future__ import annotations

import importlib
import inspect
from types import SimpleNamespace

import pytest
from knowledge_layer.search import binding_editions_first
from knowledge_layer.search import site_editions
from knowledge_layer.search.edition_changes import only_change_documents
from knowledge_layer.search.edition_changes import reads_changes
from knowledge_layer.search.folder_channel import folder_lines
from knowledge_layer.search.scope import base_collection_filters
from knowledge_layer.vector_store.folders import FolderHit

from agent.common.knowledge_context import EditionUse
from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context


@pytest.fixture(autouse=True)
def _no_turn():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def test_change_documents_are_selected_by_explicit_argument_only():
    assert reads_changes(doc_class="oib_amendment")
    assert not reads_changes(doc_class="oib_guideline")
    assert reads_changes(file_name="aenderungen_oib-rl_2_ausgabe_mai_2023.pdf")
    assert not reads_changes(file_name="oib-rl_2_ausgabe_mai_2023.pdf")
    assert "query" not in inspect.signature(reads_changes).parameters
    with pytest.raises(TypeError):
        reads_changes("Was hat sich 2023 geändert?")  # type: ignore[call-arg]
    assert only_change_documents(["aenderungen_oib-rl_2_ausgabe_mai_2023.pdf"])
    assert not only_change_documents(["oib-rl_2_ausgabe_mai_2023.pdf"])


def test_unasked_searches_exclude_change_documents_and_explicit_ones_include_them():
    excluded = base_collection_filters(None)
    from knowledge_layer.search.edition_changes import stored_change_classes

    assert {"doc_class": {"$nin": stored_change_classes()}} in excluded["$and"]
    included = base_collection_filters(None, changes=True)
    assert included == {"chunking": {"$ne": "page"}}


def test_no_query_parsing_search_modules_remain():
    for module in (
        "agent.common.family_query",
        "knowledge_layer.search.special_uses",
        "knowledge_layer.search.guideline_scope",
        "knowledge_layer.search.family_branch",
        "knowledge_layer.search.note_rules",
        "knowledge_layer.search.clause_numbers",
        "knowledge_layer.read_passage.wording",
        "knowledge_layer.read_passage.changed_here",
        "knowledge_layer.read_passage.table_changes",
        "knowledge_layer.read_passage.outline_changes",
        "knowledge_layer.read_passage.change_summary",
    ):
        with pytest.raises(ModuleNotFoundError):
            importlib.import_module(module)


def test_binding_editions_come_from_signed_context_and_put_binding_passages_first():
    uses = (
        EditionUse(work_id="work:rl2", edition_id="edition:rl2-2023", role="binding", via="territory"),
        EditionUse(
            work_id="work:rl2-notes",
            edition_id="edition:rl2-notes-2023",
            role="interpretation",
            via="none",
            related_edition_id="edition:rl2-2023",
        ),
        EditionUse(
            work_id="work:rl2-3",
            edition_id="edition:rl2-3-2023",
            role="binding",
            via="territory",
            scope_unsettled=True,
        ),
    )
    set_turn_knowledge_context(KnowledgeContext(gate="core", uses=uses))
    assert site_editions() == ["edition:rl2-2023", "edition:rl2-notes-2023"]

    def hit(name: str, edition: str | None) -> SimpleNamespace:
        return SimpleNamespace(name=name, metadata={"knowledge_edition_id": edition} if edition else {})

    ranked = [
        hit("guidance", "edition:rl2-2019"),
        hit("binding", "edition:rl2-2023"),
        hit("project", None),
        hit("notes", "edition:rl2-notes-2023"),
    ]
    assert [item.name for item in binding_editions_first(ranked)] == ["binding", "notes", "guidance", "project"]
    set_turn_knowledge_context(None)
    assert [item.name for item in binding_editions_first(ranked)] == [item.name for item in ranked]


def test_folder_hints_are_not_filtered_by_query_words():
    hits = [
        FolderHit("org_x", "Schnitte", "Schnitte zur Fassade.", "fresh", 0.4),
        FolderHit("org_x", "Brandschutz", "Nachweise nach OIB-Richtlinie 2.", "fresh", 0.3),
    ]
    text = folder_lines(hits, "Fluchtweg nach OIB-Richtlinie 2")
    assert 'folder "Schnitte"' in text and 'folder "Brandschutz"' in text
