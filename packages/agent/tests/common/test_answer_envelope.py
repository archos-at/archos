from __future__ import annotations

import json

from agent.common.answer_envelope import ENVELOPE_VERSION
from agent.common.answer_envelope import TOPIC_MAX_CHARS
from agent.common.answer_envelope import AnswerMeta
from agent.common.envelope_gates import gate_answer_meta
from agent.common.wire_steps import StatusStep

_VERDICT = {"value": "REI 60", "subject": "Feuerwiderstand tragender Bauteile"}


class TestGating:
    def _gate(self, meta_payload: dict) -> dict | None:
        return gate_answer_meta(AnswerMeta.model_validate(meta_payload))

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

    def test_gated_out_fields_are_absent_not_null(self):
        payload = self._gate(
            {"verdict": {"value": "x" * 61, "subject": "s"}, "topic": "Brandschutz"},
        )
        assert payload is not None
        assert "verdict" not in payload
        assert set(payload) == {"v", "topic"}

    def test_nothing_surviving_yields_none_not_an_empty_object(self):
        assert self._gate({"topic": "x" * (TOPIC_MAX_CHARS + 1)}) is None

    def test_ruling_keeps_verdict(self):
        payload = self._gate({"kind": "ruling", "verdict": _VERDICT})
        assert payload == {
            "v": ENVELOPE_VERSION,
            "kind": "ruling",
            "verdict": {"value": "REI 60", "subject": "Feuerwiderstand tragender Bauteile"},
        }

    def test_unknown_kind_is_a_walkthrough_and_drops_the_verdict(self):
        meta = AnswerMeta.model_validate({"kind": "essay", "verdict": _VERDICT})
        assert meta.kind == "walkthrough"
        payload = gate_answer_meta(meta)
        assert payload == {"v": ENVELOPE_VERSION, "kind": "walkthrough"}


class TestAVerdictNeverRestsOnADocumentAgentWrote:
    _AGENT_DOCS = frozenset({"brandschutzkonzept haus b"})

    def _gate(self, reference: dict | None, documents: frozenset[str] | None = None) -> dict | None:
        verdict = {**_VERDICT, **({"reference": reference} if reference else {})}
        return gate_answer_meta(
            AnswerMeta.model_validate({"verdict": verdict}),
            agent_authored_documents=self._AGENT_DOCS if documents is None else documents,
        )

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

    def test_the_unreferenced_drop_is_counted_under_its_own_reason(self, emitted):
        assert self._gate(None) is None
        assert [step.detail["reason"] for step in emitted.steps] == ["unreferenced_with_agent_source"]

    def test_a_verdict_is_dropped_when_every_lookup_found_nothing(self, emitted):
        payload = gate_answer_meta(
            AnswerMeta.model_validate(
                {"kind": "ruling", "verdict": {**_VERDICT, "reference": {"document": "OIB-RL 2"}}}
            ),
            lookup_found_nothing=True,
        )
        assert payload == {"v": ENVELOPE_VERSION, "kind": "ruling"}
        assert [step.detail["reason"] for step in emitted.steps] == ["lookup_found_nothing"]

    def test_a_turn_that_retrieved_no_agent_document_gates_nothing(self):
        payload = self._gate({"document": "Brandschutzkonzept Haus B"}, documents=frozenset())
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
            "kind": fixture["kind"],
            "verdict": fixture["verdict"],
            "topic": fixture["topic"],
        }
        payload = gate_answer_meta(AnswerMeta.model_validate(envelope))
        assert payload == {key: fixture[key] for key in ("v", "kind", "verdict", "topic")}
