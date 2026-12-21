from typing import Annotated
from typing import Any
from typing import Literal

from langchain_core.messages import AnyMessage
from langgraph.graph.message import add_messages
from pydantic import BaseModel

from agent.common.wire_v2 import FocusElement
from agent.common.wire_v2 import FocusPassage
from agent.common.wire_v2 import FocusRegion
from agent.common.wire_v2 import TurnTrigger
from agent.knowledge import AvailableDocument

from ..markers import Gate
from ..markers import inline_gates

ObservedRouting = Literal["meta", "shallow"]


class ResearchAgentState(BaseModel):
    messages: Annotated[list[AnyMessage], add_messages]
    data_sources: list[str] | None = None
    user_info: dict[str, Any] | None = None
    available_documents: list[AvailableDocument] | None = None
    in_flight_documents: list[str] | None = None
    tasks_allowed: bool = True
    licensed_text_allowed: bool = False
    confined: bool = False
    retrieval_round: int = 0
    retrieval_rounds: list[dict[str, Any]] = []
    project_context: str | None = None
    platform_lessons: str | None = None
    org_instructions: str | None = None
    reference_projects: str | None = None
    workspace_block: str | None = None
    focus_file_name: str | None = None
    focus_shelf: str | None = None
    focus_region: FocusRegion | None = None
    focus_element: FocusElement | None = None
    focus_passage: FocusPassage | None = None
    reply_in_thread: bool = False
    trigger: TurnTrigger | None = None
    answer_excerpt: str | None = None
    source_lookup_attempted: bool = False
    answer_citation_grounded: bool = False
    answer_quotes_verified: bool = True
    answer_law_unsettled: bool = False
    answer_measurement_grounded: bool = False
    confidence_pending: bool = False
    answer_lookup_found_nothing: bool = False
    answer_rests_on_records: bool = False
    answer_meta: dict[str, Any] | None = None
    verified_sources: list[dict[str, Any]] | None = None
    read_sources: list[dict[str, Any]] | None = None
    retrieval_ledger: list[dict[str, Any]] | None = None
    quote_stamps: list[dict[str, Any]] | None = None
    skills_activated: list[str] | None = None
    skills_applied: list[str] | None = None
    skills_hidden: list[str] | None = None
    reasoning_effort: str | None = None
    research_truncated: bool | None = None
    citations_removed: dict[str, Any] | None = None

    @property
    def observed_routing(self) -> ObservedRouting:
        return "shallow" if self.source_lookup_attempted else "meta"

    @property
    def confidence_gates(self) -> tuple[Gate, ...]:
        return inline_gates(
            quotes_verified=self.answer_quotes_verified,
            citation_grounded=self.answer_citation_grounded,
            law_unsettled=self.answer_law_unsettled,
        )
