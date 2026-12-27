import time
from types import SimpleNamespace

import pytest

from agent.common.wire_v2 import HeartbeatBody
from agent.common.wire_v2 import HeartbeatValue
from agent.common.wire_v2 import RunErrorBody
from agent.common.wire_v2 import RunFinishedBody
from agent.common.wire_v2 import RunStartedBody
from agent.common.wire_v2 import StepStartedBody
from agent.common.wire_v2 import TurnResult
from agent.common.wire_v2 import TurnTrigger
from agent.observability import answer_finished
from agent.observability import posthog_client
from agent.observability.answer_finished import TurnOrigin


def _finished(outcome: str, **result) -> RunFinishedBody:
    return RunFinishedBody(outcome=outcome, result=TurnResult(message_id="m1", text="t", **result))


def _properties(terminal, effort=None) -> dict:
    return answer_finished.answer_finished_properties(
        terminal=terminal,
        message_id="m1",
        conversation_id="c1",
        duration_ms=1234,
        origin=answer_finished.TYPED_IN_CHAT,
        effort=effort,
    )


@pytest.mark.parametrize(
    ("headless", "trigger", "door", "source", "origin"),
    [
        (False, None, None, None, TurnOrigin("chat", "ui", None)),
        (True, "agent_consult", "mcp", "mcp", TurnOrigin("mcp", "mcp", "agent_consult")),
        (True, "agent_consult", "a2a", "script", TurnOrigin("a2a", "script", "agent_consult")),
        (True, "agent_consult", None, None, TurnOrigin(None, None, "agent_consult")),
        (True, "agent_consult", "platform", "ui", TurnOrigin(None, None, "agent_consult")),
        (True, "thread_reply", None, None, TurnOrigin("event", "ui", "thread_reply")),
        (True, "assigned", None, None, TurnOrigin("event", "ui", "assigned")),
        (True, "plan_check", None, None, TurnOrigin("event", "system", "plan_check")),
        (True, None, None, None, TurnOrigin(None, None, None)),
    ],
)
def test_the_origin_names_the_door_the_question_came_through(headless, trigger, door, source, origin):
    assert answer_finished.turn_origin(headless=headless, trigger=trigger, door=door, session_source=source) == origin


def test_only_a_headless_socket_s_headers_name_a_door():
    ask = TurnTrigger(kind="agent_consult", event_id="ask-1")
    headers = [(b"X-Turn-Door", b"a2a"), (b"x-turn-session-source", b"script")]
    assert answer_finished.origin_of(ask, headers, headless=True) == TurnOrigin("a2a", "script", "agent_consult")
    assert answer_finished.origin_of(ask, headers, headless=False) == TurnOrigin(None, None, "agent_consult")
    assert answer_finished.origin_of(None, headers, headless=False) == answer_finished.TYPED_IN_CHAT


def test_a_failed_turn_carries_the_wire_s_code_never_its_text():
    properties = _properties(RunErrorBody(code="auth_error", message="token_expired", details="secret"), "high")
    assert (properties["outcome"], properties["error_code"], properties["effort"]) == ("error", "auth_error", "high")
    assert "route" not in properties
    assert not {"token_expired", "secret"} & {value for value in properties.values() if isinstance(value, str)}


def _turn(terminal, **over) -> SimpleNamespace:
    wire = SimpleNamespace(terminal=terminal, conversation_id="c1", turn_id="t1")
    fields = {
        "wire": wire,
        "message_id": "m1",
        "started_at": time.monotonic() - 2,
        "origin": answer_finished.TYPED_IN_CHAT,
        "reasoning_effort": None,
        "asker_subject": "user_1",
        "organization_id": "org_1",
        "focus": None,
        "first_sign_ms": None,
    }
    return SimpleNamespace(**{**fields, **over})


def test_the_report_files_the_turn_under_its_asker_and_office(monkeypatch):
    sent = []
    monkeypatch.setattr(posthog_client, "capture", lambda event, **kw: sent.append((event, kw)) or True)
    answer_finished.report_turn_finished(_turn(_finished("answered")))
    [(event, kwargs)] = sent
    assert (event, kwargs["distinct_id"], kwargs["organization_id"]) == ("answer_finished", "user_1", "org_1")
    assert kwargs["properties"]["duration_ms"] >= 2000


def test_the_report_never_raises(monkeypatch, caplog):
    def broken(event, **kwargs):
        raise RuntimeError("client down")

    monkeypatch.setattr(posthog_client, "capture", broken)
    answer_finished.report_turn_finished(_turn(_finished("answered")))
    assert "answer_finished for turn t1 was not sent" in caplog.text


@pytest.mark.parametrize(
    ("message", "focus"),
    [
        (SimpleNamespace(focus_region=object(), focus_document_id="d1", focus_file_name="EG.pdf"), "region"),
        (SimpleNamespace(focus_region=None, focus_element=object(), focus_document_id="d1"), "element"),
        (SimpleNamespace(focus_region=None, focus_element=None, focus_passage=object()), "passage"),
        (SimpleNamespace(focus_region=None, focus_document_id="d1", focus_file_name=None), "document"),
        (SimpleNamespace(focus_region=None, focus_document_id=None, focus_file_name="EG.pdf"), "document"),
        (SimpleNamespace(focus_region=None, focus_document_id=None, focus_file_name=None), None),
    ],
)
def test_the_focus_says_which_place_or_document_was_asked_about(message, focus):
    assert answer_finished.focus_of(message) == focus


def test_a_document_question_reports_its_focus_and_its_first_sign(monkeypatch):
    sent = []
    monkeypatch.setattr(posthog_client, "capture", lambda event, **kw: sent.append(kw["properties"]) or True)
    answer_finished.report_turn_finished(_turn(_finished("answered"), focus="region", first_sign_ms=640))
    answer_finished.report_turn_finished(_turn(_finished("answered")))
    asked, typed = sent
    assert (asked["focus"], asked["first_sign_ms"]) == ("region", 640)
    assert "focus" not in typed and "first_sign_ms" not in typed


def test_only_work_the_asker_can_see_is_a_first_sign():
    step = StepStartedBody(step={"kind": "status", "id": "s1", "slot": "synthesis"})
    assert answer_finished.is_sign_of_work(step)
    assert not answer_finished.is_sign_of_work(RunStartedBody(message_id="m1"))
    assert not answer_finished.is_sign_of_work(HeartbeatBody(value=HeartbeatValue(every_ms=20_000)))
    assert not answer_finished.is_sign_of_work(_finished("answered"))
