from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[4]
REGISTRY = ROOT / "apps" / "workspace" / "app" / "api" / "internal" / "internal-routes.json"
CALLERS = (ROOT / "packages" / "agent" / "src", ROOT / "apps" / "agent-host" / "src")
INTERPOLATED = re.compile(r"\{[^{}]*\}")
INTERNAL_PATH = re.compile(r"/api/internal/([A-Za-z0-9_\-/{}]*)")
WHY = (
    "The agent reaches the workspace through the door: catalog operations on /api/mcp (ADR-0221). "
    "An internal route is runtime plumbing only, and every one the agent calls is registered with its kind "
    "in apps/workspace/app/api/internal/internal-routes.json. Unregistered: "
)


def _routes() -> list[list[str]]:
    if not REGISTRY.is_file():
        pytest.skip("the workspace app is not in this checkout")
    routes = json.loads(REGISTRY.read_text(encoding="utf-8"))["routes"]
    return [path.removesuffix("route.ts").strip("/").split("/") for path in routes]


def _called() -> dict[str, str]:
    called: dict[str, str] = {}
    for root in CALLERS:
        for source in sorted(root.rglob("*.py")):
            text = INTERPOLATED.sub("{}", source.read_text(encoding="utf-8"))
            for match in INTERNAL_PATH.finditer(text):
                called.setdefault(match.group(1), str(source.relative_to(ROOT)))
    return called


def _matches(called: str, route: list[str]) -> bool:
    parts = [part for part in called.split("/") if part]
    if not parts or len(parts) > len(route):
        return False
    if len(parts) < len(route) and not called.endswith("/"):
        return False
    return all(part in {"{}", segment} or segment.startswith("[") for part, segment in zip(parts, route, strict=False))


def test_every_internal_route_the_agent_calls_is_registered() -> None:
    routes = _routes()
    called = _called()
    assert called, "found no /api/internal path in the agent's code: the scan is not reading what it should"
    unregistered = {path: source for path, source in called.items() if not any(_matches(path, r) for r in routes)}
    assert unregistered == {}, WHY + json.dumps(unregistered, indent=2)


def test_a_route_parameter_matches_any_value_and_a_prefix_only_with_its_slash() -> None:
    ledger = ["runs", "[runId]", "ledger"]
    assert _matches("runs/{}/ledger", ledger)
    assert _matches("runs/", ledger)
    assert not _matches("runs", ledger)
    assert not _matches("runs/{}/ledger/extra", ledger)
