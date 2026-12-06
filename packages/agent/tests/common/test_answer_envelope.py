from __future__ import annotations

import json

from agent.common.answer_envelope import CONTEXT_MAX_CHARS
from agent.common.answer_envelope import ENVELOPE_VERSION
from agent.common.answer_envelope import SUMMARY_MAX_CHARS
from agent.common.answer_envelope import TOPIC_MAX_CHARS
from agent.common.answer_envelope import AnswerMeta
from agent.common.envelope_gates import ANATOMY_FIELDS
from agent.common.envelope_gates import gate_answer_meta
from agent.common.wire_v2 import StatusStep


def _fenced(payload: dict) -> str:
    return "```answer_json\n" + json.dumps(payload, ensure_ascii=False) + "\n```"


_VERDICT = {"value": "REI 60", "subject": "Feuerwiderstand tragender Bauteile"}
_TAKEAWAYS = [
    {"text": "Maßgeblich ist das Fluchtniveau, nicht die Geschoßzahl"},
    {"text": "Tragende Bauteile mindestens REI 60", "detail": "In Kellergeschossen gilt REI 90."},
]
_CALLOUT = {"kind": "deadline", "text": "Die Bauverhandlung ist binnen sechs Wochen anzuberaumen."}


_PROSE = "Die Antwort [1].\n\n**Quellen:**\n- [1] OIB-Richtlinie 2 - https://example.com\n[CONFIDENCE:high]"


class TestGating:
    def _gate(self, meta_payload: dict, prose_chars: int = 1_000) -> dict | None:
        return gate_answer_meta(AnswerMeta.model_validate(meta_payload), prose_chars=prose_chars)

    def test_a_verdict_survives_as_the_versioned_wire_field(self):
        payload = self._gate({"verdict": _VERDICT})
        assert payload == {
            "v": ENVELOPE_VERSION,
            "verdict": {"value": "REI 60", "subject": "Feuerwiderstand tragender Bauteile"},
        }

    def test_a_verdict_reference_rides_along(self):
        payload = self._gate({"verdict": {**_VERDICT, "reference": {"document": "OIB-Richtlinie 2"}}})
        assert payload is not None
        assert payload["verdict"]["reference"] == {"document": "OIB-Richtlinie 2"}

    def test_a_long_verdict_value_is_gated_out(self):
        assert self._gate({"verdict": {"value": "x" * 61, "subject": "s"}}) is None

    def test_takeaways_need_the_prose_floor(self):
        assert self._gate({"takeaways": _TAKEAWAYS}, prose_chars=200) is None
        payload = self._gate({"takeaways": _TAKEAWAYS}, prose_chars=1_000)
        assert payload is not None
        assert [item["text"] for item in payload["takeaways"]] == [t["text"] for t in _TAKEAWAYS]

    def test_a_single_takeaway_is_a_sentence_not_a_block(self):
        assert self._gate({"takeaways": _TAKEAWAYS[:1]}, prose_chars=1_000) is None

    def test_a_detail_that_restates_its_claim_is_dropped(self):
        payload = self._gate(
            {
                "takeaways": [
                    {"text": "Tragende Bauteile mindestens REI 60", "detail": " tragende bauteile mindestens REI 60 "},
                    {"text": "Maßgeblich ist das Fluchtniveau", "detail": "   "},
                ]
            },
            prose_chars=1_000,
        )
        assert payload is not None
        assert all("detail" not in item for item in payload["takeaways"])

    def test_a_detail_that_adds_something_survives(self):
        payload = self._gate({"takeaways": _TAKEAWAYS}, prose_chars=1_000)
        assert payload is not None
        assert payload["takeaways"][1]["detail"] == "In Kellergeschossen gilt REI 90."

    def test_takeaways_are_capped_at_five(self):
        many = [{"text": f"Punkt {i}"} for i in range(8)]
        payload = self._gate({"takeaways": many}, prose_chars=1_000)
        assert payload is not None
        assert len(payload["takeaways"]) == 5

    def test_a_callout_survives_whole(self):
        payload = self._gate({"callout": {**_CALLOUT, "detail": "Die Frist ruht bei Ergänzungsauftrag."}})
        assert payload == {
            "v": ENVELOPE_VERSION,
            "callout": {
                "kind": "deadline",
                "text": _CALLOUT["text"],
                "detail": "Die Frist ruht bei Ergänzungsauftrag.",
            },
        }

    def test_gated_out_fields_are_absent_not_null(self):
        payload = self._gate(
            {"verdict": {"value": "x" * 61, "subject": "s"}, "callout": _CALLOUT},
        )
        assert payload is not None
        assert "verdict" not in payload
        assert set(payload) == {"v", "callout"}

    def test_nothing_surviving_yields_none_not_an_empty_object(self):
        assert self._gate({"takeaways": _TAKEAWAYS[:1]}, prose_chars=100) is None

    def test_walkthrough_drops_verdict(self):
        payload = self._gate({"kind": "walkthrough", "verdict": _VERDICT})
        assert payload == {"v": ENVELOPE_VERSION, "kind": "walkthrough"}

    def test_direct_and_handoff_drop_verdict(self):
        for kind in ("direct", "handoff"):
            payload = self._gate({"kind": kind, "verdict": _VERDICT})
            assert payload == {"v": ENVELOPE_VERSION, "kind": kind}

    def test_ruling_keeps_verdict(self):
        payload = self._gate({"kind": "ruling", "verdict": _VERDICT})
        assert payload == {
            "v": ENVELOPE_VERSION,
            "kind": "ruling",
            "verdict": {"value": "REI 60", "subject": "Feuerwiderstand tragender Bauteile"},
        }

    def test_legacy_no_kind_keeps_verdict(self):
        payload = self._gate({"verdict": _VERDICT})
        assert payload is not None
        assert "kind" not in payload
        assert payload["verdict"]["value"] == "REI 60"

    def test_unknown_kind_is_a_walkthrough_and_drops_the_verdict(self):
        meta = AnswerMeta.model_validate({"kind": "essay", "verdict": _VERDICT})
        assert meta.kind == "walkthrough"
        payload = gate_answer_meta(meta, prose_chars=1_000)
        assert payload == {"v": ENVELOPE_VERSION, "kind": "walkthrough"}


