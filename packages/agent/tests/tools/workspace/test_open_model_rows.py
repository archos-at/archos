from __future__ import annotations

import pytest

from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.door_facts import refusal_failure
from agent.tools.workspace.open_model_rows import counted
from agent.tools.workspace.open_model_rows import row_words


@pytest.mark.parametrize(
    ("route", "given", "words"),
    [
        ("cad-read", {"view": "elements", "types": ["Wall", "Door"]}, {"query": "Wall, Door"}),
        ("cad-read", {"body": {"view": "elements", "selected": True}}, {"query": "selected"}),
        ("cad-read", {"view": "properties", "search": "Brandschutz"}, {"title": "Brandschutz"}),
        ("cad-read", {"view": "commands", "search": "Zone"}, {"query": "commands"}),
        ("cad-read", {"view": "command", "name": "SetZones"}, {"query": "commands"}),
        ("cad-read", {"view": "overview"}, {}),
        ("cad-show", {"act": "show", "mode": "clear"}, {"query": "clear"}),
        ("cad-show", {"act": "show", "groups": []}, {}),
        ("project-list", {"view": "elements", "types": ["Wall"]}, {}),
    ],
)
def test_a_row_names_what_the_call_is_about(route, given, words) -> None:
    assert row_words(route, given) == words


def test_a_row_counts_the_elements_read_and_shown() -> None:
    assert counted("cad-read", {"total": 58, "rows": []}) == 58
    assert counted("cad-show", {"shown": 57, "notFound": []}) == 57
    assert counted("cad-show", {"shown": 12, "found": 41, "onOtherStories": {"2": 29}, "notFound": []}) == 12
    assert counted("cad-read", {"stories": []}) is None
    assert counted("project-list", {"total": 3}) is None


@pytest.mark.parametrize(
    ("status", "reason", "failure"),
    [
        (409, "no_model", "not_open"),
        (503, "timeout", "not_answering"),
        (503, "unavailable", "not_answering"),
        (422, "invalid", None),
    ],
)
def test_a_program_that_does_not_answer_is_named(status, reason, failure) -> None:
    refused = ToolResult(text="", is_error=True, problem={"status": status, "details": {"reason": reason}})
    assert refusal_failure(refused) == failure
