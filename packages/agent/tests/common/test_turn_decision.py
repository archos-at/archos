import json
import time
from pathlib import Path
from unittest.mock import patch

import pytest
from agent_testing.turn_decision import SECRET
from agent_testing.turn_decision import decision_payload
from agent_testing.turn_decision import sign_payload
from agent_testing.turn_decision import signed_decision

from agent.common import bff_http
from agent.common import turn_decision
from agent.common.turn_decision import MAX_AGE_MS
from agent.common.turn_decision import bind_turn_decision
from agent.common.turn_decision import current_turn_decision
from agent.common.turn_decision import decision_missing
from agent.common.turn_decision import reset_turn_decision
from agent.common.turn_decision import verify_decision

FIXTURE = (
    Path(__file__).resolve().parents[4]
    / "apps"
    / "workspace"
    / "tests"
    / "fixtures"
    / "conversation-decision.schema.json"
)


def test_the_python_reader_takes_every_field_the_bff_contract_requires():
    schema = json.loads(FIXTURE.read_text(encoding="utf-8"))["$defs"]["conversationDecision"]
    payload = decision_payload()
    assert set(schema["required"]) - turn_decision._OPTIONAL_DECISION_KEYS == set(payload)
    assert set(schema["properties"]) <= set(payload) | turn_decision._OPTIONAL_DECISION_KEYS
    assert set(schema["properties"]["may"]["required"]) == set(payload["may"])
    for field in set(schema["required"]) - turn_decision._OPTIONAL_DECISION_KEYS:
        broken = dict(payload)
        del broken[field]
        assert verify_decision(*sign_payload(broken), SECRET) is None, field


FOCUS = {
    "documentId": "doc_1",
    "versionId": "ver_1",
    "region": {"page": 2, "x": 0.1, "y": 0.2, "w": 0.3, "h": 0.4},
}


def test_a_decision_without_a_focus_still_reads_as_before():
    assert signed_decision().focus is None
    assert signed_decision(focus=None).focus is None


def test_it_reads_the_focus_the_bff_signed():
    focus = signed_decision(focus=FOCUS).focus

    assert focus == turn_decision.TurnFocus(
        document_id="doc_1", version_id="ver_1", region=turn_decision.FocusBox(page=2, x=0.1, y=0.2, w=0.3, h=0.4)
    )
    assert focus.wire() == FOCUS
    assert signed_decision(focus={"documentId": "doc_1"}).focus == turn_decision.TurnFocus("doc_1")


@pytest.mark.parametrize(
    "focus",
    [
        {"versionId": "ver_1"},
        {"documentId": ""},
        {"documentId": "doc_1", "extra": True},
        {"documentId": "doc_1", "region": {"page": 0, "x": 0, "y": 0, "w": 1, "h": 1}},
        {"documentId": "doc_1", "region": {"page": 1, "x": 0, "y": 0, "w": 1.5, "h": 1}},
        {"documentId": "doc_1", "region": {"page": 1, "x": 0, "y": 0, "w": 1}},
        "doc_1",
    ],
)
def test_it_refuses_a_malformed_focus(focus):
    assert verify_decision(*sign_payload(decision_payload(focus=focus)), SECRET) is None


def test_the_focus_reader_takes_the_fixture_s_focus():
    properties = json.loads(FIXTURE.read_text(encoding="utf-8"))["$defs"]["conversationDecision"]["properties"]
    (focus,) = [shape for shape in properties["focus"]["anyOf"] if shape.get("type") == "object"]
    (region,) = [shape for shape in focus["properties"]["region"]["anyOf"] if shape.get("type") == "object"]
    assert set(focus["properties"]) == turn_decision._FOCUS_KEYS
    assert set(region["properties"]) == turn_decision._REGION_KEYS
    assert signed_decision(focus={**FOCUS, "versionId": None, "region": None}).focus == turn_decision.TurnFocus("doc_1")


def test_it_reads_what_the_bff_signed():
    decision = signed_decision(audienceVersion=0, solo=False, may={"workspaceRead": "document+projectFacts"})
    assert decision.audience_version == 0
    assert decision.solo is False
    assert decision.workspace_read == "document+projectFacts"
    assert decision.trace_metadata()["context.shelves"] == ["base_corpus"]


