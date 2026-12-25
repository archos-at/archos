from __future__ import annotations

from dataclasses import fields

from agent_host.jobs.agent_job import JobRequest
from agent_host.jobs.submit import _build_run_agent_payload


def _sample_payload():
    return _build_run_agent_payload(
        configure_logging=True,
        log_level=20,
        db_url="postgresql://x/y",
        config_path="/app/configs/c.yml",
        job_id="job-1",
        input_text="research this",
        agent_type="researcher",
        parent_trace_context=("span", "fn", "fname", "run", 123, "conv", {"tag": "v"}),
        data_sources=["web"],
        project_context="ctx",
        project_memory="PROJECT_MEMORY v1\n- Atrium ist OIB 2.3",
        model_overrides={"group": "model"},
        usage_context={"identity": {"organization_id": "org"}},
        run_id="run-1",
    )


def test_the_payload_carries_exactly_the_fields_of_a_job_and_the_log_settings():
    assert _sample_payload().keys() == {"configure_logging", "log_level", *(field.name for field in fields(JobRequest))}


def test_a_job_s_project_collection_comes_from_the_signed_envelope_alone(monkeypatch):
    from agent_testing.envelope import SECRET
    from agent_testing.envelope import signed_envelope

    from agent_host.jobs.access import derive_project_collection
    from agent_host.jobs.submit import signed_job_scope

    monkeypatch.setenv("INTERNAL_API_TOKEN", SECRET)
    header, signature = signed_envelope(
        organizationId="org_1", userId="user_1", collectionScope=["base_corpus", "proj_signed"]
    )
    assert signed_job_scope({"header": header, "signature": signature}) == ["base_corpus", "proj_signed"]
    assert derive_project_collection(signed_job_scope({"header": header, "signature": signature})) == "proj_signed"
    assert signed_job_scope({"header": header, "signature": "0" * 64}) is None
