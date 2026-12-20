from __future__ import annotations

from collections.abc import Callable
from collections.abc import Sequence
from typing import Any

from langchain_core.callbacks import CallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import BaseMessage
from langchain_core.outputs import ChatGeneration
from langchain_core.outputs import ChatResult
from pydantic import ConfigDict
from pydantic import Field

Reply = AIMessage | Callable[[list[BaseMessage]], AIMessage]


class ScriptedChatModel(BaseChatModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    script: list[Any] = Field(default_factory=list)
    model_name: str = "scripted/chat"
    calls: list[dict[str, Any]] = Field(default_factory=list)
    on_call: Callable[[list[BaseMessage]], None] | None = None

    @property
    def _llm_type(self) -> str:
        return "scripted"

    def bind_tools(self, tools: Sequence[Any], **kwargs: Any) -> Any:
        names = [getattr(tool, "name", None) or tool.get("name") for tool in tools]
        return self.bind(bound_tools=names, **kwargs)

    def _generate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: CallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        self.calls.append({"messages": list(messages), **kwargs})
        if self.on_call is not None:
            self.on_call(messages)
        if not self.script:
            raise AssertionError("the script ran out: the model was called more often than scripted")
        reply = self.script[0] if callable(self.script[0]) and len(self.script) == 1 else self.script.pop(0)
        message = reply(messages) if callable(reply) else reply
        message = message.model_copy(update={"id": f"ai-{len(self.calls)}"})
        return ChatResult(generations=[ChatGeneration(message=message)])


def call(name: str, call_id: str, **args: Any) -> dict[str, Any]:
    return {"name": name, "args": args, "id": call_id, "type": "tool_call"}


def batch(*calls: dict[str, Any], thought: str = "") -> AIMessage:
    return AIMessage(content=thought, tool_calls=list(calls))
