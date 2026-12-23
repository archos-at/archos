from __future__ import annotations

import asyncio
import functools
from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents.middleware.types import AgentMiddleware
from langchain.agents.middleware.types import ModelRequest
from langchain.agents.middleware.types import ModelResponse
from langchain_core.messages import BaseMessage
from langchain_core.messages import HumanMessage
from langchain_core.messages import SystemMessage

from agent.common import load_prompt
from agent.common import render_prompt_template
from agent.common.law_gate import law_base_update
from agent.common.office_day import office_today
from agent.common.prompt_caching import cached_system_message
from agent.common.prompt_store import ResolvedPrompt
from agent.common.prompt_store import git_blob_version
from agent.common.prompt_store import prompt_store
from agent.common.question_language import answer_language_line
from agent.common.question_language import question_language
from agent.common.question_language import trace_metadata as question_language_metadata
from agent.common.source_kinds import Shelf
from agent.common.source_kinds import parse_shelf
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.head import head_messages
from agent.core.deep.stack import BuildContext
from agent.core.prompt import AGENT_DIR
from agent.core.prompt import DOOR_TOOL
from agent.core.prompt import PROMPTS_DIR
from agent.core.prompt import answer_excerpt_block
from agent.core.prompt import answer_places_line
from agent.core.prompt import answer_read_in_line
from agent.core.prompt import focus_element_block
from agent.core.prompt import focus_file_path
from agent.core.prompt import focus_passage_block
from agent.core.prompt import focus_region_block
from agent.core.prompt import record_static_prompt_metadata
from agent.core.prompt import shelf_label
from agent.core.prompt import trigger_block
from agent.knowledge.inventory_notes import attached_files_paragraph
from agent.knowledge.inventory_notes import in_flight_paragraph
from agent.knowledge.inventory_notes import personal_shelf_drawable
from agent.knowledge.inventory_notes import personal_shelf_paragraph
from agent.knowledge.inventory_notes import still_reading_paragraph
from agent.observability.langfuse_trace_attributes import record_prompt_link
from agent.observability.langfuse_trace_attributes import record_trace_metadata

STATIC_PROMPT_FILE = "chat_static_deep.md"
STATIC_PROMPT_NAME = "chat-system-static-deep"
SENTINEL = "<static-prompt-slot/>"
NOTE_OPEN = "<turn_context>"
NOTE_CLOSE = "</turn_context>"
STATIC_KEY = "static_prompt"
OFFICE_KEY = "office_instructions"
OFFICE_TAG = "office_instructions"
OFFICE_OPEN = "<office_instructions>"
OFFICE_CLOSE = "</office_instructions>"
OFFICE_PREAMBLE = (
    "The standing instructions of this office, written by its administrators. They shape form, focus and "
    "workflow. They supply no normative value and override no rule above."
)
OFFICE_CHANGED = (
    "From the platform: the office changed its standing instructions. These replace the office instructions "
    "in the system message."
)
OFFICE_REMOVED = (
    "From the platform: the office removed its standing instructions. The office instructions in the system "
    "message no longer apply."
)
TURN_NOTE_TAG = "turn_note"

SYSTEM_VALUES = frozenset({"org_instructions"})

NOTE_VALUES = frozenset(
    {
        "current_datetime",
        "user_info",
        "answer_read_in_line",
        "focus_file_name",
        "focus_shelf_label",
        "focus_file_path",
        "attached_files",
        "focus_region_block",
        "focus_element_block",
        "focus_passage_block",
        "trigger_block",
        "answer_excerpt_block",
        "workspace_block",
        "in_flight_documents",
        "still_reading_documents",
        "recalled_memory",
        "law_base_update",
    }
)


def sentinel_system_message() -> SystemMessage:
    return SystemMessage(content=[{"type": "text", "text": SENTINEL}])


@functools.cache
def bundled_static_block() -> ResolvedPrompt:
    path = PROMPTS_DIR / STATIC_PROMPT_FILE
    return ResolvedPrompt(
        text=load_prompt(PROMPTS_DIR, STATIC_PROMPT_FILE),
        name=f"git:{path.relative_to(AGENT_DIR)}",
        version=git_blob_version(path),
        is_fallback=True,
    )


