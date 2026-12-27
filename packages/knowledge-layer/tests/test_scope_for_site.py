from __future__ import annotations

from unittest.mock import patch

import pytest
from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.search import scoped_collections_for_site

from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _scope() -> list[str]:
    config = KnowledgeRetrievalConfig(
        collection_name="base_corpus",
        include_base_collection=True,
        include_session_collection=True,
        project_collections=["proj_1"],
    )
    with patch("agent.knowledge.scoping.get_scoped_collections_from_context", return_value=None):
        return [entry.collection for entry in scoped_collections_for_site(config, "s_1")]


def test_a_gate_that_reads_a_country_searches_the_base_corpus() -> None:
    set_turn_knowledge_context(KnowledgeContext(gate="core", site_country="AT", retrieval_countries=frozenset({"AT"})))
    assert _scope()[0] == "base_corpus"


@pytest.mark.parametrize("gate", ["not_entitled", "knowledge_unavailable", "organization_unplaced"])
def test_a_gate_that_reads_no_country_searches_its_own_collections_only(gate: str) -> None:
    set_turn_knowledge_context(KnowledgeContext(gate=gate))
    assert _scope() == ["s_1", "proj_1"]
