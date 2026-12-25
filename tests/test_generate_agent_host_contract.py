from __future__ import annotations

import os

import pytest

from scripts.generate import agent_host_contract


@pytest.mark.parametrize("override", agent_host_contract.DEPLOY_OVERRIDES)
def test_a_deadline_set_in_the_shell_starts_the_generator_again_without_it(monkeypatch, override) -> None:
    started_with = []

    def execve(program: str, argv: list[str], env: dict[str, str]) -> None:
        started_with.append(env)
        raise SystemExit

    monkeypatch.setattr(agent_host_contract.os, "execve", execve)
    monkeypatch.setattr(agent_host_contract, "contract", lambda: pytest.fail("read while the override was set"))
    monkeypatch.setenv(override, "5")
    expected = {name: value for name, value in os.environ.items() if name != override}

    with pytest.raises(SystemExit):
        agent_host_contract.main([])
    assert started_with == [expected]