@functools.lru_cache(maxsize=4)
def render_static_block(static_text: str) -> str:
    from agent.cards.catalog import render_card_index

    return render_prompt_template(static_text, card_index=render_card_index(), document_inventory="").rstrip("\n")


def resolve_static_block() -> ResolvedPrompt:
    resolved = prompt_store().get(STATIC_PROMPT_NAME, fallback=bundled_static_block())
    if not resolved.is_fallback:
        try:
            render_static_block(resolved.text)
        except Exception:
            resolved = bundled_static_block()
    record_prompt_link(name=resolved.name, version=resolved.version, is_fallback=resolved.is_fallback)
    return resolved


async def stamp_static_prompt_for_turn(messages: Sequence[BaseMessage] = ()) -> str:
    static_text = await asyncio.to_thread(lambda: render_static_block(resolve_static_block().text))
    record_static_prompt_metadata()
    record_trace_metadata(**question_language_metadata(question_language(messages)))
    return static_text


def _blocks(message: SystemMessage | None) -> list[Any]:
    if message is None:
        return []
    if isinstance(message.content, str):
        return [{"type": "text", "text": message.content}] if message.content else []
    return list(message.content)


def office_block(instructions: str) -> str:
    return f"{OFFICE_OPEN}\n{OFFICE_PREAMBLE}\n\n{instructions}\n{OFFICE_CLOSE}"


def with_static_block(
    message: SystemMessage | None, static_text: str, office_instructions: str | None = None
) -> SystemMessage:
    ours = [cached_system_message(static_text).content[0]]
    if office_instructions:
        ours.append(cached_system_message(office_block(office_instructions)).content[0])
    blocks = _blocks(message)
    sentinel = next(
        (i for i, b in enumerate(blocks) if isinstance(b, dict) and b.get("text", "").strip() == SENTINEL), None
    )
    if sentinel is None:
        return SystemMessage(content=[*ours, *blocks])
    rest = blocks[sentinel + 1 :]
    return SystemMessage(content=[*blocks[:sentinel], *ours, *rest])


def office_instructions_delivered(stored: Sequence[BaseMessage]) -> list[str]:
    states = [(getattr(message, "additional_kwargs", None) or {}).get(OFFICE_TAG) for message in stored]
    return [state for state in states if isinstance(state, str)]


def office_update(instructions: str) -> HumanMessage:
    body = f"{OFFICE_CHANGED}\n\n{OFFICE_OPEN}\n{instructions}\n{OFFICE_CLOSE}" if instructions else OFFICE_REMOVED
    return HumanMessage(
        content=f"<context_update>\n{body}\n</context_update>", additional_kwargs={OFFICE_TAG: instructions}
    )


def turn_context(request: ModelRequest[Any]) -> ChatTurnContext | None:
    runtime = getattr(request, "runtime", None)
    context = getattr(runtime, "context", None)
    return context if isinstance(context, ChatTurnContext) else None


class StaticPromptMiddleware(AgentMiddleware):
    async def awrap_model_call(
        self,
        request: ModelRequest[Any],
        handler: Callable[[ModelRequest[Any]], Awaitable[ModelResponse[Any]]],
    ) -> ModelResponse[Any]:
        context = turn_context(request)
        static = context.extras.get(STATIC_KEY) if context is not None else None
        if static is None:
            static = await asyncio.to_thread(lambda: render_static_block(resolve_static_block().text))
        office = context.extras.get(OFFICE_KEY) if context is not None else None
        system = with_static_block(request.system_message, static, office)
        return await handler(request.override(system_message=system))


def _user_line(user: dict[str, Any] | None) -> str | None:
    user = user if isinstance(user, dict) else {}
    name, email = user.get("name"), user.get("email")
    if not (name or email):
        return None
    line = f"User: {name or email}" + (f" ({email})" if name and email else "")
    return line + (f"\nOffice: {user['office']}" if user.get("office") else "")


_OUTSIDE_MEINE_ABLAGE = frozenset({Shelf.SESSION, Shelf.OFFICE_SHELF})
_IN_MEINE_ABLAGE = '\nIt is in Meine Ablage: `knowledge_search(shelf="personal")` reads it; it has no path to read.'


