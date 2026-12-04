from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from langchain.agents import create_agent
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage
from langchain_core.messages import HumanMessage
from langgraph.checkpoint.memory import InMemorySaver

from agent.citations.registry import SourceRegistry
from agent.citations.session import begin_turn_capture
from agent.citations.session import end_turn_capture
from agent.citations.session import reset_session_registry
from agent.citations.session import set_session_registry
from agent.common.grounding_block import begin_grounding_capture
from agent.common.grounding_block import end_grounding_capture
from agent.common.turn_status import begin_lane_capture
from agent.common.turn_status import end_lane_capture
from agent.core.deep.middleware.grounding import GroundingMiddleware
from agent.core.deep.middleware.grounding import begin_full_results
from agent.core.deep.middleware.grounding import end_full_results
from agent.core.deep.middleware.settle import AnswerSettleMiddleware
from agent.core.deep.middleware.settle import SettleModels
from agent.tools.bim.measurement_sources import begin_measurement_capture
from agent.tools.bim.measurement_sources import end_measurement_capture


class ScriptedModel(GenericFakeChatModel):
    def bind_tools(self, tools: Any, **kwargs: Any) -> ScriptedModel:
        return self


@dataclass
class DeepTurn:
    messages: list[Any]
    answer_result: dict[str, Any] | None
    registry: SourceRegistry

    @property
    def answer(self) -> str:
        return str(self.messages[-1].content)


async def run_deep_turn(
    script: Sequence[AIMessage],
    tools: Sequence[Any],
    *,
    question: str = "Frage?",
    models: SettleModels | None = None,
    outer: Sequence[Any] = (),
    inner: Sequence[Any] = (),
    registry: SourceRegistry | None = None,
    context: Any = None,
    licensed_text: bool = False,
    saver: InMemorySaver | None = None,
    callbacks: Sequence[Any] = (),
    grounding: GroundingMiddleware | None = None,
) -> DeepTurn:
    model = ScriptedModel(messages=iter(list(script)))
    graph = create_agent(
        model,
        tools=list(tools),
        middleware=[*outer, grounding or GroundingMiddleware(), *inner, AnswerSettleMiddleware(tools, models)],
        checkpointer=saver if saver is not None else InMemorySaver(),
    )
    registry = registry if registry is not None else SourceRegistry()
    config = {"configurable": {"thread_id": "t"}, "callbacks": list(callbacks)}
    token = set_session_registry(registry)
    turn = begin_turn_capture()
    measured = begin_measurement_capture()
    lanes = begin_lane_capture()
    full = begin_full_results()
    grounding_capture = begin_grounding_capture(licensed_text=licensed_text)
    try:
        await graph.ainvoke({"messages": [HumanMessage(question)]}, config=config, context=context)
        values = (await graph.aget_state(config)).values
    finally:
        end_grounding_capture(grounding_capture)
        end_full_results(full)
        end_lane_capture(lanes)
        end_measurement_capture(measured)
        end_turn_capture(turn)
        reset_session_registry(token)
    return DeepTurn(list(values["messages"]), values.get("answer_result"), registry)


def tool_call(name: str, args: dict[str, Any], call_id: str = "1") -> AIMessage:
    return AIMessage(content="", tool_calls=[{"name": name, "args": args, "id": call_id}])


KB_SOURCE = {
    "id": "base_corpus",
    "name": "OIB Knowledge",
    "description": "Search the internal OIB knowledge base.",
    "tools": ["knowledge_search"],
}

KB_PASSAGE = "Die lichte Durchgangshoehe von Treppen muss mindestens 2,10 m betragen."

KB_RESULT = (
    "Found 1 relevant document(s):\n\n"
    "--- Result 1 ---\n"
    "Source: OIB-330.pdf\n"
    "Collection: base_corpus\n"
    "Page: 12\n"
    "Citation: OIB-330.pdf, p.12\n"
    "Content Type: text\n"
    "Relevance Score: 0.88\n"
    "\n"
    f"{KB_PASSAGE}\n"
    "\n"
    "## Trace-Lanes\n"
    '{"lanes":[]}\n'
)


async def settle(markdown: str, registry: SourceRegistry, *, turn: Sequence[Any] = (), patch: Any = None):
    from agent.core.deep.middleware.settle import settle_answer

    messages = [HumanMessage("?"), *turn, AIMessage(markdown)]
    return await settle_answer(messages, len(messages) - 1, registry=registry, tools=[], patch=patch)