class TestAVerdictNeverRestsOnADocumentAgentWrote:
    _AGENT_DOCS = frozenset({"brandschutzkonzept haus b"})

    def _gate(self, reference: dict | None, documents: frozenset[str] | None = None) -> dict | None:
        verdict = {**_VERDICT, **({"reference": reference} if reference else {})}
        return gate_answer_meta(
            AnswerMeta.model_validate({"verdict": verdict}),
            prose_chars=1_000,
            agent_authored_documents=self._AGENT_DOCS if documents is None else documents,
        )

    def test_a_verdict_referencing_an_agent_authored_document_is_dropped(self):
        assert self._gate({"document": "Brandschutzkonzept Haus B"}) is None

    def test_the_match_survives_the_spellings_a_model_writes(self):
        assert self._gate({"document": "**Brandschutzkonzept Haus-B.md**"}) is None
        assert self._gate({"document": "Brandschutzkonzept Haus B (Bürobibliothek)"}) is None

    def test_a_verdict_referencing_the_OIB_survives_untouched(self):
        payload = self._gate({"document": "OIB-Richtlinie 2", "section": "Tabelle 1b"})
        assert payload is not None
        assert payload["verdict"]["reference"] == {"document": "OIB-Richtlinie 2", "section": "Tabelle 1b"}

    def test_a_verdict_with_no_reference_survives_an_ordinary_turn(self):
        payload = self._gate(None, documents=frozenset())
        assert payload is not None
        assert payload["verdict"] == _VERDICT

    def test_a_verdict_with_no_reference_is_dropped_when_the_agent_wrote_a_source(self):
        assert self._gate(None) is None

    def test_the_unreferenced_drop_is_counted_under_its_own_reason(self, emitted):
        assert self._gate(None) is None
        assert [step.detail["reason"] for step in emitted.steps] == ["unreferenced_with_agent_source"]

    def test_a_norm_reference_still_survives_a_turn_with_an_agent_document(self):
        payload = self._gate({"document": "OIB-Richtlinie 2", "section": "Tabelle 1b"})
        assert payload is not None
        assert payload["verdict"]["reference"]["document"] == "OIB-Richtlinie 2"

    def test_a_turn_that_retrieved_no_agent_document_gates_nothing(self):
        payload = self._gate({"document": "Brandschutzkonzept Haus B"}, documents=frozenset())
        assert payload is not None

    def test_the_default_caller_behaves_exactly_as_before(self):
        payload = gate_answer_meta(
            AnswerMeta.model_validate({"verdict": {**_VERDICT, "reference": {"document": "Konzept"}}}),
            prose_chars=1_000,
        )
        assert payload is not None

    def test_a_name_too_short_to_judge_is_left_alone(self):
        payload = self._gate({"document": "B"}, documents=frozenset({"b"}))
        assert payload is not None

    def test_the_drop_is_counted_as_a_technical_event(self, emitted):
        assert self._gate({"document": "Brandschutzkonzept Haus B"}) is None
        assert emitted.steps == [
            StatusStep(
                id="status:verdict:dropped",
                slot="verdict:dropped",
                channel="technical",
                detail={"reason": "agent_authored_reference"},
            )
        ]

    def test_a_surviving_verdict_emits_nothing(self, emitted):
        assert self._gate({"document": "OIB-Richtlinie 2"}) is not None
        assert emitted == []


