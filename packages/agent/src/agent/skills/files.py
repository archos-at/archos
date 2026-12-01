from __future__ import annotations

import base64
import logging
from typing import Any

from agent.common import bff_http
from agent.common import cache as shared_cache

from .models import SKILL_MD
from .models import Skill
from .models import SkillFile

logger = logging.getLogger(__name__)

FILES_ROUTE = "/api/internal/skills/files"

FILES_TTL_SECONDS = 24 * 60 * 60

_REQUEST_TIMEOUT_SECONDS = 10.0


class SkillFilesUnavailable(Exception): ...


def platform_authored(skill: Skill) -> bool:
    return bool(skill.files and skill.id and skill.revision)


def manifest(skill: Skill, document: str) -> tuple[SkillFile, ...]:
    if skill.files:
        return skill.files
    return (SkillFile(path=SKILL_MD, size=len(document.encode("utf-8"))),)


def _refused(skill_id: str, exc: bff_http.BffRefusedError) -> SkillFilesUnavailable:
    if exc.status == 409:
        return SkillFilesUnavailable("the skill was changed after this turn began; its files arrive with the next turn")
    if exc.status == 404:
        return SkillFilesUnavailable("the skill no longer exists")
    logger.warning("Skill files for %s were refused (%s)", skill_id, exc.status)
    return SkillFilesUnavailable("the skill's files could not be fetched")


def _decoded(payload: Any, revision: str) -> dict[str, bytes]:
    files_list = payload.get("files") if isinstance(payload, dict) else None
    if not isinstance(files_list, list) or payload.get("revision") != revision:
        raise SkillFilesUnavailable("the skill's files came back malformed")
    files: dict[str, bytes] = {}
    for entry in files_list:
        if isinstance(entry, dict) and isinstance(entry.get("path"), str) and isinstance(entry.get("base64"), str):
            files[entry["path"]] = base64.b64decode(entry["base64"])
    return files


def fetch_platform_files(skill_id: str, revision: str) -> dict[str, bytes]:
    key = f"skillfiles:{skill_id}:{revision}"
    cached = shared_cache.get_json(key)
    if isinstance(cached, dict):
        return {path: base64.b64decode(data) for path, data in cached.items() if isinstance(data, str)}
    try:
        payload = bff_http.get_json(
            FILES_ROUTE, query={"skill_id": skill_id, "revision": revision}, timeout=_REQUEST_TIMEOUT_SECONDS
        )
    except bff_http.BffRefusedError as exc:
        raise _refused(skill_id, exc) from exc
    except bff_http.BffError as exc:
        logger.warning("Skill files for %s could not be fetched: %s", skill_id, type(exc).__name__)
        raise SkillFilesUnavailable("the skill's files could not be fetched") from exc
    files = _decoded(payload, revision)
    shared_cache.set_json(
        key, {path: base64.b64encode(data).decode("ascii") for path, data in files.items()}, FILES_TTL_SECONDS
    )
    return files


class SkillFolders:
    def __init__(self) -> None:
        self._loaded: dict[str, dict[str, bytes]] = {}

    def folder(self, skill: Skill) -> dict[str, bytes]:
        if skill.name in self._loaded:
            return self._loaded[skill.name]
        if not (skill.files and skill.id and skill.revision):
            raise SkillFilesUnavailable("the skill holds no files beside its SKILL.md")
        files = fetch_platform_files(skill.id, skill.revision)
        self._loaded[skill.name] = files
        return files

    def file(self, skill: Skill, path: str) -> bytes:
        data = self.folder(skill).get(path)
        if data is None:
            raise SkillFilesUnavailable("the file is listed but did not arrive")
        return data
