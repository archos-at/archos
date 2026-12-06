from __future__ import annotations

from datetime import UTC
from datetime import datetime
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from unittest.mock import MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from agent.auth import Principal
from agent_host.jobs import access as job_access
from agent_host.jobs.event_store import EventStore
from agent_host.routes import job_handlers
from agent_host.routes import job_kill
from agent_host.routes import job_reaper
from agent_host.routes.job_reaper import GHOST_JOB_TIMEOUT_SECONDS
from agent_host.routes.job_reaper import _find_stale_jobs
from agent_host.routes.job_reaper import reap_stale_jobs_once


@pytest.fixture
def db_url(tmp_path):
    return f"sqlite+aiosqlite:///{tmp_path / 'test_cancel_and_reaper.db'}"


@pytest.fixture(autouse=True)
def clear_event_store_caches():
    EventStore._tables_initialized.clear()
    job_access._job_access_schema_initialized.clear()
    yield
    EventStore._tables_initialized.clear()
    job_access._job_access_schema_initialized.clear()


def _insert_job_info(
    db_url: str,
    job_id: str,
    *,
    status: str,
    age_seconds: int = 0,
) -> None:
    from sqlalchemy import text

    engine = EventStore._get_or_create_sync_engine(db_url)
    with engine.connect() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS job_info ("
                "  job_id TEXT PRIMARY KEY,"
                "  status TEXT,"
                "  config_file TEXT,"
                "  error TEXT,"
                "  output_path TEXT,"
                "  created_at DATETIME,"
                "  updated_at DATETIME,"
                "  expiry_seconds INTEGER,"
                "  output TEXT,"
                "  is_expired BOOLEAN DEFAULT 0"
                ")"
            )
        )
        ts = (datetime.now(UTC) - timedelta(seconds=age_seconds)).replace(tzinfo=None)
        conn.execute(
            text(
                "INSERT OR REPLACE INTO job_info "
                "(job_id, status, created_at, updated_at, expiry_seconds, is_expired) "
                "VALUES (:job_id, :status, :ts, :ts, 3600, 0)"
            ),
            {"job_id": job_id, "status": status, "ts": ts},
        )
        conn.commit()


def _backdate_events(db_url: str, job_id: str, age_seconds: int) -> None:
    from sqlalchemy import text

    engine = EventStore._get_or_create_sync_engine(db_url)
    ts = (datetime.now(UTC) - timedelta(seconds=age_seconds)).replace(tzinfo=None)
    with engine.connect() as conn:
        conn.execute(
            text("UPDATE job_events SET created_at = :ts WHERE job_id = :job_id"),
            {"ts": ts, "job_id": job_id},
        )
        conn.commit()


STALE_AGE = GHOST_JOB_TIMEOUT_SECONDS + 60
ACTIVE_STATUSES = ("running", "submitted")


