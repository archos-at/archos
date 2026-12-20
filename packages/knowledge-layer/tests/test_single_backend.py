from knowledge_layer.register import KnowledgeRetrievalConfig
from knowledge_layer.register import _setup_backend


def test_setup_always_wires_llamaindex(monkeypatch):
    monkeypatch.delenv("KNOWLEDGE_RETRIEVER_BACKEND", raising=False)
    monkeypatch.delenv("KNOWLEDGE_INGESTOR_BACKEND", raising=False)
    config = KnowledgeRetrievalConfig(backend="foundational_rag")

    backend, backend_config = _setup_backend(config)

    assert backend == "llamaindex"
    assert "rag_url" not in backend_config
