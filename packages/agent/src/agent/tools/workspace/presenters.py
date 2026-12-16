from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from agent import project_context
from agent.common.action_rows import ActionRow
from agent.common.merged_routes import route_of
from agent.common.steering import hold_for_steer
from agent.common.tool_declaration import Source
from agent.common.turn_status import record_lane_hit
from agent.knowledge import files_door
from agent.knowledge import search_door
from agent.knowledge.law_lookup import door as law_door
from agent.memory import notes as memory_notes
from agent.memory import presenting as memory
from agent.memory import scoped_notes

from .. import door_records
from ..bim import model_query
from ..canvas import writes as canvas_writes
from ..canvas import written as canvas_written
from ..cross_project import presenter as cross_project
from ..documents import filing_door
from ..execute.tool_data import WORKSPACE_ABOUT
from ..execute.tool_data import ToolData
from ..execute.tool_data import keep_tool_data
from ..measuring_rows import drawing_row
from ..measuring_rows import dxf_row
from ..measuring_rows import ifc_row
from ..measuring_rows import look_row
from ..measuring_rows import search_row
from .cards import REVISION_COMPARE_OPERATION
from .cards import emit_operation_proposal_card
from .cards import emit_revision_compare_card
from .cards import emit_task_card
from .cards import proposal_from
from .client import ToolResult

WORKSPACE_SHELF = "workspace"

TASK_DELEGATE_OPERATION = "task-delegate"

hold_for_steer(memory_notes.MEMORY_NOTE, TASK_DELEGATE_OPERATION)

TASK_GOAL_MAX_CHARS = 500

_PROPOSED_WITHOUT_CARD = " The card could not be shown in this run; the proposal waits in the person's inbox."


