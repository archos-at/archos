from __future__ import annotations

from dataclasses import fields

import pytest

from agent_host.jobs import payload_crypto
from agent_host.jobs import research_workflow
from agent_host.jobs import worker as worker_mod
from agent_host.jobs.agent_job import JobRequest

OLD_PAYLOAD = {
    "configure_logging": False,
    "log_level": 20,
    "scheduler_address": "tcp://127.0.0.1:8786",
    "db_url": "sqlite:///unused.db",
    "config_file_path": "configs/config.yml",
    "job_id": "job-old",
    "input_text": "pre-upgrade question",
    "agent_config_name": "deep_research_agent",
    "agent_type": "researcher",
    "claim_owner": "host:123",
    "collection_scope": ["proj_p1"],
    "auth_token": "bearer",
    "available_documents": None,
    "platform_lessons": None,
    "user_info": None,
    "clarifier_result": None,
    "memory_reflection_enabled": True,
    "memory_reflection_llm": None,
}


@pytest.fixture
def db_url(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path}/jobs.db"
    monkeypatch.setenv("NAT_JOB_STORE_DB_URL", url)
    monkeypatch.delenv("DEEP_CHECKPOINT_DB", raising=False)
    return url


@pytest.fixture
def replayed(monkeypatch) -> list:
    calls: list = []

    async def _read_like_the_real_one(configure_logging, log_level, **payload):
        JobRequest(**payload)
        calls.append(payload)

    monkeypatch.setattr(worker_mod, "run_agent_job", _read_like_the_real_one)
    monkeypatch.setattr(worker_mod.run_ownership, "take_ownership", _owns)  # ownership: test_run_ownership.py
    return calls


def _run(payload: dict) -> research_workflow.ResearchRunInput:
    return research_workflow.ResearchRunInput(
        job_id=payload["job_id"],
        organization_id="org-a",
        priority="interactive",
        payload=payload_crypto.serialize_encrypted(payload),
    )


async def test_an_old_payload_replays_without_its_retired_keys(db_url, replayed):
    await research_workflow.run_task(_run(dict(OLD_PAYLOAD)))

    assert len(replayed) == 1
    assert not worker_mod.RETIRED_PAYLOAD_KEYS & replayed[0].keys()
    assert replayed[0]["input_text"] == "pre-upgrade question"


async def _run_and_collect_failure(payload: dict) -> BaseException:
    with pytest.raises(Exception) as raised:
        await worker_mod.run_stored_job("sqlite:///unused.db", payload["job_id"], _run(payload).payload)
    return raised.value


async def test_unknown_key_in_a_new_payload_still_fails(db_url, replayed):
    new_payload = {k: v for k, v in OLD_PAYLOAD.items() if k not in worker_mod.RETIRED_PAYLOAD_KEYS}
    new_payload.update(job_id="job-new", not_a_parameter=1)

    error = await _run_and_collect_failure(new_payload)

    assert replayed == []
    assert isinstance(error, TypeError)
    assert "not_a_parameter" in str(error)


async def test_a_retired_key_does_not_hide_an_unknown_one(db_url, replayed):
    payload = {**OLD_PAYLOAD, "job_id": "job-mixed", "not_a_parameter": 1}

    error = await _run_and_collect_failure(payload)

    assert replayed == []
    assert isinstance(error, TypeError)
    assert "not_a_parameter" in str(error)
    assert "scheduler_address" not in str(error)


def test_no_retired_key_is_a_field_again():
    assert not worker_mod.RETIRED_PAYLOAD_KEYS & {field.name for field in fields(JobRequest)}


async def _owns(*_args) -> bool:
    return True
