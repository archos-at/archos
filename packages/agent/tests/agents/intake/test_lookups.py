from __future__ import annotations

import json
from pathlib import Path

import pytest
from agent_testing.door_catalog import exposure_of_route

from agent.agents.intake import lookups

EXPOSURE = Path(__file__).resolve().parents[5] / "apps/workspace/tests/fixtures/exposure.json"


@pytest.fixture(scope="module")
def operations() -> dict[str, dict[str, object]]:
    return json.loads(EXPOSURE.read_text(encoding="utf-8"))["operations"]


def test_every_lookup_runs_an_operation_the_door_offers_the_agent():
    for tool, operation in lookups.INTAKE_LOOKUPS.items():
        row = exposure_of_route(operation)
        assert row is not None, f"{tool}: {operation} is not in the catalog"
        assert row["agent"] is True, f"{tool}: the door does not offer {operation} to the agent"


def test_every_native_lookup_is_the_tool_the_catalog_names(operations):
    from agent.tools.workspace.pinned import PINNED

    pinned = {operation.name: operation.tool for operation in PINNED}
    for tool, operation in lookups.NATIVE_LOOKUPS.items():
        agent = operations[operation]["agent"]
        assert agent == f"native:{tool}" or (agent == "tool" and pinned.get(operation) == tool), operation


async def test_a_lookup_runs_its_operation_as_the_run_s_person(monkeypatch):
    calls: list[tuple[str, dict[str, object]]] = []

    async def fake_read(name, input):  # noqa: A002 - the server's own argument name
        calls.append((name, input))
        return {"context": {"gate": {"state": "site_unknown"}}}

    monkeypatch.setattr(lookups, "read_operation", fake_read)
    monkeypatch.setattr(lookups, "get_project_id_from_context", lambda: "project_1")
    text = await lookups._project_base_get()
    assert calls == [("project-get", {"view": "base", "params": {"id": "project_1"}})]
    assert "site_unknown" in text


async def test_a_lookup_that_cannot_run_says_so(monkeypatch):
    async def refused(name, input):  # noqa: A002, ARG001
        return None

    monkeypatch.setattr(lookups, "read_operation", refused)
    assert "could not run" in await lookups._site_resolve("Herrengasse 16, Graz")
