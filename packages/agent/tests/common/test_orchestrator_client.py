from __future__ import annotations

from agent.common import orchestrator_client


def test_a_rest_call_that_hangs_frees_its_caller_after_the_timeout():
    import threading
    import time

    import pytest

    release = threading.Event()
    started = time.monotonic()
    with pytest.raises(TimeoutError):
        orchestrator_client.within_rest_timeout(release.wait, timeout=0.2)
    release.set()
    assert time.monotonic() - started < 2


def test_a_workflow_registration_that_finds_the_engine_down_is_retried(monkeypatch):
    import grpc
    from agent_testing import orchestrator_fake

    from agent.common import boot_retry

    class Unavailable(grpc.RpcError):
        def code(self):
            return grpc.StatusCode.UNAVAILABLE

    fake = orchestrator_fake.install_for(monkeypatch)
    monkeypatch.setattr(boot_retry, "_sleep", lambda seconds: None)
    fake.admin.fail_with = [Unavailable()]

    orchestrator_client.register_workflows([fake.workflow(name="w")])

    assert fake.admin.put_calls == ["w", "w"]


def _real_workflow(*, limit_on_the_workflow: bool):
    from hatchet_sdk import ClientConfig
    from hatchet_sdk import Hatchet

    from agent.knowledge.folder_cards.workflow import organization_limit

    token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0IiwiZ3JwY19icm9hZGNhc3RfYWRkcmVzcyI6ImxvY2FsaG9zdDoxIiwic2VydmVyX3VybCI6Imh0dHA6Ly9sb2NhbGhvc3Q6MSJ9.x"  # noqa: E501 # pragma: allowlist secret
    limit = [organization_limit("per-org", max_runs=1)]
    workflow = Hatchet(config=ClientConfig(token=token)).workflow(
        name="w", concurrency=limit if limit_on_the_workflow else None
    )
    workflow.task(name="work", concurrency=[] if limit_on_the_workflow else limit)(lambda input, ctx: None)
    workflow.on_failure_task(name="give-up")(lambda input, ctx: None)
    return workflow


def test_a_tenant_limit_on_a_workflow_with_several_tasks_is_refused_before_the_engine_sees_it(monkeypatch):
    import pytest
    from agent_testing import orchestrator_fake

    fake = orchestrator_fake.install_for(monkeypatch)
    with pytest.raises(ValueError, match="of the task that does the work"):
        orchestrator_client.register_workflows([_real_workflow(limit_on_the_workflow=True)])
    assert fake.admin.put_calls == []

    orchestrator_client.register_workflows([_real_workflow(limit_on_the_workflow=False)])
    assert fake.admin.put_calls == ["w"]


def test_a_second_worker_in_one_process_is_refused(monkeypatch):
    import pytest
    from agent_testing import orchestrator_fake

    fake = orchestrator_fake.install_for(monkeypatch)
    orchestrator_client.start_worker("first", [fake.workflow(name="a")], slots=1)
    with pytest.raises(RuntimeError, match="already runs the Hatchet worker first"):
        orchestrator_client.start_worker("second", [fake.workflow(name="b")], slots=1)
