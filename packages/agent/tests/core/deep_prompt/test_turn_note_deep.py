from __future__ import annotations

import pytest
from agent_testing.deep_prompt import turn_context
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import SystemMessage
from pydantic import BaseModel

from agent.common.message_utils import content_to_text
from agent.common.wire_v2 import TurnTrigger
from agent.core.deep.middleware.prompt import TURN_NOTE_TAG
from agent.core.deep.middleware.prompt import bundled_static_block
from agent.core.deep.middleware.prompt import render_static_block
from agent.observability.langfuse_trace_attributes import begin_trace_contributions
from agent.observability.langfuse_trace_attributes import end_trace_contributions
from agent.observability.langfuse_trace_attributes import snapshot_contributions

LINE_START = "Answer in English"


def _note(request) -> str:
    notes = [m for m in request if isinstance(m, HumanMessage) and m.additional_kwargs.get(TURN_NOTE_TAG)]
    return content_to_text(notes[-1].content)


async def test_two_turns_send_the_same_system_prompt_whatever_the_turn_carries(stack):
    first = await stack.turn(turn_context(project_context="name: A"), "Frage eins")
    second = await stack.turn(
        turn_context(project_context="name: B", user_info={"name": "Anna Weber"}, focus_file_name="EG.pdf"),
        "Frage zwei",
    )
    systems = {content_to_text(request[0].content) for request in [*first, *second]}
    assert systems == {render_static_block(bundled_static_block().text)}
    assert isinstance(first[0][0], SystemMessage)
    assert first[0][0].content[0]["cache_control"] == {"type": "ephemeral"}


async def test_the_note_is_stored_right_before_its_question(stack):
    await stack.turn(turn_context(user_info={"name": "Anna Weber"}), "Frage eins")
    requests = await stack.turn(turn_context(user_info={"name": "Ben Huber"}), "Frage zwei")
    stored = await stack.stored("conv-1:deep")
    questions = [
        i
        for i, m in enumerate(stored)
        if isinstance(m, HumanMessage) and content_to_text(m.content).startswith("Frage")
    ]
    for index in questions:
        assert stored[index - 1].additional_kwargs.get(TURN_NOTE_TAG)
    assert "Anna Weber" in content_to_text(stored[questions[0] - 1].content)
    assert "Ben Huber" in _note(requests[0]) and "Anna Weber" not in _note(requests[0])
    assert content_to_text(requests[0][-1].content) == "Frage zwei"


@pytest.mark.parametrize(
    ("question", "line"),
    [("What is this project about?", "Answer in English"), ("Worum geht es in diesem Projekt?", None)],
)
async def test_the_answer_language_line_closes_the_note(stack, question, line):
    requests = await stack.turn(turn_context(project_context="name: Holzbau"), question)
    note = _note(requests[0])
    if line is None:
        assert "Answer in" not in note and note.rstrip().endswith("</turn_context>")
    else:
        assert note.rstrip().splitlines()[-1].startswith(line)


@pytest.mark.parametrize("kind", ["new_document", "plan_check"])
async def test_a_turn_the_workspace_wrote_takes_no_language_from_its_wording(stack, kind):
    trigger = TurnTrigger(kind=kind, event_id="check-1")
    token = begin_trace_contributions()
    try:
        requests = await stack.turn(
            turn_context(trigger=trigger), "Check the new document. Write the marks and your answer in German."
        )
        contributed = snapshot_contributions()
    finally:
        end_trace_contributions(token)
    assert "Answer in English" not in _note(requests[0])
    assert contributed["metadata"]["question_language"] == "stated_by_sender"


async def test_a_reply_a_person_typed_into_a_thread_keeps_its_language(stack):
    trigger = TurnTrigger(kind="thread_reply", event_id="reply-1", annotation_id="mark-1")
    requests = await stack.turn(turn_context(trigger=trigger), "Can you check this dimension again?")
    assert _note(requests[0]).rstrip().splitlines()[-1].startswith(LINE_START)


async def test_the_trace_names_the_question_language(stack):
    token = begin_trace_contributions()
    try:
        await stack.turn(turn_context(), "What is this project about?")
        contributed = snapshot_contributions()
    finally:
        end_trace_contributions(token)
    assert contributed["metadata"]["question_language"] == "en"
    assert contributed["metadata"]["prompt_name"] == "git:prompts/chat_static_deep.md"


async def test_nothing_of_the_turn_context_lands_outside_messages(stack):
    await stack.turn(turn_context(project_context="name: Geheim"), "Frage", [AIMessage(content="Antwort")])
    snapshot = await stack.graph.aget_state({"configurable": {"thread_id": "conv-1:deep"}})
    beside = {key: value for key, value in snapshot.values.items() if key not in ("messages", "answer_result")}
    assert "Geheim" not in repr(beside)
    assert not any(isinstance(value, BaseModel) for value in beside.values())
