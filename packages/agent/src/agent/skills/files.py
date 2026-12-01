from __future__ import annotations

import base64
import functools
import logging
from pathlib import Path
from typing import Any

from agent.common import bff_http
from agent.common import cache as shared_cache

from .builtin import BUILTIN_SKILLS_DIR
from .models import SKILL_MD
from .models import Skill
from .models import SkillFile

logger = logging.getLogger(__name__)

FILES_ROUTE = "/api/internal/skills/files"

FILES_TTL_SECONDS = 24 * 60 * 60

_REQUEST_TIMEOUT_SECONDS = 10.0

_PLATFORM = "platform"


class SkillFilesUnavailable(Exception): ...


def builtin_folder(skill: Skill) -> Path | None:
    if skill.origin != _PLATFORM or not skill.collection:
        return None
    folder = BUILTIN_SKILLS_DIR / skill.collection / skill.name
    return folder if (folder / SKILL_MD).is_file() else None


def platform_authored(skill: Skill) -> bool:
    return builtin_folder(skill) is not None or bool(skill.files and skill.id and skill.revision)


def _is_text(data: bytes) -> bool:
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return b"\0" not in data


@functools.cache
def _disk_folder(folder: Path) -> dict[str, bytes]:
    return {
        path.relative_to(folder).as_posix(): path.read_bytes()
        for path in sorted(folder.rglob("*"))
        if path.is_file() and not path.name.startswith(".")
    }


def manifest(skill: Skill, document: str) -> tuple[SkillFile, ...]:
    folder = builtin_folder(skill)
    if folder is not None:
        return tuple(
            SkillFile(path=path, size=len(data), is_text=_is_text(data)) for path, data in _disk_folder(folder).items()
        )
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
        disk = builtin_folder(skill)
        if disk is not None:
            files = dict(_disk_folder(disk))
        elif skill.files and skill.id and skill.revision:
            files = fetch_platform_files(skill.id, skill.revision)
        else:
            raise SkillFilesUnavailable("the skill holds no files beside its SKILL.md")
        self._loaded[skill.name] = files
        return files

    def file(self, skill: Skill, path: str) -> bytes:
        data = self.folder(skill).get(path)
        if data is None:
            raise SkillFilesUnavailable("the file is listed but did not arrive")
        return data
