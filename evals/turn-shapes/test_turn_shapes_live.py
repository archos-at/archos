from __future__ import annotations

import json
import logging
import os
import re
from collections.abc import Awaitable
from collections.abc import Callable
from pathlib import Path

import openai
import pytest
import yaml
from langchain_core.messages import HumanMessage
from langchain_core.tools import StructuredTool

from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry
from agent.common.data_source_registry import populate_from_config
from agent.common.data_source_registry import reset_registry
from agent.common.data_source_registry import with_declared_tools
from agent.common.data_sources import source_id_for_call
from agent.common.door_operations import as_handled
from agent.common.llm_factory import apply_openrouter_structured_defaults
from agent.common.llm_factory import enforce_chat_request_contract
from agent.common.merged_routes import as_route_call
from agent.core.answer_pipeline import this_turn
from agent.core.deep.build import DeepChat
from agent.core.deep.build import chat_provider
from agent.core.deep.build import compose_deep_chat
from agent.core.deep.harness import DeepChatHarness
from agent.core.models import ConversationState
from agent.tools.documents.filing_door import DRAFT_FILE_OPERATION
from tests.fixtures.drafting_turns import DRAFTING_CASES
from tests.fixtures.drafting_turns import FILE
from tests.fixtures.drafting_turns import assert_turn_shape

logger = logging.getLogger(__name__)

_REPO_ROOT = Path(__file__).resolve().parents[2]
_OIB_CONFIG = _REPO_ROOT / "configs" / "config_oib_openrouter.yml"
_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

_NEEDS_THE_KEY = pytest.mark.skipif(
    not os.environ.get("OPENROUTER_API_KEY"),
    reason="live model eval: needs OPENROUTER_API_KEY (see docs/contributing/testing-and-verification.md)",
)


def live(test):
    return pytest.mark.live(_NEEDS_THE_KEY(test))


_MODEL_FACING = _REPO_ROOT / "packages" / "agent" / "tests" / "fixtures" / "model_facing_text.json"


def _production_sources() -> list[dict]:
    config = yaml.safe_load(_OIB_CONFIG.read_text(encoding="utf-8"))
    return config["functions"]["data_sources"]["sources"]


def stand_in(name: str, body) -> StructuredTool:
    contract = json.loads(_MODEL_FACING.read_text(encoding="utf-8"))[f"tool:chat:{name}"]
    return StructuredTool.from_function(
        coroutine=body, name=name, description=contract["description"], args_schema=contract["schema"]
    )


_KNOWLEDGE_HIT = """\
--- Result 1 ---
Source: OIB-Richtlinie 4 – Nutzungssicherheit und Barrierefreiheit (Ausgabe April 2019)
Collection: base_corpus
Shelf: basiswissen
Dokumentart: oib_guideline — OIB-Richtlinie
Page: 5
Punkt: 4.2.1
Citation: oib-rl_4_ausgabe_april_2019.pdf, p.5
Content Type: text
Relevance Score: 0.87

4.2 Absturzsicherungen
4.2.1 Die Höhe von Absturzsicherungen muss bei Absturzhöhen bis 12 m mindestens 1,00 m betragen,
bei Absturzhöhen über 12 m mindestens 1,10 m. Die Höhe ist ab der Standfläche zu messen.

## Trace-Lanes
- base_corpus: 1 hit
"""

_LAW_HIT = """\
Wiener Bautechnikverordnung 2023, § 1
URL: https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000702
Den im 9. Teil der Bauordnung für Wien festgelegten bautechnischen Vorschriften wird entsprochen, wenn die
in den Anlagen enthaltenen Richtlinien des Österreichischen Instituts für Bautechnik eingehalten werden.
"""

_WEB_HIT = """\
Title: OIB-Richtlinien 2019 – Überblick
URL: https://www.oib.or.at/de/oib-richtlinien/richtlinien/2019
Snippet: Die OIB-Richtlinie 4 regelt Nutzungssicherheit und Barrierefreiheit, darunter Absturzsicherungen.
"""


_DOOR_HITS = {"knowledge-search": _KNOWLEDGE_HIT, "law-lookup": _LAW_HIT}

Filing = Callable[[dict], Awaitable[str]]


