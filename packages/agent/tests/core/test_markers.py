from urllib.parse import urlparse

from agent.core.markers import ESCALATION_MARKER
from agent.core.markers import detect_and_strip_confidence_marker
from agent.core.markers import detect_and_strip_escalation_marker
from agent.core.markers import surface_answer_confidence


class TestDetectAndStripEscalationMarker:
    def test_marker_on_own_final_line(self):
        content = "Here is my best partial answer.\n\n" + ESCALATION_MARKER
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is True
        assert ESCALATION_MARKER not in stripped
        assert stripped == "Here is my best partial answer."
        assert not stripped.endswith("\n")

    def test_marker_mid_text(self):
        content = f"Partial answer {ESCALATION_MARKER} continues here."
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is True
        assert ESCALATION_MARKER not in stripped

    def test_marker_absent(self):
        content = "A perfectly adequate answer with references."
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is False
        assert stripped == content

    def test_marker_only(self):
        content = ESCALATION_MARKER
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is True
        assert stripped == ""

    def test_multiple_occurrences_removed(self):
        content = f"{ESCALATION_MARKER} answer body {ESCALATION_MARKER}\n{ESCALATION_MARKER}"
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is True
        assert ESCALATION_MARKER not in stripped

    def test_non_str_content_unchanged(self):
        content = [{"type": "text", "text": "structured content"}]
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is False
        assert stripped is content

    def test_marker_quoted_above_tail_region_is_untouched(self):
        content = (
            f"When I lack enough evidence I append {ESCALATION_MARKER} to my reply.\n"
            "Here, however, I found what you asked for.\n"
            "The OIB-Richtlinie 2 governs fire safety.\n"
            "It applies to buildings above 22 metres.\n"
            "See the reference below [1]."
        )
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is False
        assert ESCALATION_MARKER in stripped
        assert stripped == content

    def test_marker_in_tail_after_references_detected(self):
        content = (
            "Partial answer grounded in one source [1].\n\n"
            "**References:**\n"
            "- [1] Example - https://example.com\n"
            f"{ESCALATION_MARKER}"
        )
        stripped, present = detect_and_strip_escalation_marker(content)
        assert present is True
        assert ESCALATION_MARKER not in stripped
        assert urlparse(stripped.split()[-1]).hostname == "example.com"


class TestDetectAndStripConfidenceMarker:
    def test_high_marker_on_own_final_line(self):
        content = "OIB-Richtlinie 2 regelt den Brandschutz [1].\n\n[CONFIDENCE:high]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped
        assert stripped == "OIB-Richtlinie 2 regelt den Brandschutz [1]."
        assert not stripped.endswith("\n")

    def test_medium_and_low_values(self):
        for value in ("medium", "low"):
            stripped, level, _reason = detect_and_strip_confidence_marker(f"Answer.\n[CONFIDENCE:{value}]")
            assert level == value
            assert "[CONFIDENCE" not in stripped

    def test_case_insensitive_and_whitespace_tolerant(self):
        stripped, level, _reason = detect_and_strip_confidence_marker("Answer.\n[confidence: HIGH ]")
        assert level == "high"
        assert "[confidence" not in stripped.lower()

    def test_absent_marker(self):
        content = "A perfectly adequate answer with references [1]."
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert stripped == content

    def test_malformed_value_stripped_but_no_signal(self):
        content = "Answer.\n[CONFIDENCE:certain]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert "[CONFIDENCE" not in stripped
        assert stripped == "Answer."

    def test_empty_value_stripped_but_no_signal(self):
        stripped, level, _reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:]")
        assert level is None
        assert "[CONFIDENCE" not in stripped

    def test_last_valid_marker_wins(self):
        content = "Answer.\n[CONFIDENCE:low]\n[CONFIDENCE:high]"
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped

    def test_combined_with_escalation_marker_any_order(self):
        content = f"Partial answer.\n[CONFIDENCE:low]\n{ESCALATION_MARKER}"
        without_esc, esc_present = detect_and_strip_escalation_marker(content)
        assert esc_present is True
        stripped, level, _reason = detect_and_strip_confidence_marker(without_esc)
        assert level == "low"
        assert "[CONFIDENCE" not in stripped
        assert ESCALATION_MARKER not in stripped
        assert stripped == "Partial answer."

        reversed_content = f"Partial answer.\n{ESCALATION_MARKER}\n[CONFIDENCE:high]"
        stripped2, level2, _reason2 = detect_and_strip_confidence_marker(reversed_content)
        without_esc2, esc_present2 = detect_and_strip_escalation_marker(stripped2)
        assert esc_present2 is True
        assert level2 == "high"
        assert "[CONFIDENCE" not in without_esc2
        assert ESCALATION_MARKER not in without_esc2

    def test_marker_quoted_above_tail_region_is_untouched(self):
        content = (
            "The answer contract asks me to end with [CONFIDENCE:high] or similar.\n"
            "In this case I am confident in the finding below.\n"
            "OIB-Richtlinie 2 regelt den Brandschutz.\n"
            "Sie gilt für Gebäude über 22 Metern.\n"
            "Details siehe Quelle [1]."
        )
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert "[CONFIDENCE:high]" in stripped
        assert stripped == content

    def test_marker_in_tail_after_references_detected(self):
        content = (
            "OIB-Richtlinie 2 regelt den Brandschutz [1].\n\n"
            "**References:**\n"
            "- [1] Example - https://example.com\n"
            "[CONFIDENCE:high]"
        )
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert "[CONFIDENCE" not in stripped
        assert urlparse(stripped.split()[-1]).hostname == "example.com"

    def test_non_str_content_unchanged(self):
        content = [{"type": "text", "text": "structured content"}]
        stripped, level, _reason = detect_and_strip_confidence_marker(content)
        assert level is None
        assert stripped is content


