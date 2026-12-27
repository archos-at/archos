from __future__ import annotations

import threading
import time

from knowledge_layer.search import LlamaIndexRetriever

from agent.knowledge import factory


class _SlowEmbedder:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def get_query_embedding(self, query: str) -> list[float]:
        self.calls.append(query)
        time.sleep(0.05)
        return [float(len(query))]


def _inflight_wait_hook(waiting: threading.Semaphore):
    from knowledge_layer.search import query_embeddings

    original = query_embeddings._InflightEmbedding.result

    def result(self):
        waiting.release()
        return original(self)

    query_embeddings._InflightEmbedding.result = result  # type: ignore[method-assign]

    def undo() -> None:
        query_embeddings._InflightEmbedding.result = original  # type: ignore[method-assign]

    return undo


def _retriever() -> tuple[LlamaIndexRetriever, _SlowEmbedder]:
    retriever = LlamaIndexRetriever(config={})
    embedder = _SlowEmbedder()
    retriever._embed_model = embedder
    retriever._initialized = True
    return retriever, embedder


def test_a_failed_embedding_fails_every_waiter_at_once():
    retriever, embedder = _retriever()
    attempts: list[str] = []
    waiting = threading.Semaphore(0)

    def failing(query: str) -> list[float]:
        attempts.append(query)
        for _ in range(3):
            assert waiting.acquire(timeout=5)
        raise RuntimeError("embedding API down")

    embedder.get_query_embedding = failing  # type: ignore[method-assign]
    undo = _inflight_wait_hook(waiting)
    outcome: list[object] = []

    def call() -> None:
        try:
            outcome.append(retriever._embed_query_cached("q"))
        except RuntimeError as exc:
            outcome.append(exc)

    threads = [threading.Thread(target=call) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=10)
    undo()

    assert attempts == ["q"]  # one failure shared, not four in a row
    assert len(outcome) == 4 and all(isinstance(o, RuntimeError) for o in outcome)
    assert retriever._query_embeddings._inflight == {}


def test_after_a_shared_failure_the_next_call_tries_again():
    retriever, embedder = _retriever()
    attempts: list[str] = []

    def flaky(query: str) -> list[float]:
        attempts.append(query)
        if len(attempts) == 1:
            raise RuntimeError("embedding API down")
        return [1.0]

    embedder.get_query_embedding = flaky  # type: ignore[method-assign]
    try:
        retriever._embed_query_cached("q")
    except RuntimeError:
        pass

    assert retriever._embed_query_cached("q") == [1.0]
    assert len(attempts) == 2


def test_without_a_cache_parallel_callers_still_share_one_embedding(monkeypatch):
    retriever, embedder = _retriever()
    monkeypatch.setattr(retriever._query_embeddings, "max_entries", 0)
    waiting = threading.Semaphore(0)
    undo = _inflight_wait_hook(waiting)
    release = threading.Event()
    results: list[list[float]] = []

    def slow(query: str) -> list[float]:
        embedder.calls.append(query)
        assert release.wait(5)
        return [1.0]

    embedder.get_query_embedding = slow  # type: ignore[method-assign]
    threads = [threading.Thread(target=lambda: results.append(retriever._embed_query_cached("q"))) for _ in range(3)]
    try:
        for thread in threads:
            thread.start()
        assert waiting.acquire(timeout=5) and waiting.acquire(timeout=5)
        release.set()
        for thread in threads:
            thread.join()
    finally:
        release.set()
        undo()

    assert embedder.calls == ["q"]
    assert results == [[1.0]] * 3
    assert retriever._query_embeddings._cache == {}
    assert retriever._query_embeddings._inflight == {}


def test_initialising_the_retriever_leaves_the_global_embed_model_alone(monkeypatch):
    from knowledge_layer import dependencies
    from llama_index.core import Settings
    from llama_index.embeddings import nvidia

    monkeypatch.setattr(dependencies, "ensure_retrieval_dependencies", lambda: None)
    from llama_index.core import MockEmbedding

    monkeypatch.setattr(nvidia, "NVIDIAEmbedding", lambda **kwargs: MockEmbedding(embed_dim=2))
    monkeypatch.setattr(Settings, "_embed_model", None)
    retriever = LlamaIndexRetriever(config={})

    retriever._initialize_components()

    assert retriever._embed_model is not None
    assert Settings._embed_model is None


def test_the_llamaindex_backend_registers_the_retriever():
    import knowledge_layer.search.retriever  # noqa: F401  (registers)

    assert factory._RETRIEVER_REGISTRY["llamaindex"].__name__ == "LlamaIndexRetriever"


def test_one_offices_refused_key_is_not_handed_to_another_offices_search(monkeypatch):
    from knowledge_layer.search import query_embeddings

    office = threading.local()
    monkeypatch.setattr(query_embeddings, "ambient_organization_id", lambda: office.id)
    retriever, embedder = _retriever()
    first_is_asking = threading.Event()
    second_is_done = threading.Event()
    results: dict[str, object] = {}

    def by_office(query: str) -> list[float]:
        if office.id == "org_spent":
            first_is_asking.set()
            assert second_is_done.wait(5)
            raise RuntimeError("key limit")
        return [1.0]

    embedder.get_query_embedding = by_office  # type: ignore[method-assign]

    def search(organization: str) -> None:
        office.id = organization
        try:
            results[organization] = retriever._embed_query_cached("q")
        except RuntimeError as exc:
            results[organization] = exc

    spent = threading.Thread(target=search, args=("org_spent",))
    spent.start()
    assert first_is_asking.wait(5)
    other = threading.Thread(target=search, args=("org_other",))
    other.start()
    other.join(timeout=5)
    second_is_done.set()
    spent.join(timeout=5)

    assert results["org_other"] == [1.0]
