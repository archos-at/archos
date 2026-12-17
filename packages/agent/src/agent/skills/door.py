from __future__ import annotations

import base64
from typing import Any

SKILL_GET = "skill-get"

CATALOG_LIMIT = 100


class SkillDoorUnavailable(Exception):
    def __init__(self, reason: str, status: int | None = None) -> None:
        super().__init__(reason)
        self.status = status


def _read(arguments: dict[str, Any]) -> dict[str, Any]:
    from agent.tools.workspace.client import WorkspaceError
    from agent.tools.workspace.register import read_operation_blocking

    try:
        result = read_operation_blocking(SKILL_GET, arguments)
    except WorkspaceError as exc:
        raise SkillDoorUnavailable(str(exc), exc.status) from exc
    if result is None:
        raise SkillDoorUnavailable("this run carries no signed request context")
    if result.is_error or result.structured is None:
        status = result.problem.get("status") if result.problem else None
        raise SkillDoorUnavailable(result.text[:200], status if isinstance(status, int) else None)
    return result.structured


def _reach(project_id: str | None) -> dict[str, str]:
    return {"projectId": project_id} if project_id else {}


def read_catalog(project_id: str | None = None) -> list[Any]:
    hits = _read({"view": "search", "query": {"limit": CATALOG_LIMIT, **_reach(project_id)}}).get("skills")
    if not isinstance(hits, list):
        raise SkillDoorUnavailable("the skill search came back malformed")
    return hits


def read_file(name: str, path: str, project_id: str | None = None) -> tuple[bytes, str]:
    answer = _read({"view": "one", "params": {"name": name}, "query": {"file": path, **_reach(project_id)}})
    file = answer.get("file")
    if not isinstance(file, dict):
        raise SkillDoorUnavailable("the skill file came back malformed")
    sha256 = file.get("sha256") if isinstance(file.get("sha256"), str) else ""
    if isinstance(file.get("text"), str):
        return file["text"].encode("utf-8"), sha256
    if isinstance(file.get("base64"), str):
        return base64.b64decode(file["base64"]), sha256
    raise SkillDoorUnavailable("the skill file came back without its content")