class TestFindStaleJobs:
    def test_finds_running_job_with_stale_events(self, db_url):
        _insert_job_info(db_url, "job-stale", status="running", age_seconds=STALE_AGE)
        EventStore(db_url, "job-stale").store({"type": "job.heartbeat", "data": {}})
        _backdate_events(db_url, "job-stale", STALE_AGE)

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == ["job-stale"]

    def test_skips_running_job_with_recent_events(self, db_url):
        _insert_job_info(db_url, "job-live", status="running", age_seconds=STALE_AGE)
        EventStore(db_url, "job-live").store({"type": "job.heartbeat", "data": {}})

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == []

    def test_finds_stale_submitted_job_with_zero_events(self, db_url):
        _insert_job_info(db_url, "job-stuck", status="submitted", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == ["job-stuck"]

    def test_skips_recent_submitted_job(self, db_url):
        _insert_job_info(db_url, "job-new", status="submitted", age_seconds=0)
        EventStore._ensure_table_exists(db_url)

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == []

    def test_skips_terminal_jobs_regardless_of_age(self, db_url):
        _insert_job_info(db_url, "job-done", status="success", age_seconds=STALE_AGE)
        _insert_job_info(db_url, "job-failed", status="failure", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == []

    def test_finds_stale_eventless_running_job(self, db_url):
        _insert_job_info(db_url, "job-crashed", status="running", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)

        assert _find_stale_jobs(db_url, ACTIVE_STATUSES) == ["job-crashed"]


class TestReapStaleJobsOnce:
    @pytest.mark.asyncio
    async def test_reaps_stale_running_job_and_leaves_a_queued_job_alone(self, db_url):
        from nat.front_ends.fastapi.async_jobs.job_store import JobStatus
        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        _insert_job_info(db_url, "job-stuck", status="running", age_seconds=STALE_AGE)
        _insert_job_info(db_url, "job-queued", status="submitted", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)
        job_store = JobStore(scheduler_address="", db_url=db_url)

        reaped = await reap_stale_jobs_once(job_store, db_url)

        assert reaped == ["job-stuck"]
        job = await job_store.get_job("job-stuck")
        assert job.status == JobStatus.FAILURE.value
        assert job.error == "Job timed out (no heartbeat received from worker)"
        assert (await job_store.get_job("job-queued")).status == JobStatus.SUBMITTED.value

        events = EventStore.get_events(db_url, "job-stuck")
        assert [event["type"] for event in events] == ["job.error"]
        assert events[0]["data"]["error_type"] == "GhostJobTimeout"

    @pytest.mark.asyncio
    async def test_reaper_does_not_flip_job_completed_after_detection(self, db_url, monkeypatch):
        import json

        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        _insert_job_info(db_url, "job-1", status="success", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)
        job_store = JobStore(scheduler_address="", db_url=db_url)
        await job_store.update_status("job-1", "success", output={"report": "r"})
        monkeypatch.setattr(job_reaper, "_find_stale_jobs", lambda *args, **kwargs: ["job-1"])

        assert await reap_stale_jobs_once(job_store, db_url) == []

        job = await job_store.get_job("job-1")
        assert job.status == "success"
        assert json.loads(job.output) == {"report": "r"}
        assert job.error is None
        assert EventStore.get_events(db_url, "job-1") == []

    @pytest.mark.asyncio
    async def test_no_stale_jobs_is_a_no_op(self, db_url):
        _insert_job_info(db_url, "job-live", status="running", age_seconds=0)
        EventStore(db_url, "job-live").store({"type": "job.heartbeat", "data": {}})
        job_store = SimpleNamespace(update_status=AsyncMock())

        reaped = await reap_stale_jobs_once(job_store, db_url)

        assert reaped == []
        job_store.update_status.assert_not_awaited()


@pytest.fixture
async def cancel_app(db_url, monkeypatch):
    import agent_host.routes.jobs as jobs_routes
    from nat.front_ends.fastapi.async_jobs import job_store as job_store_module

    monkeypatch.setattr(
        job_handlers,
        "require_verified_principal",
        lambda: Principal(type="jwt", sub="user-1", email="user@example.com"),
    )

    job_store = SimpleNamespace(get_job=AsyncMock(), update_status=AsyncMock(), conditional_wins=True)

    async def _conditional_write(store, job_id, status, **kwargs):
        if not store.conditional_wins:
            return False
        await store.update_status(job_id, status, **kwargs)
        return True

    monkeypatch.setattr(job_handlers, "_update_status_if_not_terminal", _conditional_write)

    monkeypatch.setattr(job_kill, "_update_status_if_not_terminal", _conditional_write)

    monkeypatch.setattr(job_reaper, "_update_status_if_not_terminal", _conditional_write)
    job_store.notify = AsyncMock(return_value=True)
    monkeypatch.setattr(job_kill, "notify_job_outcome_from_access", job_store.notify)
    monkeypatch.setattr(job_reaper, "notify_job_outcome_from_access", job_store.notify)
    monkeypatch.setattr(job_store_module, "JobStore", lambda **kwargs: job_store)
    worker = SimpleNamespace(
        _db_url=db_url,
        _config_file_path="config.yml",
        _front_end_config=SimpleNamespace(expiry_seconds=86400),
    )

    app = FastAPI()
    await jobs_routes.register_job_routes(app, MagicMock(), worker)
    return app, job_store


def _job(status: str) -> SimpleNamespace:
    return SimpleNamespace(job_id="job-1", status=status, error=None, created_at=None)


class TestCancelRoute:
    @pytest.mark.asyncio
    async def test_cancel_submitted_job_is_allowed(self, cancel_app, db_url):
        from nat.front_ends.fastapi.async_jobs.job_store import JobStatus

        app, job_store = cancel_app
        job_store.get_job.return_value = _job("submitted")

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "interrupted"
        job_store.update_status.assert_awaited_once_with("job-1", JobStatus.INTERRUPTED, error="cancelled by user")

        events = EventStore.get_events(db_url, "job-1")
        assert [event["type"] for event in events] == ["job.cancellation_requested"]
        assert events[0]["data"]["reason"] == "cancelled by user"

    @pytest.mark.asyncio
    async def test_cancel_running_job_is_allowed(self, cancel_app):
        from nat.front_ends.fastapi.async_jobs.job_store import JobStatus

        app, job_store = cancel_app
        job_store.get_job.return_value = _job("running")

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 200
        job_store.update_status.assert_awaited_once_with("job-1", JobStatus.INTERRUPTED, error="cancelled by user")

    @pytest.mark.asyncio
    @pytest.mark.parametrize("terminal_status", ["success", "failure", "interrupted"])
    async def test_cancel_terminal_job_rejected_with_400(self, cancel_app, terminal_status):
        app, job_store = cancel_app
        job_store.get_job.return_value = _job(terminal_status)

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 400
        job_store.update_status.assert_not_awaited()
        job_store.notify.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_cancel_reports_the_outcome_it_wrote(self, cancel_app, db_url):
        app, job_store = cancel_app
        job_store.get_job.return_value = _job("running")

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 200
        job_store.notify.assert_awaited_once_with(job_id="job-1", db_url=db_url, status="interrupted")

    @pytest.mark.asyncio
    async def test_a_cancel_losing_the_race_to_the_finish_changes_nothing(self, cancel_app, db_url):
        app, job_store = cancel_app
        job_store.get_job.return_value = _job("running")
        job_store.conditional_wins = False

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 400
        job_store.update_status.assert_not_awaited()
        job_store.notify.assert_not_awaited()
        EventStore._ensure_table_exists(db_url)
        assert EventStore.get_events(db_url, "job-1") == []

    @pytest.mark.asyncio
    async def test_cancel_of_a_waiting_job_cancels_its_hatchet_run_and_reports(
        self, cancel_app, db_url, hatchet, monkeypatch
    ):
        from agent_host.jobs import orchestrator_runs

        orchestrator_runs.record(db_url, "job-1", "run-abc")
        app, job_store = cancel_app
        job_store.get_job.return_value = _job("submitted")

        with TestClient(app) as client:
            response = client.post("/v1/jobs/async/job/job-1/cancel")

        assert response.status_code == 200
        hatchet.runs.aio_cancel.assert_awaited_once_with("run-abc")
        assert orchestrator_runs.run_id_for(db_url, "job-1") is None
        job_store.notify.assert_awaited_once_with(job_id="job-1", db_url=db_url, status="interrupted")


class TestKillActiveRoute:
    @pytest.fixture
    async def kill_app(self, db_url, monkeypatch):
        import agent_host.routes.jobs as jobs_routes
        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        notify = AsyncMock(return_value=True)
        monkeypatch.setattr(job_kill, "notify_job_outcome_from_access", notify)
        monkeypatch.setattr(job_reaper, "notify_job_outcome_from_access", notify)
        monkeypatch.setenv("INTERNAL_API_TOKEN", "secret")

        _insert_job_info(db_url, "job-running", status="running")
        _insert_job_info(db_url, "job-queued", status="submitted")
        _insert_job_info(db_url, "job-done", status="success")
        EventStore._ensure_table_exists(db_url)
        job_store = JobStore(scheduler_address="", db_url=db_url)
        worker = SimpleNamespace(
            _db_url=db_url,
            _config_file_path="config.yml",
            _front_end_config=SimpleNamespace(expiry_seconds=86400),
        )
        app = FastAPI()
        await jobs_routes.register_job_routes(app, MagicMock(), worker)
        return SimpleNamespace(app=app, job_store=job_store, notify=notify)

    @pytest.mark.asyncio
    async def test_without_the_internal_token_nothing_is_killed(self, kill_app):
        with TestClient(kill_app.app) as client:
            response = client.post("/v1/internal/jobs/kill-active")

        assert response.status_code == 403
        assert (await kill_app.job_store.get_job("job-running")).status == "running"

    @pytest.mark.asyncio
    async def test_every_live_job_is_interrupted_stopped_and_reported(self, kill_app, db_url):

        with TestClient(kill_app.app) as client:
            response = client.post("/v1/internal/jobs/kill-active", headers={"x-grid-internal-token": "secret"})

        assert response.status_code == 200
        body = response.json()
        assert sorted(body["killed"]) == ["job-queued", "job-running"]
        assert body["failed"] == []
        for job_id in ("job-running", "job-queued"):
            job = await kill_app.job_store.get_job(job_id)
            assert job.status == "interrupted"
            assert job.error == job_kill.KILL_REASON
            kill_app.notify.assert_any_await(job_id=job_id, db_url=db_url, status="interrupted")
            assert [e["type"] for e in EventStore.get_events(db_url, job_id)] == ["job.cancellation_requested"]
        assert (await kill_app.job_store.get_job("job-done")).status == "success"
        assert kill_app.notify.await_count == 2

    @pytest.mark.asyncio
    async def test_a_job_finishing_mid_sweep_keeps_its_verdict(self, kill_app, monkeypatch):

        monkeypatch.setattr(job_kill, "_find_active_job_ids", lambda *args, **kwargs: ["job-done"])

        with TestClient(kill_app.app) as client:
            response = client.post("/v1/internal/jobs/kill-active", headers={"x-grid-internal-token": "secret"})

        assert response.json()["already_finished"] == 1
        assert response.json()["killed"] == []
        assert (await kill_app.job_store.get_job("job-done")).status == "success"
        kill_app.notify.assert_not_awaited()


class TestReaperReportsItsVerdict:
    @pytest.mark.asyncio
    async def test_a_reaped_job_is_reported_as_failed(self, db_url, monkeypatch):
        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        _insert_job_info(db_url, "job-stuck", status="running", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)
        notify = AsyncMock(return_value=True)
        monkeypatch.setattr(job_kill, "notify_job_outcome_from_access", notify)
        monkeypatch.setattr(job_reaper, "notify_job_outcome_from_access", notify)

        reaped = await reap_stale_jobs_once(JobStore(scheduler_address="", db_url=db_url), db_url)

        assert reaped == ["job-stuck"]
        notify.assert_awaited_once_with(
            job_id="job-stuck", db_url=db_url, status="failure", error=job_reaper.GHOST_JOB_ERROR
        )

    @pytest.mark.asyncio
    async def test_a_job_that_finished_first_is_not_reported_by_the_reaper(self, db_url, monkeypatch):
        from nat.front_ends.fastapi.async_jobs.job_store import JobStore

        _insert_job_info(db_url, "job-1", status="success", age_seconds=STALE_AGE)
        EventStore._ensure_table_exists(db_url)
        monkeypatch.setattr(job_reaper, "_find_stale_jobs", lambda *args, **kwargs: ["job-1"])
        notify = AsyncMock(return_value=True)
        monkeypatch.setattr(job_kill, "notify_job_outcome_from_access", notify)
        monkeypatch.setattr(job_reaper, "notify_job_outcome_from_access", notify)

        assert await reap_stale_jobs_once(JobStore(scheduler_address="", db_url=db_url), db_url) == []
        notify.assert_not_awaited()
