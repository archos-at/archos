from __future__ import annotations

import asyncio
from collections.abc import Mapping
from collections.abc import Sequence
from dataclasses import asdict
from dataclasses import dataclass
from functools import partial
from typing import Annotated
from typing import Any
from typing import NotRequired

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware import AgentState
from langchain.agents.middleware.types import PrivateStateAttr
from langchain_core.language_models import BaseChatModel
from langchain_core.tools import BaseTool
from langgraph.runtime import Runtime

from agent.cards.repair import repair_card
from agent.citations.entries import is_look_place
from agent.citations.registry import SourceRegistry
from agent.citations.sanitize import sanitize_report
from agent.citations.session import get_session_registry
from agent.citations.session import get_turn_captures
from agent.citations.source_identity import agent_authored_document_names
from agent.citations.trailer_values import drop_ungrounded_trailer_values
from agent.common import content_to_text
from agent.common.answer_envelope import AnswerMeta
from agent.common.answer_envelope import AnswerMetaWork
from agent.common.answer_markdown import answer_meta_from_fields
from agent.common.answer_markdown import derive_answer_kind
from agent.common.answer_markdown import header_text
from agent.common.answer_markdown import proposed_work
from agent.common.answer_markdown import unread_parts
from agent.common.answer_markdown import with_card_fences
from agent.common.answer_markdown_stream import read_answer
from agent.common.envelope_gates import gate_answer_meta
from agent.common.focus_file import get_focused_document_id
from agent.common.quote_stamps import stamp_quote_lines
from agent.core.answer_check import Answered
from agent.core.answer_check import evidence_for
from agent.core.answer_check import turn_check_context
from agent.core.answer_pipeline import FinalAnswer
from agent.core.answer_pipeline import _emit_answer_scores
from agent.core.answer_pipeline import _held_to_dialect
from agent.core.answer_pipeline import _lookup_found_nothing
from agent.core.answer_pipeline import _recite_surface_cards
from agent.core.answer_pipeline import _renumbered
from agent.core.answer_pipeline import _rests_on_records
from agent.core.answer_pipeline import _verified_grounding
from agent.core.answer_pipeline import answer_index
from agent.core.answer_pipeline import this_turn
from agent.core.answer_shape import drop_restated_mindmaps
from agent.core.deep.middleware.grounding import is_measured
from agent.core.deep.middleware.grounding import with_full_results
from agent.core.deep.stack import BuildContext
from agent.core.envelope_cards import CardRepairFn
from agent.core.envelope_cards import _handed_markers
from agent.core.envelope_cards import register_answer_cards
from agent.core.ledger import answer_fields
from agent.core.ledger import record_answer
from agent.core.models import ResearchAgentState
from agent.core.not_read import files_not_read
from agent.core.quote_patch import QuotePatchFn
from agent.core.quote_patch import quote_patcher
from agent.core.retrieval_attempts import _source_lookup_attempted
from agent.observability.langfuse_trace_attributes import record_trace_metadata
from agent.tools.bim.measurement_sources import get_measurement_captures
from agent.tools.look.cards import ANSWER_LOOKS
from agent.tools.look.cards import earlier_looks
from agent.tools.look.cards import kept_looks


class SettleState(AgentState):
    answer_result: NotRequired[Annotated[dict[str, Any] | None, PrivateStateAttr]]


@dataclass(frozen=True)
class SettleModels:
    card_repair: BaseChatModel | None = None
    repair_pass: bool = True

    def patcher(self) -> QuotePatchFn | None:
        return quote_patcher(self.card_repair) if self.repair_pass and self.card_repair is not None else None

    def repairer(self) -> CardRepairFn | None:
        return partial(repair_card, self.card_repair) if self.card_repair is not None else None


@dataclass(frozen=True)
class Read:
    meta: AnswerMeta
    content: str
    header: str
    cards: dict[int, Any]
    unread: tuple[str, ...]


@dataclass(frozen=True)
class Settled:
    content: str
    kept: str
    final: FinalAnswer
    kind: str
    evidence: dict[str, Any]
    unread: tuple[str, ...]
    looks: tuple[dict[str, Any], ...] = ()


