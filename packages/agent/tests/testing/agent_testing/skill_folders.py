from __future__ import annotations

import base64
import hashlib

from agent.common import cache as shared_cache
from agent.skills.models import Skill
from agent.skills.models import SkillFile


def platform_skill(name: str, files: dict[str, bytes], *, revision: str = "rev-1") -> Skill:
    skill_id = f"id-{name}"
    shared_cache.set_json(
        f"skillfiles:{skill_id}:{revision}",
        {path: base64.b64encode(data).decode("ascii") for path, data in files.items()},
        60,
    )
    return Skill(
        name=name,
        description=f"{name}.",
        body=files.get("SKILL.md", b"").decode("utf-8"),
        origin="org",
        id=skill_id,
        revision=revision,
        delivery="always",
        files=tuple(
            SkillFile(path=path, size=len(data), sha256=hashlib.sha256(data).hexdigest())
            for path, data in sorted(files.items())
        ),
    )


def office_skill_folders() -> tuple[Skill, Skill, Skill]:
    return (
        platform_skill(
            "office-word",
            {"SKILL.md": b"---\nname: office-word\n---\n\nWord.", "scripts/memo.js": b"import { x } from 'y';\n"},
        ),
        platform_skill("office-excel", {"SKILL.md": b"---\nname: office-excel\n---\n\nExcel."}),
        platform_skill("office-pdf", {"SKILL.md": b"---\nname: office-pdf\n---\n\nPDF."}),
    )