class TestWireCrossing:
    def test_the_gated_payload_matches_the_shared_fixture(self):
        import pathlib

        fixture = json.loads(
            pathlib.Path(__file__)
            .resolve()
            .parents[4]
            .joinpath("tests/fixtures/answer_meta/wire_payload.json")
            .read_text(encoding="utf-8")
        )
        envelope = {
            "answer": "irrelevant here",
            "confidence": {"level": "high", "reason": "OIB-RL 2 direkt belegt"},
            "kind": fixture["kind"],
            "summary": fixture["summary"],
            "verdict": fixture["verdict"],
            "topic": fixture["topic"],
            "context": fixture["context"],
            "callout": fixture["callout"],
            "takeaways": fixture["takeaways"],
        }
        payload = gate_answer_meta(AnswerMeta.model_validate(envelope), prose_chars=1_200)
        assert payload == fixture


class TestSummaryGate:
    def test_a_standfirst_survives(self):
        meta = AnswerMeta.model_validate({"summary": "  REI 60 in GK 4; im Keller REI 90.  "})
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload == {"v": ENVELOPE_VERSION, "summary": "REI 60 in GK 4; im Keller REI 90."}

    def test_a_paragraph_in_disguise_is_dropped_whole(self):
        meta = AnswerMeta.model_validate({"summary": "x" * (SUMMARY_MAX_CHARS + 1), "verdict": _VERDICT})
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload is not None
        assert "summary" not in payload and payload["verdict"]["value"] == "REI 60"

    def test_the_length_drop_is_counted_under_its_field_and_reason(self, emitted):
        meta = AnswerMeta.model_validate({"summary": "x" * (SUMMARY_MAX_CHARS + 1), "verdict": _VERDICT})
        gate_answer_meta(meta, prose_chars=100)
        assert [(step.id, step.detail) for step in emitted.steps] == [
            ("status:anatomy:dropped", {"field": "summary", "reason": "too_long"})
        ]

    def test_blank_is_absent_not_empty(self):
        meta = AnswerMeta.model_validate({"summary": "   ", "verdict": _VERDICT})
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload is not None and "summary" not in payload


class TestTopicContextGates:
    def test_values_survive_stripped(self):
        meta = AnswerMeta.model_validate(
            {"topic": "  Brandschutz  ", "context": "  OIB-RL 2, Ausgabe Mai 2023 · Wien  "}
        )
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload == {
            "v": ENVELOPE_VERSION,
            "topic": "Brandschutz",
            "context": "OIB-RL 2, Ausgabe Mai 2023 · Wien",
        }

    def test_over_limit_values_are_dropped_whole(self):
        meta = AnswerMeta.model_validate(
            {"topic": "x" * (TOPIC_MAX_CHARS + 1), "context": "y" * (CONTEXT_MAX_CHARS + 1)}
        )
        assert gate_answer_meta(meta, prose_chars=100) is None

    def test_blank_values_are_absent_not_empty(self):
        meta = AnswerMeta.model_validate({"topic": "   ", "context": "\t "})
        assert gate_answer_meta(meta, prose_chars=100) is None

    def test_gated_out_fields_are_absent_not_null(self):
        meta = AnswerMeta.model_validate(
            {"topic": "x" * (TOPIC_MAX_CHARS + 1), "context": "OIB-RL 2", "summary": "REI 60."}
        )
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload is not None
        assert "topic" not in payload
        assert payload["context"] == "OIB-RL 2"
        assert payload["summary"] == "REI 60."

    def test_no_gate_interaction_with_kind(self):
        for kind in ("direct", "walkthrough", "ruling", "handoff"):
            meta = AnswerMeta.model_validate(
                {"kind": kind, "topic": "Brandschutz", "context": "OIB-RL 2", "verdict": _VERDICT}
            )
            payload = gate_answer_meta(meta, prose_chars=100)
            assert payload is not None
            assert payload["topic"] == "Brandschutz"
            assert payload["context"] == "OIB-RL 2"
        meta = AnswerMeta.model_validate({"topic": "Brandschutz", "context": "OIB-RL 2"})
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload is not None
        assert payload["topic"] == "Brandschutz"


class TestTopicContextRegistry:
    def test_registry_order_is_the_render_order_contract(self):
        assert [field.name for field in ANATOMY_FIELDS] == [
            "kind",
            "summary",
            "verdict",
            "topic",
            "context",
            "callout",
            "takeaways",
            "work",
        ]

    def test_wire_payload_carries_topic_and_context(self):
        meta = AnswerMeta.model_validate({"topic": "Brandschutz", "context": "OIB-RL 2"})
        payload = gate_answer_meta(meta, prose_chars=100)
        assert payload == {"v": ENVELOPE_VERSION, "topic": "Brandschutz", "context": "OIB-RL 2"}


class TestTheGermanCalloutKindsStillRead:
    def test_a_model_that_imitates_an_earlier_turn_may_still_say_hinweis(self):
        from agent.common.answer_envelope import AnswerMetaCallout

        assert AnswerMetaCallout.model_validate({"kind": "frist", "text": "x"}).kind == "deadline"
        assert AnswerMetaCallout.model_validate({"kind": "tip", "text": "x"}).kind == "tip"