def test_it_refuses_a_forged_tampered_stale_or_unsigned_decision():
    header, signature = sign_payload(decision_payload())
    assert verify_decision(header, signature, "another-secret") is None
    tampered, _ = sign_payload(decision_payload(may={"personalMemory": False}))
    assert verify_decision(tampered, signature, SECRET) is None
    assert verify_decision(header, None, SECRET) is None
    assert verify_decision(header, signature, None) is None
    stale = decision_payload(issuedAt=1)
    assert verify_decision(*sign_payload(stale), SECRET, now_ms=1 + MAX_AGE_MS + 1) is None
    assert verify_decision(*sign_payload(decision_payload(kind="socket")), SECRET) is None


def test_binding_sends_the_decision_on_every_bff_call_of_the_turn(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    decision = signed_decision()
    sent: list[dict[str, str]] = []

    class _Answer:
        status = 200
        headers = {"Content-Type": "application/json"}

        def read(self):
            return b"{}"

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

    def _open(request, timeout):
        sent.append({key.lower(): value for key, value in request.header_items()})
        return _Answer()

    token = bind_turn_decision(decision)
    try:
        with patch.object(bff_http._opener, "open", side_effect=_open):
            bff_http.get_json("/api/internal/stages", timeout=1)
            bff_http.post_json("/api/internal/memory/digest", {"x": 1}, timeout=1)
    finally:
        reset_turn_decision(token)
    assert all(headers["x-turn-decision"] == decision.header for headers in sent)
    assert all(headers["x-turn-decision-signature"] == decision.signature for headers in sent)
    assert current_turn_decision() is None


def test_a_turn_without_a_decision_is_marked_missing():
    token = bind_turn_decision(None)
    try:
        assert decision_missing()
        assert current_turn_decision() is None
    finally:
        reset_turn_decision(token)
    assert not decision_missing()


ANSWER = "5a5a5a5a-0000-4000-8000-000000000001"


@pytest.mark.parametrize(
    ("conversation_id", "answer", "user", "organization", "kind", "accepted"),
    [
        ("s_conv_1", ANSWER, "user_1", "org_1", "chat", True),
        ("s_other", ANSWER, "user_1", "org_1", "chat", False),
        ("s_conv_1", "5a5a5a5a-0000-4000-8000-000000000002", "user_1", "org_1", "chat", False),
        ("s_conv_1", ANSWER, "user_2", "org_1", "chat", False),
        ("s_conv_1", ANSWER, "user_1", "org_2", "chat", False),
        ("s_conv_1", ANSWER, "user_1", "org_1", "headless", True),
        ("s_conv_1", ANSWER, "user_1", "org_1", "run", False),
        ("s_conv_1", ANSWER, "user_1", "org_1", "external", False),
    ],
)
def test_fetch_refuses_a_decision_for_another_conversation_answer_asker_organization_or_kind(
    monkeypatch, conversation_id, answer, user, organization, kind, accepted
):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    header, signature = sign_payload(decision_payload(answerMessageId=ANSWER, kind=kind))
    response = bff_http.BffResponse(
        status=200,
        content_type="application/json",
        body=json.dumps({"decision": header, "signature": signature}).encode(),
        server_timing="",
    )
    with patch.object(bff_http, "send", return_value=response) as sent:
        fetched = turn_decision.fetch_turn_decision(
            bff_http.SignedEnvelope("h", "s"),
            conversation_id=conversation_id,
            answer_message_id=answer,
            user_id=user,
            organization_id=organization,
        )
    assert sent.call_args.kwargs["body"] == {"answerMessageId": answer}
    assert (fetched is not None) is accepted


def test_fetch_asks_about_the_focus_only_when_the_turn_has_one(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    header, signature = sign_payload(decision_payload(answerMessageId=ANSWER, focus=FOCUS))
    response = bff_http.BffResponse(
        status=200,
        content_type="application/json",
        body=json.dumps({"decision": header, "signature": signature}).encode(),
        server_timing="",
    )
    focus = turn_decision.TurnFocus("doc_1", "ver_1", turn_decision.FocusBox(2, 0.1, 0.2, 0.3, 0.4))
    with patch.object(bff_http, "send", return_value=response) as sent:
        fetched = turn_decision.fetch_turn_decision(
            bff_http.SignedEnvelope("h", "s"), conversation_id="s_conv_1", answer_message_id=ANSWER, focus=focus
        )

    assert sent.call_args.kwargs["body"] == {"answerMessageId": ANSWER, "focus": FOCUS}
    assert fetched is not None and fetched.focus == focus


def test_the_python_enums_are_the_fixture_s():
    defs = json.loads(FIXTURE.read_text(encoding="utf-8"))["$defs"]["conversationDecision"]["properties"]
    may = defs["may"]["properties"]
    assert set(defs["kind"]["enum"]) == turn_decision._KINDS
    assert set(may["workspaceRead"]["enum"]) == turn_decision._WORKSPACE_READS
    assert set(may["otherProjects"]["properties"]["reach"]["enum"]) == turn_decision._REACHES
    assert set(may["shelves"]["items"]["properties"]["shelf"]["enum"]) == turn_decision._SHELVES


def test_it_refuses_a_key_the_contract_does_not_name():
    assert verify_decision(*sign_payload(decision_payload(extra=True)), SECRET) is None
    assert verify_decision(*sign_payload(decision_payload(may={"extra": True})), SECRET) is None


@pytest.mark.parametrize("version", [None, 0, 7])
def test_it_reads_a_null_zero_or_ordinary_audience_version(version):
    decision = signed_decision(audienceVersion=version)
    assert decision.audience_version == version
    traced = decision.trace_metadata()["context.audienceVersion"]
    assert traced == ("null" if version is None else version)


def test_the_trace_says_whether_a_decision_was_bound_and_flattens_the_features():
    traced = signed_decision(may={"features": {"deepResearch": True, "tasks": False}}).trace_metadata()
    assert traced["context.decision"] == "bound"
    assert traced["context.features"] == "deepResearch"
    assert turn_decision.MISSING_TRACE == {"context.decision": "missing"}


def test_an_expired_decision_is_no_longer_sent(monkeypatch):
    stale = signed_decision(issuedAt=int(time.time() * 1000) - MAX_AGE_MS + 1000)
    token = bind_turn_decision(stale)
    try:
        assert bff_http._current_turn_headers() == stale.headers()
        monkeypatch.setattr(time, "time", lambda: (stale.issued_at + MAX_AGE_MS + 1) / 1000)
        assert bff_http._current_turn_headers() == {}
    finally:
        reset_turn_decision(token)


def test_reset_restores_the_decision_bound_before():
    outer = signed_decision()
    inner = signed_decision(conversationId="s_inner")
    first = bind_turn_decision(outer)
    second = bind_turn_decision(inner)
    reset_turn_decision(second)
    assert current_turn_decision() is outer
    assert bff_http._current_turn_headers() == outer.headers()
    reset_turn_decision(first)


def test_fetch_answers_none_when_the_bff_cannot_decide(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    with patch.object(bff_http, "send", side_effect=bff_http.BffUnreachableError("down")):
        assert (
            turn_decision.fetch_turn_decision(
                bff_http.SignedEnvelope("h", "s"), conversation_id="c", answer_message_id=None
            )
            is None
        )
    assert turn_decision.fetch_turn_decision(None, conversation_id="c", answer_message_id=None) is None


@pytest.mark.parametrize(
    ("workspace_read", "project_id", "reads"),
    [("all", "p1", True), ("all", None, False), ("document+projectFacts", "p1", False), ("none", "p1", False)],
)
def test_a_turn_reads_the_projects_open_work_only_where_the_bff_loads_it(workspace_read, project_id, reads):
    decision = signed_decision(may={"workspaceRead": workspace_read})

    assert decision.reads_open_work(project_id) is reads


def test_the_turn_s_open_work_read_counts_as_reading_the_project(monkeypatch):
    from agent.common import turn_decision as module
    from agent.core import retrieval_attempts

    monkeypatch.setattr(module, "current_turn_decision", lambda: signed_decision(may={"workspaceRead": "all"}))
    monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: "p1")
    assert retrieval_attempts.project_read([]) is True
    monkeypatch.setattr("agent.project_context.get_project_id_from_context", lambda: None)
    assert retrieval_attempts.project_read([]) is False
