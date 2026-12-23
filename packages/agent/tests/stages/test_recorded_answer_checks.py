from __future__ import annotations

import json
from dataclasses import asdict

import pytest
from agent_testing.recorded_checks import recorded_checks
from agent_testing.recorded_checks import recorded_evidence
from agent_testing.recorded_checks import recorded_reply

from agent.common.claim_judge import Check
from agent.common.claim_judge import evidence_data
from agent.common.claim_judge import parse_reply
from agent.core.answer_check import PendingCheck
from agent.core.deep.harness import deep_pending_check
from agent.stages import confidence_check
from agent.stages.confidence_check import DeferredCheck
from agent.stages.confidence_check import judge_answer

CASES = recorded_checks()
OMITTED_ONLY = ("conditions-signalled",)
OMISSIONS_CALLED_CONTRADICTIONS = ("conditions-signalled", "provision-summarised", "permit-or-notice")
NOTHING_CHECKED = ("participants-not-opened", "open-items-half-read")


@pytest.fixture(autouse=True)
def _no_scores(monkeypatch):
    monkeypatch.setattr(confidence_check, "emit_scores", lambda *_a, **_k: 0)


def _replayed(case_id: str) -> Check:
    case = CASES[case_id]
    check = parse_reply(recorded_reply(case), recorded_evidence(case))
    assert check is not None
    return check


async def _surfaced(case_id: str) -> dict:
    async def judge(_evidence):
        return _replayed(case_id)

    return await judge_answer(DeferredCheck(PendingCheck(recorded_evidence(CASES[case_id]), judge)))


@pytest.mark.parametrize("case_id", OMISSIONS_CALLED_CONTRADICTIONS)
async def test_a_right_answer_is_not_low_for_a_condition_it_left_out(case_id):
    assert CASES[case_id]["shown"] == "low"

    surfaced = await _surfaced(case_id)

    assert surfaced["answer_confidence"] != "low"
    assert not any(f["problem"] == "contradicted" for f in surfaced["confidence_check"]["findings"])


@pytest.mark.parametrize("case_id", OMITTED_ONLY)
async def test_an_answer_whose_only_finding_is_a_note_keeps_its_level(case_id):
    surfaced = await _surfaced(case_id)

    assert surfaced["answer_confidence"] == "high"
    assert [f["problem"] for f in surfaced["confidence_check"]["findings"]] == ["omitted"]


@pytest.mark.parametrize("case_id", NOTHING_CHECKED)
async def test_an_answer_nothing_was_checked_in_shows_no_level(case_id):
    assert CASES[case_id]["shown"] == "high"

    surfaced = await _surfaced(case_id)

    assert "answer_confidence" not in surfaced
    assert surfaced["confidence_check"]["status"] == "judged" and "level" not in surfaced["confidence_check"]


def _data(case_id: str) -> dict:
    return json.loads(evidence_data(recorded_evidence(CASES[case_id])))


@pytest.mark.parametrize(
    ("case_id", "stated"),
    [
        ("provision-summarised", ("version of 2026-07-15, in force on 2026-12-23, the day of the lookup",)),
        ("permit-or-notice", ("version of 2026-03-01, in force on 2026-12-23", "version of 2026-05-29")),
        ("conditions-signalled", ("binding in Wien through WBTV since 2024-02-23", "version of 2026-07-15")),
    ],
)
def test_the_check_is_told_which_version_a_passage_is_and_since_when_it_applies(case_id, stated):
    notes = "\n".join(_data(case_id)["lookup_notes"])

    assert all(line in notes for line in stated)


def test_the_check_is_told_what_was_asked_and_which_calls_did_not_run():
    data = _data("open-items-half-read")

    assert data["records"][0] == 'inbox-get (read): {"view": "list", "filter": "requests"} -> {"items": []}'
    assert [call.split(" -> ")[0] for call in data["refused_calls"]] == [
        'review-get: {"view": "mine"}',
        'issue-get: {"view": "project-list", "assignee": "me"}',
    ]


def test_the_check_is_told_of_the_document_that_was_not_opened():
    data = _data("participants-not-opened")

    assert any("00_Projektstammblatt_2026-014.md" in part for part in data["turn_context"])
    assert data["passages"] == []


async def _judged_now(case_id: str) -> dict:
    async def judge(evidence):
        return parse_reply(json.dumps(CASES[case_id]["reply"], ensure_ascii=False), evidence)

    return await judge_answer(DeferredCheck(PendingCheck(recorded_evidence(CASES[case_id]), judge)))


@pytest.mark.parametrize(
    ("case_id", "level", "problems"),
    [
        ("conditions-signalled", "high", {"omitted"}),
        ("provision-summarised", "high", set()),
        ("permit-or-notice", "medium", {"unbacked"}),
        ("participants-not-opened", "medium", {"uncovered"}),
        ("open-items-half-read", "medium", {"uncovered"}),
    ],
)
async def test_the_level_says_what_the_check_found(case_id, level, problems):
    surfaced = await _judged_now(case_id)

    assert surfaced["answer_confidence"] == level
    assert {finding["problem"] for finding in surfaced["confidence_check"].get("findings", [])} == problems


async def test_an_absence_is_unproven_for_the_document_that_was_not_opened():
    [finding] = (await _judged_now("participants-not-opened"))["confidence_check"]["findings"]

    assert finding["statement"].startswith("Im Projektstammblatt sind keine weiteren Beteiligten erfasst")
    assert "00_Projektstammblatt_2026-014.md" in finding["reason"]


@pytest.mark.parametrize("case_id", CASES)
def test_the_evidence_survives_the_hand_over_from_the_settled_answer(case_id):
    evidence = recorded_evidence(CASES[case_id])

    pending = deep_pending_check({"answer_result": {"evidence": json.loads(json.dumps(asdict(evidence)))}}, None)

    assert pending is not None and evidence_data(pending.evidence) == evidence_data(evidence)
