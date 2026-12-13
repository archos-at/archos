from __future__ import annotations

import json
from pathlib import Path

import pytest
from knowledge_layer.vector_store import OFFICE_FIELD
from knowledge_layer.vector_store import RELEASED_FIELD
from knowledge_layer.vector_store import Physical
from knowledge_layer.vector_store import enrichment
from knowledge_layer.vector_store import hybrid_search
from knowledge_layer.vector_store import physical_for_scope
from knowledge_layer.vector_store import scope_filter
from knowledge_layer_testing.vector_store import record
from knowledge_layer_testing.vector_store import vector
from knowledge_layer_testing.vector_store import write

from agent.common.knowledge_context import KnowledgeContext
from agent.common.knowledge_context import set_turn_knowledge_context

FIXTURE = (
    Path(__file__).resolve().parents[3]
    / "apps"
    / "workspace"
    / "tests"
    / "fixtures"
    / "personal-shelf-collections.json"
)
COLLECTIONS = json.loads(FIXTURE.read_text(encoding="utf-8"))["collections"]
ORG = "org_01KWEZPQ1B54E0KN9K838PCS89"
TEXT = "Punkt 2: Energieausweis mit HWB-Wert unter 25 kWh/m2a beilegen."


@pytest.fixture
def turn_scoped_to_austria():
    set_turn_knowledge_context(KnowledgeContext(gate="core", retrieval_countries=frozenset({"AT", "EU"})))
    yield
    set_turn_knowledge_context(None)


@pytest.mark.parametrize("collection", COLLECTIONS)
def test_meine_ablage_is_an_office_tenant_not_base_corpus(collection):
    assert physical_for_scope(collection) is Physical.OFFICE


@pytest.mark.parametrize("collection", COLLECTIONS)
def test_a_personal_chunk_is_written_released_and_under_its_office(collection):
    stamped = enrichment(collection, {"organization_id": ORG})
    assert RELEASED_FIELD not in stamped
    assert stamped[OFFICE_FIELD] == ORG


def test_a_turn_scoped_to_its_countries_reads_what_ingest_wrote_to_meine_ablage(turn_scoped_to_austria):
    from qdrant_client import QdrantClient
    from qdrant_client import models

    collection = COLLECTIONS[0]
    client = QdrantClient(":memory:")
    client.create_collection(
        "t", vectors_config={"dense": models.VectorParams(size=2, distance=models.Distance.COSINE)}
    )
    payload = {"scope": collection, **enrichment(collection, {"organization_id": ORG})}
    client.upsert("t", [models.PointStruct(id=1, vector={"dense": [1.0, 0.0]}, payload=payload)])

    found = client.query_points("t", query=[1.0, 0.0], using="dense", query_filter=scope_filter([collection]), limit=5)

    assert [int(point.id) for point in found.points] == [1]


def test_a_turn_scoped_to_its_countries_finds_a_chunk_in_meine_ablage(qdrant_store, turn_scoped_to_austria):
    collection = COLLECTIONS[0]
    write(collection, [record(TEXT, "Meine Checkliste Einreichung Wien.pdf")], {"organization_id": ORG})

    hits = hybrid_search(qdrant_store, [collection], office_id=ORG, vector=vector(TEXT), lexical_text=TEXT, limit=5)

    assert [hit.payload["file_name"] for hit in hits] == ["Meine Checkliste Einreichung Wien.pdf"]
