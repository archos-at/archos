from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from knowledge_layer.catalog import KnowledgeCatalog
from knowledge_layer.search import reading_as


def test_a_failed_read_is_raised_and_not_read_as_no_visual_details(monkeypatch):
    store = MagicMock()
    store.scroll.side_effect = ConnectionError("qdrant unreachable")
    catalog = KnowledgeCatalog({"generate_summary": False, "summary_llm": MagicMock()})
    monkeypatch.setattr(catalog, "_store", lambda: store)

    with reading_as("org_a"), pytest.raises(ConnectionError):
        catalog.get_document_visual_details("proj_a", "Lageplan.pdf")
