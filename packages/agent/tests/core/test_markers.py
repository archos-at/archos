from agent.core.markers import OPEN_POINT_GATE
from agent.core.markers import held_to
from agent.core.markers import inline_gates


def _gates(*, quotes_verified=True, citation_grounded=False, law_unsettled=False):
    return inline_gates(
        quotes_verified=quotes_verified, citation_grounded=citation_grounded, law_unsettled=law_unsettled
    )


def test_the_law_gate_holds_a_checked_high_to_medium_and_names_itself():
    assert held_to("high", _gates(law_unsettled=True)) == ("medium", "law_unsettled")
    assert held_to("low", _gates(law_unsettled=True)) == ("low", None)
    assert held_to("high", _gates(quotes_verified=False, law_unsettled=True)) == ("low", "quote_unverified")


def test_a_quote_no_passage_holds_caps_at_medium_under_a_verified_citation_and_low_without():
    assert held_to("high", _gates(quotes_verified=False, citation_grounded=True)) == ("medium", "quote_unverified")
    assert held_to("high", _gates(quotes_verified=False)) == ("low", "quote_unverified")


def test_an_open_point_holds_a_checked_high_at_medium_and_names_itself():
    assert held_to("high", (OPEN_POINT_GATE,)) == ("medium", "open_point")
    assert held_to("low", (OPEN_POINT_GATE,)) == ("low", None)


def test_the_gates_speak_first():
    assert held_to("high", (*_gates(law_unsettled=True), OPEN_POINT_GATE)) == ("medium", "law_unsettled")
    assert held_to("high", (*_gates(quotes_verified=False, citation_grounded=True), OPEN_POINT_GATE)) == (
        "medium",
        "quote_unverified",
    )


def test_no_gate_keeps_the_checked_level():
    assert held_to("high", _gates()) == ("high", None)
