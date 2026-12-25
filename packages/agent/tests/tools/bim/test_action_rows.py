from __future__ import annotations

import pytest

from agent import project_context
from agent.tools.bim import measure_register as measure


def _rows(emitted):
    actions = [step for step in emitted.steps if step.kind == "action"]
    assert [step.status for step in actions][0] == "running"
    assert len(actions) == 2
    assert actions[0].id == actions[1].id
    return actions


@pytest.fixture
def context(monkeypatch):
    monkeypatch.setattr(measure, "get_organization_id_from_context", lambda: "org")
    monkeypatch.setattr(measure, "get_project_id_from_context", lambda: "proj")
    monkeypatch.setattr(
        project_context, "get_request_envelope_from_context", lambda: ("envelope-header", "envelope-sig")
    )


class TestIfcMeasureRow:
    async def test_find_elements_counts_its_hits(self, context, emitted, monkeypatch) -> None:
        payload = {"elements": [{"globalId": "a"}, {"globalId": "b"}], "total": 2}
        monkeypatch.setattr(
            measure, "_run", lambda *args: ({"resolved": True, "model": {"filename": "Haus_A.ifc"}}, payload, "handle")
        )

        await measure.run_ifc_measure(measure.IfcMeasureInput(operation="find_elements"), 50)

        started, finished = _rows(emitted)
        assert (started.verb, started.query) == ("model", "find_elements")
        assert (finished.status, finished.counts.hits, finished.target) == ("ok", 2, "Haus_A.ifc")

    async def test_an_unresolved_model_is_an_error_row(self, context, emitted, monkeypatch) -> None:
        monkeypatch.setattr(measure, "_run", lambda *args: ({"resolved": False, "reason": "no_model"}, None, ""))

        await measure.run_ifc_measure(measure.IfcMeasureInput(operation="find_elements"), 50)

        assert _rows(emitted)[1].status == "error"

    async def test_a_missing_global_id_is_an_error_row(self, context, emitted) -> None:
        await measure.run_ifc_measure(measure.IfcMeasureInput(operation="measure"), 50)

        assert _rows(emitted)[1].status == "error"
