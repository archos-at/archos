from __future__ import annotations

import pytest
from knowledge_layer.vector_store.search import hybrid_search
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import vector
from knowledge_layer_testing.vector_store import write

from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

pytestmark = pytest.mark.filterwarnings("ignore:Payload indexes have no effect:UserWarning")

OFFICE = "org_A"
PERSONAL = f"personal_{OFFICE}__user_B"
ARCHIV = f"archiv_{OFFICE}"
TEXT = "Energieausweis mit HWB-Wert unter 25 kWh/m2a beilegen."


@pytest.fixture(autouse=True)
def _unbound():
    set_turn_knowledge_context(None)
    yield
    set_turn_knowledge_context(None)


def _hits(store, scope: str) -> int:
    return len(hybrid_search(store, [scope], office_id=OFFICE, vector=vector(TEXT), lexical_text="", limit=5))


def _seed(scope: str) -> None:
    write(scope, [record(TEXT, "Meine Checkliste Einreichung Wien.pdf")], {"organization_id": OFFICE})


@pytest.mark.parametrize("scope", [ARCHIV, PERSONAL])
def test_a_shelf_of_the_office_is_read_in_a_turn_that_reads_austrian_law(local_qdrant_store, scope):
    _seed(scope)
    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=frozenset({"AT"})))

    assert _hits(local_qdrant_store, scope) == 1, (
        f"{scope} holds the office's own uploads, not licensed corpus: the turn's country gate must not hide it"
    )
