from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.common import data_sources
from agent.common.door_operations import DOOR_OPERATIONS
from agent.common.door_operations import FILES_BROWSE_VALUES
from agent.common.door_operations import as_handled
from agent.common.door_operations import handle_of
from agent.common.door_operations import operation_of
from agent.common.tool_calls import fetch_signature
from agent.common.tool_calls import is_search_call
from agent.core.retrieval_attempts import _passage_lookup_attempted
from agent.core.retrieval_attempts import _source_lookup_attempted
from agent.tools.workspace import register


def _door(operation: str, **given: object) -> dict[str, object]:
    return {"name": "call_operation", "args": {"name": operation, "input": given}, "id": "c1"}


def test_an_operation_inside_a_door_call_resolves_to_the_handle_the_registries_know() -> None:
    assert operation_of("workspace__call_operation", _door("law-lookup")["args"]) == "law-lookup"
    assert handle_of("call_operation", _door("law-lookup")["args"]) == "law_lookup"
    assert handle_of("call_operation", _door("project-get")["args"]) == "call_operation"
    assert {member.name for member in DOOR_OPERATIONS.values()} == {
        "knowledge_search",
        "read_passage",
        "law_lookup",
        "look",
        "ifc_measure",
        "dxf_measure",
        "drawing_measure",
        "bim_model_query",
        "cross_project_search",
        "cross_project_brief",
        "annotation_create",
        "conversation_draft_file",
    }
    assert {operation for operation, member in DOOR_OPERATIONS.items() if member.writes_project_state} == {
        "annotation-create",
        "conversation-draft-file",
    }


def test_a_door_search_is_a_retrieval_round_with_the_searchs_own_signature() -> None:
    call = _door("knowledge-search", query="Fluchtweg")
    assert is_search_call(call)
    assert as_handled(call)["args"] == {"query": "Fluchtweg"}
    assert fetch_signature(call) == fetch_signature({"name": "knowledge_search", "args": {"query": "Fluchtweg"}})
    assert not is_search_call(_door("project-get"))


@pytest.mark.parametrize(("how", "handle"), [("list", "ls"), ("glob", "glob"), ("grep", "grep"), ("read", "read_file")])
def test_a_files_browse_call_resolves_by_its_value_to_the_verb_of_the_estate(how: str, handle: str) -> None:
    call = _door("files-browse", projectId="p1", how=how, path="/project/Brandschutz.pdf.md", pattern="Sprinkler")
    assert handle_of("call_operation", call["args"]) == handle
    assert "how" not in as_handled(call)["args"] and "projectId" not in as_handled(call)["args"]
    assert is_search_call(call)
    assert data_sources.source_id_for_call("call_operation", call["args"]) == "knowledge_layer"


def test_a_files_browse_read_takes_the_path_as_the_file_path_of_read_file() -> None:
    call = _door("files-browse", how="read", path="/project/a.pdf.md", pages="3")
    handled = as_handled(call)
    assert (handled["name"], handled["args"]) == ("read_file", {"file_path": "/project/a.pdf.md", "pages": "3"})


@pytest.mark.parametrize(
    ("given", "handled"),
    [
        (
            {"how": "tree", "path": "/project/Einreichung", "depth": 3},
            {"folder": "/project/Einreichung", "view": "tree", "depth": 3},
        ),
        (
            {"how": "revisions", "path": "/project/Pläne/EP-01.pdf.md"},
            {"revisions_of": "EP-01.pdf", "folder": "/project/Pläne"},
        ),
        (
            {"how": "revisions", "path": "EP-01.pdf", "compare_to": "previous"},
            {"revisions_of": "EP-01.pdf", "compare_to": "previous"},
        ),
        ({"how": "list", "shelf": "personal", "sort": "newest"}, {"shelf": "personal", "sort": "newest"}),
        ({"how": "list", "path": "Einreichung"}, {"folder": "Einreichung"}),
    ],
)
def test_a_tree_the_revisions_or_a_narrowed_list_is_the_file_listing(given: dict, handled: dict) -> None:
    call = _door("files-browse", projectId="p1", **given)
    assert as_handled(call) == {**call, "name": "list_files", "args": handled}
    assert is_search_call(call)
    assert data_sources.source_id_for_call("call_operation", call["args"]) == "knowledge_layer"