class AnswerSettleMiddleware(AgentMiddleware):
    state_schema = SettleState

    def __init__(self, tools: Sequence[BaseTool] = (), models: SettleModels | None = None) -> None:
        super().__init__()
        self._tools = tuple(tools)
        self._models = models or SettleModels()

    async def aafter_agent(self, state: Any, runtime: Runtime[Any]) -> dict[str, Any] | None:
        messages = list(state["messages"])
        index = answer_index(messages)
        if index is None or not messages[index].content:
            return {"answer_result": None}
        asked = getattr(getattr(runtime, "context", None), "turn", None)
        settled = await settle_answer(
            messages,
            index,
            registry=get_session_registry() or SourceRegistry(),
            tools=self._tools,
            patch=self._models.patcher(),
            card_repair=self._models.repairer(),
            context=turn_check_context(asked) if asked is not None else (),
            focus=getattr(asked, "focus_file_name", None),
            focus_id=get_focused_document_id(),
            asked_region=getattr(asked, "focus_region", None),
            beside=getattr(asked, "beside_file_name", None),
            beside_id=getattr(asked, "beside_document_id", None),
        )
        turn_sources = list(get_turn_captures())
        fields = answer_fields(
            settled.final,
            turn_sources=turn_sources,
            turn_measurements=list(get_measurement_captures()),
            measurement_grounded=any(is_measured(message) for message in this_turn(messages)),
        )
        fields["files_not_read"] = files_not_read(
            with_full_results(this_turn(messages)),
            turn_sources,
            getattr(asked, "attachments_still_reading", None) or (),
        )
        record_answer(settled.final, ResearchAgentState(messages=[], **fields), turn_sources=turn_sources)
        kept = messages[index].model_copy(update={"content": settled.kept, **_with_looks(messages[index], settled)})
        result = {
            **fields,
            "content": settled.content,
            "answer_kind": settled.kind,
            "evidence": settled.evidence,
            "answer_markdown_unparsed": list(settled.unread),
        }
        return {"messages": [kept], "answer_result": result}


async def settle_answer(
    messages: Sequence[Any],
    index: int,
    *,
    registry: SourceRegistry,
    tools: Sequence[BaseTool],
    patch: QuotePatchFn | None,
    card_repair: CardRepairFn | None = None,
    context: Sequence[str] = (),
    focus: str | None = None,
    focus_id: str | None = None,
    asked_region: Any = None,
    beside: str | None = None,
    beside_id: str | None = None,
) -> Settled:
    turn = with_full_results(this_turn(messages))
    read = await read_settled_input(content_to_text(messages[index].content), turn, card_repair)
    sources = registry.all_sources()
    grounding = await _verified_grounding(read.content, registry, patch, turn, sources)
    dialect = _held_to_dialect(grounding.content, read.meta)
    sanitized = sanitize_report(dialect.text, registry.handed_links)
    content, _ = drop_restated_mindmaps(sanitized.sanitized_report)
    cited = _renumbered(grounding.cited, sanitized.renumber_map)
    _recite_surface_cards(sanitized.renumber_map, cited, grounding.removed_citations, grounding.cited_ids)
    earlier = earlier_looks(messages[:index])
    looks, readings = _placed_looks(content, cited, focus, asked_region, earlier, focus_id, (beside, beside_id))
    pairs = [(source.entry, source.number) for source in cited if not is_look_place(source.entry)]
    stamps = await asyncio.to_thread(stamp_quote_lines, content, pairs, registry.all_sources())
    _emit_answer_scores(
        looks, sum(1 for e in looks if e["item"]["origin"] == "look"), content, cited, readings, grounding
    )
    measured = [measurement.value_text for measurement in get_measurement_captures()]
    captures = get_turn_captures()
    opens_a_file = registry.handed_links.opens_a_file(content)
    found_nothing = not opens_a_file and _lookup_found_nothing(
        [*captures, *(source.entry for source in cited)], turn, tools
    )
    seen = [*captures, *sources]
    answered = Answered(messages, content, cited, seen, stamps, grounding.unverified_quotes, turn, measured, readings)
    final = FinalAnswer(
        messages=[*messages[:index], messages[index].model_copy(update={"content": content}), *messages[index + 1 :]],
        answered=True,
        content=content,
        citation_grounded=grounding.citation_grounded,
        quotes_verified=not grounding.unverified_quotes,
        unverified_quote_count=len(grounding.unverified_quotes),
        source_lookup_attempted=_source_lookup_attempted(turn),
        answer_meta=_gated(read.meta, registry, lookup_found_nothing=found_nothing),
        cited=cited,
        removed_citations=grounding.removed_citations,
        quote_stamps=tuple(stamps),
        dialect_repairs=tuple(dialect.repairs),
        lookup_found_nothing=found_nothing,
        rests_on_records=opens_a_file or _rests_on_records(sources, turn),
    )
    kept = read.header + with_card_fences(content, read.cards)
    evidence = asdict(evidence_for(answered, context))
    return Settled(content, kept, final, str(read.meta.kind), evidence, read.unread, tuple(kept_looks(looks)))


