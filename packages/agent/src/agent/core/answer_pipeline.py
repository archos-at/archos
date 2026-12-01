from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from dataclasses import field
from dataclasses import replace
from functools import partial
from typing import Any

from langchain_core.messages import AIMessage
from langchain_core.tools import BaseTool

from agent.citations.entries import SourceEntry
from agent.citations.entries import is_look_place
from agent.citations.entries import merged_citations
from agent.citations.quote_matching import UnverifiedQuote
from agent.citations.quote_verification import verify_quoted_spans
from agent.citations.registry import SourceRegistry
from agent.citations.sanitize import sanitize_report
from agent.citations.verification import verify_citations
from agent.common.answer_dialect import DialectResult
from agent.common.answer_dialect import validate_dialect
from agent.common.answer_envelope import AnswerMeta
from agent.common.message_utils import is_question
from agent.common.retrieval_status import emit_answer_repair
from agent.common.retrieval_status import emit_citation_check
from agent.common.unlisted_citations import writer_numbering
from agent.observability.answer_scores import dialect_scores
from agent.observability.answer_scores import quote_patch_scores
from agent.observability.langfuse_scores import dropped_citation_scores
from agent.observability.langfuse_scores import emit_scores
from agent.observability.langfuse_scores import look_scores
from agent.observability.langfuse_trace_attributes import record_trace_metadata

from .answer_shape import drop_restated_mindmaps
from .quote_patch import QuotePatchFn
from .quote_patch import patch_quotes
from .quote_patch import select as select_quotes
from .retrieval_attempts import _passage_lookup_attempted
from .retrieval_attempts import _require_retrieval

logger = logging.getLogger(__name__)

RepairFn = QuotePatchFn


@dataclass(frozen=True)
class CitedSource:
    entry: SourceEntry
    number: int | None


@dataclass(frozen=True)
class FinalAnswer:
    messages: list[Any]
    answered: bool
    content: str | None = None
    citation_grounded: bool = False
    quotes_verified: bool = True
    unverified_quote_count: int = 0
    source_lookup_attempted: bool = False
    answer_meta: dict[str, Any] | None = None
    skills_applied: tuple[str, ...] = ()
    cited: tuple[CitedSource, ...] = ()
    removed_citations: tuple[dict[str, Any], ...] = ()
    quote_stamps: tuple[dict[str, Any], ...] = ()
    dialect_repairs: tuple[dict[str, str], ...] = ()
    lookup_found_nothing: bool = False


def answer_index(messages: Sequence[Any]) -> int | None:
    for index in range(len(messages) - 1, -1, -1):
        message = messages[index]
        if isinstance(message, AIMessage) and not message.tool_calls:
            return index
    return None


def this_turn(messages: Sequence[Any]) -> list[Any]:
    for index in range(len(messages) - 1, -1, -1):
        if is_question(messages[index]):
            return list(messages[index + 1 :])
    return list(messages)


@dataclass(frozen=True)
class _Verified:
    content: str
    verification: Any
    unverified_quotes: tuple[UnverifiedQuote, ...]


def _verify(
    content: str,
    registry: SourceRegistry,
    *,
    with_nearest: bool = False,
    numbering: Sequence[SourceEntry | None] | None = None,
) -> _Verified:
    verification = verify_citations(
        content, registry, reference_sources=numbering, drop_unresolved=True, check_locus=True
    )
    logger.debug(
        "Piloti: citation verification complete — %d valid, %d removed",
        len(verification.valid_citations),
        len(verification.removed_citations),
    )
    quotes = verify_quoted_spans(verification.verified_report, registry, with_nearest=with_nearest)
    return _Verified(verification.verified_report, verification, tuple(quotes))


async def _verify_with_quote_patch(
    content: str,
    registry: SourceRegistry,
    patch: RepairFn | None,
    numbering: Sequence[SourceEntry | None] | None = None,
) -> _Verified:
    verified = await asyncio.to_thread(
        partial(_verify, with_nearest=patch is not None, numbering=numbering), content, registry
    )
    if patch is None or not verified.unverified_quotes:
        return verified
    candidates = select_quotes(verified.unverified_quotes)
    if not candidates:
        return verified
    emit_answer_repair(quotes=len(candidates))
    patched, count = await patch_quotes(verified.content, candidates, patch)
    emit_scores(quote_patch_scores(count), writer="piloti")
    if not count:
        return verified
    shipped = await asyncio.to_thread(partial(_verify, numbering=numbering), patched, registry)
    removed = [*verified.verification.removed_citations, *shipped.verification.removed_citations]
    return replace(shipped, verification=replace(shipped.verification, removed_citations=removed))


@dataclass(frozen=True)
class _Grounding:
    content: str
    citation_grounded: bool = False
    cited: tuple[CitedSource, ...] = ()
    unverified_quotes: tuple[UnverifiedQuote, ...] = ()
    removed_citations: tuple[dict[str, Any], ...] = ()


def _entry_for(citation: dict[str, Any], registry: SourceRegistry) -> SourceEntry | None:
    if citation.get("citation_key"):
        return registry.entry_for_citation_key(citation["citation_key"])
    if citation.get("url"):
        return registry.entry_for_url(citation["url"])
    return None


