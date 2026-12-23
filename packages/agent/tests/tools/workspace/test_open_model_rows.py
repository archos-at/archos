from __future__ import annotations

import pytest

from agent.common.action_outcome import ActionOutcome
from agent.common.wire_steps import ActionStep
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.door_facts import open_model_of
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
        (409, "other_model", "other_model"),
        (503, "timeout", "not_answering"),
        (503, "unavailable", "not_answering"),
        (422, "invalid", None),
    ],
)
def test_a_program_that_does_not_answer_is_named(status, reason, failure) -> None:
    refused = ToolResult(text="", is_error=True, problem={"status": status, "details": {"reason": reason}})
    assert refusal_failure(refused) == failure


def _refused(details: dict) -> ToolResult:
    return ToolResult(text="", is_error=True, problem={"status": 409, "details": details})


class _Row:
    def __init__(self) -> None:
        self.fields: dict = {}

    def finish(self, status: str, **fields) -> None:
        self.fields = {"status": status, **fields}


def test_the_model_open_instead_is_named_on_the_failed_row() -> None:
    refused = _refused(
        {
            "reason": "other_model",
            "changed": "none",
            "open": [{"name": " Bestand ", "link": "other_project"}, {"name": "Skizze", "link": "no_project"}],
        }
    )
    row = _Row()

    ActionOutcome(failed=True, failure=refusal_failure(refused), open_model=open_model_of(refused)).settle(row)
    step = ActionStep(id="s", call_id="c", verb="workspace", **{k: v for k, v in row.fields.items() if k != "counts"})

    assert row.fields["failure"] == "other_model"
    assert step.open_model is not None
    assert (step.open_model.name, step.open_model.link) == ("Bestand", "other_project")


def test_only_another_project_s_model_or_an_unlinked_one_is_named() -> None:
    assert open_model_of(_refused({"reason": "no_model", "open": ["Haus Huber Variante"]})) is None
    assert (
        open_model_of(_refused({"reason": "other_model", "open": [{"name": "Haus", "link": "this_project"}]})) is None
    )
    assert open_model_of(_refused({"reason": "other_model", "open": [{"name": "x" * 300, "link": "no_project"}]})) == {
        "name": "x" * 200,
        "link": "no_project",
    }
