# drop after release 2026-W51
from __future__ import annotations

LEGACY_SOURCE = "/office/"


def current_skill_path(path: str) -> str:
    return "/" + path.removeprefix(LEGACY_SOURCE) if path.startswith(LEGACY_SOURCE) else path
