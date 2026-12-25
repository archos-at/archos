from __future__ import annotations

import json
from typing import Any
from typing import get_args

import pytest
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage

from agent.common.action_rows import ActionRow
from agent.common.door_operations import is_workspace_call
from agent.common.settled_row import SettledRow
from agent.common.tool_facts import EVIDENCE_MAX_CHARS
from agent.common.tool_facts import FACTS_KEY
from agent.common.tool_facts import Proposed
from agent.common.tool_facts import ToolFacts
from agent.common.tool_facts import collecting_facts
from agent.common.tool_facts import note_evidence
from agent.common.tool_facts import with_facts
from agent.common.wire_action import ActionFailure
from agent.common.workspace_records import CALL_ARGUMENTS
from agent.common.workspace_records import FAILED
from agent.common.workspace_records import FAILURE_SAID
from agent.common.workspace_records import records_from_messages
from agent.common.workspace_records import refused_calls


def _answered(
    call_id: str, tool: str, args: dict[str, Any], facts: ToolFacts | None = None, status: str = "success"
) -> list[Any]:
    return [
        AIMessage(content="", tool_calls=[{"id": call_id, "name": tool, "args": args}]),
        ToolMessage(
            content="x",
            tool_call_id=call_id,
            name=tool,
            status=status,
            artifact=with_facts(None, facts or ToolFacts()),
        ),
    ]


def _call(call_id: str, operation: str, facts: ToolFacts | None = None, **input_: Any) -> list[Any]:
    return _answered(call_id, "call_operation", {"name": operation, "input": input_}, facts)


def test_the_door_call_is_matched_by_the_name_the_model_calls_it():
    assert is_workspace_call("call_operation")
    assert not is_workspace_call("call")
    assert not is_workspace_call("annotation_list")
    assert not is_workspace_call("search_operations")


def test_records_come_from_this_turns_calls_in_order_and_carry_the_stated_evidence():
    members = '{"members": [{"name": "Anna Berger"}]}'
    messages = [
        HumanMessage("Wer ist im Projekt?"),
        *_call("1", "project-members-list", ToolFacts(evidence=members)),
        *_answered("2", "search_operations", {"query": "members"}, ToolFacts()),
        *_call("3", "member-add", ToolFacts(proposed=Proposed("Anna hinzufügen")), body={"email": "x@y.at"}),
        *_call("4", "task-get"),
    ]
    read, proposed = records_from_messages(messages)
    assert (read.operation, read.outcome, read.text) == ("project-members-list", "read", members)
    assert (proposed.operation, proposed.outcome) == ("member-add", "proposed")
    assert json.loads(proposed.text) == {"body": {"email": "x@y.at"}}


def test_a_proposal_carries_what_the_workspace_answered_beside_what_was_asked():
    facts = ToolFacts(evidence='{"leftOut": [{"what": "AW_Lift_020"}]}', proposed=Proposed("10 Wände"))
    (record,) = records_from_messages(_call("1", "cad-change", facts, act="preview"))
    assert record.outcome == "proposed"
    assert '"act": "preview"' in record.text and "AW_Lift_020" in record.text


def test_a_refused_call_is_no_record_whatever_it_noted():
    facts = ToolFacts(evidence="Einreichung/  6 documents")
    assert records_from_messages(_answered("1", "ls", {"path": "/project/X/"}, facts, status="error")) == []


def _in_a_run(operation: str, content: str, facts: ToolFacts | None = None, **input_: Any) -> ToolMessage:
    return ToolMessage(
        content=content,
        tool_call_id="run:1",
        name="call_operation",
        artifact=with_facts(None, facts or ToolFacts()),
        additional_kwargs={CALL_ARGUMENTS: {"name": operation, "input": input_}},
    )


def test_a_read_inside_a_run_is_named_by_its_operation_and_what_it_was_asked():
    (record,) = records_from_messages([_in_a_run("inbox-get", "x", ToolFacts(evidence="[]"), filter="requests")])

    assert (record.operation, record.asked, record.text) == ("inbox-get", '{"filter": "requests"}', "[]")


@pytest.mark.parametrize("failure", [*get_args(ActionFailure), None])
def test_a_call_that_failed_is_named_with_the_kind_of_its_failure_and_is_no_record(failure):
    failed = ToolFacts(from_door=True, settled=SettledRow("error", failure))
    read = _call("2", "task-get", ToolFacts(evidence="[]"))
    messages = [_in_a_run("issue-get", "x", failed, assignee="me"), *read]

    (refused,) = refused_calls(messages)

    assert (refused.operation, refused.asked) == ("issue-get", '{"assignee": "me"}')
    assert refused.reason == (FAILURE_SAID[failure] if failure else FAILED)
    assert [record.operation for record in records_from_messages(messages)] == ["task-get"]


def test_a_failure_of_an_own_tool_is_not_a_workspace_call():
    failed = ToolFacts(settled=SettledRow("error"))
    assert refused_calls(_answered("1", "ls", {"path": "/x/"}, failed, status="error")) == []


def test_the_row_a_call_settles_travels_beside_the_facts_an_older_reader_knows():
    with collecting_facts() as facts:
        ActionRow("workspace", target="issue-get").finish("error", failure="misfit")
        note_evidence("[]")

    artifact = with_facts(None, facts)

    assert artifact["settled"] == {"status": "error", "failure": "misfit"}
    assert set(artifact[FACTS_KEY]) == {
        "from_door",
        "evidence",
        "proposed",
        "data_path",
        "elements",
        "measured",
        "collections",
    }


def test_a_call_whose_row_settled_well_or_was_never_stored_is_not_refused():
    read = ToolFacts(from_door=True, settled=SettledRow("empty"))
    unstored = ToolFacts(from_door=True)
    assert refused_calls([_in_a_run("inbox-get", "x", read), _in_a_run("task-get", "x", unstored)]) == []


def test_a_text_that_reads_like_a_refusal_is_none():
    assert refused_calls([_in_a_run("mail-get", "Error: this is how the mail begins", ToolFacts(evidence="{}"))]) == []


def test_a_listing_by_an_own_tool_is_named_by_its_tool():
    facts = ToolFacts(evidence="Einreichung/  6 documents")
    (record,) = records_from_messages(_answered("1", "ls", {"path": "/project/"}, facts))
    assert (record.operation, record.outcome, record.text) == ("ls", "read", facts.evidence)


def test_evidence_is_capped_where_it_is_noted_and_the_text_is_returned_whole():
    with collecting_facts() as facts:
        assert note_evidence("x " * 20_000) == "x " * 20_000
    assert len(facts.evidence) == EVIDENCE_MAX_CHARS
