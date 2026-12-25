from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from agent_host.jobs.run_ledger_fold import JOB_DEGRADED_EVENT_TYPE
from agent_host.jobs.run_ledger_fold import RUN_LEDGER_EVENT_TYPE
from agent_host.jobs.run_ledger_fold import RunLedgerFold

SCHEMA_PATH = (
    Path(__file__).resolve().parents[3] / "apps" / "workspace" / "tests" / "fixtures" / "run-ledger.schema.json"
)
RUN_ID = "b3f0f0a0-0000-4000-8000-000000000001"


@pytest.fixture(scope="module")
def schema() -> dict[str, Any]:
    with SCHEMA_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


def validator(schema: dict[str, Any], name: str) -> Draft202012Validator:
    return Draft202012Validator({**schema["$defs"][name], "$defs": schema["$defs"]})


class FakeClient:
    def __init__(self, *, accepts: bool = True, raises: bool = False) -> None:
        self.accepts = accepts
        self.raises = raises
        self.appends: list[Any] = []
        self.finishes: list[Any] = []

    async def append(self, run_id: str, body: Any) -> bool:
        if self.raises:
            raise RuntimeError("the BFF is down")
        self.appends.append(body)
        return self.accepts

    async def finish(self, run_id: str, body: Any) -> bool:
        if self.raises:
            raise RuntimeError("the BFF is down")
        self.finishes.append(body)
        return self.accepts


class FakeStore:
    job_id = "job-1"

    def __init__(self) -> None:
        self.events: list[dict] = []

    def store(self, event: dict) -> None:
        self.events.append(event)

    def flush(self) -> None:
        return None


def make_fold(**kwargs: Any) -> tuple[RunLedgerFold, FakeStore, FakeClient]:
    store = FakeStore()
    client = kwargs.pop("client", None) or FakeClient()
    fold = RunLedgerFold(
        job_id="job-1",
        run_id=kwargs.pop("run_id", RUN_ID),
        event_store=store,
        client=client,
        autoflush=kwargs.pop("autoflush", False),
        **kwargs,
    )
    return fold, store, client


def snapshots(store: FakeStore) -> list[dict]:
    return [event["data"]["ledger"] for event in store.events if event["type"] == RUN_LEDGER_EVENT_TYPE]


ERROR_EVENT = {"type": "job.error", "data": {"error": "Der Anbieter hat abgebrochen.", "error_type": "X"}}


