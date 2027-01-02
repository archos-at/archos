from __future__ import annotations

from collections.abc import Iterable
from collections.abc import Mapping
from typing import Any

from agent.common.estate_paths import PATH_ARGUMENTS
from agent.common.estate_paths import file_name_candidates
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

FILES_BROWSE = "files-browse"

FILES_BROWSE_VALUE = "how"

FILES_BROWSE_TOOL = "files_browse"

FILES_LISTING_TOOL = "list_files"

FILES_LISTING_FILTERS = ("shelf", "name_contains", "doc_class", "added_since", "sort", "topic", "offset", "limit")

PROJECT_ID = "projectId"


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
    name: str,
    *,
    step: str,
    status: str | None = None,
    corpus: str | None = None,
    source: str | None = None,
    records: bool = False,
) -> Member:
    evidence = Source(source=source, records=records) if source else None
    return _operation(name, step=step, status=status, corpus=corpus, evidence=evidence)


def _listing(name: str) -> Member:
    return _read(name, step="documents", corpus="documents", source=KNOWLEDGE_SOURCE, records=True)


def _other_projects(name: str) -> Member:
    return _operation(
        name,
        step=OTHER_PROJECTS_STEP,
        status=OPERATION_STATUS_KEYS["cross-project-search"],
        evidence=Source(source=KNOWLEDGE_SOURCE, records=True),
    )


DOOR_OPERATIONS: dict[str, Member] = {
    "knowledge-search": _read("knowledge_search", step="corpus", corpus="knowledge", source=KNOWLEDGE_SOURCE),
    "passage-read": _read("read_passage", step="reading", corpus="knowledge", source=KNOWLEDGE_SOURCE),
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

FILES_LISTING = _listing(FILES_LISTING_TOOL)

FILES_BROWSE_VALUES: dict[str, Member] = {
    "list": _listing("ls"),
    "tree": FILES_LISTING,
    "revisions": FILES_LISTING,
    "glob": _listing("glob"),
    "grep": _read("grep", step="corpus", corpus="documents", source=KNOWLEDGE_SOURCE),
    "read": _read("read_file", step="reading", corpus="documents", source=KNOWLEDGE_SOURCE),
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


def _input_of(args: Any) -> dict[str, Any]:
    given = args.get("input") if isinstance(args, dict) else None
    return given if isinstance(given, dict) else {}


def lists_by_filter(given: Mapping[str, Any]) -> bool:
    if given.get(FILES_BROWSE_VALUE) != "list":
        return False
    folder = str(given.get("path") or "").strip()
    relative = bool(folder) and not folder.startswith("/")
    return relative or any(given.get(key) is not None for key in FILES_LISTING_FILTERS)


def files_browse_member(given: Mapping[str, Any]) -> Member | None:
    how = given.get(FILES_BROWSE_VALUE)
    if not isinstance(how, str) or how not in FILES_BROWSE_VALUES:
        return None
    return FILES_LISTING if lists_by_filter(given) else FILES_BROWSE_VALUES[how]


def _document_of(path: str) -> tuple[str | None, str]:
    folder, _, leaf = path.rpartition("/")
    return folder or None, file_name_candidates(leaf)[0] if leaf else ""


def listing_arguments(given: Mapping[str, Any]) -> dict[str, Any]:
    how = given.get(FILES_BROWSE_VALUE)
    path = str(given.get("path") or "").strip() or None
    named = {key: given[key] for key in FILES_LISTING_FILTERS if given.get(key) is not None}
    if how == "revisions":
        folder, document = _document_of(path or "")
        compared = {"compare_to": given["compare_to"]} if given.get("compare_to") is not None else {}
        return {**named, "revisions_of": document, **({"folder": folder} if folder else {}), **compared}
    tree = {"view": "tree", **({"depth": given["depth"]} if given.get("depth") is not None else {})}
    return {**named, **({"folder": path} if path else {}), **(tree if how == "tree" else {})}


def door_member_of(tool_name: str, args: Any) -> Member | None:
    operation = operation_of(tool_name, args)
    if operation == FILES_BROWSE:
        return files_browse_member(_input_of(args))
    return DOOR_OPERATIONS.get(operation) if operation else None


def handle_of(tool_name: str, args: Any) -> str:
    member = door_member_of(tool_name, args)
    return member.name if member is not None else tool_name


def _as_tool_arguments(handle: str, given: dict[str, Any]) -> dict[str, Any]:
    if handle == FILES_LISTING_TOOL:
        return listing_arguments(given)
    if handle not in PATH_ARGUMENTS:
        return given
    named = {key: value for key, value in given.items() if key not in (FILES_BROWSE_VALUE, PROJECT_ID)}
    if "path" in named and PATH_ARGUMENTS[handle] != "path":
        named[PATH_ARGUMENTS[handle]] = named.pop("path")
    return named


def as_handled(call: dict[str, Any]) -> dict[str, Any]:
    args = call.get("args")
    member = door_member_of(str(call.get("name") or ""), args)
    if member is None:
        return call
    return {**call, "name": member.name, "args": _as_tool_arguments(member.name, _input_of(args))}


def door_source_ids() -> frozenset[str]:
    return frozenset(member.evidence.source for member in DOOR_OPERATIONS.values() if member.evidence is not None)


def source_of_call(tool_name: str, args: Any) -> str | None:
    member = door_member_of(tool_name, args)
    return member.evidence.source if member is not None and member.evidence is not None else None


CALL_ARGUMENTS = "call_arguments"


def _nested_call(message: Any) -> list[dict[str, Any]]:
    """The call behind a result that carries it itself: one a script or a subagent made, which no message asks for."""
    kwargs = getattr(message, "additional_kwargs", None) or {}
    if CALL_ARGUMENTS not in kwargs:
        return []
    return [{"id": message.tool_call_id, "name": message.name, "args": kwargs[CALL_ARGUMENTS]}]


def tool_calls_by_id(messages: Iterable[Any]) -> dict[str, dict[str, Any]]:
    calls = (call for message in messages for call in getattr(message, "tool_calls", None) or _nested_call(message))
    return {str(call["id"]): call for call in calls if isinstance(call, dict) and call.get("id")}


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
