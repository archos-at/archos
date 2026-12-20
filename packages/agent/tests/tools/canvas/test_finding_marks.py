from __future__ import annotations

import pytest

from agent.tools.canvas.marks import render_list
from agent.tools.canvas.writes import mark_body
from agent.tools.canvas.written import render_set
from agent.tools.workspace.presenters import PresenterRefusal

REGION = {"page": 1, "shape": "region", "x": 0.1, "y": 0.2, "w": 0.2, "h": 0.1, "kind": "defect", "body": "Balcony"}


def test_findings_set_aside_earlier_are_said_once_and_not_proposed_again() -> None:
    held = {
        "notRaised": [
            {"number": 3, "page": 1, "reason": "agreed_with_client", "setAsideByName": "Anna Weber"},
            {"number": 4, "page": 2, "reason": "intended", "setAsideByName": None},
        ],
    }
    said = render_set([{"number": 8, "page": 1, "status": "proposed"}], None, held)

    assert "Not raised again: 2 finding(s)" in said
    assert "no. 3 on p. 1: agreed with the client (Anna Weber)" in said
    assert "no. 4 on p. 2: intended" in said
    assert "Not raised" not in render_set([{"number": 8, "page": 1, "status": "proposed"}], None, {})


def test_a_finding_goes_as_the_model_gave_it_for_the_route_to_check() -> None:
    proposal = {**REGION, "finding": "deviation", "basis": "measured 1.18 m; required 1.20 m", "link": "balcony-east"}

    assert mark_body(proposal) == proposal


def test_a_finding_on_a_models_elements_is_refused() -> None:
    with pytest.raises(PresenterRefusal, match="sits on a page"):
        mark_body({**REGION, "finding": "deviation", "elements": ["2O2Fr$t4X7Zf8NOew3FLOH"]})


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
