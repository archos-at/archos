from __future__ import annotations

from agent.common.merged_routes import as_merged_call
from agent.common.merged_routes import as_route_call
from agent.common.merged_routes import input_in_slots
from agent.common.merged_routes import merged_call
from agent.common.merged_routes import merged_operations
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

    def test_follows_the_shelf_to_the_persons_own_where_the_value_has_it(self):
        assert route_of("folder-change", {"act": "purge", "shelf": "personal"}) == "personal-shelf-folder-bin-purge"
        assert merged_call("personal-shelf-folder-list", {}) == (
            "folder-list",
            {"view": "folders", "shelf": "personal"},
        )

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

    def test_a_backend_operation_keeps_its_input(self):
        called = {"name": "knowledge-search", "input": {"query": "Fluchtweg"}}
        assert as_route_call(called) == called

    def test_flat_fields_go_where_the_route_takes_them(self):
        called = {
            "name": "issue-comment-change",
            "input": {"act": "add", "annotationId": "a1", "id": "d1", "body": "Text", "idempotencyKey": "k"},
        }
        nested = {
            "name": "issue-comment-change",
            "input": {
                "act": "add",
                "params": {"annotationId": "a1", "id": "d1"},
                "body": {"body": "Text"},
                "idempotencyKey": "k",
            },
        }
        assert as_route_call(called) == as_route_call(nested)

    def test_a_field_given_twice_with_two_values_stays_for_the_door_to_refuse(self):
        called = {"name": "task-change", "input": {"act": "delegate", "params": {"id": "p1"}, "id": "p2", "goal": "x"}}
        assert as_route_call(called)["input"] == {"params": {"id": "p1"}, "id": "p2", "body": {"goal": "x"}}

    def test_a_renamed_field_reaches_the_name_the_route_has(self):
        called = {"name": "conversation-message-change", "input": {"act": "add", "id": "s_1", "messageId": "m1"}}
        assert as_route_call(called)["input"] == {"params": {"id": "s_1"}, "body": {"id": "m1"}}

    def test_a_proposal_card_shows_the_slots_and_keeps_the_value(self):
        called = {"name": "task-change", "input": {"act": "delegate", "id": "p1", "goal": "x"}}
        assert input_in_slots(called) == {"act": "delegate", "params": {"id": "p1"}, "body": {"goal": "x"}}

    def test_a_value_on_both_shelves_runs_on_the_shelf_it_names(self):
        called = {"name": "folder-list", "input": {"view": "folders", "shelf": "office_shelf"}}
        assert as_route_call(called) == {"name": "office-shelf-folder-list", "input": {}}

    def test_its_route_input_keeps_the_idempotency_key_and_drops_the_shelf(self):
        called = {"name": "memory-change", "input": {"act": "create", "body": {}, "idempotencyKey": "k", "shelf": "x"}}
        assert as_route_call(called)["input"] == {"body": {}, "idempotencyKey": "k"}


def _default_of(name: str) -> str | None:
    return merged_operations()[name]["defaultValue"]


def _every_route() -> list[tuple[str, str, str, str, str]]:
    return [
        (name, operation["discriminator"], value, shelf, route)
        for name, operation in merged_operations().items()
        for value, routes in operation["routes"].items()
        for shelf, route in ({"any": routes} if isinstance(routes, str) else routes).items()
    ]


class TestARouteIsSentAsItsMergedCall:
    def test_by_the_operation_and_the_value_that_runs_it(self):
        assert merged_call("annotation-update", {"params": {"annotationId": "a1"}, "body": {"status": "open"}}) == (
            "issue-change",
            {"act": "update", "params": {"annotationId": "a1"}, "body": {"status": "open"}},
        )
        assert merged_call("project-base-get", {"params": {"id": "p1"}}) == (
            "project-get",
            {"view": "base", "params": {"id": "p1"}},
        )

    def test_on_the_office_shelf_it_names_the_shelf(self):
        assert merged_call("office-shelf-folder-list", {}) == (
            "folder-list",
            {"view": "folders", "shelf": "office_shelf"},
        )
        assert merged_call("project-folder-list", {"params": {"id": "p1"}}) == (
            "folder-list",
            {"view": "folders", "params": {"id": "p1"}},
        )

    def test_its_value_wins_over_one_the_input_carries(self):
        assert merged_call("memory-note-create", {"act": "forget", "body": {}}) == (
            "memory-change",
            {"act": "create", "body": {}},
        )

    def test_a_single_operation_or_a_merged_name_is_sent_as_given(self):
        assert merged_call("bim-model-query", {"q": 1}) == ("bim-model-query", {"q": 1})
        assert merged_call("project-get", {"view": "profile"}) == ("project-get", {"view": "profile"})

    def test_every_route_runs_again_as_the_route_it_was(self):
        for name, key, value, shelf, route in _every_route():
            sent, given = merged_call(route, {} if shelf == "office" else {"params": {"id": "p1"}})
            assert sent == name and given.get(key, _default_of(name)) == value
            assert route_of(sent, given) == route

    def test_a_route_call_and_back_is_the_call(self):
        called = {"name": "issue-comment-change", "input": {"act": "add", "body": {"body": "x"}, "idempotencyKey": "k"}}
        assert as_merged_call(as_route_call(called)) == called
        assert as_merged_call({"name": "bim-model-query", "input": {"q": 1}}) == {
            "name": "bim-model-query",
            "input": {"q": 1},
        }