def _with_looks(answer: Any, settled: Settled) -> dict[str, Any]:
    if not settled.looks:
        return {}
    return {"response_metadata": {**answer.response_metadata, ANSWER_LOOKS: list(settled.looks)}}


def _placed_looks(
    content: str,
    cited: Sequence[Any],
    focus: str | None,
    asked_region: Any,
    earlier: Sequence[dict[str, Any]] = (),
    focus_id: str | None = None,
    beside: tuple[str | None, str | None] = (None, None),
) -> tuple[list[dict[str, Any]], list[str]]:
    from agent.tools.look.cards import place_answer_places
    from agent.tools.look.cards import place_look_cards
    from agent.tools.look.cards import relied_readings
    from agent.tools.look.cards import take_looks
    from agent.tools.look.counts import place_counts
    from agent.tools.look.counts import take_counts

    looks = take_looks()
    place_answer_places(content, looks, focus, asked_region, earlier, focus_id=focus_id, beside=beside)
    place_look_cards(looks, cited)
    place_counts(content, take_counts())
    return looks, relied_readings(looks, cited)


async def read_settled_input(text: str, turn: Sequence[Any], card_repair: CardRepairFn | None = None) -> Read:
    from agent.cards.registry import get_card_registry

    first = max(_handed_markers(turn), default=0) + 1
    answer = read_answer(text, first_card=first)
    written = answer_meta_from_fields(answer.fields)
    unread = tuple(unread_parts(answer.fields, written, answer.cards))
    if unread:
        record_trace_metadata(answer_markdown_unparsed=list(unread))
    sources = answer.sources_text.strip()
    content = answer.prose.rstrip("\n") + (f"\n\n{sources}" if sources else "")
    placed = {first + offset: card for offset, card in enumerate(answer.cards)}
    if answer.cards and get_card_registry() is not None:
        content, positions = await register_answer_cards(list(answer.cards), content, turn, card_repair)
        placed = {position: answer.cards[number - 1] for number, position in positions.items()}
    return Read(_derived_meta(written, turn), content, header_text(answer.fields), placed, unread)


def _derived_meta(written: AnswerMeta | None, turn: Sequence[Any]) -> AnswerMeta:
    work = proposed_work(turn)
    kind = derive_answer_kind(written, proposed=work is not None, retrieved=_source_lookup_attempted(turn))
    fields = written.model_dump(exclude_none=True) if written is not None else {}
    return AnswerMeta.model_validate(
        {**fields, "kind": kind, "work": AnswerMetaWork.model_validate(work) if work else None}
    )


def _gated(meta: AnswerMeta, registry: SourceRegistry, *, lookup_found_nothing: bool) -> dict[str, Any] | None:
    gated = gate_answer_meta(
        meta,
        agent_authored_documents=agent_authored_document_names(registry),
        lookup_found_nothing=lookup_found_nothing,
    )
    if gated is None:
        return None
    return drop_ungrounded_trailer_values(gated, list(get_turn_captures()))


def settle_models(models: Mapping[str, Any] | None, config: Any = None) -> SettleModels:
    held = models or {}
    return SettleModels(card_repair=held.get("card_repair"), repair_pass=bool(getattr(config, "repair_pass", True)))


def middleware(build: BuildContext) -> list[Any]:
    models = settle_models(getattr(build, "models", None), build.config)
    return [AnswerSettleMiddleware(build.tools, models)]
