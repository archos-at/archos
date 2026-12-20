from __future__ import annotations

import base64
import logging

from agent.common import cache as shared_cache

from . import door
from .models import SKILL_MD
from .models import Skill
from .models import SkillFile

logger = logging.getLogger(__name__)

FILES_TTL_SECONDS = 24 * 60 * 60


class SkillFilesUnavailable(Exception): ...


def platform_authored(skill: Skill) -> bool:
    return skill.delivery is not None and bool(skill.files)


def manifest(skill: Skill, document: str) -> tuple[SkillFile, ...]:
    if skill.files:
        return skill.files
    return (SkillFile(path=SKILL_MD, size=len(document.encode("utf-8"))),)


def _refused(exc: door.SkillDoorUnavailable) -> SkillFilesUnavailable:
    if exc.status == 404:
        return SkillFilesUnavailable("the skill or its file no longer exists")
    logger.warning("A skill file was refused or unreachable (%s): %s", exc.status, exc)
    return SkillFilesUnavailable("the skill's files could not be fetched")


class SkillFolders:
    def __init__(self, project_id: str | None = None) -> None:
        self._project_id = project_id
        self._loaded: dict[tuple[str, str], bytes] = {}

    def file(self, skill: Skill, path: str) -> bytes:
        entry = next((candidate for candidate in skill.files if candidate.path == path), None)
        if entry is None:
            raise SkillFilesUnavailable("the file is not in the skill's manifest")
        key = f"skillfile:{self._project_id or '_'}:{skill.name}:{path}:{entry.sha256}"
        if (skill.name, key) in self._loaded:
            return self._loaded[(skill.name, key)]
        cached = shared_cache.get_json(key) if entry.sha256 else None
        if isinstance(cached, str):
            data = base64.b64decode(cached)
        else:
            try:
                data, _ = door.read_file(skill.name, path, self._project_id)
            except door.SkillDoorUnavailable as exc:
                raise _refused(exc) from exc
            if entry.sha256:
                shared_cache.set_json(key, base64.b64encode(data).decode("ascii"), FILES_TTL_SECONDS)
        self._loaded[(skill.name, key)] = data
        return data

    def folder(self, skill: Skill) -> dict[str, bytes]:
        if not platform_authored(skill):
            raise SkillFilesUnavailable("the skill holds no files beside its SKILL.md")
        return {entry.path: self.file(skill, entry.path) for entry in skill.files}

    def document(self, skill: Skill) -> str:
        return self.file(skill, SKILL_MD).decode("utf-8", errors="replace")