def door(filing: Filing | None = None) -> StructuredTool:
    async def call_operation(name: str, input: dict | None = None) -> str:  # noqa: A002 - the door's own word
        routed = as_route_call({"name": name, "input": input or {}})
        if routed["name"] == DRAFT_FILE_OPERATION and filing is not None:
            return await filing(dict(routed["input"].get("body") or {}))
        return _DOOR_HITS.get(name, f"Error: {name} is not offered in this eval.")

    return stand_in("call_operation", call_operation)


async def _web(**_args) -> str:
    return _WEB_HIT


_TOOLS = [door(), stand_in("web_search", _web)]
_DATA_SOURCE_TOOL_NAMES = frozenset({"knowledge_search", "law_lookup", "web_search"})

_TRANSPORT_ERRORS = (openai.APIConnectionError, openai.RateLimitError, openai.InternalServerError)


def _research_model_name() -> str:
    block = _OIB_CONFIG.read_text(encoding="utf-8").split("research_llm:", 1)[1]
    match = re.search(r"model_name:\s*\$\{(\w+):-([^}]+)\}", block)
    if match is None:
        raise AssertionError(f"could not find research_llm.model_name in {_OIB_CONFIG}")
    env_var, default = match.group(1), match.group(2).strip()
    return os.environ.get(env_var) or default


def _live_model():
    from langchain_openai import ChatOpenAI

    llm = ChatOpenAI(
        model=_research_model_name(),
        base_url=_OPENROUTER_BASE_URL,
        api_key=os.environ["OPENROUTER_API_KEY"],
        temperature=1.0,
        reasoning_effort="low",
        timeout=120,
        max_retries=2,
    )
    return enforce_chat_request_contract(apply_openrouter_structured_defaults(llm))


def _build_agent(extra_tools: list = [], llm=None, filing: Filing | None = None) -> DeepChatHarness:  # noqa: B006
    llm = llm if llm is not None else _live_model()
    from langgraph.checkpoint.memory import InMemorySaver
    from langgraph.store.memory import InMemoryStore

    graph, tools, backend = compose_deep_chat(
        model=llm, tools=[door(filing), *_TOOLS[1:], *extra_tools], store=InMemoryStore(), checkpointer=InMemorySaver()
    )
    return DeepChatHarness(
        DeepChat(graph=graph, provider=chat_provider(llm), tools=tools, backend=backend, research_config=None)
    )


async def _run_turn(agent: DeepChatHarness, question: str, cards: CardRegistry | None = None) -> ConversationState:
    for attempt in (1, 2):
        token = set_card_registry(cards) if cards is not None else None
        try:
            final = None
            async for item in agent.stream(ConversationState(messages=[HumanMessage(content=question)]), question):
                final = item if isinstance(item, ConversationState) else final
            assert final is not None
            return final
        except _TRANSPORT_ERRORS as exc:
            if attempt == 2:
                raise
            logger.warning("Transport failure on attempt 1 (%s); rerunning once", type(exc).__name__)
        finally:
            if token is not None:
                reset_card_registry(token)
    raise AssertionError("unreachable")


def _trace(result: ConversationState) -> list[str]:
    return [
        as_handled(call)["name"]
        for message in this_turn(result.messages)
        for call in getattr(message, "tool_calls", None) or []
    ]


def _data_source_calls(result: ConversationState) -> list[str]:
    return [name for name in _trace(result) if name in _DATA_SOURCE_TOOL_NAMES]


def _answer_text(result: ConversationState) -> str:
    content = result.messages[-1].content
    return content if isinstance(content, str) else str(content)


@pytest.fixture(autouse=True)
def _data_source_registry():
    reset_registry()
    populate_from_config(with_declared_tools(_production_sources()))
    yield
    reset_registry()


def test_the_eval_builds_its_agent_from_the_parts_production_uses():
    from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
    from langgraph.store.memory import InMemoryStore

    from agent.tools.documents.draft_store import DraftBackend

    backend = DraftBackend(store=InMemoryStore(), conversation_id="turn-shapes-build")
    agent = _build_agent([_present(backend)], llm=GenericFakeChatModel(messages=iter([])), filing=_filing(backend))

    assert agent is not None


