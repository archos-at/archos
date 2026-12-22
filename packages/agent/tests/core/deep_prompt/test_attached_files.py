from __future__ import annotations

from collections.abc import Iterator

import pytest
from agent_testing.deep_prompt import TOOL_NAMES
from agent_testing.deep_prompt import turn_context

from agent.core.deep.middleware.prompt import render_turn_note
from agent.knowledge.turn_inventory import set_turn_documents


@pytest.fixture(autouse=True)
def _clean_inventory() -> Iterator[None]:
    yield
    set_turn_documents(None)


def _row(name: str, shelf: str = "session") -> dict[str, str]:
    return {"file_name": name, "shelf": shelf}


def _note(focus: str | None = None) -> str:
    return render_turn_note(turn_context(focus_file_name=focus, focus_shelf="session" if focus else None), TOOL_NAMES)


def test_every_file_of_the_chat_is_named_beside_the_open_one():
    set_turn_documents([_row("EG.pdf"), _row("OG.pdf"), _row("OIB-RL 2.pdf", "base"), _row("Bescheid.pdf", "project")])
    note = _note("OG.pdf")
    assert "## Open file: **OG.pdf**" in note
    assert "(2): `EG.pdf`, `OG.pdf`." in note
    assert "Bescheid.pdf" not in note and "OIB-RL 2.pdf" not in note


def test_the_open_file_alone_is_not_said_twice():
    set_turn_documents([_row("EG.pdf")])
    assert "Files attached to this chat" not in _note("EG.pdf")
    assert "(1): `EG.pdf`." in _note()


def test_many_files_are_counted_and_cut():
    set_turn_documents([_row(f"Plan {number}.pdf") for number in range(20)])
    note = _note()
    assert "(20): `Plan 0.pdf`" in note
    assert "and 8 more" in note
    assert "`Plan 12.pdf`" not in note
