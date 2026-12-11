from __future__ import annotations

import pytest

from agent.common.turn_file_kinds import stating
from agent.tools.canvas.calls import Refused
from agent.tools.canvas.marks import propose_payload
from agent.tools.canvas.marks import render_list
from agent.tools.canvas.marks import render_proposed

REGION = {"page": 1, "shape": "region", "x": 0.1, "y": 0.2, "w": 0.2, "h": 0.1, "kind": "defect", "body": "Balcony"}


def test_a_finding_names_its_subject_and_an_ordinary_mark_sends_none() -> None:
    [found] = propose_payload([{**REGION, "finding": "deviation", "subject": " Room 0.12 "}])["proposals"]
    [plain] = propose_payload([{**REGION, "subject": "Room 0.12"}])["proposals"]

    assert found["subject"] == "Room 0.12"
    assert "subject" not in plain


def test_a_subject_too_long_is_refused_never_cut_into_another_findings_subject() -> None:
    with pytest.raises(Refused, match="at most 120"):
        propose_payload([{**REGION, "finding": "deviation", "subject": "R" * 121}])


def test_findings_set_aside_earlier_are_said_once_and_not_proposed_again() -> None:
    body = {
        "documentName": "Grundriss EG.pdf",
        "proposed": [{"number": 8, "page": 1}],
        "notRaised": [
            {"number": 3, "page": 1, "reason": "agreed_with_client", "setAsideByName": "Anna Weber"},
            {"number": 4, "page": 2, "reason": "intended", "setAsideByName": None},
        ],
    }
    said = render_proposed(body)

    assert "Not raised again: 2 finding(s)" in said
    assert "no. 3 on p. 1: agreed with the client (Anna Weber)" in said
    assert "no. 4 on p. 2: intended" in said
    assert "Not raised" not in render_proposed({**body, "notRaised": []})


def test_a_finding_goes_with_its_state_its_evidence_and_its_link() -> None:
    proposal = {**REGION, "finding": "Deviation", "basis": "measured 1.18 m; required 1.20 m", "link": "balcony-east"}
    [mark] = propose_payload([proposal])["proposals"]

    assert mark["finding"] == "deviation"
    assert mark["basis"] == "measured 1.18 m; required 1.20 m"
    assert mark["link"] == "balcony-east"


def test_an_ordinary_mark_carries_no_finding() -> None:
    [mark] = propose_payload([REGION])["proposals"]

    assert "finding" not in mark and "link" not in mark


def test_an_area_not_read_is_a_region() -> None:
    point = {"page": 1, "shape": "point", "x": 0.1, "y": 0.2, "kind": "hint", "body": "?", "finding": "not_read"}
    with pytest.raises(Refused, match="region"):
        propose_payload([point])


def test_a_measurement_is_no_finding() -> None:
    line = {"page": 1, "shape": "line", "points": [[0.1, 0.4], [0.3, 0.4]], "kind": "hint", "body": "x"}
    with stating(frozenset({"pdf"})), pytest.raises(Refused, match="not on a measurement"):
        propose_payload([{**line, "finding": "met"}])


def test_a_link_without_a_finding_is_refused() -> None:
    with pytest.raises(Refused, match="give the proposal a `finding`"):
        propose_payload([{**REGION, "link": "balcony-east"}])


def test_the_list_names_the_state_the_evidence_and_where_else_it_is_marked() -> None:
    text = render_list(
        {
            "documentName": "Floor plan GF.pdf",
            "annotations": [
                {
                    "id": "a1",
                    "number": 4,
                    "page": 1,
                    "shape": "region",
                    "box": [0.1, 0.2, 0.3, 0.3],
                    "kind": "defect",
                    "status": "proposed",
                    "authorKind": "agent",
                    "body": "Balcony narrower",
                    "basis": "measured 1.18 m",
                    "finding": "deviation",
                    "alsoIn": [{"documentName": "Elevation East.pdf", "number": 3, "page": 2}],
                }
            ],
        }
    )

    assert "finding: deviation" in text
    assert "Evidence: measured 1.18 m" in text
    assert 'Same finding also in: "Elevation East.pdf" no. 3, p. 2' in text


def test_the_list_and_its_open_count_leave_out_the_changes_a_comparison_wrote() -> None:
    mark = {"id": "a1", "number": 1, "page": 1, "shape": "point", "box": [0.1, 0.2], "kind": "defect", "status": "open"}
    change = {**mark, "id": "c1", "number": 1_000_001, "kind": "change", "body": "Door 80 to 90 cm"}

    text = render_list({"documentName": "Floor plan GF.pdf", "annotations": [mark, change]})
    only_changes = render_list({"documentName": "Floor plan GF.pdf", "annotations": [change]})

    assert "Annotations on „Floor plan GF.pdf“: 1, of which 1 open or proposed" in text
    assert "1000001" not in text and "Door 80 to 90 cm" not in text
    assert only_changes == "There are no annotations on „Floor plan GF.pdf“ yet."
