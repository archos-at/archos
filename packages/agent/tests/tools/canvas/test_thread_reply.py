from __future__ import annotations

import pytest
from agent_testing.canvas import ANNOTATION
from agent_testing.canvas import DOCUMENT
from agent_testing.canvas import OK_BODY
from agent_testing.canvas import answering

from agent.common.focus_file import set_turn_intent
from agent.knowledge.restricted_use import RestrictedUse
from agent.knowledge.restricted_use import bind_restricted_use
from agent.tools.canvas import presence
from agent.tools.canvas.register import run_highlight
from agent.tools.canvas.register import run_point
from agent.turn.annotation_reply import ThreadReply
from agent.turn.annotation_reply import bind_thread_reply
from agent.turn.annotation_reply import reset_thread_reply
from agent.turn.response import answer_message_id

ANSWER = answer_message_id("s_conv_1", "m_user_7")

WRITES = {
    "point (labelled)": (lambda: run_point(2, 0.4, 0.5, "Hier"), OK_BODY),
    "highlight": (lambda: run_highlight(1, 0.1, 0.2, 0.3, 0.1, "Hier: Fluchtweg"), OK_BODY),
}


@pytest.fixture
def thread():
    record = ThreadReply(annotation_id=ANNOTATION, document_id=DOCUMENT)
    token = bind_thread_reply(record)
    yield record
    reset_thread_reply(token)


@pytest.mark.parametrize("write", WRITES, ids=list(WRITES))
async def test_every_write_names_the_answer_this_turn_writes(write, monkeypatch, calls, registry) -> None:
    set_turn_intent(file_name="Grundriss_EG.pdf", document_id=DOCUMENT)
    run, body = WRITES[write]
    answering(monkeypatch, calls, body)

    await run()

    assert calls, "the write sent nothing"
    assert {payload["answerMessageId"] for payload, _ in calls} == {ANSWER}


async def test_leaving_the_canvas_settles_whether_the_thread_may_be_answered(thread) -> None:
    await presence.leave_canvas(presence.current_canvas_presence())

    assert thread.settled and thread.refusal is None


async def test_a_confined_turn_settles_to_no(thread) -> None:
    bind_restricted_use(
        RestrictedUse(organization_id="o", user_id="u", conversation_id="c", project_id=None, confined=True)
    )

    await presence.leave_canvas(None)

    assert thread.settled and thread.refusal is not None