class TestTheMapping:
    def test_it_listens_for_the_spelling_the_runner_writes(self) -> None:
        from agent_host.jobs.runner import JOB_DEGRADED_EVENT_TYPE as runner_degraded

        assert JOB_DEGRADED_EVENT_TYPE == runner_degraded

    async def test_a_run_the_worker_takes_up_is_running_long_before_it_ends(self) -> None:
        store, client = FakeStore(), FakeClient()
        fold = RunLedgerFold(job_id="job-1", run_id=RUN_ID, event_store=store, client=client)
        fold.start()
        await asyncio.sleep(0.05)

        assert [body.status for body in client.appends] == ["running"]
        assert [ledger["status"] for ledger in snapshots(store)] == ["running"]

    async def test_a_failure_is_an_error_with_its_reason(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.observe(ERROR_EVENT)
        await fold.close()

        ledger = fold.snapshot()
        assert ledger["status"] == "failed"
        assert ledger["error"]["reason"] == "Der Anbieter hat abgebrochen."
        assert [body.error.reason for body in client.finishes] == ["Der Anbieter hat abgebrochen."]

    async def test_a_cancelled_run_is_its_status_and_sends_no_finish(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.observe({"type": "job.cancelled", "data": {}})
        await fold.close()

        assert fold.snapshot()["status"] == "cancelled"
        assert client.finishes == []
        assert client.appends[-1].status == "cancelled"

    async def test_a_salvaged_run_is_interrupted_and_still_has_its_result(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.observe({"type": "job.degraded", "data": {"research_truncated": True}})
        fold.note_result(report_message_id="msg-1")
        await fold.close()

        ledger = fold.snapshot()
        assert ledger["status"] == "interrupted"
        assert ledger["result"]["reportMessageId"] == "msg-1"
        assert "error" not in ledger
        assert client.finishes[-1].result.report_message_id == "msg-1"

    async def test_a_run_cut_short_before_any_phase_is_interrupted_and_still_has_its_result(self) -> None:
        fold, _store, client = make_fold()
        fold.observe({"type": "job.degraded", "data": {"research_truncated": True}})
        fold.note_result(report_message_id="msg-1")
        await fold.close()

        ledger = fold.snapshot()
        assert ledger["status"] == "interrupted"
        assert ledger["result"]["reportMessageId"] == "msg-1"
        assert client.appends[-1].status == "interrupted"

    async def test_an_error_after_the_report_is_stored_does_not_unmake_the_run(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.note_result(report_message_id="msg-1")
        fold.observe({"type": "job.error", "data": {"error": "exporter stop failed", "error_type": "X"}})
        await fold.close()

        ledger = fold.snapshot()
        assert ledger["status"] == "done"
        assert "error" not in ledger
        assert [body.status for body in client.appends if body.status] == ["done"]
        assert client.finishes[-1].error is None

    async def test_a_failed_run_stays_failed_whatever_is_reported_afterwards(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.observe(ERROR_EVENT)
        fold.observe({"type": "job.cancelled", "data": {}})
        fold.note_result(report_message_id="msg-1")
        await fold.close(status="running")

        assert fold.snapshot()["status"] == "failed"
        assert all(body.status in (None, "failed") for body in client.appends)

    async def test_a_finished_run_says_what_it_left_behind(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        fold.note_result(report_message_id="msg-1", file_id="doc-7")
        await fold.close()

        ledger = fold.snapshot()
        assert ledger["status"] == "done"
        assert ledger["result"]["fileId"] == "doc-7"
        assert ledger["finishedAt"]
        assert client.finishes[-1].result.file_id == "doc-7"


class TestTheBasis:
    async def test_the_named_documents_are_on_the_first_snapshot_and_the_first_append(self) -> None:
        fold, store, client = make_fold(
            basis=[
                {"name": "Einreichplan.pdf", "title": "Einreichplan", "shelf": "project"},
                {"name": "", "shelf": "project"},
            ]
        )
        fold.start()
        await fold.flush()

        assert snapshots(store)[0]["basis"] == [
            {"name": "Einreichplan.pdf", "title": "Einreichplan", "shelf": "project", "loci": []}
        ]
        assert [doc.name for doc in client.appends[0].basis] == ["Einreichplan.pdf"]
        await fold.flush(force=True)
        assert all(body.basis is None for body in client.appends[1:])

    async def test_the_basis_validates_against_the_bff_schema(self, schema: dict[str, Any]) -> None:
        fold, store, client = make_fold(basis=[{"name": "Einreichplan.pdf", "shelf": "project"}])
        fold.start()
        await fold.flush(force=True)

        from agent.common.run_ledger import to_wire

        validator(schema, "runLedger").validate(snapshots(store)[-1])
        for body in client.appends:
            validator(schema, "runLedgerRequest").validate(to_wire(body))


class TestTheFlush:
    async def test_every_flush_puts_the_whole_ledger_on_the_job_stream(self) -> None:
        fold, store, _client = make_fold()
        fold.start()
        await fold.flush()
        fold.note_result(report_message_id="msg-1")
        await fold.flush()

        assert [(ledger["runId"], ledger["status"]) for ledger in snapshots(store)] == [
            (RUN_ID, "running"),
            (RUN_ID, "done"),
        ]

    async def test_an_event_that_changes_nothing_is_not_told(self) -> None:
        fold, store, _client = make_fold()
        fold.start()
        await fold.flush()
        fold.observe({"type": "job.heartbeat", "data": {"uptime_seconds": 30}})
        await fold.flush()
        assert len(snapshots(store)) == 1

    async def test_an_ingest_schedules_its_own_flush(self) -> None:
        store = FakeStore()
        fold = RunLedgerFold(job_id="job-1", run_id=RUN_ID, event_store=store, client=FakeClient())
        fold.observe({"type": "job.cancelled", "data": {}})
        await asyncio.sleep(0.05)
        assert len(snapshots(store)) == 1

    async def test_a_status_the_store_took_is_not_sent_again(self) -> None:
        fold, _store, client = make_fold()
        fold.start()
        await fold.flush()
        await fold.flush(force=True)
        assert [body.status for body in client.appends] == ["running"]

    async def test_a_refused_append_is_retried_rather_than_lost(self) -> None:
        fold, _store, client = make_fold(client=FakeClient(accepts=False))
        fold.start()
        await fold.flush()
        await fold.flush(force=True)
        assert [body.status for body in client.appends] == ["running", "running"]

    async def test_without_a_run_id_it_narrates_and_posts_nothing(self) -> None:
        fold, store, client = make_fold(run_id=None)
        fold.start()
        fold.note_result(report_message_id="msg-1")
        await fold.close()

        assert client.appends == [] and client.finishes == []
        assert snapshots(store), "the live stream still carries the account"


class TestNothingFailsTheRun:
    async def test_a_client_that_raises_never_reaches_the_run(self) -> None:
        fold, store, _client = make_fold(client=FakeClient(raises=True))
        fold.start()
        fold.note_result(report_message_id="msg-1")
        await fold.close()
        assert snapshots(store), "the snapshot still went out"

    async def test_an_event_store_that_raises_never_reaches_the_run(self) -> None:
        class BrokenStore(FakeStore):
            def store(self, event: dict) -> None:
                raise RuntimeError("no database")

        fold = RunLedgerFold(
            job_id="job-1", run_id=RUN_ID, event_store=BrokenStore(), client=FakeClient(), autoflush=False
        )
        fold.start()
        await fold.close()

    async def test_a_malformed_event_is_ignored(self) -> None:
        fold, _store, _client = make_fold()
        for event in ({}, {"type": "job.degraded"}, {"type": "job.degraded", "data": "nonsense"}):
            fold.observe(event)
        assert fold.snapshot()["status"] == "created"

    async def test_the_wrapped_store_still_stores_everything(self) -> None:
        fold, store, _client = make_fold()
        wrapped = fold.observing(store)
        wrapped.store({"type": "job.heartbeat", "data": {}})
        wrapped.store({"type": "job.cancelled", "data": {}})
        wrapped.flush()

        assert [event["type"] for event in store.events] == ["job.heartbeat", "job.cancelled"]
        assert wrapped.job_id == "job-1"
        assert fold.snapshot()["status"] == "cancelled"


class TestTheContract:
    async def test_every_body_a_whole_run_sends_validates(self, schema: dict[str, Any]) -> None:
        fold, store, client = make_fold(basis=[{"name": "Einreichplan.pdf", "shelf": "project"}])
        fold.start()
        await fold.flush()
        fold.note_result(report_message_id="8f1a0f7e-2b1f-4a4e-9a4e-2f0f1a6d9c31")
        await fold.close()

        from agent.common.run_ledger import to_wire

        request = validator(schema, "runLedgerRequest")
        assert client.appends and client.finishes
        for body in [*client.appends, *client.finishes]:
            request.validate(to_wire(body))

        ledger = validator(schema, "runLedger")
        assert snapshots(store)
        for payload in snapshots(store):
            ledger.validate(payload)

    async def test_an_over_long_reason_is_cut_before_it_is_sent(self, schema: dict[str, Any]) -> None:
        fold, store, _client = make_fold()
        fold.observe({"type": "job.error", "data": {"error": "ü" * 900}})
        await fold.flush()
        validator(schema, "runLedger").validate(snapshots(store)[-1])
