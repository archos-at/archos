from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from agent_host.jobs import agent_construction
from agent_host.jobs import report_passes
from agent_host.registry import AGENT_REGISTRY


class _Reportless:
    produces_report = False


class _Reporting: ...


@pytest.fixture
def passes(monkeypatch) -> dict[str, AsyncMock]:
    mocks = {
        "_generate_answer_cards": AsyncMock(return_value=SimpleNamespace(cards=[{"type": "summary"}], failed=False)),
        "_propose_report_follow_ups": AsyncMock(return_value={"items": [{"question": "q"}]}),
    }
    for name, mock in mocks.items():
        monkeypatch.setattr(report_passes, name, mock)
    return mocks


def _run_passes(agent_cls: type):
    return report_passes._run_report_passes(
        produces_report=report_passes._produces_report(agent_cls),
        llm=object(),
        input_text="q",
        report="r",
        organization_id="org",
    )


class TestReportlessAgentGetsNoReportPasses:
    @pytest.mark.asyncio
    async def test_a_reportless_agent_makes_no_model_call(self, passes) -> None:
        cards_result, follow_ups = await _run_passes(_Reportless)

        for mock in passes.values():
            mock.assert_not_called()
        assert cards_result.cards is None
        assert cards_result.failed is False
        assert follow_ups is None

    @pytest.mark.asyncio
    async def test_an_agent_without_the_declaration_still_gets_every_pass(self, passes) -> None:
        cards_result, follow_ups = await _run_passes(_Reporting)

        for mock in passes.values():
            mock.assert_awaited_once()
        assert cards_result.cards == [{"type": "summary"}]
        assert follow_ups == {"items": [{"question": "q"}]}

    def test_the_agent_registered_before_the_intake_keeps_its_report(self) -> None:
        agent_cls = AGENT_REGISTRY["researcher"].load()
        assert report_passes._produces_report(agent_cls) is True


class TestRunnerWiring:
    def test_the_budget_cap_guards_the_intake_only(self) -> None:
        assert agent_construction._BUDGET_GUARDED_AGENT_TYPES == {"project_intake_agent"}