def _cited_sources(valid_citations: Sequence[dict[str, Any]], registry: SourceRegistry) -> tuple[CitedSource, ...]:
    cited: list[CitedSource] = []
    seen: set[int] = set()
    for citation in valid_citations:
        entry = _entry_for(citation, registry)
        if entry is None or id(entry) in seen:
            continue
        seen.add(id(entry))
        number = citation.get("number")
        cited.append(CitedSource(entry, number if isinstance(number, int) else None))
    return tuple(cited)


def _ground(verified: _Verified, registry: SourceRegistry) -> _Grounding:
    content = verified.content
    if verified.unverified_quotes:
        logger.info(
            "Piloti: %d quoted span(s) not verbatim in any retrieved passage; confidence capped",
            len(verified.unverified_quotes),
        )
    common = {
        "unverified_quotes": verified.unverified_quotes,
        "removed_citations": tuple(verified.verification.removed_citations),
    }
    if verified.verification.valid_citations:
        cited = _cited_sources(verified.verification.valid_citations, registry)
        grounded = not cited or any(not is_look_place(source.entry) for source in cited)
        return _Grounding(content, citation_grounded=grounded, cited=cited, **common)
    return _Grounding(content, **common)


def _recite_surface_cards(
    renumber_map: dict[int, int] | None,
    cited: tuple[CitedSource, ...],
    removed_citations: Sequence[dict[str, Any]] = (),
) -> None:
    from agent.cards.registry import get_card_registry
    from agent.cards.surface_citations import recite_surface

    registry = get_card_registry()
    if registry is None:
        return
    numbers = {source.number for source in cited if source.number is not None}
    merged = merged_citations(removed_citations)
    for index, card in enumerate(registry.snapshot()):
        recited = recite_surface(card, renumber_map or {}, numbers, merged)
        if recited is not card:
            registry.replace(index, recited)


def settle_streamed_citations(
    prose: str,
    sources_text: str,
    registry: SourceRegistry,
    *,
    kind: str | None = None,
) -> SettledStream | None:
    from .ledger import wire_sources  # ledger imports this module

    if not sources_text.strip() or not registry.all_sources():
        return None
    verified = _verify(prose.rstrip() + "\n\n" + sources_text.strip(), registry)
    grounding = _ground(verified, registry)
    sanitized = sanitize_report(validate_dialect(grounding.content, kind).text)
    content, _ = drop_restated_mindmaps(sanitized.sanitized_report)
    cited = _renumbered(grounding.cited, sanitized.renumber_map)
    return SettledStream(
        content=content.rstrip(),
        sources=wire_sources(cited),
        renumber_map=dict(sanitized.renumber_map or {}),
        numbers=frozenset(source.number for source in cited if source.number is not None),
        merged=merged_citations(grounding.removed_citations),
    )


@dataclass(frozen=True)
class SettledStream:
    content: str
    sources: list[dict[str, Any]]
    renumber_map: dict[int, int] = field(default_factory=dict)
    numbers: frozenset[int] = frozenset()
    merged: dict[int, int] = field(default_factory=dict)
    answer_meta: dict[str, Any] | None = None


def _renumbered(cited: tuple[CitedSource, ...], renumber_map: dict[int, int] | None) -> tuple[CitedSource, ...]:
    if not renumber_map:
        return cited
    return tuple(
        CitedSource(source.entry, renumber_map.get(source.number, source.number) if source.number is not None else None)
        for source in cited
    )


def _held_to_dialect(content: str, meta: AnswerMeta | None) -> DialectResult:
    dialect = validate_dialect(content, meta.kind if meta is not None else None)
    if dialect.census or dialect.repairs:
        record_trace_metadata(answer_dialect=dialect.as_trace())
    emit_scores(dialect_scores(dialect.repairs, dialect.sketches), writer="piloti")
    return dialect


def _lookup_found_nothing(
    meta: AnswerMeta | None, sources: Sequence[SourceEntry], turn: Sequence[Any], tools: Sequence[BaseTool]
) -> bool:
    if any(not is_look_place(source) for source in sources):
        return False
    ruling = meta is not None and meta.kind == "ruling"
    return _require_retrieval(_passage_lookup_attempted(turn), tools, ruling=ruling)


async def _verified_grounding(
    content: str,
    registry: SourceRegistry,
    repair: RepairFn | None,
    turn: Sequence[Any],
    sources: Sequence[SourceEntry],
) -> _Grounding:
    if sources:
        emit_citation_check(source_count=len(sources))
        numbering = writer_numbering(content, turn)
        verified = await _verify_with_quote_patch(content, registry, repair, numbering)
    else:
        verified = _verify(content, registry)
    return _ground(verified, registry)


def _emit_answer_scores(
    looks: Sequence[dict[str, Any]],
    looks_made: int,
    content: str,
    cited: Sequence[CitedSource],
    readings: Sequence[str],
    grounding: _Grounding,
) -> None:
    from agent.tools.look.cards import drawing_value_status

    drawing_value, region_look_first = drawing_value_status(looks, content, cited, readings)
    emit_scores(
        [
            *look_scores(looks=looks_made, drawing_value=drawing_value, region_look_first=region_look_first),
            *dropped_citation_scores(len(grounding.removed_citations)),
        ],
        writer="piloti",
    )
