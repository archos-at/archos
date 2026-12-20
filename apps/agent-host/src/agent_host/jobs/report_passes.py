from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Iterator
from typing import Any

from agent.cards.generate import CardGenerationResult
from agent.cards.registry import CardRegistry
from agent.cards.registry import reset_card_registry
from agent.cards.registry import set_card_registry

logger = logging.getLogger(__name__)


@contextlib.contextmanager
def _bound_card_registry() -> Iterator[CardRegistry]:
    registry = CardRegistry()
    token = set_card_registry(registry)
    try:
        yield registry
    finally:
        reset_card_registry(token)


def _merge_job_cards(emitted: list[dict[str, Any]], generated: list[Any] | None) -> list[Any] | None:
    merged = [*emitted, *(generated or [])]
    return merged or None


def _produces_report(agent_cls: type) -> bool:
    return bool(getattr(agent_cls, "produces_report", True))


async def _run_report_passes(
    *,
    produces_report: bool,
    llm: Any,
    input_text: str,
    report: str,
    organization_id: str | None,
) -> tuple[CardGenerationResult, dict[str, Any] | None]:
    if not produces_report:
        return CardGenerationResult(cards=None), None
    return await asyncio.gather(
        _generate_answer_cards(llm, input_text, report),
        _propose_report_follow_ups(llm, query=input_text, report=report, organization_id=organization_id),
    )


async def _propose_report_follow_ups(
    llm: Any, *, query: str, report: str, organization_id: str | None
) -> dict[str, Any] | None:
    try:
        from agent.stages import StageContext
        from agent.stages import TurnFacts
        from agent.stages.flags import resolve_enabled_stages
        from agent.stages.follow_ups import FOLLOW_UPS

        enabled = await resolve_enabled_stages(organization_id=organization_id, memory_reflection_enabled=False)
        if FOLLOW_UPS.id not in enabled:
            return None
        facts = TurnFacts(query=query, answer=report, organization_id=organization_id)
        payload = await asyncio.wait_for(FOLLOW_UPS.handler(StageContext(facts=facts, llm=llm)), FOLLOW_UPS.timeout_s)
        return payload if isinstance(payload, dict) and payload.get("items") else None
    except Exception as e:  # noqa: BLE001 — additive; the report is already whole
        logger.warning("Report follow-ups failed (non-fatal): %s", e)
        return None


async def _generate_answer_cards(llm: Any, query: str, report: str) -> CardGenerationResult:
    try:
        from agent.cards.generate import generate_cards_result

        result = await generate_cards_result(llm, query, report)
        if result.cards:
            logger.info("Generated %d Grid card(s) for the report", len(result.cards))
        return result
    except Exception as e:
        logger.warning("Grid card generation failed (non-fatal): %s", e)
        return CardGenerationResult(cards=None, failed=True)
