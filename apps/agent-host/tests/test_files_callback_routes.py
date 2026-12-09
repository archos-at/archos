from __future__ import annotations

import ast
from pathlib import Path

from fastapi import HTTPException

from agent_host.routes import internal_auth
from agent_host.routes.documents_learned import LEARNED_PATH
from agent_host.routes.drawing_renditions import DXF_RENDITION_PATH
from agent_host.routes.internal_auth import FILES_CALLBACK_TOKENS
from agent_host.routes.internal_auth import _require_internal_token

PACKAGE = Path(internal_auth.__file__).parents[1]
FILES_SERVICE_CALLS = {
    "routes/documents_learned.py": (LEARNED_PATH, "apps/files/service/src/outside/changes.rs"),
    "routes/drawing_renditions.py": (DXF_RENDITION_PATH, "apps/files/service/src/read/form.rs"),
}


class _Req:
    def __init__(self, token: str) -> None:
        self.headers = {"x-internal-token": token}


def _status(token: str, accepts: tuple[str, ...] | None = None) -> int:
    try:
        if accepts is None:
            _require_internal_token(_Req(token))
        else:
            _require_internal_token(_Req(token), accepts)
    except HTTPException as refused:
        return refused.status_code
    return 200


def test_the_file_service_token_passes_only_a_route_that_lists_it(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal")
    monkeypatch.setenv("FILES_CALLBACK_TOKEN", "callback")
    assert [_status("internal"), _status("callback")] == [200, 403]
    assert [_status(token, FILES_CALLBACK_TOKENS) for token in ("internal", "callback", "other")] == [200, 200, 403]


def test_a_listed_route_serves_on_the_one_token_that_is_set(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal")
    monkeypatch.delenv("FILES_CALLBACK_TOKEN", raising=False)
    assert [_status("internal", FILES_CALLBACK_TOKENS), _status("", FILES_CALLBACK_TOKENS)] == [200, 403]


def _naming_the_list(path: Path) -> bool:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    return any(
        (isinstance(node, ast.Name) and node.id == "FILES_CALLBACK_TOKENS")
        or (isinstance(node, ast.alias) and node.name == "FILES_CALLBACK_TOKENS")
        for node in ast.walk(tree)
    )


def test_no_route_but_those_the_file_service_calls_accepts_its_token():
    naming = sorted(
        path.relative_to(PACKAGE).as_posix()
        for path in PACKAGE.rglob("*.py")
        if path.name != "internal_auth.py" and _naming_the_list(path)
    )
    assert naming == sorted(FILES_SERVICE_CALLS), (
        "FILES_CALLBACK_TOKEN is the files pod's credential. Accept it on a route only when apps/files calls it."
    )
