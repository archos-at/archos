import asyncio
import logging
from typing import Any

from pydantic import Field
from pydantic import field_validator

from agent.common import get_all_tool_refs
from agent.common import validate_tool_availability
from agent.common.agent_tools import load_agent_tools
from agent.common.tool_declaration import chat_tool_refs
from agent.project_context import RequestContext
from agent.skills import SkillResolver
from agent.skills import SkillRuntime
from nat.plugin_api import Builder
from nat.plugin_api import FunctionBaseConfig
from nat.plugin_api import FunctionGroupRef
from nat.plugin_api import FunctionInfo
from nat.plugin_api import FunctionRef
from nat.plugin_api import LLMFrameworkEnum
from nat.plugin_api import LLMRef
from nat.plugin_api import register_function

logger = logging.getLogger(__name__)

_RESEARCH_TYPE = "research"

NOT_A_TURN = (
    "shallow_research_agent holds the chat agent's configuration; a turn runs through chat_deepresearcher_agent, "
    "which builds the deep graph from it (core/deep/build.py)."
)


class ResearchAgentConfig(FunctionBaseConfig, name="research_agent"):
    llm: LLMRef = Field(..., description="LLM to use")
    tools: list[FunctionRef | FunctionGroupRef] = Field(
        default_factory=chat_tool_refs,
        description=(
            "The tools and tool groups the chat binds. Unset: every tool declared for the chat "
            "(`ToolDeclaration.chat`, read from `common/tool_declarations.json`)."
        ),
    )
    exclude_tools: list[str] = Field(
        default_factory=list,
        description="Tool names to exclude when inheriting from registry.",
    )
    max_input_tokens_per_turn: int = Field(
        default=600_000,
        description=(
            "Cumulative UNCACHED input tokens one turn may spend before synthesis is forced, read off the "
            "cost tracker that already meters every call. The bound that protects the person paying, "
            "since rounds no longer do: a round is one decision however many calls it fans out into. "
            "A cached read costs a tenth and grows with every round of a long turn, so counting it "
            "would stop a deep turn on tokens nobody pays for. Sized well above the worst turn measured "
            "(~289k prompt tokens over eight calls, cached included): this bound stops a runaway. "
            "0 disables it."
        ),
    )
    max_tool_calls_per_turn: int = Field(
        default=120,
        description=(
            "How many tool calls one turn may run (langchain's ToolCallLimitMiddleware). A call past it is "
            "answered with an error saying the limit is reached, and the model answers from what it has: a "
            "runaway guard far above any turn measured, beside `max_input_tokens_per_turn`."
        ),
    )
    repair_pass: bool = Field(
        default=True,
        description=(
            "Correct a quotation no retrieved passage holds verbatim, when one passage comes close: "
            "the small `card_repair_llm` returns that passage's own wording and only the text "
            "between the quotation marks is replaced, then re-verified (ADR-0067). Off, or without "
            "`card_repair_llm`, ships the marker."
        ),
    )
    card_repair_llm: LLMRef | None = Field(
        default=None,
        description=(
            "The small model that fixes ONE envelope card the validator refused (`cards/repair.py`) in a "
            "few thousand tokens. Unset drops such a card, and records it, and turns off `repair_pass`."
        ),
    )
    claim_judge_llm: LLMRef | None = Field(
        default=None,
        description="Grades each answer on its turn's evidence, per turn on the follow-ups group (ADR-0139).",
    )
    verbose: bool = Field(default=False, description="Whether to enable verbose logging")
    skills_enabled: bool = Field(
        default=True,
        description=(
            "Whether agent skills are offered: the catalog in the conversation head and their SKILL.md "
            "behind `read_file` (ADR-0135). False offers no catalog and no skill read."
        ),
    )
    skill_allowlist: list[str] = Field(
        default_factory=list,
        description="Optional skill-name allowlist; empty = every resolved skill is offered.",
    )
    filesystem: FunctionRef | None = Field(
        default=None,
        description=(
            "The `knowledge_retrieval` instance whose scope the filesystem tools read the office's documents "
            "through (ADR-0133): `read_file` over /project/, /office/, /chat/ and /law/oib/ beside the drafts. "
            "Unset: the file verbs reach the conversation's drafts alone, as before."
        ),
    )

    @field_validator("filesystem", mode="before")
    @classmethod
    def _no_filesystem(cls, value: Any) -> Any:
        if isinstance(value, str) and value.strip().lower() in ("", "null", "none"):
            return None
        return value


async def _load_tools(config: ResearchAgentConfig, builder: Builder) -> list[Any]:
    tool_refs = config.tools or get_all_tool_refs()
    tools = await load_agent_tools(builder, tool_refs, config.exclude_tools)
    is_valid, _, _ = validate_tool_availability(tools, research_type=_RESEARCH_TYPE)
    if not is_valid:
        logger.warning(
            "Startup check: no tools available for research. "
            "All queries will fail until at least one tool is properly configured.",
        )
    return sorted(tools, key=lambda tool: getattr(tool, "name", "") or "")


async def _resolve_skill_runtime(config: ResearchAgentConfig) -> SkillRuntime | None:
    if not config.skills_enabled:
        return None
    resolver = SkillResolver()
    context = RequestContext.from_context()
    resolved = await asyncio.to_thread(
        resolver.resolve, context.organization_id, project_id=context.project_id, user_id=context.user_id
    )
    if config.skill_allowlist:
        allow = set(config.skill_allowlist)
        resolved = tuple(skill for skill in resolved if skill.name in allow)
    if not resolved:
        return None
    return SkillRuntime(resolved, project_id=context.project_id)


def _estate_backend(config: ResearchAgentConfig, builder: Builder) -> Any:
    if config.filesystem is None:
        return None
    from knowledge_layer.estate import EstateBackend

    return EstateBackend(builder.get_function_config(config.filesystem))


def _chat_bound(tools: list[Any], config: ResearchAgentConfig, builder: Builder) -> list[Any]:
    if config.filesystem is None:
        return tools
    from knowledge_layer.chat_binding import chat_tools

    search = builder.get_function_config(config.filesystem)
    return chat_tools(
        tools,
        top_k=int(getattr(search, "top_k", 5)),
        max_per_document=int(getattr(search, "max_chunks_per_document", 0)),
    )


@register_function(config_type=ResearchAgentConfig, framework_wrappers=[LLMFrameworkEnum.LANGCHAIN])
async def research_agent(config: ResearchAgentConfig, builder: Builder):
    async def _run(question: str) -> str:
        raise RuntimeError(NOT_A_TURN)

    yield FunctionInfo.from_fn(_run, description=NOT_A_TURN)