class TestConfidenceMarkerReason:
    def test_reason_parsed_and_marker_stripped(self):
        content = "OIB 2 [1].\n[CONFIDENCE:high | Direkt durch OIB-RL 2 belegt]"
        stripped, level, reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert reason == "Direkt durch OIB-RL 2 belegt"
        assert stripped == "OIB 2 [1]."

    def test_no_reason_yields_none(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:medium]")
        assert level == "medium"
        assert reason is None

    def test_reason_whitespace_only_yields_none(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:low |  ]")
        assert level == "low"
        assert reason is None

    def test_reason_keeps_content_after_first_separator(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:low | a | b]")
        assert level == "low"
        assert reason == "a | b"

    def test_reason_capped_at_300_chars(self):
        long_reason = "x" * 400
        _stripped, level, reason = detect_and_strip_confidence_marker(f"Answer.\n[CONFIDENCE:high | {long_reason}]")
        assert level == "high"
        assert reason == "x" * 300

    def test_invalid_level_discards_reason(self):
        stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[CONFIDENCE:certain | whatever]")
        assert level is None
        assert reason is None
        assert "[CONFIDENCE" not in stripped

    def test_last_valid_marker_wins_with_reason(self):
        content = "Answer.\n[CONFIDENCE:low | erster Grund]\n[CONFIDENCE:high | zweiter Grund]"
        _stripped, level, reason = detect_and_strip_confidence_marker(content)
        assert level == "high"
        assert reason == "zweiter Grund"

    def test_reason_survives_case_insensitive_marker(self):
        _stripped, level, reason = detect_and_strip_confidence_marker("Answer.\n[confidence: HIGH | Grund]")
        assert level == "high"
        assert reason == "Grund"


class TestSurfaceAnswerConfidence:
    def test_none_self_report_surfaces_nothing(self):
        assert surface_answer_confidence(None, True) is None
        assert surface_answer_confidence(None, False) is None

    def test_grounded_answer_surfaces_verbatim(self):
        assert surface_answer_confidence("high", True) == "high"
        assert surface_answer_confidence("medium", True) == "medium"
        assert surface_answer_confidence("low", True) == "low"

    def test_ungrounded_answer_capped_to_low(self):
        assert surface_answer_confidence("high", False) == "low"
        assert surface_answer_confidence("medium", False) == "low"
        assert surface_answer_confidence("low", False) == "low"


from agent.core.markers import OPEN_POINT_GATE  # noqa: E402
from agent.core.markers import held_to  # noqa: E402
from agent.core.markers import inline_gates  # noqa: E402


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