class PresenterRefusal(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


Prepare = Callable[[dict[str, Any]], Awaitable[dict[str, Any]]]
Present = Callable[[ToolResult, dict[str, Any], dict[str, Any]], Awaitable[str]]
ShowCard = Callable[[ToolResult, dict[str, Any], str, dict[str, Any]], str]
Schema = Callable[[dict[str, Any]], dict[str, Any]]
Row = Callable[[dict[str, Any]], ActionRow]


@dataclass(frozen=True)
class Presenter:
    prepare: Prepare
    present: Present
    schema: Schema | None = None
    evidence: Source | None = None
    description: str | None = None
    row: Row | None = None


async def _as_asked(arguments: dict[str, Any]) -> dict[str, Any]:
    return arguments


def _show_proposal(
    structured: dict[str, Any] | None, arguments: dict[str, Any], text: str, outcome: dict[str, Any]
) -> str:
    proposal = proposal_from(structured)
    if proposal is None:
        return text
    shown = emit_operation_proposal_card(proposal, arguments.get("input"))
    outcome.update({"proposed": proposal.operation, "card": shown})
    text = f"{text} Proposal {proposal.proposal_id}: {proposal.summary.rstrip('.')}."
    return text if shown else text + _PROPOSED_WITHOUT_CARD


def _record_read(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> None:
    if "proposed" in outcome or result.is_error:
        return
    operation = str(arguments.get("name") or "").strip()
    if operation:
        record_lane_hit(route_of(operation, arguments.get("input")), shelf=WORKSPACE_SHELF)


async def _hand_over_read(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    structured = result.structured
    operation = str(arguments.get("name") or "").strip()
    if "proposed" in outcome or result.is_error or not structured or not operation:
        return ""
    return await keep_tool_data(
        ToolData(
            tool="workspace",
            operation=operation,
            about=WORKSPACE_ABOUT.get(route_of(operation, arguments.get("input")), operation),
            content=structured,
            provenance="As the workspace answered the operation for the signed-in person; nothing was computed.",
        )
    )


def _no_card(_result: ToolResult, _arguments: dict[str, Any], text: str, _outcome: dict[str, Any]) -> str:
    return text


def _comparison_card(result: ToolResult, arguments: dict[str, Any], text: str, outcome: dict[str, Any]) -> str:
    number = emit_revision_compare_card(result.structured, arguments.get("input"))
    outcome["compare_card"] = number
    if number is None:
        return text
    return f"{text}\n\nThe person sees both pages side by side, the changes boxed: [[card:{number}]]."


def _presenting(show_card: ShowCard) -> Present:
    async def present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
        text = _show_proposal(result.structured, arguments, result.text, outcome)
        text = show_card(result, arguments, text, outcome)
        _record_read(result, arguments, outcome)
        handed = await _hand_over_read(result, arguments, outcome)
        return f"{text}\n\n{handed}" if handed else text

    return present


_NO_PROJECT = (
    "Error: There is no project in this conversation, so there is no task that could belong to a "
    "project. Nothing was created. Do not retry."
)

_OTHER_PROJECT = (
    "Error: A task belongs to the project of this conversation, and the call names another one. "
    "Nothing was created. Do not retry."
)

_NOT_ACCEPTED = "tell the user that the task was not accepted."

_NO_GOAL = "Error: A task needs a description of what is to be done. Nothing was created."

_QUEUED = (
    "The task is created and running; it is NOT done. Say in one sentence that you are "
    "taking care of it and will get back — do not claim the result is already available."
)

_SCHEDULED = (
    "The task is created as a recurring schedule; the first run starts at the given "
    "time, not now. Say in one sentence that the schedule is set and when it first "
    "runs — do not claim anything is already done."
)


async def _delegate_prepare(arguments: dict[str, Any]) -> dict[str, Any]:
    project_id = project_context.get_project_id_from_context()
    if not project_id:
        raise PresenterRefusal(_NO_PROJECT)
    given = arguments.get("input") or {}
    params = given.get("params") or {}
    named = str(params.get("id") or "").strip()
    if named and named != project_id:
        raise PresenterRefusal(_OTHER_PROJECT)
    body = given.get("body") or {}
    goal = " ".join(str(body.get("goal") or "").split())[:TASK_GOAL_MAX_CHARS]
    if not goal:
        raise PresenterRefusal(_NO_GOAL)
    prepared = {**given, "params": {"id": project_id}, "body": {**body, "goal": goal}}
    return {**arguments, "input": prepared}


async def _delegate_present(result: ToolResult, arguments: dict[str, Any], outcome: dict[str, Any]) -> str:
    body = (arguments.get("input") or {}).get("body") or {}
    goal, kind = str(body.get("goal") or ""), str(body.get("kind") or "")
    if result.is_error or not isinstance(result.structured, dict) or not result.structured.get("taskId"):
        return f"Error creating the task: {result.text}. Nothing was created; " + _NOT_ACCEPTED
    created = result.structured
    outcome["card"] = emit_task_card(created, goal=goal, kind=kind)
    title = str(created.get("title") or goal)
    if created.get("scheduled"):
        next_run = str(created.get("nextRunAt") or "").strip()
        first_run = f" The first run is planned for {next_run}." if next_run else ""
        return f"Schedule created: „{title}“.{first_run} {_SCHEDULED}"
    return f"Task created: „{title}“. {_QUEUED}"


IFC_MEASURE = "ifc-measure"

DXF_MEASURE = "dxf-measure"

DRAWING_MEASURE = "drawing-measure"

DOCUMENT_LOOK = "document-look"

DEFAULT = Presenter(prepare=_as_asked, present=_presenting(_no_card))

PRESENTERS: dict[str, Presenter] = {
    memory_notes.MEMORY_NOTE: Presenter(
        prepare=scoped_notes.prepare_note, present=scoped_notes.present_note, schema=scoped_notes.without_project_id
    ),
    memory_notes.FORGET_PERSONAL_NOTE: Presenter(prepare=memory.prepare_forget, present=memory.present_forget),
    REVISION_COMPARE_OPERATION: Presenter(prepare=_as_asked, present=_presenting(_comparison_card)),
    TASK_DELEGATE_OPERATION: Presenter(prepare=_delegate_prepare, present=_delegate_present),
    filing_door.DRAFT_FILE_OPERATION: Presenter(
        prepare=filing_door.prepare, present=filing_door.present, schema=filing_door.without_params
    ),
    model_query.BIM_MODEL_QUERY: Presenter(
        prepare=model_query.prepare,
        present=model_query.present,
        schema=model_query.model_schema,
        description=model_query.DESCRIPTION,
    ),
    canvas_writes.CREATE: Presenter(
        prepare=canvas_writes.prepare_create,
        present=canvas_written.present_create,
        schema=canvas_writes.create_schema,
        description=canvas_writes.CREATE_DESCRIPTION,
    ),
    canvas_writes.CREATE_MANY: Presenter(
        prepare=canvas_writes.prepare_create_many, present=canvas_written.present_create_many
    ),
    canvas_writes.UPDATE: Presenter(prepare=canvas_writes.prepare_update, present=canvas_written.present_update),
    canvas_writes.DELETE: Presenter(prepare=canvas_writes.prepare_delete, present=canvas_written.present_delete),
    canvas_writes.REPLY: Presenter(prepare=canvas_writes.prepare_reply, present=canvas_written.present_reply),
    cross_project.CROSS_PROJECT_SEARCH: Presenter(
        prepare=cross_project.prepare_search,
        present=cross_project.present_lookup,
        schema=cross_project.without_order,
        evidence=cross_project.LOOKUP_EVIDENCE,
        description=cross_project.SEARCH_DESCRIPTION,
    ),
    cross_project.CROSS_PROJECT_PROJECTS: Presenter(
        prepare=cross_project.prepare_lookup,
        present=cross_project.present_lookup,
        evidence=cross_project.LOOKUP_EVIDENCE,
    ),
    cross_project.CROSS_PROJECT_BRIEF: Presenter(
        prepare=cross_project.prepare_lookup,
        present=cross_project.present_lookup,
        evidence=cross_project.LOOKUP_EVIDENCE,
        description=cross_project.BRIEF_DESCRIPTION,
    ),
    IFC_MEASURE: Presenter(
        prepare=_as_asked, present=door_records.present, row=ifc_row, schema=door_records.in_the_turns_project
    ),
    DXF_MEASURE: Presenter(
        prepare=_as_asked, present=door_records.present, row=dxf_row, schema=door_records.in_the_turns_project
    ),
    search_door.KNOWLEDGE_SEARCH_OPERATION: Presenter(
        prepare=search_door.with_every_excerpt,
        present=search_door.present,
        row=search_row,
        schema=door_records.in_the_turns_project,
        evidence=search_door.EVIDENCE,
    ),
    files_door.FILES_BROWSE_OPERATION: Presenter(
        prepare=law_door.without_conclusion,
        present=files_door.present_files,
        row=files_door.files_row,
        schema=files_door.read_schema,
        evidence=files_door.EVIDENCE,
    ),
    files_door.PASSAGE_READ_OPERATION: Presenter(
        prepare=law_door.without_conclusion,
        present=files_door.present_passage,
        row=files_door.passage_row,
        schema=files_door.read_schema,
        evidence=files_door.EVIDENCE,
    ),
    DOCUMENT_LOOK: Presenter(
        prepare=_as_asked, present=door_records.present, row=look_row, schema=door_records.in_the_turns_project
    ),
    DRAWING_MEASURE: Presenter(
        prepare=_as_asked, present=door_records.present, row=drawing_row, schema=door_records.in_the_turns_project
    ),
    law_door.LAW_LOOKUP_OPERATION: Presenter(
        prepare=law_door.without_conclusion,
        present=law_door.present,
        schema=law_door.with_conclusion,
        evidence=law_door.EVIDENCE,
        row=law_door.law_row,
    ),
}


def presenter_for(operation: str) -> Presenter:
    return PRESENTERS.get(operation, DEFAULT)


def has_presenter(operation: str) -> bool:
    return operation in PRESENTERS
