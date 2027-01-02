from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain_core.tools import StructuredTool
from langgraph.prebuilt.tool_node import ToolRuntime
from pydantic import BaseModel
from pydantic import ConfigDict
from pydantic import Field

from agent.common import content_to_text
from agent.common.message_utils import turn_question
from agent.common.retrieval_settings import get_retrieval_setting
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.tool_facts import facts_of
from agent.common.tool_facts import noted_facts
from agent.core.answer_pipeline import this_turn
from agent.core.deep.context import ChatTurnContext
from agent.core.deep.subagents import Assignment
from agent.core.deep.subagents import Report
from agent.core.deep.subagents import run_subagents

from .grounding import keep_delegated

DELEGATE = "delegate"
SETTING = "chat.subagents"
MIN_ASSIGNMENTS = 2
MAX_ASSIGNMENTS = 4
MAX_DELEGATIONS_PER_TURN = 2

DESCRIPTION = f"""\
Hand {MIN_ASSIGNMENTS} to {MAX_ASSIGNMENTS} separate parts of a request to subagents that look into them at the same \
time. Their reports come back together, as the result of this call.

Use it when the request splits into parts that each need several lookups of their own and none needs what another \
finds: one subject each when a building is checked against several requirements, one document each when long documents \
are compared, one project each when a question runs over several. Do not use it for one question, for lookups you can \
make yourself in one or two rounds, or where one part decides what the next has to look for: each subagent costs \
about as much as an answer of its own.

- `title`: the part in a few words of the person's language ("Brandabschnitte"). The person sees it while the \
subagent works.
- `brief`: what to find out, where to look first, what belongs to another subagent, and what the report must hold. A \
subagent knows the project facts and the person's newest message, and nothing else of this conversation: name the \
documents, values and decisions it needs.

Subagents only read. They change nothing and ask nobody. A passage id in a report is valid in your answer as if you \
had read the passage yourself. The answer stays yours: settle what the reports contradict, and do not look up again \
what they settled. At most {MAX_DELEGATIONS_PER_TURN} calls per request.

Work that should run later or on a schedule is a task of the workspace, `task-change` through `call_operation`."""

SPENT = (
    f"Not run: subagents were started {MAX_DELEGATIONS_PER_TURN} times for this request already. Look into the rest "
    "yourself."
)

declare(
    ToolDeclaration(
        name=DELEGATE,
        nat_type=None,
        chat=True,
        evidence=NotASource("hands work to subagents; what they read is captured where they read it"),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.NOT_CALLABLE,
        restricted=Restricted(
            RestrictedKind.REPORTS,
            "packages/agent/tests/core/deep/test_subagents.py::test_what_a_subagent_read_is_evidence_of_the_answer",
        ),
    )
)


class AssignedPart(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(min_length=1, description="The part in a few words of the person's language.")
    brief: str = Field(min_length=1, description="What to find out, where to look, and what the report must hold.")


class Delegated(BaseModel):
    assignments: list[AssignedPart] = Field(min_length=MIN_ASSIGNMENTS, max_length=MAX_ASSIGNMENTS)


def subagents_enabled() -> bool:
    return get_retrieval_setting(SETTING, 0) == 1


def delegations(messages: Sequence[Any]) -> list[str]:
    calls = (call for message in this_turn(messages) for call in getattr(message, "tool_calls", None) or ())
    return [str(call.get("id") or "") for call in calls if call.get("name") == DELEGATE]


def _told(report: Report) -> str:
    return "".join(f"(The person wrote to this subagent: {note})\n" for note in report.notes)


def rendered(reports: Sequence[Report]) -> str:
    return "\n\n".join(f"## {report.assignment.title}\n{_told(report)}{report.text}" for report in reports)


def _note_what_was_read(read: Sequence[Any]) -> None:
    noted = noted_facts()
    for facts in map(facts_of, read):
        noted.measured = noted.measured or facts.measured
        noted.collections.extend(facts.collections)


def delegate_tool(graph: Any) -> StructuredTool:
    async def delegate(assignments: list[AssignedPart], runtime: ToolRuntime) -> str:
        messages = list(runtime.state.get("messages") or [])
        call_id = str(runtime.tool_call_id or "")
        if call_id in delegations(messages)[MAX_DELEGATIONS_PER_TURN:]:
            return SPENT
        question = turn_question(messages)
        parts = [Assignment(part.title, part.brief) for part in assignments]
        asked = content_to_text(question.content) if question is not None else ""
        reports = await run_subagents(graph, runtime.context, asked, parts)
        read = [message for report in reports for message in report.read]
        keep_delegated(call_id, read)
        _note_what_was_read(read)
        return rendered(reports)

    return StructuredTool.from_function(
        coroutine=delegate, name=DELEGATE, description=DESCRIPTION, args_schema=Delegated
    )


class DelegateMiddleware(AgentMiddleware[Any, ChatTurnContext]):
    def __init__(self, graph: Any) -> None:
        super().__init__()
        self.tools = [delegate_tool(graph)]

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        if subagents_enabled():
            return await handler(request)
        offered = [tool for tool in request.tools if getattr(tool, "name", None) != DELEGATE]
        return await handler(request.override(tools=offered))
