from __future__ import annotations

import pytest

from agent import project_context
from agent.common import bff_http
from agent.turn.earlier_messages import EarlierMessages
from agent.turn.earlier_messages import load_earlier_messages

ENVELOPE = bff_http.SignedEnvelope(header="signed", signature="c0ffee")


@pytest.fixture
def turn(monkeypatch):
    monkeypatch.setattr(project_context, "get_signed_envelope_from_context", lambda: ENVELOPE)
    monkeypatch.setattr(project_context, "get_user_message_id_from_context", lambda: "question-1")


def _answers(monkeypatch, answer) -> list[tuple[str, dict]]:
    asked: list[tuple[str, dict]] = []

    def get_json(path, **kwargs):
        asked.append((path, kwargs))
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(bff_http, "get_json", get_json)
    return asked


async def test_reads_what_was_said_before_the_question_as_the_person_who_asks(turn, monkeypatch):
    stored = {"messages": [{"role": "user", "text": "Hallo", "author": "Anna"}], "more": True}
    asked = _answers(monkeypatch, stored)

    earlier = await load_earlier_messages("conv/1")

    assert [(message.role, message.text, message.author) for message in earlier.messages] == [("user", "Hallo", "Anna")]
    assert earlier.more
    path, sent = asked[0]
    assert path == "/api/internal/conversations/conv%2F1/messages"
    assert sent["query"] == {"before": "question-1"}
    assert sent["headers"] == ENVELOPE.headers()


@pytest.mark.parametrize("status", [404, 405])
async def test_a_workspace_that_holds_no_such_messages_means_none(turn, monkeypatch, status):
    _answers(monkeypatch, bff_http.BffRefusedError("refused", status=status, body={}))

    assert await load_earlier_messages("conv-1") == EarlierMessages()


@pytest.mark.parametrize(
    ("answer", "raised"),
    [
        (bff_http.BffRefusedError("refused", status=500, body={}), bff_http.BffRefusedError),
        (bff_http.BffUnreachableError("down"), bff_http.BffUnreachableError),
        ({"unexpected": True}, bff_http.BffMalformedResponseError),
    ],
)
async def test_an_unread_history_is_an_error_not_an_empty_one(turn, monkeypatch, answer, raised):
    _answers(monkeypatch, answer)

    with pytest.raises(raised):
        await load_earlier_messages("conv-1")


async def test_a_run_without_a_signed_turn_asks_nothing(monkeypatch):
    monkeypatch.setattr(project_context, "get_signed_envelope_from_context", lambda: None)
    asked = _answers(monkeypatch, {})

    assert await load_earlier_messages("conv-1") == EarlierMessages()
    assert asked == []
