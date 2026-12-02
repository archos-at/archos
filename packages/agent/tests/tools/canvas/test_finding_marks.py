from __future__ import annotations

import pytest

from agent.common.turn_file_kinds import stating
from agent.tools.canvas.calls import Refused
from agent.tools.canvas.marks import propose_payload
from agent.tools.canvas.marks import render_list

REGION = {"page": 1, "shape": "region", "x": 0.1, "y": 0.2, "w": 0.2, "h": 0.1, "kind": "defect", "body": "Balcony"}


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
