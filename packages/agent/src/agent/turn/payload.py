from dataclasses import dataclass
from typing import Literal
from typing import NamedTuple
from uuid import UUID

from agent.common import parse_data_sources
from agent.common.answer_read_in import AnswerReadIn
from agent.common.client_tools import set_turn_client_tools
from agent.common.focus_file import get_focused_file_name
from agent.common.focus_file import get_focused_shelf
from agent.common.focus_file import set_turn_intent
from agent.common.reasoning_settings import set_turn_reasoning_effort
from agent.common.turn_decision import FocusBox
from agent.common.turn_decision import TurnFocus
from agent.common.wire_v2 import FocusElement
from agent.common.wire_v2 import FocusPassage
from agent.common.wire_v2 import FocusRegion
from agent.common.wire_v2 import TurnTrigger
from agent.common.wire_v2 import UserMessage


@dataclass(frozen=True)
class SubjectVersion:
    document_id: str | None = None
    version_id: str | None = None
    state: str | None = None

    @property
    def is_open(self) -> bool:
        return bool(self.document_id) and bool(self.version_id) and self.state in _OPEN_VERSION_STATES


_OPEN_VERSION_STATES = frozenset({"draft", "in_review", "changes_requested"})


TurnSurface = Literal["chat", "document_question", "annotation_thread"]


def _guid(value: str | None) -> str | None:
    try:
        return str(UUID(value)) if value else None
    except ValueError:
        return None


def turn_focus(subject: SubjectVersion, region: FocusRegion | None) -> TurnFocus | None:
    document_id = _guid(subject.document_id)
    if document_id is None:
        return None
    box = None
    if region is not None and 0 < region.w <= 1 and 0 < region.h <= 1:
        box = FocusBox(page=region.page, x=region.x, y=region.y, w=region.w, h=region.h)
    return TurnFocus(document_id=document_id, version_id=_guid(subject.version_id), region=box)


def reply_thread_of(message: UserMessage) -> str | None:
    if not message.reply_in_thread:
        return None
    region, trigger = message.focus_region, message.trigger
    return (region.annotation_id if region else None) or (trigger.annotation_id if trigger else None)


def thread_reply_requested(message: UserMessage) -> bool:
    return reply_thread_of(message) is not None


def turn_surface(pointed: FocusRegion | FocusElement | FocusPassage | None, *, reply_in_thread: bool) -> TurnSurface:
    if reply_in_thread:
        return "annotation_thread"
    return "document_question" if pointed is not None else "chat"


class TurnInputs(NamedTuple):
    query_text: str
    data_sources: list[str] | None
    focus_file_name: str | None
    focus_shelf: str | None
    subject: SubjectVersion = SubjectVersion()
    focus_region: FocusRegion | None = None
    reply_in_thread: bool = False
    trigger: TurnTrigger | None = None
    author_name: str | None = None
    answer_excerpt: str | None = None
    beside_file_name: str | None = None
    beside_document_id: str | None = None

    @property
    def decision_focus(self) -> TurnFocus | None:
        return turn_focus(self.subject, self.focus_region)

    focus_element: FocusElement | None = None
    focus_passage: FocusPassage | None = None
    answer_read_in: AnswerReadIn | None = None
    asked_on_computer: str | None = None

    @property
    def surface(self) -> TurnSurface:
        return turn_surface(
            self.focus_region or self.focus_element or self.focus_passage, reply_in_thread=self.reply_in_thread
        )


def extract_turn_inputs(request: UserMessage | str) -> TurnInputs:
    if isinstance(request, str):
        set_turn_intent()
        set_turn_reasoning_effort(None)
        set_turn_client_tools(None)
        return TurnInputs(request.strip(), None, None, None)
    if not isinstance(request, UserMessage):
        raise TypeError(f"A turn is asked with a v2 user_message or a plain question, not a {type(request).__name__}")
    set_turn_intent(
        file_name=request.focus_file_name,
        shelf=request.focus_shelf,
        source_preset=request.source_preset,
        document_id=request.focus_document_id,
    )
    set_turn_reasoning_effort(request.reasoning_effort)
    set_turn_client_tools(request.client_tools)
    subject = SubjectVersion(request.focus_document_id, request.focus_version_id, request.focus_version_state)
    return TurnInputs(
        request.text.strip(),
        parse_data_sources(request.data_sources),
        get_focused_file_name(),
        get_focused_shelf(),
        subject,
        request.focus_region,
        thread_reply_requested(request),
        request.trigger,
        (request.author_name or "").strip() or None,
        (request.answer_excerpt or "").strip() or None,
        (request.beside_file_name or "").strip() or None,
        (request.beside_document_id or "").strip() or None,
        request.focus_element if request.focus_region is None else None,
        request.focus_passage if request.focus_region is None and request.focus_element is None else None,
        request.answer_read_in,
        request.asked_on_computer,
    )
