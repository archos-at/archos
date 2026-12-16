from __future__ import annotations

from agent.common.merged_routes import as_route_call
from agent.common.merged_routes import route_of
from agent.common.status_keys import OPERATION_STATUS_KEYS
from agent.common.steering import is_write_call
from agent.common.tool_calls import action_status_key
from agent.tools.canvas import writes as canvas_writes
from agent.tools.workspace import presenters as workspace_presenters


def _door(name: str, given: dict) -> dict:
    return {"name": "call_operation", "args": {"name": name, "input": given}}


class TestTheRouteAMergedCallRuns:
    def test_is_the_value_the_call_names_or_the_default(self):
        assert route_of("memory-change", {"act": "create", "body": {}}) == "memory-note-create"
        assert route_of("issue-get", {"params": {"id": "d1"}}) == "annotation-list"
        assert route_of("issue-get", {"view": "one"}) == "annotation-get"

    def test_follows_the_shelf_for_a_value_on_both_shelves(self):
        office = route_of("folder-list", {"view": "folders", "shelf": "office_shelf"})
        project = route_of("folder-list", {"view": "folders", "params": {"id": "p1"}})
        assert (office, project) == ("office-shelf-folder-list", "project-folder-list")

    def test_is_the_name_itself_for_a_single_operation_or_an_unknown_value(self):
        assert route_of("bim-model-query", {}) == "bim-model-query"
        assert route_of("memory-change", {"act": "nonsense"}) == "memory-change"


class TestAMergedCallKeepsWhatItsRouteShows:
    def test_its_label(self):
        assert (
            action_status_key("call_operation", {"name": "memory-change", "input": {"act": "create"}})
            == (OPERATION_STATUS_KEYS["memory-note-create"])
        )
        assert (
            action_status_key("call_operation", {"name": "task-change", "input": {"act": "delegate"}})
            == (OPERATION_STATUS_KEYS["task-delegate"])
        )

    def test_its_hold_while_the_person_adds_something(self):
        assert route_of("issue-change", {"act": "update"}) == canvas_writes.UPDATE
        assert route_of("task-change", {"act": "delegate"}) == workspace_presenters.TASK_DELEGATE_OPERATION
        for name, given in (
            ("memory-change", {"act": "create"}),
            ("issue-change", {"act": "update"}),
            ("task-change", {"act": "delegate"}),
        ):
            assert is_write_call(_door(name, given))
        assert not is_write_call(_door("issue-get", {"view": "list"}))

    def test_its_card_runs_on_the_route_input_without_the_value(self):
        called = {"name": "task-change", "input": {"act": "delegate", "params": {"id": "p1"}, "body": {"goal": "x"}}}
        assert as_route_call(called) == {
            "name": "task-delegate",
            "input": {"params": {"id": "p1"}, "body": {"goal": "x"}},
        }
        assert as_route_call({"name": "bim-model-query", "input": {"q": 1}}) == {
            "name": "bim-model-query",
            "input": {"q": 1},
        }
