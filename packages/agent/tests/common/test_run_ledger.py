from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from typing import get_args

import pytest
from jsonschema import Draft202012Validator

from agent.common.run_ledger import MAX_DOCS_PER_STEP
from agent.common.run_ledger import MAX_INTENT_CHARS
from agent.common.run_ledger import MAX_LOCI_PER_DOC
from agent.common.run_ledger import MAX_NAME_CHARS
from agent.common.run_ledger import MAX_STEPS
from agent.common.run_ledger import RUN_PHASES
from agent.common.run_ledger import RUN_STATUS_MOVES
from agent.common.run_ledger import RUN_STATUSES
from agent.common.run_ledger import TERMINAL_RUN_STATUSES
from agent.common.run_ledger import RunLedgerDoc
from agent.common.run_ledger import RunPhase
from agent.common.run_ledger import RunPhaseEntry
from agent.common.run_ledger import RunStatus
from agent.common.run_ledger import RunStep
from agent.common.run_ledger import next_run_status
from agent.common.run_ledger import to_wire

SCHEMA_PATH = (
    Path(__file__).resolve().parents[4] / "apps" / "workspace" / "tests" / "fixtures" / "run-ledger.schema.json"
)


@pytest.fixture(scope="module")
def schema() -> dict[str, Any]:
    with SCHEMA_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


def _validator(schema: dict[str, Any], name: str) -> Draft202012Validator:
    return Draft202012Validator({**schema["$defs"][name], "$defs": schema["$defs"]})


class TestTheWire:
    def test_an_optional_is_absent_and_never_null(self) -> None:
        payload = to_wire(RunLedgerDoc(name="oib-richtlinie-2.pdf"))
        assert "title" not in payload and "shelf" not in payload and "repeat" not in payload

    def test_the_append_op_validates(self, schema: dict[str, Any]) -> None:
        doc = RunLedgerDoc(
            name="oib-richtlinie-2.pdf",
            title="OIB-Richtlinie 2 Brandschutz",
            shelf="baurecht",
            loci=["Punkt 2.3.1", "S. 12"],
            repeat=False,
        )
        step = RunStep(
            id="batch-1",
            phase="researching",
            intent="OIB-2 auf Fluchtwegbreiten prüfen",
            startedAt="2026-09-16T08:01:00.000Z",
            docs=[doc],
            openPoints=["Stiegenhausbreite im Bestand ungeklärt"],
        )
        phase = RunPhaseEntry(phase="filed", startedAt="2026-09-16T08:05:00.000Z")
        body = {"op": "append", "steps": [to_wire(step)], "phases": [to_wire(phase)], "status": "running"}
        _validator(schema, "runLedgerRequest").validate(body)


class TestTheClosedShape:
    def test_both_vocabularies_are_the_frontends(self, schema: dict[str, Any]) -> None:
        properties = schema["$defs"]["runLedger"]["properties"]
        assert set(get_args(RunStatus)) == set(properties["status"]["enum"])
        assert set(RUN_STATUSES) == set(properties["status"]["enum"])
        phase_enum = properties["phases"]["items"]["properties"]["phase"]["enum"]
        assert set(get_args(RunPhase)) == set(phase_enum)
        assert set(RUN_PHASES) == set(phase_enum)

    def test_the_status_moves_are_the_frontends(self, schema: dict[str, Any]) -> None:
        lifecycle = schema["x-lifecycle"]
        assert set(TERMINAL_RUN_STATUSES) == set(lifecycle["ended"])
        declared = {state: set(node.get("on", {}).values()) for state, node in lifecycle["states"].items()}
        assert {state: set(targets) for state, targets in RUN_STATUS_MOVES.items()} == declared

    def test_an_ended_status_stays_ended(self) -> None:
        for ended in TERMINAL_RUN_STATUSES:
            assert set(RUN_STATUS_MOVES[ended]) <= set(TERMINAL_RUN_STATUSES)
            assert next_run_status(ended, "running") == ended
        assert next_run_status("failed", "done") == "failed"
        assert next_run_status("done", "interrupted") == "interrupted"
        assert next_run_status("running", "not-a-status") == "running"

    def test_the_bounds_are_the_frontends(self, schema: dict[str, Any]) -> None:
        ledger = schema["$defs"]["runLedger"]["properties"]
        step = ledger["steps"]["items"]["properties"]
        doc = step["docs"]["items"]["properties"]
        assert ledger["steps"]["maxItems"] == MAX_STEPS
        assert step["intent"]["maxLength"] == MAX_INTENT_CHARS
        assert step["docs"]["maxItems"] == MAX_DOCS_PER_STEP
        assert doc["name"]["maxLength"] == MAX_NAME_CHARS
        assert doc["loci"]["maxItems"] == MAX_LOCI_PER_DOC