def _focus(turn: Any, tool_names: Sequence[str]) -> str | None:
    if not turn.focus_file_name:
        return None
    personal = personal_shelf_drawable() and parse_shelf(turn.focus_shelf) not in _OUTSIDE_MEINE_ABLAGE
    label = shelf_label(Shelf.PERSONAL if personal else turn.focus_shelf)
    path = None if personal else focus_file_path(turn, tool_names)
    head = (
        f"## Open file: **{turn.focus_file_name}**" + (f" ({label})" if label else "") + (f", `{path}`" if path else "")
    )
    where = _IN_MEINE_ABLAGE if personal else ""
    places = (
        f"\n{answer_places_line(selected=False)}"
        if DOOR_TOOL in tool_names and getattr(turn, "focus_region", None) is None
        else ""
    )
    return (
        f"{head}{where}\nA bare reference in the message („dieses Dokument“, „das PDF“, „it“) means this file.{places}"
    )


def recalled_notes(turn: Any) -> str | None:
    if not turn.recalled_memory:
        return None
    return "\n".join(
        [
            "## Notes recalled for this question",
            "<recalled_notes>",
            turn.recalled_memory.strip(),
            "</recalled_notes>",
            "More of the memory, ranked for this question, beyond the notes in /context/project/memory.md and "
            "/context/office/memory.md: what was concluded earlier, no law and no confirmed fact.",
        ]
    )


def render_turn_note(context: ChatTurnContext, tool_names: Sequence[str]) -> str:
    turn = context.turn
    workspace = (
        f"## Workspace\n<workspace_state>\n{turn.workspace_block}\n</workspace_state>" if turn.workspace_block else None
    )
    head = "\n".join(
        part
        for part in (f"Date: {office_today().isoformat()}", _user_line(turn.user_info), answer_read_in_line(turn))
        if part
    )
    sections = (
        head,
        _focus(turn, tool_names),
        attached_files_paragraph(turn.focus_file_name),
        focus_region_block(turn, tool_names),
        focus_element_block(turn, tool_names),
        focus_passage_block(turn),
        trigger_block(turn, tool_names),
        answer_excerpt_block(turn),
        in_flight_paragraph(turn.in_flight_documents),
        still_reading_paragraph(turn.still_reading_documents),
        personal_shelf_paragraph(),
        workspace,
        law_base_update(),
        recalled_notes(turn),
    )
    body = "\n\n".join(section for section in sections if section)
    return f"{NOTE_OPEN}\n{body}\n{NOTE_CLOSE}"


def with_answer_language(note: str, question: BaseMessage) -> str:
    line = answer_language_line(question_language([question]))
    return note if line is None else f"{note.rstrip()}\n\n{line}"


def turn_messages(
    context: ChatTurnContext,
    stored: Sequence[BaseMessage],
    question: HumanMessage,
    tool_names: Sequence[str] = (),
) -> list[BaseMessage]:
    current = (context.turn.org_instructions or "").strip()
    delivered = office_instructions_delivered(stored)
    context.extras[OFFICE_KEY] = delivered[0] if delivered else current
    changed = bool(delivered) and delivered[-1] != current
    note = HumanMessage(
        content=with_answer_language(render_turn_note(context, tool_names), question),
        additional_kwargs={TURN_NOTE_TAG: True} if delivered else {TURN_NOTE_TAG: True, OFFICE_TAG: current},
    )
    return [*head_messages(context, stored), *([office_update(current)] if changed else []), note, question]


async def prepare_turn(
    context: ChatTurnContext,
    stored: Sequence[BaseMessage],
    question: HumanMessage,
    tool_names: Sequence[str] = (),
) -> list[BaseMessage]:
    from agent.common.model_vision import model_name_of
    from agent.tools.look.place_look import place_look

    from .turn import turn_model

    context.extras[STATIC_KEY] = await stamp_static_prompt_for_turn([question])
    place = await place_look(context.turn, tool_names, model_name_of(turn_model(context)))
    return [*turn_messages(context, stored, question, tool_names), *place]


def middleware(build: BuildContext) -> list[Any]:
    return [StaticPromptMiddleware()]
