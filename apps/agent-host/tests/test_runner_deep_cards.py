from __future__ import annotations

import pytest

from agent.cards.registry import get_card_registry
from agent.core.models import ResearchAgentState
from agent_host.jobs.agent_run import _run_agent
from agent_host.jobs.report_passes import _bound_card_registry
from agent_host.jobs.report_passes import _merge_job_cards
from agent_host.jobs.run_result import build_job_output

DOCUMENT_GRID = {"type": "document_grid", "title": "Brandschutzplan.pdf", "query": "Brandschutzplan", "documents": []}
SUMMARY = {"type": "summary", "title": "Kurzfassung"}
LEGAL_BASIS = {"type": "legal_basis", "title": "OIB-Richtlinie 2", "lane": "oib"}


class _EmittingAgent:
    state_model = ResearchAgentState

    def __init__(self, cards: list[dict]) -> None:
        self._cards = cards
        self.saw_registry: bool | None = None

    async def run(self, state: ResearchAgentState) -> str:
        registry = get_card_registry()
        self.saw_registry = registry is not None
        if registry is not None:
            for card in self._cards:
                registry.add(card)
        return f"# Bericht zu {state.messages[-1].content}"


class _NeverCancels:
    is_cancelled = False

    def start(self) -> None:
        pass

    def stop(self) -> None:
        pass


@pytest.mark.asyncio
async def test_a_card_emitted_during_the_deep_run_lands_in_the_job_output_before_generated_cards():
    agent = _EmittingAgent([DOCUMENT_GRID])

    with _bound_card_registry() as registry:
        report = await _run_agent(agent, "Brandschutz", _NeverCancels())
    cards = _merge_job_cards(registry.snapshot(), [SUMMARY, LEGAL_BASIS])
    output = build_job_output(report, cards=cards, transparency={}, sources=None)

    assert agent.saw_registry is True
    assert output["cards"] == [DOCUMENT_GRID, SUMMARY, LEGAL_BASIS]


def test_the_registry_is_fresh_per_run_and_unbound_afterwards():
    assert get_card_registry() is None
    with _bound_card_registry() as first:
        assert get_card_registry() is first
        first.add(DOCUMENT_GRID)
    assert get_card_registry() is None
    with _bound_card_registry() as second:
        assert second is not first
        assert len(second) == 0
    assert get_card_registry() is None


def test_the_registry_is_unbound_when_the_run_raises():
    with pytest.raises(RuntimeError):
        with _bound_card_registry():
            raise RuntimeError("wall clock")
    assert get_card_registry() is None
