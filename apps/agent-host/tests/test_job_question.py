from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from agent_host.jobs import job_question
from agent_host.jobs.agent_job import JobRequest
from agent_host.jobs.job_question import QuestionNotDeliveredError
from agent_host.jobs.job_question import finish_asking
from agent_host.jobs.job_question import own_chat_of

RUN = "0e1b2c3d-1111-4111-8111-111111111111"
CHAT = "s_0e1b2c3d_1111_4111_8111_111111111111"
ASKED = {
    "interaction_id": "i-1",
    "input": "choice",
    "text": "Welches Datum gilt?",
    "options": [{"id": "28", "label": "28. Dezember"}, {"id": "29", "label": "29. Dezember"}],
    "expires_at": 0,
}


def _request(**overrides: Any) -> JobRequest:
    base = {
        "db_url": "sqlite://",
        "config_file_path": "config.yml",
        "job_id": "job-1",
        "input_text": "Offene Punkte sammeln",
        "agent_type": "researcher",
        "agent_config_name": "research_agent",
        "usage_context": {"identity": {"organization_id": "org-1"}},
        "run_id": RUN,
        "parent_conversation_id": CHAT,
    }
    return JobRequest(**{**base, **overrides})


def test_only_a_run_in_its_own_chat_may_ask():
    chat = own_chat_of(_request(), "postgres://checkpoints")
    assert chat is not None
    assert (chat.conversation_id, chat.checkpoint_db) == (CHAT, "postgres://checkpoints")
    assert own_chat_of(_request(parent_conversation_id="s_somebody_elses"), "postgres://checkpoints") is None
    assert own_chat_of(_request(run_id=None), "postgres://checkpoints") is None
    assert own_chat_of(_request(), None) is None


class _Asking:
    def __init__(self, monkeypatch, *, delivered: bool = True, parked: bool = True) -> None:
        self.messages: list[dict] = []
        self.outcomes: list[dict] = []
        self.statuses: list[str] = []
        self.ledger_waits = 0

        async def post(**message):
            self.messages.append(message)
            return delivered

        async def notify(**outcome):
            self.outcomes.append(outcome)
            return parked

        async def update(_store, _job_id, status, **_kwargs):
            self.statuses.append(status.value)
            return True

        monkeypatch.setattr(job_question, "post_internal_conversation_message", post)
        monkeypatch.setattr(job_question, "notify_job_outcome", notify)
        monkeypatch.setattr(job_question, "_update_status_if_not_terminal", update)
        self.scope: Any = SimpleNamespace(job_store=object(), ledger=SimpleNamespace(note_waiting=self._note_waiting))

    def _note_waiting(self) -> None:
        self.ledger_waits += 1

    async def finish(self) -> None:
        await finish_asking(self.scope, _request(), SimpleNamespace(pending_interaction=ASKED))


async def test_the_question_stands_in_the_chat_and_the_run_waits(monkeypatch):
    asking = _Asking(monkeypatch)
    await asking.finish()

    assert [(m["conversation_id"], m["message_type"], m["text"]) for m in asking.messages] == [
        (CHAT, "prompt", "Welches Datum gilt?")
    ]
    assert [outcome["status"] for outcome in asking.outcomes] == ["waiting"]
    assert asking.ledger_waits == 1
    assert asking.statuses == ["success"]


@pytest.mark.parametrize("missed", [{"delivered": False}, {"parked": False}])
async def test_a_question_nobody_can_see_never_leaves_the_run_waiting(monkeypatch, missed):
    asking = _Asking(monkeypatch, **missed)
    with pytest.raises(QuestionNotDeliveredError):
        await asking.finish()
    assert asking.ledger_waits == 0
    assert asking.statuses == []
