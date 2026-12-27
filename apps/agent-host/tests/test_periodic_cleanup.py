from __future__ import annotations

from datetime import UTC
from datetime import datetime
from datetime import timedelta

import pytest

from agent_host.jobs.event_store import EventStore
from agent_host.routes.job_event_cleanup import run_event_cleanup


@pytest.fixture
def db_url(tmp_path):
    return f"sqlite+aiosqlite:///{tmp_path / 'test_cleanup.db'}"


@pytest.fixture(autouse=True)
def clear_event_store_caches():
    EventStore._tables_initialized.clear()
    yield
    EventStore._tables_initialized.clear()


def _backdate_event(db_url: str, hours: int, event_id: int):
    from sqlalchemy import text

    engine = EventStore._get_or_create_sync_engine(db_url)
    old_time = datetime.now(UTC) - timedelta(hours=hours)
    with engine.connect() as conn:
        conn.execute(
            text("UPDATE job_events SET created_at = :ts WHERE id = :event_id"),
            {"ts": old_time.replace(tzinfo=None), "event_id": event_id},
        )
        conn.commit()


def _create_expired_job(db_url: str, job_id: str):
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
        conn.execute(
            text(
                "INSERT OR REPLACE INTO job_info "
                "(job_id, status, expiry_seconds, is_expired, created_at, updated_at) "
                "VALUES (:job_id, 'success', 3600, :is_expired, :ts, :ts)"
            ),
            {
                "job_id": job_id,
                "is_expired": True,
                "ts": datetime.now(UTC).replace(tzinfo=None),
            },
        )
        conn.commit()


class TestRunEventCleanup:
    @pytest.mark.asyncio
    async def test_reports_what_the_cycle_removed(self, db_url):

        EventStore(db_url, job_id="expired-job").store({"type": "test", "data": {}})
        _create_expired_job(db_url, "expired-job")

        counts = await run_event_cleanup(db_url, retention_seconds=86400, is_postgres=False)

        assert counts["expired_job_events"] == 1
        assert counts["old_events"] == 0

    @pytest.mark.asyncio
    async def test_combined_time_and_expired_cleanup(self, db_url):

        store1 = EventStore(db_url, job_id="old-job")
        store1.store({"type": "old.event", "data": {}})
        store1.store({"type": "new.event", "data": {}})
        _backdate_event(db_url, hours=2, event_id=1)

        store2 = EventStore(db_url, job_id="expired-job")
        store2.store({"type": "test", "data": {}})
        _create_expired_job(db_url, "expired-job")

        store3 = EventStore(db_url, job_id="live-job")
        store3.store({"type": "test", "data": {}})

        await run_event_cleanup(db_url, retention_seconds=3600, is_postgres=False)

        assert [event["type"] for event in EventStore.get_events(db_url, "old-job")] == ["new.event"]
        assert len(EventStore.get_events(db_url, "expired-job")) == 0
        assert len(EventStore.get_events(db_url, "live-job")) == 1
