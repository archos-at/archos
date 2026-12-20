from __future__ import annotations

import pytest

from agent.citations.entries import SourceEntry
from agent.citations.registry import SourceRegistry
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common import turn_status
from agent.common.action_rows import ActionRow

STORED = "oib-rl-2-2023-text-80c174ce27a0.pdf"


@pytest.fixture
def rows(monkeypatch):
    out: list = []
    monkeypatch.setattr(turn_status, "emit_step", lambda step, started=False: out.append(step))
    return out


@pytest.fixture
def searched():
    registry = SourceRegistry()
    registry.add(
        SourceEntry(
            title="OIB-Richtlinie 2, Ausgabe Mai 2023",
            citation_key=f"{STORED}, p.4",
            source_type="knowledge_layer",
            collection="base_corpus",
            shelf="base",
        )
    )
    token = set_session_registry(registry)
    yield
    reset_session_registry(token)


def test_a_read_of_a_document_a_search_returned_carries_its_title(rows, searched) -> None:
    row = ActionRow("read", target=STORED)
    row.finish("ok", pages="2")
    assert [step.title for step in rows] == ["OIB-Richtlinie 2, Ausgabe Mai 2023"] * 2
    assert rows[-1].target == STORED


def test_a_title_the_tool_knows_wins_over_the_registry(rows, searched) -> None:
    ActionRow("read", target=STORED).finish("ok", title="Brandschutzkonzept Hubergasse 14")
    assert rows[-1].title == "Brandschutzkonzept Hubergasse 14"


def test_no_title_is_made_up_for_an_unknown_file_or_a_search(rows) -> None:
    ActionRow("read", target=STORED).finish("ok")
    ActionRow("search", query="Fluchtweglänge").finish("ok")
    assert all(step.title is None for step in rows)
