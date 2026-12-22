from __future__ import annotations

from agent.common import orchestrator_client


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