def test_a_plain_list_of_a_mount_path_stays_the_estate_listing() -> None:
    assert handle_of("call_operation", _door("files-browse", how="list", path="/project/")["args"]) == "ls"
    assert handle_of("call_operation", _door("files-browse", how="list", depth=2)["args"]) == "ls"


def test_a_files_browse_call_without_a_known_value_is_no_read_of_the_estate() -> None:
    call = _door("files-browse", how="sideways", path="/project/")
    assert handle_of("call_operation", call["args"]) == "call_operation"
    assert not is_search_call(call)


def test_the_source_of_a_door_call_is_the_source_of_its_operation() -> None:
    assert data_sources.source_id_for_call("call_operation", _door("knowledge-search")["args"]) == "knowledge_layer"
    assert data_sources.source_id_for_call("call_operation", _door("law-lookup")["args"]) == "ris"
    assert data_sources.source_id_for_call("call_operation", _door("document-look")["args"]) is None
    assert data_sources.source_id_for_call("call_operation", _door("project-get")["args"]) is None


def test_a_switched_off_source_refuses_its_door_call_with_the_plain_notice() -> None:
    notice = data_sources.disabled_source_notice(
        "call_operation", {"knowledge_layer"}, _door("knowledge-search", query="x")["args"]
    )
    assert notice is not None and notice.startswith("Not executed:")
    assert (
        data_sources.disabled_source_notice("call_operation", {"knowledge_layer"}, _door("project-get")["args"]) is None
    )
    assert data_sources.disabled_source_notice("call_operation", {"ris"}, _door("knowledge-search")["args"]) is None


async def test_call_operation_refuses_knowledge_search_when_the_person_turned_knowledge_off(monkeypatch) -> None:
    monkeypatch.setattr(data_sources, "get_disabled_sources_from_context", lambda: {"knowledge_layer"})
    monkeypatch.setattr("agent.common.law_gate.law_sources_withheld", lambda **_: frozenset())

    async def reached(*_args, **_kwargs):
        raise AssertionError("a switched-off source must not reach the workspace")

    monkeypatch.setattr(register, "run_workspace", reached)

    answer = await register.call_operation("knowledge-search", {"query": "Fluchtweg"})

    assert answer.startswith("Not executed:") and "switched off" in answer


def _round(operation: str, **given: object) -> list[object]:
    call = _door(operation, **given)
    return [
        AIMessage(
            content="", tool_calls=[{"name": call["name"], "args": call["args"], "id": "c1", "type": "tool_call"}]
        ),
        ToolMessage(content="x", name="call_operation", tool_call_id="c1"),
    ]


def test_retrieval_attempts_resolve_a_door_message_by_its_operation() -> None:
    assert _source_lookup_attempted(_round("knowledge-search", query="x"))
    assert _passage_lookup_attempted(_round("law-lookup", question="x"))
    assert not _source_lookup_attempted(_round("project-get"))
    assert not _source_lookup_attempted(_round("document-look", document="a.pdf"))


@pytest.mark.parametrize("operation", sorted(DOOR_OPERATIONS))
def test_every_door_read_keeps_its_status_step_and_corpus(operation: str) -> None:
    member = DOOR_OPERATIONS[operation]
    assert member.step is not None
    assert (member.corpus is None) or (member.status is None)


@pytest.mark.parametrize("how", sorted(FILES_BROWSE_VALUES))
def test_every_files_browse_value_keeps_its_step_and_corpus(how: str) -> None:
    member = FILES_BROWSE_VALUES[how]
    assert member.step is not None
    assert member.corpus == "documents"


@pytest.mark.parametrize(("how", "extra"), [("list", {"path": "/"}), ("tree", {}), ("glob", {"pattern": "*.pdf"})])
def test_a_door_listing_is_a_record_and_no_passage_lookup(how: str, extra: dict[str, object]) -> None:
    assert not _passage_lookup_attempted(_round("files-browse", how=how, **extra))


@pytest.mark.parametrize(("how", "extra"), [("grep", {"pattern": "Brandschutz"}), ("read", {"path": "/a.pdf"})])
def test_a_door_search_or_read_stays_a_passage_lookup(how: str, extra: dict[str, object]) -> None:
    assert _passage_lookup_attempted(_round("files-browse", how=how, **extra))
