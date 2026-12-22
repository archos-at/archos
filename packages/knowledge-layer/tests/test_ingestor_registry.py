import inspect
from pathlib import Path

import pytest

from agent.knowledge.base import BaseIngestor
from agent.knowledge.factory import _INGESTOR_REGISTRY
from agent.knowledge.factory import is_ingestor_registered


@pytest.fixture(autouse=True)
def _import_adapters():
    from knowledge_layer.catalog import KnowledgeCatalog  # noqa: F401


def test_llamaindex_maps_to_an_ingestor_class():
    from knowledge_layer.catalog import KnowledgeCatalog

    assert is_ingestor_registered("llamaindex")

    registered = _INGESTOR_REGISTRY["llamaindex"]

    assert inspect.isclass(registered), f"llamaindex is registered as {registered!r}, not a class"
    assert issubclass(registered, BaseIngestor)
    assert registered.__qualname__ == KnowledgeCatalog.__qualname__
    assert Path(inspect.getfile(registered)).resolve() == Path(inspect.getfile(KnowledgeCatalog)).resolve()
