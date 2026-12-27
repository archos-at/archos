from __future__ import annotations

import pytest

from agent_host.startup_banner import boot_line
from agent_host.startup_banner import deployed_sha
from agent_host.startup_banner import flag_source
from agent_host.startup_banner import format_boot_line

CASES = [
    (
        "an unstamped image with nothing configured — the compose defaults",
        {},
        "[boot] sha=unknown flags=defaults",
    ),
    (
        "a published image that signs people in",
        {
            "GIT_SHA": "0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c",  # pragma: allowlist secret
            "REQUIRE_AUTH": "true",
        },
        "[boot] sha=0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c flags=workos",  # pragma: allowlist secret
    ),
    (
        "REQUIRE_AUTH=false is the anonymous deployment, not WorkOS",
        {"GIT_SHA": "abc1234", "REQUIRE_AUTH": "false"},
        "[boot] sha=abc1234 flags=defaults",
    ),
    (
        'only the exact word true signs people in — "1" does not',
        {"REQUIRE_AUTH": "1"},
        "[boot] sha=unknown flags=defaults",
    ),
    (
        "case is ignored and the sha is trimmed, as an env_file produces them",
        {"GIT_SHA": "  deadbeef  ", "REQUIRE_AUTH": "TRUE"},
        "[boot] sha=deadbeef flags=workos",
    ),
    (
        "a padded REQUIRE_AUTH is anonymous, because isAuthRequired reads it so",
        {"REQUIRE_AUTH": " true "},
        "[boot] sha=unknown flags=defaults",
    ),
    (
        "an empty GIT_SHA is an unstamped image, not an empty sha",
        {"GIT_SHA": ""},
        "[boot] sha=unknown flags=defaults",
    ),
]


@pytest.mark.parametrize(("name", "env", "expected"), CASES, ids=[c[0] for c in CASES])
def test_the_line_renders_the_same_as_the_bff_does(name: str, env: dict, expected: str) -> None:
    assert boot_line(env) == expected
    assert format_boot_line(deployed_sha(env), flag_source(env)) == expected


def test_build_app_prints_it_before_anything_else_registers() -> None:
    from pathlib import Path

    source = (Path(__file__).resolve().parents[1] / "src/agent_host/plugin.py").read_text(encoding="utf-8")
    assert "log_boot_line()" in source, "plugin.py no longer emits the boot line"
    assert source.index("log_boot_line()") < source.index("app = super().build_app()")
