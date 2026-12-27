from __future__ import annotations

from types import SimpleNamespace

import httpx
import pytest
from knowledge_layer.vector_store import store as store_module
from knowledge_layer.vector_store.store import QdrantStore
from knowledge_layer.vector_store.store import make_client
from qdrant_client import QdrantClient
from qdrant_client.http.exceptions import ResponseHandlingException


@pytest.fixture
def asked(monkeypatch: pytest.MonkeyPatch) -> list[Exception | SimpleNamespace]:
    answers: list[Exception | SimpleNamespace] = []

    def count(_self, *_args, **_kwargs):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setenv("QDRANT_URL", "http://qdrant.test:6333")
    monkeypatch.setattr(store_module, "_sleep", lambda _seconds: None)
    monkeypatch.setattr(QdrantClient, "count", count)
    monkeypatch.setattr(store_module.ReadRetryingClient, "count", store_module._reading_again("count"))
    return answers


def _counted() -> int:
    store = QdrantStore(make_client())
    store.exists = lambda _scope: True
    return store.count("project_p1")


def test_a_read_whose_connection_qdrant_dropped_is_asked_again(asked) -> None:
    dropped = ResponseHandlingException(httpx.RemoteProtocolError("Server disconnected without sending a response."))
    asked.extend([dropped, ResponseHandlingException(httpx.ConnectError("refused")), SimpleNamespace(count=7)])

    assert _counted() == 7


def test_a_read_that_timed_out_is_not_asked_again(asked) -> None:
    asked.extend([ResponseHandlingException(httpx.ReadTimeout("slow")), SimpleNamespace(count=7)])

    with pytest.raises(ResponseHandlingException):
        _counted()
    assert len(asked) == 1
