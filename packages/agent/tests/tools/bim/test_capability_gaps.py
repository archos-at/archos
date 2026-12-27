from __future__ import annotations

import json
import logging

import pytest

from agent.tools.bim import capability_gaps as cg
from agent.tools.bim.measure_register import _build_call


@pytest.fixture(autouse=True)
def _fresh():
    cg.reset_escalations_for_tests()
    yield
    cg.reset_escalations_for_tests()


def _gaps(caplog) -> list[logging.LogRecord]:
    return [r for r in caplog.records if getattr(r, "ifc_capability_gap", False)]


class TestWhatCountsAsAGap:
    def test_a_measure_that_does_not_exist_is_recorded(self, caplog):
        answer = _build_call(operation="measure", global_id="g1", measure="wandstaerke")
        assert isinstance(answer, str) and "does not exist" in answer

        assert [(r.ifc_gap_field, r.ifc_gap_asked_for) for r in _gaps(caplog)] == [("measure", "wandstaerke")]
        assert "clearHeight" in _gaps(caplog)[0].ifc_gap_known

    def test_each_grouped_aspect_has_its_own_field(self, caplog):
        _build_call(operation="envelope", kind="uValue")
        _build_call(operation="fire", kind="rauchabschnitt")
        assert {r.ifc_gap_field for r in _gaps(caplog)} == {"envelope.kind", "fire.kind"}


class TestWhatMustNeverBeRecorded:
    def test_a_missing_argument_is_the_callers_mistake_not_our_gap(self, caplog):
        answer = _build_call(operation="measure", measure="clearHeight")
        assert isinstance(answer, str) and "needs a global_id" in answer
        assert _gaps(caplog) == []

    def test_a_pasted_paragraph_is_cut_and_kept_to_one_line(self):
        assert len(cg._one_line("x" * 5000)) == cg.MAX_VALUE_CHARS
        assert cg._one_line("wand\nstaerke\r\n") == "wandstaerke"


class TestAMissIsAnErrorSoItBecomesAnIssue:
    def test_a_miss_is_logged_at_error_with_the_fields_an_issue_needs(self, caplog):
        with caplog.at_level("ERROR", logger=cg.logger.name):
            _build_call(operation="measure", global_id="g1", measure="wandstaerke")

        record = next(r for r in caplog.records if getattr(r, "ifc_capability_gap", False))
        assert record.levelname == "ERROR"
        assert record.ifc_gap_field == "measure"
        assert record.ifc_gap_asked_for == "wandstaerke"
        assert record.ifc_gap_surface == "ifc_measure"
        assert "clearHeight" in record.ifc_gap_known

    def test_the_same_miss_is_escalated_once_however_often_it_repeats(self, caplog):
        with caplog.at_level("ERROR", logger=cg.logger.name):
            for _ in range(25):
                _build_call(operation="measure", global_id="g1", measure="wandstaerke")

        escalated = [r for r in caplog.records if getattr(r, "ifc_capability_gap", False)]
        assert len(escalated) == 1

    def test_a_model_inventing_a_new_word_every_turn_cannot_page_all_night(self, caplog):
        with caplog.at_level("ERROR", logger=cg.logger.name):
            for index in range(cg.MAX_ESCALATIONS + 20):
                _build_call(operation="measure", global_id="g1", measure=f"erfundenes_mass_{index}")

        escalated = [r for r in caplog.records if getattr(r, "ifc_capability_gap", False)]
        assert len(escalated) == cg.MAX_ESCALATIONS

    def test_only_a_name_shaped_value_leaves_the_process(self, caplog):
        pasted = "hier ist der ganze Raum: 3cUkl32yn9qRSPvBJVyWcE, 15.42 m², Bedroom @ 2.47 m"
        with caplog.at_level("ERROR", logger=cg.logger.name):
            cg.record_gap(surface="ifc_measure", field="measure", asked_for=pasted)

        record = next(r for r in caplog.records if getattr(r, "ifc_capability_gap", False))
        assert record.ifc_gap_asked_for == cg.UNEXPORTABLE
        assert "3cUkl32yn9qRSPvBJVyWcE" not in json.dumps(record.__dict__, default=str)

    def test_a_german_measure_name_is_exported_as_written(self, caplog):
        with caplog.at_level("ERROR", logger=cg.logger.name):
            cg.record_gap(surface="ifc_measure", field="measure", asked_for="lichte Raumhöhe-2")
        record = next(r for r in caplog.records if getattr(r, "ifc_capability_gap", False))
        assert record.ifc_gap_asked_for == "lichte Raumhöhe-2"

    def test_a_broken_logger_does_not_break_the_answer(self, monkeypatch):

        def _explode(*_args, **_kwargs):
            raise RuntimeError("the collector is on fire")

        monkeypatch.setattr(cg.logger, "error", _explode)
        answer = _build_call(operation="measure", global_id="g1", measure="wandstaerke")
        assert isinstance(answer, str) and "does not exist" in answer
