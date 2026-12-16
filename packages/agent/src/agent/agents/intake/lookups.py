from __future__ import annotations

import json
from typing import Any

from langchain_core.tools import StructuredTool
from pydantic import BaseModel
from pydantic import Field

from agent.common.merged_routes import merged_call
from agent.project_context import get_project_id_from_context
from agent.tools.workspace.register import read_operation

INTAKE_LOOKUPS: dict[str, str] = {
    "site_resolve": "site-resolve",
    "project_base_get": "project-base-get",
    "classification_evaluate": "classification-evaluate",
}

NATIVE_LOOKUPS: dict[str, str] = {
    "knowledge_search": "knowledge-search",
    "law_lookup": "law-lookup",
}

MAX_RESULT_CHARS = 12_000


class SiteResolveInput(BaseModel):
    q: str = Field(description="The address as typed, e.g. 'Herrengasse 16, 8010 Graz'.", min_length=3, max_length=200)


class ProjectInput(BaseModel):
    pass


class ClassificationInput(BaseModel):
    planned: dict[str, Any] = Field(default_factory=dict, description="Planned values by fact key, to try a variant.")


def _rendered(result: dict[str, Any] | None, operation: str) -> str:
    if result is None:
        return f"{operation} could not run for this run's person; go on without it and say what is missing."
    return json.dumps(result, ensure_ascii=False)[:MAX_RESULT_CHARS]


def _project_id() -> str | None:
    return get_project_id_from_context()


async def _site_resolve(q: str) -> str:
    return _rendered(
        await read_operation(*merged_call(INTAKE_LOOKUPS["site_resolve"], {"query": {"q": q}})), "site-resolve"
    )


async def _project_base_get() -> str:
    project_id = _project_id()
    if not project_id:
        return "This run names no project; project-base-get needs one."
    return _rendered(
        await read_operation(*merged_call(INTAKE_LOOKUPS["project_base_get"], {"params": {"id": project_id}})),
        "project-base-get",
    )


async def _classification_evaluate(planned: dict[str, Any] | None = None) -> str:
    project_id = _project_id()
    if not project_id:
        return "This run names no project; classification-evaluate needs one."
    body = {"params": {"id": project_id}, "body": {"planned": planned} if planned else {}}
    return _rendered(
        await read_operation(*merged_call(INTAKE_LOOKUPS["classification_evaluate"], body)), "classification-evaluate"
    )


def make_intake_lookup_tools() -> list[StructuredTool]:
    return [
        StructuredTool.from_function(
            coroutine=_site_resolve,
            name="site_resolve",
            description="Resolve a typed address against the official register: country, Land, municipality.",
            args_schema=SiteResolveInput,
        ),
        StructuredTool.from_function(
            coroutine=_project_base_get,
            name="project_base_get",
            description=(
                "The project's base knowledge: the gate (site_unknown, not_entitled, or coverage), the chain, "
                "every edition with its role, and the procedures."
            ),
            args_schema=ProjectInput,
        ),
        StructuredTool.from_function(
            coroutine=_classification_evaluate,
            name="classification_evaluate",
            description="The building's class under its site's rules, open inputs, and the document for each.",
            args_schema=ClassificationInput,
        ),
    ]
