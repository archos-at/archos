from __future__ import annotations

import json
from pathlib import Path

FIXTURES = Path(__file__).resolve().parents[4] / "apps/workspace/tests/fixtures"


def test_the_door_offers_that_read_to_the_agent_with_its_day():
    exposure = json.loads((FIXTURES / "exposure.json").read_text(encoding="utf-8"))["operations"]
    assert exposure["project-base-get"]["agent"] is True
    catalog = json.loads((FIXTURES / "workspace/catalog.json").read_text(encoding="utf-8"))["operations"]
    described = json.loads(next(op for op in catalog if op["name"] == "project-base-get")["describe"])
    assert "asOf" in described["inputSchema"]["properties"]["query"]["properties"]
