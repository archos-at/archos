from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import ToolMessage

from agent.common import data_sources
from agent.common.door_operations import DOOR_OPERATIONS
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
