from typing import Annotated
from typing import Any
from typing import Literal

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages
from pydantic import BaseModel

from agent.common.answer_read_in import AnswerReadIn
from agent.common.wire_v2 import FocusElement
from agent.common.wire_v2 import FocusPassage
from agent.common.wire_v2 import FocusRegion
from agent.common.wire_v2 import TurnTrigger
from agent.knowledge import AvailableDocument

RoutingDecision = Literal["meta", "shallow", "deep", "error"]


class ConversationState(BaseModel):
    messages: Annotated[list[AnyMessage], add_messages]
    user_info: dict[str, Any] | None = None
    data_sources: list[str] | None = None
    available_documents: list[AvailableDocument] | None = None
    in_flight_documents: list[str] | None = None
    still_reading_documents: list[str] | None = None
    collection_scope: list[str] | None = None
    focus_file_name: str | None = None
    focus_shelf: str | None = None
    focus_region: FocusRegion | None = None
    focus_element: FocusElement | None = None
    focus_passage: FocusPassage | None = None
    reply_in_thread: bool = False
    trigger: TurnTrigger | None = None
    answer_excerpt: str | None = None
    beside_file_name: str | None = None
    beside_document_id: str | None = None
    answer_read_in: AnswerReadIn | None = None
    tasks_allowed: bool = True
    licensed_text_allowed: bool = False
    confined: bool = False
    project_context: str | None = None
    project_memory: str | None = None
    office_memory: str | None = None
    recalled_memory: str | None = None
    proposal_decisions: str | None = None
    review_decisions: str | None = None
    folder_descriptions: str | None = None
    office_folder_descriptions: str | None = None
    office_standards: str | None = None
    context_unavailable: list[str] | None = None
    platform_lessons: str | None = None
    org_instructions: str | None = None
    reference_projects: str | None = None
    workspace_block: str | None = None
    open_model_help: str | None = None
    run_id: str | None = None
    run_message_id: str | None = None
    verified_sources: list[dict[str, Any]] | None = None
    read_sources: list[dict[str, Any]] | None = None
    retrieval_ledger: list[dict[str, Any]] | None = None
    quote_stamps: list[dict[str, Any]] | None = None
    confidence_pending: bool = False
    lookup_found_nothing: bool = False
    reasoning_effort: str | None = None
    pending_interaction: dict[str, Any] | None = None
    routing_decision: RoutingDecision | None = None
    escalation_reason: str | None = None
    answer_confidence_reason: str | None = None
    citations_removed: dict[str, Any] | None = None
    answer_meta: dict[str, Any] | None = None
    research_truncated: bool | None = None
    job_admission_rejected: bool | None = None
    retry_after_seconds: int | None = None
    skills_activated: list[str] | None = None
    skills_hidden: list[str] | None = None
