from __future__ import annotations

from collections.abc import Awaitable
from collections.abc import Callable
from collections.abc import Sequence
from typing import Any
from typing import Literal
from typing import TypedDict

from langchain.agents.middleware import ModelRequest
from langchain.agents.middleware import ModelResponse
from langchain.agents.middleware import TodoListMiddleware
from langchain_core.messages import HumanMessage
from langchain_core.messages import ToolMessage
from langgraph.prebuilt.tool_node import ToolCallRequest
from langgraph.types import Command
from pydantic import BaseModel

from agent.common import turn_status
from agent.common.tool_declaration import NotASource
from agent.common.tool_declaration import Restricted
from agent.common.tool_declaration import RestrictedKind
from agent.common.tool_declaration import Scripts
from agent.common.tool_declaration import ToolDeclaration
from agent.common.tool_declaration import declare
from agent.common.turn_status import clip
from agent.common.wire_steps import TodoItem
from agent.common.wire_steps import TodosStep

WRITE_TODOS = "write_todos"
TODOS_STEP_ID = "todos"
MAX_TODOS = 30
MAX_TODO_CHARS = 200

DESCRIPTION = """\
Keep your to-do list for this request. The person sees it and watches the items get done.

Use it when the request holds three or more separate pieces of work, when the person lists several things, \
or when they ask for a plan. Skip it for one question or one piece of work, however many lookups it takes.

- Each call replaces the whole list, so send every item, the finished ones included.
- An item names a result in the person's language, in a few words: "Compare the escape routes on the upper \
floors". No tool, no search and no file path.
- Mark an item `in_progress` when you start it and `completed` as soon as its result is there, in the same round \
as your next calls. One call per round.
- Add what you discover and drop what no longer matters. An item you cannot finish stays open, and your reply \
says why.
- The list is not the answer. Write the whole reply after your last call of this tool.

This list lives only in this conversation. Work that should run by itself, later or on a schedule is a task of the \
workspace: `task-change` through `call_operation`, `act: delegate` to hand it over, `create` with a schedule."""

STILL_OPEN = "Your to-do list as it stands, from the part of this conversation you no longer see:\n{todos}"

declare(
    ToolDeclaration(
        name=WRITE_TODOS,
        nat_type=None,
        chat=True,
        evidence=NotASource("the agent's own to-do list for the request"),
        corpus=None,
        status=None,
        step=None,
        writes_project_state=False,
        needs=frozenset(),
        scripts=Scripts.NOT_CALLABLE,
        restricted=Restricted(RestrictedKind.NO_COLLECTION_CONTENT, "keeps the agent's own list; reads nothing"),
    )
)


def todos_step(todos: Sequence[dict[str, Any]]) -> TodosStep:
    named = [(" ".join(str(todo["content"]).split()), todo["status"]) for todo in todos]
    items = [TodoItem(text=clip(text, MAX_TODO_CHARS), status=status) for text, status in named if text]
    return TodosStep(id=TODOS_STEP_ID, todos=items[:MAX_TODOS])


def forgotten_todos(todos: Sequence[dict[str, Any]], messages: Sequence[Any]) -> str | None:
    if all(todo["status"] == "completed" for todo in todos):
        return None
    if any(isinstance(message, ToolMessage) and message.name == WRITE_TODOS for message in messages):
        return None
    return STILL_OPEN.format(todos="\n".join(f"- {todo['status']}: {todo['content']}" for todo in todos))


class ListedTodo(TypedDict):
    content: str
    status: Literal["pending", "in_progress", "completed"]


class ListedTodos(BaseModel):
    todos: list[ListedTodo]


class TodosMiddleware(TodoListMiddleware):
    def __init__(self) -> None:
        super().__init__(tool_description=DESCRIPTION)
        self.tools = [tool.model_copy(update={"args_schema": ListedTodos}) for tool in self.tools]

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        reminder = forgotten_todos(request.state.get("todos") or [], request.messages)
        if reminder is None:
            return await handler(request)
        return await handler(request.override(messages=[*request.messages, HumanMessage(content=reminder)]))

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        result = await handler(request)
        if request.tool_call.get("name") == WRITE_TODOS and isinstance(result, Command):
            turn_status.emit_step(todos_step(result.update["todos"]))
        return result
