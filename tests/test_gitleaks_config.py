"""The gitleaks path allowlist covers every spec file and still scans the code beside it."""

import re
import tomllib
from pathlib import Path

import pytest

CONFIG = tomllib.loads((Path(__file__).resolve().parents[1] / ".gitleaks.toml").read_text())
GLOBAL_PATHS = next(entry["paths"] for entry in CONFIG["allowlists"] if "targetRules" not in entry)


def allowlisted(path: str) -> bool:
    return any(re.search(pattern, path) for pattern in GLOBAL_PATHS)


@pytest.mark.parametrize(
    "path",
    [
        "apps/workspace/observability/token-redaction.spec.mjs",
        "apps/workspace/bff/upload.spec.ts",
        "apps/workspace/ui/Card.spec.tsx",
        "apps/workspace/observability/redact.spec.js",
        "apps/workspace/observability/redact.spec.cjs",
        "apps/workspace/ui/Card.spec.jsx",
        "apps/workspace/bff/upload.spec.mts",
    ],
)
def test_spec_files_are_allowlisted(path: str) -> None:
    assert allowlisted(path)


@pytest.mark.parametrize(
    "path",
    [
        "apps/workspace/observability/otel-traces.mjs",
        "apps/workspace/observability/redact.js",
        "apps/workspace/bff/upload.ts",
        "apps/workspace/observability/spec.mjs",
        "apps/workspace/observability/otel.spec.mjs.bak",
    ],
)
def test_code_beside_the_specs_is_still_scanned(path: str) -> None:
    assert not allowlisted(path)