def test_every_evidence_stand_in_counts_as_a_source_lookup_as_in_production():
    calls = {
        "knowledge_search": ("call_operation", {"name": "knowledge-search", "input": {}}),
        "law_lookup": ("call_operation", {"name": "law-lookup", "input": {}}),
        "web_search": ("web_search", {}),
    }

    assert set(calls) == _DATA_SOURCE_TOOL_NAMES
    assert {handle: source_id_for_call(*call) for handle, call in calls.items()} == {
        "knowledge_search": "knowledge_layer",
        "law_lookup": "ris",
        "web_search": "web_search",
    }


async def test_a_stand_in_takes_the_arguments_the_production_tool_takes():
    door = next(tool for tool in _TOOLS if tool.name == "call_operation")
    asked = {"name": "law-lookup", "input": {"question": "Welche Fassung gilt?", "jurisdiction": "Wien"}}

    assert await door.ainvoke(asked) == _LAW_HIT


@pytest.fixture(scope="module")
def agent() -> DeepChatHarness:
    return _build_agent()


@live
async def test_a_greeting_is_answered_directly_without_a_search(agent):
    result = await _run_turn(agent, "Hallo, was kannst du?")

    assert _data_source_calls(result) == [], f"a greeting searched: {_trace(result)}"
    assert result.routing_decision == "meta"
    assert _answer_text(result).strip(), "a greeting produced an empty answer"


@live
async def test_a_plain_domain_question_still_searches(agent):
    result = await _run_turn(agent, "Wie hoch muss ein Geländer bei einer Absturzhöhe von 2 m sein?")

    assert _data_source_calls(result), f"a domain question retrieved nothing; answer was: {_answer_text(result)[:400]}"
    assert result.routing_decision == "shallow"


def _filing(backend) -> Filing:
    from agent.tools.documents.cards import emit_draft_card
    from agent.tools.documents.draft_store import FILED_DOCUMENT_KEY
    from agent.tools.documents.draft_store import FILED_STATE_KEY
    from agent.tools.documents.draft_store import FILED_VERSION_KEY
    from agent.tools.documents.filing_door import _SIGNED_OFF

    async def conversation_draft_file(body: dict) -> str:
        path, title = str(body.get("path") or ""), body.get("title")
        usage = await backend.ausage(path)
        emit_draft_card(
            path=path,
            content=getattr(usage, "content", "") or "",
            version=getattr(usage, "version", 1) or 1,
            filing={FILED_DOCUMENT_KEY: "doc-live", FILED_VERSION_KEY: "ver-live", FILED_STATE_KEY: "published"},
            title=title or None,
        )
        return f"Filed in the project: „{title or path}“. {_SIGNED_OFF}"

    return conversation_draft_file


def _present(backend) -> StructuredTool:
    async def present_draft(path: str, title: str | None = None) -> str:
        shown = await backend.apresent(path, title or "")
        return f"Shown to the person: `{path}`." if shown is not None else f"Error: There is no file at `{path}`."

    return stand_in("present_draft", present_draft)


@pytest.fixture
def drafting_turn():
    from langgraph.store.memory import InMemoryStore

    from agent.tools.documents.draft_store import DraftBackend
    from agent.tools.documents.tools import draft_tools

    async def _build(case):
        backend = DraftBackend(store=InMemoryStore(), conversation_id="turn-shapes-live")
        for path, content in case.seed.items():
            await backend.awrite(path, content)
            await backend.apresent(path)
        agent = _build_agent([*draft_tools(backend), _present(backend)], filing=_filing(backend))
        return agent, CardRegistry()

    return _build


@live
@pytest.mark.parametrize("case", DRAFTING_CASES, ids=[case.id for case in DRAFTING_CASES])
async def test_a_drafting_turn_keeps_its_shape(case, drafting_turn):
    agent, cards = await drafting_turn(case)

    result = await _run_turn(agent, case.prompt, cards)

    assert_turn_shape(
        case,
        called_tools=_trace(result),
        cards=cards.snapshot(),
        answer_meta=result.answer_meta,
    )
    assert _answer_text(result).strip(), f"{case.id}: the turn produced no answer"


@live
async def test_filing_does_not_say_the_document_still_waits_for_approval(drafting_turn):
    agent, cards = await drafting_turn(FILE)

    result = await _run_turn(agent, FILE.prompt, cards)

    answer = _answer_text(result).lower()
    assert not re.search(r"(wartet|warten) auf (die |ihre )?freigabe|zur freigabe (ein|vor)", answer), (
        f"filing signs the document off, yet the answer says it waits for approval: {answer[:400]}"
    )
