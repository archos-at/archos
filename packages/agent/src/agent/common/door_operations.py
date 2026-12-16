from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from agent.common.merged_routes import route_of
from agent.common.status_keys import OPERATION_STATUS_KEYS
from agent.common.tool_declaration import Member
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import Source
from agent.common.tool_declaration import model_tool_name

WORKSPACE_CALL = "call_operation"

MEASURE_STEP = "measure"

KNOWLEDGE_SOURCE = "knowledge_layer"

LEGAL_DATABASE = "ris"

OTHER_PROJECTS_STEP = "otherProjects"


def _operation(
    name: str,
    *,
    step: str,
    status: str | None = None,
    corpus: str | None = None,
    evidence: Source | None = None,
    writes: bool = False,
) -> Member:
    return Member(
        name=name,
        status=status,
        step=step,
        writes_project_state=writes,
        scripts=Scripts.IN_THE_RUN,
        evidence=evidence,
        corpus=corpus,
    )


def _read(
    name: str, *, step: str, status: str | None = None, corpus: str | None = None, source: str | None = None
) -> Member:
    return _operation(name, step=step, status=status, corpus=corpus, evidence=Source(source=source) if source else None)


def _other_projects(name: str) -> Member:
    return _operation(
        name,
        step=OTHER_PROJECTS_STEP,
        status=OPERATION_STATUS_KEYS["cross-project-search"],
        evidence=Source(source=KNOWLEDGE_SOURCE, records=True),
    )


DOOR_OPERATIONS: dict[str, Member] = {
    "knowledge-search": _read("knowledge_search", step="corpus", corpus="knowledge", source=KNOWLEDGE_SOURCE),
    "law-lookup": _read("law_lookup", step=LEGAL_DATABASE, corpus=LEGAL_DATABASE, source=LEGAL_DATABASE),
    "document-look": _read("look", step="drawing", status="status.action.look"),
    "ifc-measure": _read("ifc_measure", step=MEASURE_STEP, corpus="ifc"),
    "dxf-measure": _read("dxf_measure", step=MEASURE_STEP, corpus="documents"),
    "drawing-measure": _read("drawing_measure", step=MEASURE_STEP, corpus="documents"),
    "bim-model-query": _read("bim_model_query", step="model", status=OPERATION_STATUS_KEYS["bim-model-query"]),
    "cross-project-search": _other_projects("cross_project_search"),
    "cross-project-brief": _other_projects("cross_project_brief"),
    "annotation-create": _operation(
        "annotation_create",
        step="annotations",
        status=OPERATION_STATUS_KEYS["annotation-create"],
        writes=True,
    ),
    "conversation-draft-file": _operation(
        "conversation_draft_file",
        step="filing",
        status=OPERATION_STATUS_KEYS["conversation-draft-file"],
        writes=True,
    ),
}

_BY_HANDLE = {member.name: member for member in DOOR_OPERATIONS.values()}

WRITES = frozenset(operation for operation, member in DOOR_OPERATIONS.items() if member.writes_project_state)

HANDLES = frozenset(_BY_HANDLE)


def member_named(handle: str) -> Member | None:
    return _BY_HANDLE.get(handle)


def is_workspace_call(tool_name: str) -> bool:
    return model_tool_name((tool_name or "").strip()) == WORKSPACE_CALL


def operation_of(tool_name: str, args: Any) -> str | None:
    if not is_workspace_call(tool_name) or not isinstance(args, dict):
        return None
    name = str(args.get("name") or "").strip()
    return route_of(name, args.get("input")) if name else None


def door_member_of(tool_name: str, args: Any) -> Member | None:
    operation = operation_of(tool_name, args)
    return DOOR_OPERATIONS.get(operation) if operation else None


def handle_of(tool_name: str, args: Any) -> str:
    member = door_member_of(tool_name, args)
    return member.name if member is not None else tool_name


def as_handled(call: dict[str, Any]) -> dict[str, Any]:
    args = call.get("args")
    member = door_member_of(str(call.get("name") or ""), args)
    if member is None:
        return call
    given = args.get("input") if isinstance(args, dict) else None
    return {**call, "name": member.name, "args": given if isinstance(given, dict) else {}}


def door_source_ids() -> frozenset[str]:
    return frozenset(member.evidence.source for member in DOOR_OPERATIONS.values() if member.evidence is not None)


def source_of_call(tool_name: str, args: Any) -> str | None:
    member = door_member_of(tool_name, args)
    return member.evidence.source if member is not None and member.evidence is not None else None


def tool_calls_by_id(messages: Iterable[Any]) -> dict[str, dict[str, Any]]:
    calls = (call for message in messages for call in getattr(message, "tool_calls", None) or [])
    return {str(call["id"]): call for call in calls if isinstance(call, dict) and call.get("id")}


def handle_of_message(message: Any, calls: dict[str, dict[str, Any]]) -> str:
    name = getattr(message, "name", "") or ""
    call = calls.get(str(getattr(message, "tool_call_id", "") or ""))
    return handle_of(name, call.get("args") if call else None)


def source_of_message(message: Any, calls: dict[str, dict[str, Any]]) -> tuple[bool, str | None]:
    call = calls.get(str(getattr(message, "tool_call_id", "") or ""))
    member = door_member_of(getattr(message, "name", "") or "", call.get("args") if call else None)
    if member is None:
        return False, None
    return True, member.evidence.source if member.evidence is not None else None


def records_of_message(message: Any, calls: dict[str, dict[str, Any]]) -> bool:
    call = calls.get(str(getattr(message, "tool_call_id", "") or ""))
    member = door_member_of(getattr(message, "name", "") or "", call.get("args") if call else None)
    return member is not None and member.evidence is not None and member.evidence.records
