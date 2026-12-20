from __future__ import annotations

import base64
import binascii
import os
from typing import Any
from typing import Literal

from fastapi import APIRouter
from fastapi import HTTPException
from fastapi import Request
from pydantic import BaseModel
from pydantic import Field

from agent.tools.execute.design import DesignSystemUnavailable
from agent.tools.execute.design import design_from_payload
from agent.tools.execute.preview import SampleFailed
from agent.tools.execute.preview import make_sample
from agent.tools.execute.register import RUNNER_URL_ENV
from agent.tools.execute.runner_client import RunnerUnavailable

from .internal_auth import _require_internal_token

DESIGN_PREVIEW_PATH = "/v1/internal/design-preview"


class SkillFile(BaseModel):
    path: str = Field(min_length=1, max_length=256)
    base64: str


class ImportedSkill(BaseModel):
    name: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$", max_length=64)
    files: list[SkillFile] = Field(max_length=200)


class PreviewCall(BaseModel):
    format: Literal["pdf", "docx", "xlsx", "pptx"]
    design: dict[str, Any]
    skill: list[SkillFile] = Field(max_length=200)
    imports: list[ImportedSkill] = Field(default_factory=list, max_length=8)


def _skill_files(listed: list[SkillFile]) -> dict[str, bytes]:
    try:
        return {entry.path: base64.b64decode(entry.base64, validate=True) for entry in listed}
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail={"error": "a skill file is not base64"}) from exc


def add_design_preview_routes(router: APIRouter) -> None:

    @router.post(
        DESIGN_PREVIEW_PATH,
        tags=["internal"],
        summary="One sample file of a design system, made by a format skill's own script (internal)",
    )
    async def design_preview(call: PreviewCall, request: Request) -> dict[str, Any]:
        _require_internal_token(request)
        runner_url = os.environ.get(RUNNER_URL_ENV, "")
        if not runner_url:
            raise HTTPException(status_code=503, detail={"error": "code execution is not available in this deployment"})
        try:
            design = design_from_payload(call.design)
        except DesignSystemUnavailable as exc:
            raise HTTPException(status_code=400, detail={"error": str(exc)}) from exc
        try:
            imports = {skill.name: _skill_files(skill.files) for skill in call.imports}
            sample = await make_sample(runner_url, call.format, design, _skill_files(call.skill), imports)
        except RunnerUnavailable as exc:
            raise HTTPException(status_code=503, detail={"error": str(exc)}) from exc
        except SampleFailed as exc:
            raise HTTPException(status_code=422, detail={"error": str(exc)[:2000]}) from exc
        return {
            "format": sample.format,
            "name": sample.name,
            "mediaType": sample.media_type,
            "base64": base64.b64encode(sample.body).decode("ascii"),
        }
