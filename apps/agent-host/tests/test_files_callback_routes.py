from __future__ import annotations

import ast
from collections.abc import Callable
from pathlib import Path

from fastapi import HTTPException

from agent_host.routes import internal_auth
from agent_host.routes.internal_auth import _require_internal_token
from agent_host.routes.internal_auth import require_files_callback_token

PACKAGE = Path(internal_auth.__file__).parents[1]
FILES_SERVICE_CALLS = ("routes/documents_learned.py", "routes/drawing_renditions.py")


class _Req:
    def __init__(self, token: str) -> None:
        self.headers = {"x-internal-token": token}


def _status(check: Callable[[_Req], None], token: str) -> int:
    try:
        check(_Req(token))
    except HTTPException as refused:
        return refused.status_code
    return 200


def test_the_file_service_token_passes_only_a_route_that_takes_it(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal")
    monkeypatch.setenv("FILES_CALLBACK_TOKEN", "callback")
    assert [_status(_require_internal_token, "internal"), _status(_require_internal_token, "callback")] == [200, 403]
    shown = ("internal", "callback", "other")
    assert [_status(require_files_callback_token, token) for token in shown] == [200, 200, 403]


def test_a_route_of_the_file_service_serves_on_the_one_token_that_is_set(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", "internal")
    monkeypatch.delenv("FILES_CALLBACK_TOKEN", raising=False)
    assert [_status(require_files_callback_token, token) for token in ("internal", "")] == [200, 403]


def _naming_the_check(path: Path) -> bool:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    names = {"require_files_callback_token", "FILES_CALLBACK_TOKENS"}
    return any(
        (isinstance(node, ast.Name) and node.id in names) or (isinstance(node, ast.alias) and node.name in names)
        for node in ast.walk(tree)
    )


def test_no_route_but_those_the_file_service_calls_accepts_its_token():
    naming = sorted(
        path.relative_to(PACKAGE).as_posix()
        for path in PACKAGE.rglob("*.py")
        if path.name != "internal_auth.py" and _naming_the_check(path)
    )
    assert naming == sorted(FILES_SERVICE_CALLS), (
        "FILES_CALLBACK_TOKEN is the files pod's credential. Accept it on a route only when apps/files calls it."
    )
