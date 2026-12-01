# drop after release 2026-W50

import importlib


def test_a_checkpointed_type_restores_under_its_old_module_path():
    from agent.core.models.state import ResearchAgentState

    old = importlib.import_module("agent.agents.piloti.models.state")

    assert old.ResearchAgentState is ResearchAgentState
