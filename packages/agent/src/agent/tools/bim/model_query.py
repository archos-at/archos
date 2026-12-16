from __future__ import annotations

import logging
from contextvars import ContextVar
from typing import Any
from typing import NoReturn

from agent.common.merged_routes import merged_call
from agent.project_context import get_project_id_from_context
from agent.tools.bim import model_select
from agent.tools.bim.failures import NO_PROJECT_TEXT
from agent.tools.bim.failures import QUERY_UNAVAILABLE_TEXT
from agent.tools.bim.failures import rejected_text
from agent.tools.bim.handover import with_query_data
from agent.tools.bim.query_render import render_query
from agent.tools.bim.rendering import render_unresolved
from agent.tools.bim.trace import model_handle
from agent.tools.bim.trace import record_ifc_call
from agent.tools.workspace.client import ToolResult
from agent.tools.workspace.client import WorkspaceError

logger = logging.getLogger(__name__)

BIM_MODEL_QUERY = "bim-model-query"

BIM_MODEL_LIST = "bim-model-list"

_COMPARING = frozenset({"compare", "compliance-diff"})

_UNCORRECTABLE = frozenset({401, 403, 429})

_MAX_REASON_CHARS = 600

_SELECTION: ContextVar[dict[str, Any] | None] = ContextVar("bim_model_query_selection", default=None)


MODEL_ID = (
    "The model: a part of its file name, or its id; leave `params` out when the project holds one model of its own. "
    "A model on the office shelf is read only when named."
)

BASE_MODEL_ID = "The older revision: a part of its file name, or its id."

DESCRIPTION = (
    "Reads what one BIM model's export declares, as exact numbers and rows: counts, property values, published "
    "quantities, schedules and the rule catalogue; what only the geometry tells (a clear height, an unpublished "
    "area, which room a window opens into) is ifc_measure's. Changes nothing. Rooms are IfcSpace elements "
    'contained in a storey, so "which storey" is answered by containment, not geometry.\n'
    "By `body.op`: `overview` names, storeys and totals (start here; storey names match exactly). `health` what "
    "the export lacks (elements without a storey, rooms without an area). `types` counts per IFC type. "
    "`properties` the property names and values the model uses; read it before filtering on a property you have "
    "not seen, since a guessed name returns zero rows. `elements` matching elements; `element` one, by GlobalId. "
    "`schedule` every room with storey, area and volume, with totals. `takeoff` one quantity per element type, "
    "optionally by material. `aggregate` count, sum, avg, min or max, optionally grouped; sum and avg skip "
    'elements without the quantity and say "of X of Y elements", so report both. `profile` project facts the '
    "model implies, as proposals. `compliance` the rule catalogue over published values: met, not met, or "
    "undecidable when the value is not published; it reads no geometry, so it orients and never certifies. "
    "`compliance-diff` and `compare` take the older revision in `body.baseModelId`. Each field says which ops "
    "read it; an unknown key is rejected.\n"
    "A missing value is a fact about the export, not the building. Quote numbers as returned. A `Link:` or BCF "
    "export path in a result goes into the answer verbatim when you give it."
)


def model_schema(schema: dict[str, Any]) -> dict[str, Any]:
    properties = dict(schema.get("properties") or {})
    params = {key: value for key, value in (properties.get("params") or {}).items() if key != "required"}
    if "modelId" in (params.get("properties") or {}):
        model_id = {**params["properties"]["modelId"], "description": MODEL_ID}
        params = {**params, "properties": {**params["properties"], "modelId": model_id}}
    required = [key for key in schema.get("required") or [] if key != "params"]
    shaped = {**schema, "properties": {**properties, "params": params, "body": one_object(properties["body"])}}
    if required:
        shaped["required"] = required
    else:
        shaped.pop("required", None)
    return shaped


def one_object(body: dict[str, Any]) -> dict[str, Any]:
    variants = body.get("oneOf") or body.get("anyOf")
    if not variants:
        return body
    ops = [variant["properties"]["op"]["const"] for variant in variants]
    fields: dict[str, Any] = {}
    readers: dict[str, list[str]] = {}
    for op, variant in zip(ops, variants, strict=True):
        for key, part in variant["properties"].items():
            fields.setdefault(key, part)
            readers.setdefault(key, []).append(op)
    shaped = {key: _read_by(key, part, readers[key]) for key, part in fields.items() if key != "op"}
    op = {"enum": ops, "description": "What to answer."}
    return {
        "type": "object",
        "properties": {"op": op, **shaped},
        "required": ["op"],
        "additionalProperties": False,
    }


def _read_by(key: str, part: dict[str, Any], ops: list[str]) -> dict[str, Any]:
    if key == "baseModelId":
        part = {name: value for name, value in part.items() if name != "format"} | {"description": BASE_MODEL_ID}
    said = str(part.get("description") or "").strip()
    return {**part, "description": f"{said} For {', '.join(ops)}.".strip()}


