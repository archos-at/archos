from __future__ import annotations

from agent.citations import session
from agent.citations.openable_links import OpenableLinks
from agent.citations.registry import SourceRegistry
from agent.common import cache

PAGE = "https://portal.example.com/tender?id=42"


def test_a_written_link_opens_as_written_and_nothing_made_from_it():
    links = OpenableLinks()
    links.add_written(f"Schau: <{PAGE}#files>, und http://10.0.0.1/x")

    assert links.address_of(PAGE) == PAGE
    assert links.address_of(PAGE + "&utm_source=secret") == PAGE
    assert links.address_of("https://portal.example.com/tender?id=43") is None
    assert links.all() == [PAGE]


def test_the_links_outlive_the_process_that_heard_them(monkeypatch):
    kept: dict[str, object] = {}
    monkeypatch.setattr(cache, "set_json", lambda key, value, ttl: kept.update({key: value}))
    monkeypatch.setattr(cache, "get_json", kept.get)
    registry = SourceRegistry()
    registry.openable_links.add_written(PAGE)
    monkeypatch.setattr(session, "_session_registries", session._session_registries.__class__({"conv-links": registry}))
    session.persist_session_registry("conv-links")
    session._session_registries.clear()

    assert session.get_or_create_session_registry("conv-links").openable_links.address_of(PAGE) == PAGE
