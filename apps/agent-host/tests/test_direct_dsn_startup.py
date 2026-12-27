from __future__ import annotations

import pytest

from agent_host.jobs import folder_cards_worker
from agent_host.jobs import worker as research_worker
from agent_host.plugin import AgentHostWorker
from agent_host.roles import WebRole
from nat.front_ends.fastapi.fastapi_front_end_plugin_worker import FastApiFrontEndPluginWorker

POOLED = "postgresql+psycopg://agent:pw@grid-pg-pooler-rw:5432/jobs"  # pragma: allowlist secret
DIRECT = "postgresql://agent:pw@grid-pg-rw:5432/jobs"  # pragma: allowlist secret


@pytest.fixture(autouse=True)
def _postgres_without_the_direct_dsn(monkeypatch):
    monkeypatch.setenv("SUMMARY_DB", POOLED)
    monkeypatch.setenv("NAT_JOB_STORE_DB_URL", POOLED)
    monkeypatch.delenv("LOCK_DB_URL", raising=False)


def test_the_research_worker_will_not_boot_without_the_lock_dsn():
    with pytest.raises(RuntimeError, match="LOCK_DB_URL is not set"):
        research_worker.main()


def test_the_folder_cards_worker_will_not_boot_without_the_lock_dsn():
    with pytest.raises(RuntimeError, match="LOCK_DB_URL is not set"):
        folder_cards_worker.main()


@pytest.mark.parametrize("role", list(WebRole))
def test_no_web_role_builds_its_app_without_the_lock_dsn(monkeypatch, role):
    web = AgentHostWorker.__new__(AgentHostWorker)
    web._role = role

    def reached(self):
        raise RuntimeError("past the check")

    monkeypatch.setattr(FastApiFrontEndPluginWorker, "build_app", reached)
    with pytest.raises(RuntimeError, match="LOCK_DB_URL is not set"):
        web.build_app()

    monkeypatch.setenv("LOCK_DB_URL", DIRECT)
    with pytest.raises(RuntimeError, match="past the check"):
        web.build_app()