def _refuse(text: str) -> NoReturn:
    from agent.tools.workspace.presenters import PresenterRefusal

    raise PresenterRefusal(text)


def _refuse_unresolved(op: str, unresolved: dict[str, Any]) -> NoReturn:
    record_ifc_call(op, f"unresolved:{unresolved.get('reason', 'unknown')}")
    _refuse(render_unresolved(unresolved, "The model could not be queried."))


async def _project_models(op: str, project_id: str) -> list[dict[str, Any]]:
    from agent.tools.workspace.register import read_operation_result

    try:
        listed = await read_operation_result(*merged_call(BIM_MODEL_LIST, {"params": {"id": project_id}}))
    except WorkspaceError as exc:
        logger.warning("bim_model_query could not list the models: %s", exc)
        listed = None
    if listed is None:
        record_ifc_call(op, "service_unavailable")
        _refuse(QUERY_UNAVAILABLE_TEXT)
    if listed.is_error:
        record_ifc_call(op, "rejected")
        _refuse(listed.text)
    models = (listed.structured or {}).get("models")
    return [model for model in models if isinstance(model, dict)] if isinstance(models, list) else []


def _base_model(op: str, models: list[dict[str, Any]], selected_id: str, body: dict[str, Any]) -> str | None:
    named = str(body.get("baseModelId") or "").strip()
    if op not in _COMPARING:
        return None
    if not named:
        _refuse_unresolved(
            op,
            model_select.unresolved(
                "compare_target_missing", model_select.NO_COMPARE_TARGET, model_select.ready_models(models)
            ),
        )
    if model_select.GUID.match(named):
        return named
    base = model_select.pick_base(models, selected_id, named)
    if isinstance(base, dict):
        _refuse_unresolved(op, base)
    return base


async def prepare(arguments: dict[str, Any]) -> dict[str, Any]:
    given = arguments.get("input") or {}
    body = dict(given.get("body") or {})
    op = str(body.get("op") or "unknown")
    project_id = get_project_id_from_context()
    if not project_id:
        record_ifc_call(op, "no_project")
        _refuse(NO_PROJECT_TEXT)
    models = await _project_models(op, project_id)
    chosen = model_select.pick(models, str((given.get("params") or {}).get("modelId") or ""))
    if isinstance(chosen, dict):
        _refuse_unresolved(op, chosen)
    base = _base_model(op, models, chosen.model_id, body)
    if base:
        body["baseModelId"] = base
    _SELECTION.set(chosen.selection(project_id))
    return {**arguments, "input": {**given, "params": {"modelId": chosen.model_id}, "body": body}}


def _reason(result: ToolResult) -> str:
    return result.text.removeprefix("Error: ")[:_MAX_REASON_CHARS]


def _error_text(result: ToolResult, op: str) -> str:
    problem = result.problem or {}
    status = problem.get("status")
    if problem.get("code") == "MODEL_NOT_READY":
        detail = str(problem.get("detail") or _reason(result))
        reason = "no_models" if status == 404 else "extraction_failed" if "failed" in detail.lower() else "not_ready"
        record_ifc_call(op, f"unresolved:{reason}")
        return render_unresolved({"reason": reason, "message": detail}, "The model could not be queried.")
    if isinstance(status, int) and 400 <= status < 500 and status not in _UNCORRECTABLE:
        record_ifc_call(op, "rejected")
        return rejected_text(_reason(result))
    if not isinstance(status, int) or status >= 500:
        record_ifc_call(op, "service_unavailable")
        return QUERY_UNAVAILABLE_TEXT
    record_ifc_call(op, "refused")
    return result.text


def _trace(op: str, answer: dict[str, Any]) -> None:
    model = answer.get("model") or {}
    scan = answer.get("propertyScan") or {}
    record_ifc_call(
        op,
        "resolved",
        ifc_model=model_handle(model.get("filename")),
        ifc_elements=model.get("elementCount"),
        ifc_truncated=bool(answer.get("truncated")) or None,
        ifc_total_is_lower_bound=bool(answer.get("totalIsLowerBound")) or None,
        ifc_catalog_sampled=(not scan.get("complete")) if scan else None,
    )


def _building_class(body: dict[str, Any]) -> int:
    value = body.get("buildingClass")
    return value if isinstance(value, int) else 0


async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    body = (arguments.get("input") or {}).get("body") or {}
    op = str(body.get("op") or "unknown")
    selection = _SELECTION.get()
    _SELECTION.set(None)
    if result.is_error:
        return _error_text(result, op)
    if result.structured is None:
        record_ifc_call(op, "service_unavailable")
        return result.text
    answer = {"resolved": True, **result.structured, "selection": selection}
    _trace(op, answer)
    outcome.update({"ifc_op": op, "ifc_model": model_handle((answer.get("model") or {}).get("filename"))})
    rendered = render_query(
        answer, get_project_id_from_context(), _building_class(body), str(body.get("mainUse") or "").strip().lower()
    )
    return await with_query_data(answer, rendered)
