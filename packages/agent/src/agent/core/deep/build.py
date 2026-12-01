from __future__ import annotations

from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from typing import Any

from deepagents import create_deep_agent
from deepagents._models import get_model_identifier
from deepagents._models import get_model_provider
from deepagents.profiles.harness.harness_profiles import GeneralPurposeSubagentProfile
from deepagents.profiles.harness.harness_profiles import HarnessProfile
from deepagents.profiles.harness.harness_profiles import _harness_profile_for_model
from deepagents.profiles.harness.harness_profiles import register_harness_profile
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import SystemMessage
from langchain_core.tools import BaseTool
from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph.state import CompiledStateGraph
from langgraph.store.base import BaseStore

from agent.common import AgentGroup
from agent.common import LLMProvider
from agent.common import LLMRole
from agent.common import get_checkpointer
from agent.common import get_langchain_llm
from agent.common.fenced_checkpointer import FencedCheckpointer
from agent.common.openrouter import PLATFORM_FIXED
from agent.common.openrouter import pin_chat_model
from agent.core.ask_user import ASK_USER
from agent.core.ask_user import deep_ask_user_tool
from agent.core.turn_tools import sorted_by_name
from agent.tools.documents.draft_store import get_draft_store
from agent.tools.documents.tools import chat_filesystem
from agent.tools.execute.turn_scope import describe_once

from .backend import ChatBackend
from .context import ChatTurnContext
from .handoff import deep_research_tool
from .stack import BuildContext
from .stack import our_middleware
from .stack import slot_middleware
from .summarization import ChatSummarization

STATIC_PROMPT_SENTINEL = "⟦archos:static-prompt⟧"
GRAPH_NAME = "shallow_research"
EVICT_TOOL_TOKENS = 12_000
MEMORY_SOURCES = ["/memory/office.md", "/memory/project.md", "/memory/me.md"]
SKILL_SOURCES = ["/skills/office/"]


class HarnessProfileChangesTheAgent(RuntimeError): ...


def sentinel_system_message() -> SystemMessage:
    return SystemMessage(content=[{"type": "text", "text": STATIC_PROMPT_SENTINEL}])


def profile_key(model: BaseChatModel) -> str:
    provider = get_model_provider(model) or ""
    identifier = get_model_identifier(model) or ""
    return f"{provider}:{identifier}" if provider and identifier else provider or identifier


def plain_profile(model: BaseChatModel) -> HarnessProfile:
    register_harness_profile(
        profile_key(model),
        HarnessProfile(general_purpose_subagent=GeneralPurposeSubagentProfile(enabled=False)),
    )
    profile = _harness_profile_for_model(model, None)
    changes = {
        "base_system_prompt": profile.base_system_prompt,
        "system_prompt_suffix": profile.system_prompt_suffix,
        "tool_description_overrides": profile.tool_description_overrides,
        "excluded_tools": profile.excluded_tools,
        "excluded_middleware": profile.excluded_middleware,
        "extra_middleware": profile.materialize_extra_middleware(),
    }
    changed = sorted(name for name, value in changes.items() if value)
    if changed:
        raise HarnessProfileChangesTheAgent(
            f"The deepagents harness profile for {profile_key(model)!r} sets {changed}; the chat agent's prompt, "
            "tools and middleware are ours alone. Register an empty profile for this model."
        )
    return profile


def slot_sources(slots: Sequence[Any], name: str, default: list[str]) -> list[str] | None:
    taken = next((m for m in slots if m.name == name), None)
    if taken is None:
        return None
    return list(getattr(taken, "sources", None) or default)


@dataclass(frozen=True)
class DeepChat:
    graph: CompiledStateGraph
    provider: LLMProvider
    tools: tuple[BaseTool, ...]
    backend: ChatBackend
    research_config: Any
    models: Mapping[str, BaseChatModel] = field(default_factory=dict)


def compose_deep_chat(
    *,
    model: BaseChatModel,
    tools: Sequence[BaseTool],
    store: BaseStore,
    checkpointer: BaseCheckpointSaver | None,
    estate: Any = None,
    research_config: Any = None,
    builder: Any = None,
    models: Mapping[str, BaseChatModel] | None = None,
) -> tuple[CompiledStateGraph, tuple[BaseTool, ...], ChatBackend]:
    plain_profile(model)
    bound = tuple(sorted_by_name(list(tools)))
    backend = ChatBackend(store=store, estate=estate)
    build = BuildContext(
        config=research_config, builder=builder, tools=bound, backend=backend, models=dict(models or {})
    )
    slots = slot_middleware(build)
    graph = create_deep_agent(
        model=model,
        tools=list(bound),
        system_prompt=sentinel_system_message(),
        middleware=[
            chat_filesystem(backend, estate, evict_tokens=EVICT_TOOL_TOKENS),
            ChatSummarization(model, backend),
            *our_middleware(build),
            *slots,
        ],
        skills=slot_sources(slots, "SkillsMiddleware", SKILL_SOURCES),
        memory=slot_sources(slots, "MemoryMiddleware", MEMORY_SOURCES),
        backend=backend,
        context_schema=ChatTurnContext,
        checkpointer=checkpointer,
        store=store,
        name=GRAPH_NAME,
    )
    return graph, bound, backend


async def build_deep_chat(config: Any, builder: Any) -> DeepChat:
    from agent.core.register import _chat_bound
    from agent.core.register import _estate_backend
    from agent.core.register import _load_tools

    research_config = builder.get_function_config("shallow_research_agent")
    llm = await get_langchain_llm(builder, research_config.llm)
    provider = LLMProvider()
    provider.set_default(llm, group=AgentGroup.RESEARCH)
    loaded = _chat_bound(await _load_tools(research_config, builder), research_config, builder)
    deep_research = deep_research_tool((await builder.get_function("deep_research_agent")).ainvoke)
    tools = describe_once([*(t for t in loaded if t.name != ASK_USER), deep_research, deep_ask_user_tool])
    models: dict[str, BaseChatModel] = {}
    if research_config.card_repair_llm:
        repair = await get_langchain_llm(builder, research_config.card_repair_llm)
        models["card_repair"] = pin_chat_model(repair, PLATFORM_FIXED)
    if research_config.claim_judge_llm:
        models["claim_judge"] = await get_langchain_llm(builder, research_config.claim_judge_llm)
    graph, bound, backend = compose_deep_chat(
        model=provider.get(LLMRole.RESEARCHER),
        models=models,
        tools=tools,
        store=await get_draft_store(),
        checkpointer=FencedCheckpointer(await get_checkpointer(config.checkpoint_db)),
        estate=_estate_backend(research_config, builder),
        research_config=research_config,
        builder=builder,
    )
    return DeepChat(
        graph=graph, provider=provider, tools=bound, backend=backend, research_config=research_config, models=models
    )
