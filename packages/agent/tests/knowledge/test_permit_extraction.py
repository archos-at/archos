from __future__ import annotations

from agent.knowledge.permit_extraction import canonical_record_kind
from agent.knowledge.permit_extraction import canonical_requirement_kind
from agent.knowledge.permit_extraction import pages_with_markers


def test_pages_without_a_label_follow_the_previous_marker():
    text = pages_with_markers([("3", "A"), (None, "B"), ("", "  "), ("4", "C"), ("4", "D")])
    assert text == "[Seite 3]\n\nA\n\nB\n\n[Seite 4]\n\nC\n\nD"


def test_a_legacy_kind_maps_to_the_current_one_and_a_current_one_stays():
    assert [canonical_record_kind(kind) for kind in ("bewilligung", "nachforderung", "ablehnung", "other")] == [
        "approval",
        "information_request",
        "refusal",
        "other",
    ]
    assert [canonical_requirement_kind(kind) for kind in ("auflage", "nachforderung", "hinweis")] == [
        "condition",
        "information_request",
        "note",
    ]
    assert canonical_record_kind("approval") == "approval"
    assert canonical_requirement_kind("note") == "note"
