---
status: accepted
date: 2026-11-03
decision-makers: Platform
consulted: product owner
informed: everyone working in this repo
---

# Background work runs on self-hosted Hatchet, with fairness keyed on the organization, in place of our claim queues

## Context and Problem Statement

Since ADR-0021, ADR-0076 and ADR-0079 we ran every background path on queues we
built ourselves: `ingest_job_queue`, `research_job_queue` and `bff_job_queue`,
each with its own claim (`FOR UPDATE SKIP LOCKED`), heartbeats, stale-claim
reaping, attempt limits and dead rows; a per-office fair claim order; a
fleet-wide vision slot pool on Dragonfly (`common.lease_slots`); a sweep that
retries transient failures; a scheduler container that ticked every 30 s; and
status that the BFF pulls and reconciles when someone reads a list. That is a
workflow engine, written and kept by us, in two languages (ADR-0079: "two
implementations of one algorithm").

The bulk upload of 2026-11-02 measured where it fails. One office uploaded 556
files; production ran 16 concurrent ingest slots (8 `ingest-worker` pods x 2).

* **109 runs failed with no recorded reason.** The single SeaweedFS pod (1 GiB
  limit) went from a working set of 226 MB to 1,062 MB and restarted 5 times in
  15 minutes. Every download in those seconds failed, the job recorded no
  cause, and the BFF sweep retried the files only 5 and 10 minutes later. The
  object store's memory is fixed separately (#1462, 4 GiB; ADR-0043 is the
  split topology). What is ours to fix is that a transient failure had no
  immediate retry and no reason on record.
* **59 PDFs were read in about 18 s each and reported as about 21,600 s.** The
  18 s is the p50 of their `ingest-file` traces in Langfuse; the 21,600 s is
  `document_ingest_finished.duration_ms`. Status is pulled: nothing reconciled
  those documents until a chat turn six hours later read them
  (`docs/contributing/gotchas.md`, the two rows dated 2026-11-02).
* **Provider 402s failed ingest as a deterministic error.** The provider answers
  402 when the shared credit balance runs out; our classification treated it as
  a property of the file, so the file failed for good instead of waiting for
  the balance to come back.

Each of these is a gap in machinery a workflow engine ships: retry with backoff
per step, a recorded failure per attempt, an event when a run ends, scheduled
and cron runs. The question is which engine.

## Decision Drivers

* Operating cost at our scale. Peak load is a few task starts per second.
* Fairness across offices: one office's 556 files must not delay another
  office's single upload (the property ADR-0076 bought).
* One fleet-wide ceiling on vision calls, so more workers never mean more
  provider 429s (ADR-0076, ADR-0081).
* One engine for ingest, research runs, BFF jobs and schedules, so the
  algorithm exists once and not per language.
* Less code of our own: the change should remove more than it adds.
* No tenant content in a third party's database, even one we host.
* A real exit: the pipeline must not be written in one engine's SDK.
* AI-native (`docs/contributing/ai-native-tooling.md`): an agent can inspect,
  trigger and replay runs.

## Considered Options

1. **Hatchet, self-hosted.**
2. **Temporal, self-hosted.**
3. **Temporal Cloud.**
4. **DBOS** (durable workflows as a library over Postgres).
5. **The status quo**: keep and extend our claim queues.

## Decision Outcome

Chosen option 1, Hatchet self-hosted, because at our load it covers fairness,
retries, run events and schedules with one engine, and costs the fewest moving
parts to run. It replaces the claim queues in this change; there is no flag and
no second path.

**Shape in production.** Runbook: [`docs/deployment/hatchet.md`](../deployment/hatchet.md).

* The `hatchet-ha` Helm chart 0.21.0 with engine v0.114.2 (`hatchetChartVersion`,
  `hatchetImageTag`, through the chart's `sharedConfig.image.tag`): API, gRPC
  engine, controllers and scheduler as separate Deployments, 2 replicas each,
  each with a PodDisruptionBudget. `hatchet-lite` at the same tag runs only in
  Compose and CI. SDKs: Python `hatchet-sdk` 1.44.0, TypeScript
  `@hatchet-dev/typescript-sdk` 1.46.0.
* It runs in its own namespace, `background-work`. The chart's setup and
  worker-token Jobs add `SYS_PTRACE`, which the app namespace's `baseline` Pod
  Security Standard rejects, and the chart's Role lets the API read every Secret
  in its namespace. A Job copies the worker token into the app namespace.
* The message queue is RabbitMQ, on the owner's decision: Hatchet's HA guide and
  its production Compose both use it. It runs as `hatchet-rabbitmq`, a
  three-node `RabbitmqCluster` under the official RabbitMQ Cluster Operator,
  with a PDB, so it keeps quorum through one node's loss.
* Hatchet's database is its own CloudNativePG cluster, `background-work-pg`
  (2 instances, database and role `hatchet`), not the app cluster, so engine
  load cannot slow the app's queries. Run retention is 14 days (Hatchet's
  default is 30). Its PITR archive goes to an off-cluster bucket when a stack
  turns it on (`backgroundWorkPgBackup*`, off by default).

**Tasks.**

* `ingest-document` is a two-step DAG, `index` then `settle`, with
  `settle-failed` as its failure handler. `index` stays one step because the
  adapter holds a file's pages, text and chunks in memory from download to write
  (`LlamaIndexIngestor._ingest_job`), so "written" is the only boundary that
  can be saved cheaply. A repeated `index` is cheap where it costs most: every
  vision and transcription result is cached by content hash for 30 days.
  `settle` has retries of its own, so a BFF that is away for a moment costs a
  retried call, never a re-indexed file.
* `research-run`: a compare-and-set on `job_info` takes ownership before the
  agent runs (`jobs/run_ownership.py`), because Hatchet delivers at least once
  and a lost worker's task can run twice. A run past its execution timeout, or
  out of attempts, is recorded as FAILURE by the on-failure task.
* `bff-job`: one task, the job kind in its input. Its row in `bff_job_queue`
  stays the job's record; what the row and the run each hold after a failed
  attempt is under More Information.
* The scheduler container is gone. Each automation (`task_definitions`) has one
  Hatchet scheduled run at its next due time, computed in the office's time
  zone, because Hatchet crons take no time zone; migration 0192 adds
  `task_definitions.scheduled_run_id`. A fire is idempotent per due time, and
  `schedule-repair` re-schedules a definition whose run went missing. The
  maintenance sweeps are Hatchet cron tasks on the `bff-jobs` worker, one each,
  never overlapping; the 06:45 Vienna reminder runs hourly and gates itself on
  the office clock, so it stays on 06:45 across daylight-saving changes.
  (Corrected on 2026-11-11, under More Information: crons do take a time zone,
  and the reminder is now one zoned cron with no gate.)
* The worker pools keep their names: `ingest-worker`, `agent-worker`,
  `bff-jobs`. KEDA scales each on its workflow's backlog in Hatchet's tables:
  the runs in `v1_queue_item` plus those in `v1_task_runtime`
  (`hatchetBacklogQuery`, `app/keda-scaling.ts`). A run held back by its
  organization's limit is in neither, so it asks for no replica it could not use.

**Fairness and the ceiling.**

* Each task carries `GROUP_ROUND_ROBIN` keyed on `input.organization_id`, with
  `max_runs` per organization (`INGEST_MAX_PER_ORG`, `MAX_ACTIVE_JOBS_PER_ORG`):
  a free slot goes to the organizations in turn. This replaces ADR-0076's lane
  order. Ingestion has two workflows, `ingest-document` and
  `ingest-document-heavy` (files of `INGEST_HEAVY_FILE_BYTES` or more, on the
  high-memory pool), and they share ONE such limit: a named, tenant-scoped
  concurrency expression (`ingest-org`, `is_tenant_scoped=True`), which every
  task that declares the name consumes. Beside it a second tenant-scoped limit,
  `ingest-supersede`, `CANCEL_IN_PROGRESS` with one run per
  `input.document_id`, lets a re-upload of a document cancel the run still
  reading its old bytes (recorded superseded, never as a person's cancel).
* Interactive work goes before bulk inside an organization through run
  priority (`Priority.HIGH` and `LOW`), replacing ADR-0079's priority column.
* The fleet-wide vision ceiling stays the Dragonfly lease pool: page reading is
  not its own task, so no engine limit could hold the calls one task makes.

**Inputs carry no tenant content.** A run input holds ids, the organization,
the priority and our already-encrypted payload (`payload_crypto`, under
`JOB_PAYLOAD_KEK`), never document text or file names. Hatchet's database, its
dashboard and its backups hold nothing an office wrote.

**The engine stays replaceable.** The pipeline's step functions never import
`hatchet_sdk`. One thin layer per tier declares the tasks
(`knowledge/ingest_workflow.py`, `jobs/research_workflow.py`,
`bff/jobs-queue/orchestrator.ts`, `bff/scheduling/tasks.ts`), and the Python process
builds its one client in `agent.common.orchestrator_client`. Moving to Temporal means
rewriting those layers, not the pipeline.

**Status is pushed.** When an ingest job ends, `settle` calls
`POST /api/internal/ingest/settled` with the job ids (1 to 200). The BFF runs
its existing reconcile for those documents, which emits
`document_ingest_finished` once, with `processing_ms` and `settled_by` (`push`,
`read` or `sweep`). The read and the sweep stay as fallbacks.

**Cutover.** Apply the platform, deploy, then run
`python -m agent.knowledge.ingest_cutover` (an ingest worker also runs it every
minute from boot while `ingest_job_queue` holds jobs, since API pods on the old
release write it until the rollout ends) and `python -m agent_host.jobs.requeue_legacy` to re-submit what the
old ingest and research tables still hold. BFF jobs are re-dispatched by their
own sweep, and automations by `schedule-repair`. The old tables are no longer
written and stay until a later migration drops them. Rollback is reverting the
change: the previous release still claims from those tables.

### Consequences

* Good, because claim, heartbeat, reclaim, attempt limits, backoff and per-step
  retries are the engine's, and each attempt's error is recorded on the run.
  A download that fails while the object store restarts is retried in seconds,
  not at the next sweep.
* Good, because fairness and priority are one declaration on each task instead
  of a ranking query in Python and another in TypeScript, and the scheduler
  container and its 30 s tick are gone.
* Good, because status reaches the document when the job ends.
* Good, because the dashboard and REST API show every run, its input, attempts
  and timing, which took a `SELECT` on three tables before.
* Bad, because it is a new stateful platform to run: four Deployments, a
  three-node RabbitMQ, a second Postgres cluster, their backups and upgrades.
* Bad, because Hatchet v1 dates from 2025. It is younger than Temporal, and an
  engine bug is ours to diagnose. There is no flag to fall back on: the way
  back is reverting the release, and runs already started on Hatchet finish
  only once a release that runs on Hatchet is back.
* Bad, because the KEDA query reads Hatchet's internal tables, which can change
  between releases. The image tag is pinned, and the query is checked against
  the schema of that tag (`keda-scaling.spec.ts`); an upgrade re-checks it.
* Bad, because an unnamed concurrency key is scoped to one task
  (hatchet-dev/hatchet#4237, closed as not planned on 2026-09-23). A limit that
  must span task definitions has to be a named, tenant-scoped expression
  (`ConcurrencyExpression(name=…, is_tenant_scoped=True)`, SDK 1.44.0,
  `hatchet_sdk/types/concurrency.py`; the docs give engine ≥ 0.106.0). The two
  ingest workflows rely on it. On our pinned engine (v0.114.2) that is
  **unverified** until the CI engine job (`test_ingest_hatchet_engine.py`)
  runs both workflows against it; so is `CANCEL_IN_PROGRESS` beside a
  round-robin limit in one chain.
* Bad, because Hatchet delivers at least once. Research guards with an
  ownership compare-and-set; ingest relies on re-indexing replacing a file's
  chunks, and on one live run per job id (status-based idempotency on
  `input.job_id`).
* Neutral: finer ingest steps and page fan-out are future work. They need the
  parsed document persisted between steps, and they would undo ADR-0117's one
  worker per document.
* Neutral: ADR-0021 is superseded in part. Its submission writing a record,
  cancel as a status flip read by the `CancellationMonitor`, and event
  streaming from shared Postgres stand. Its claim, heartbeat and reclaim
  (points 2 and 4) are Hatchet's. Its status stays accepted.
* Neutral: ADR-0117 stands. "One document is one claim on one worker" reads as
  "one document is one `ingest-document` run"; its page pipeline runs inside
  `index` unchanged.
* Neutral: ADR-0043 is unaffected; it is the fix for the object store's memory.

### Confirmation

* **The engine tests, by hand.** The `Hatchet engine` workflow (`hatchet-engine.yml`,
  `workflow_dispatch` only; a `ci.yml` job until 2026-12-03, when it left CI to shorten
  every full run) starts
  `hatchet-lite` v0.114.2 and runs the ingest workflow, the research run and
  every `bff/*/hatchet.integration.spec.ts` (BFF jobs and scheduling) against
  it, then fails if any suite was skipped (`ci/hatchet_engine.sh require-ran`),
  because each suite skips without an engine.
* **One version.** `tests/test_ci_workflows.py` holds the `hatchet-lite` tag in
  `ci/hatchet_engine.sh` and Compose to `HATCHET_IMAGE_TAG`
  (`deploy/pulumi/src/config/background-work.ts`), so CI tests the engine
  production runs.
* **Scaling.** `deploy/pulumi/src/app/keda-scaling.spec.ts` holds the backlog
  query to Hatchet's tables and each pool's workflow.
* **One client.** `agent.common.orchestrator_client` is the only place a Python
  process builds the SDK client; `test_orchestrator_client.py` holds that tests
  replace it there.
* **Before the production cutover**, on staging, recorded in the PR or the
  release that does it:
  1. Replay a 556-file burst from one office plus one single upload from
     another. The single upload starts within seconds.
  2. Page reading never runs more than 32 at once.
  3. Killing a worker, an engine replica or a RabbitMQ node loses no file.
  4. `background-work-pg` CPU stays under 50 %.
  5. App latency is unchanged.
  6. Status arrives by push (`settled_by: push`).
  7. `task be:eval:answer-suite` runs before and after, and the report is
     attached.
* Nothing enforces "no tenant content in a run input" mechanically; each
  tier's input model holds ids and ciphertext only, and review is the gate.

## Pros and Cons of the Options

### Hatchet, self-hosted

* Good, because `GROUP_ROUND_ROBIN` with a CEL key (`input.organization_id`) is
  the per-office fairness we built by hand
  (docs.hatchet.run/v1/concurrency, read 2026-11-03).
* Good, because its docs give "hundreds of events and workflow runs per
  second" on a 4 CPU, 8 GB database
  (docs.hatchet.run/self-hosting/improving-performance, read 2026-11-03), far
  past our peak of a few task starts per second.
* Good, because one engine and one SDK per language serves every tier,
  scheduled runs and crons included.
* Bad, because an unnamed concurrency key does not span task definitions
  (#4237); a named tenant-scoped one does, from engine 0.106.0.
* Bad, because v1 is from 2025 and has a shorter production record than
  Temporal.
* Bad, because its crons are UTC only, so a schedule in an office's time zone
  is ours to compute.

### Temporal, self-hosted

* Good, because it is the most mature option, with years of production use at a
  scale far past ours.
* Bad, because it is four services (frontend, history, matching, worker) plus
  its persistence.
* Bad, because upgrades go one minor version at a time with a schema migration
  before each (docs.temporal.io/self-hosted-guide/upgrade-server, read
  2026-11-03), and the history shard count is fixed when the cluster is
  created.
* Bad, because it has no global concurrency cap, and fairness keys have been
  generally available only since 2026-05-05
  (temporal.io/changelog/priority-fairness-generally-available).
* Premise of the rejection: the operating cost of four services and sequential
  upgrades at a load of a few task starts per second. If our load grows past
  what one Hatchet installation handles, or a Hatchet defect costs us more than
  that operating cost, re-check. Temporal is the documented exit, which is why
  step functions never import an SDK.

### Temporal Cloud

* Good, because it removes the operating cost that rules out self-hosted
  Temporal.
* Bad, because run inputs, histories and metadata would live with a third
  party, and the platform decision is to self-host background work.
* Premise of the rejection: the decision to self-host. If that changes, this
  option is the first to re-check.

### DBOS

* Good, because it is a library over Postgres, with no engine to run.
* Bad, because its durable execution runs inside our own processes and writes
  to the database it is pointed at: either the app's Postgres takes the
  engine's load, or we run a second cluster anyway and gain little over an
  engine.
* Bad, because we did not find, in its documentation read on 2026-11-03,
  dispatch that rotates fairly across a group key as configuration. This was a
  reading, not a trial.
* Premise of the rejection: that reading. If DBOS queues offer group-fair
  dispatch, re-check; it would remove the engine Deployments this decision adds.

### The status quo

* Good, because it was running, tested and known.
* Bad, because every gap measured on 2026-11-02 (no reason on a failed run,
  retries only at the sweep, status only on read) is more machinery to write,
  twice, in Python and TypeScript.
* Premise of the rejection: the cost of growing our own engine in two languages,
  shown by the 2026-11-02 measurements.

### Postgres as Hatchet's only message queue

Hatchet can run without RabbitMQ (docs.hatchet.run/self-hosting, read
2026-11-03, lists it as optional), and at our load that would spare three
stateful pods. Rejected on the owner's decision, on the premise that Hatchet's
HA guide (docs.hatchet.run/self-hosting/high-availability, read 2026-11-03)
and its production Compose document RabbitMQ only, so a Postgres-only HA
install is the less-trodden path. If Hatchet documents Postgres-only as its HA
setup, re-check and drop RabbitMQ.

## More Information

* Supersedes ADR-0076 (ingestion's fair claim queue) and ADR-0079 (one claim
  substrate for all background work). Supersedes ADR-0021 in part (see
  Consequences). Related: ADR-0043, ADR-0081, ADR-0117.
* Sources, each read on 2026-11-03:
  [self-hosting](https://docs.hatchet.run/self-hosting),
  [high availability](https://docs.hatchet.run/self-hosting/high-availability),
  [concurrency](https://docs.hatchet.run/v1/concurrency),
  [improving performance](https://docs.hatchet.run/self-hosting/improving-performance),
  [hatchet-dev/hatchet#4237](https://github.com/hatchet-dev/hatchet/issues/4237),
  [Temporal priority and fairness GA, 2026-05-05](https://temporal.io/changelog/priority-fairness-generally-available),
  [Temporal server upgrades](https://docs.temporal.io/self-hosted-guide/upgrade-server).
  The Postgres-only launch post (`hatchet.run/launch-week-01/pg-only-mode`)
  answered 404 on 2026-11-03.
* Revisit when: `background-work-pg` CPU passes 50 % at normal load; RabbitMQ
  queue depth stays over 1,000 (the `RabbitmqQueueDepth` rule); the shared
  `ingest-org` limit fails the CI engine job on our pinned engine; or an engine defect costs a production incident
  the claim queues would not have had.

### The row and the run after a failed attempt (clarification, 2026-11-11)

An audit read `bff-job` as waiting twice after a failed attempt and counting
attempts twice: `failJob` writes `bff_job_queue.not_before = now() + delay` and
the run throws Hatchet's retry-after with the same delay; the row counts
`attempts` and the task declares `retries`. Both copies are needed, and it is
one wait, not two: both clocks start at the failure and end together.

* **Hatchet's retry-after is the timer.** It is what starts the next attempt,
  in the same run. Without it the retry comes at once, finds the row not due
  and ends as `skipped`; the job then waits for the dispatch sweep, up to three
  minutes past its backoff (120 s grace, 60 s interval).
* **The row's `not_before` is the record.** Three readers need it, and none can
  ask Hatchet. The take (`takeJob`) refuses a row that is not due, so a run
  that comes early does not cut the backoff short: a retry on an engine older
  than v0.111.0, which ignores retry-after, or a second run. The dispatch sweep
  (`listJobsToDispatch`) starts a run for a `queued` row only once it is due
  and 120 s have passed; its run carries a new idempotency key (the row's take
  changed), so without `not_before` it would start a second run in the middle
  of every backoff. And it is what recovers the retry Hatchet never makes: the
  pod died after the row was written and before the throw reached the engine
  (the reassigned run comes at once, finds the row not due and ends), or the
  run ran out of `retries`.
* **The delay is computed once** (`retryDelaySeconds`, `task.ts`) and handed to
  both. Hatchet's own `backoff` cannot produce it: it is `factor ** retryCount`
  seconds with no base, where ours is `BFF_JOBS_RETRY_BACKOFF_SECONDS` doubled
  per failed attempt of the row; and Hatchet's retry count is not the row's
  attempts (it also counts the looks for a row not committed yet, and starts
  at 0 in a run the sweep dispatched for a row that already failed twice). A
  delay computed by Hatchet and a `not_before` computed by us would be two
  formulas that must agree to within the take's 30 s tolerance.
* **The row's `attempts` decides when a job is dead; `retries` is only a
  ceiling** (`BFF_JOBS_MAX_ATTEMPTS` plus the three looks). The row's count
  spans runs (a sweep's run, a takeover of a silent holder) and goes back to
  none when a slice makes progress; Hatchet's count does neither. A dead job
  ends the run with a non-retryable error whatever `retries` has left. Before
  it does, the run fails the documents the job left at `processing`
  (`buried` in `task-run.ts` calls `failDocumentsOfDeadJob`), after the row
  says `dead` and never changing the run's answer; the sweep's dead-job branch
  stays for a run that died in between
  ([document ingestion](../technical-reference/document-ingestion.md)).

Premise to re-check before removing either copy: Hatchet can neither be asked
"is a retry of this job pending, and when" from SQL in the app's database, nor
start its retry from a row. `task-run.integration.spec.ts` ("a failed attempt
waits once") holds the three readers.

### Cron time zones, and rescheduling a run (note, 2026-11-11)

"Hatchet crons take no time zone" and "its crons are UTC only" above were a
reading of the docs, and wrong for our engine. Tried on `hatchet-lite`
v0.114.2 with TypeScript SDK 1.46.0:

* **A cron whose expression starts with `CRON_TZ=<IANA zone> ` runs on that
  zone's clock.** Four tasks were registered for the same instant three
  minutes ahead: `CRON_TZ=Europe/Vienna 56 13 * * *`,
  `CRON_TZ=Asia/Tokyo 56 21 * * *`, the plain `56 12 * * *`, and Vienna's
  digits with no prefix (`56 13 * * *`). The first three started at
  12:56:00 UTC; the fourth did not. The engine image carries the zone data.
  That is two zones on one November day: the summer offset is the zone
  data's to apply and was not tried.
  The crons API returns the expression as written and no next start time, so
  a start is the only evidence there is.
  `bff/scheduling/orchestrator.integration.spec.ts` repeats the trial in the
  CI engine job, so an engine upgrade that drops the prefix fails there.
* **What changed:** `frist-reminder` is `CRON_TZ=Europe/Vienna 45 6 * * *`,
  one run a day, and the hourly run with its office-clock gate is deleted.
* **What did not:** a task definition stays one scheduled run plus
  `schedule-repair`. A cron tick that comes due while the previous run is
  still going is dropped (`CANCEL_NEWEST`, held by the engine spec), and one
  the engine is down for is not caught up as far as we know (not tried); a
  scheduled run that comes due late still fires, and the repair finds one that never did. A zoned cron
  per definition would also put an office's schedule in the engine as a
  second copy of `next_run_at`.
* **`scheduled.update` exists and does not fit.** It moves a pending run's
  `triggerAt` in place and leaves its input as it was. Our input carries
  `due_at`, which the fire compares with `next_run_at`, so a run rescheduled
  in place would answer `not-due` and never fire. A run that has fired is
  gone from the API (404 on get, update and delete), and a fire re-arming its
  definition is the commonest caller. `syncScheduledRun` keeps delete then
  create; the window between the two is covered by `schedule-repair`.

Premise to re-check: the `CRON_TZ=` prefix is behaviour we observed, held by
the engine spec, not a documented contract we rely on by reading.

### Folder cards: the dirty set is ours, the run is the engine's (amendment, 2026-11-11)

The folder card builder (ADR-0127) was a third claim queue this ADR had not
counted: `folder_card_queue` with a claim, a reclaim after 900 s without a
heartbeat, an attempt counter, and a polling loop in every ingest worker. A
build longer than the window was handed out a second time and spent an attempt.

It runs on Hatchet now (`folder_cards/workflow.py`): a cron sweep, one
`folder-cards-build` run per collection (idempotent on the collection), a
nightly reconcile. The claim, the reclaim, the counter and the loop are gone.
The table stays as a dirty set, because its debounce (two clocks per folder,
moved by every mark), its order (children before parents) and its dedupe are
records our code reads and no engine feature; and a folder path may not reach
Hatchet's database. The three tasks are durable tasks for their slot pool
alone, a deviation from "durable means a durable wait". It was challenged the
same day and kept: the Python SDK at 1.44.0 gives a worker the pools `default`
and `durable` and no public way to name a third, a second worker in one process
does not drain on SIGTERM (tried on the engine at our tag), and sharing the two
or three document slots of a pod lets two organisations' builds hold every
upload for up to half an hour. The file's header carries the SDK file and line
for each; the day a task can name a pool, these become plain tasks.

One loop the move had left open is closed with it: a run that died on every
attempt only made its folders wait a quiet period, without end. The failure
handler now counts such a run on each dirty folder (`folder_card_queue.attempts`,
the retired claim counter's column) and a folder leaves the set at three, until
the nightly reconcile. The engine bounds the attempts of a run; the bound on
runs of the same dirty record is ours, because the record is.

`claimed_at`, the claim's other column, stays on existing tables until the
release after the one that removes the claim loop is on production: the table
is created by the agent tier at first use, so a drop would run in the first new
pod of a rollout while old pods still claim through the column. Runbook:
[`hatchet.md`](../deployment/hatchet.md), "Folder cards on the ingest worker".

### Coolify retired as a deployment target (amendment, 2026-11-11)

`deploy/compose/docker-compose.coolify.yaml` never gained the Hatchet engine,
so a Coolify deployment of the tree this ADR describes could not run its
background jobs or ingest documents. On the owner's decision the target is
retired: the file, `docs/deployment/coolify.md`, `postgres.Dockerfile` (built
only for it) and the specs that parsed it are deleted. Docker Compose
(`deploy/compose/docker-compose.yaml`, engine behind the `hatchet` profile) and
Kubernetes remain. Earlier ADRs that name Coolify are left as written; they
describe the target as it was.

### AI-native check (2026-11-03)

| # | Criterion | Result | Evidence (source, date) |
|---|---|---|---|
| 1 | Official agent surface | yes: a documented REST API and official SDKs (Python, TypeScript, Go); the Hatchet CLI ships a local MCP server over stdio (`hatchet mcp serve`) that triggers, inspects and replays runs and lists workers | docs.hatchet.run/reference/cli/mcp, 2026-11-03. The MCP server is not yet tried against our engine: unverified here |
| 2 | Scoped credentials | partly: API tokens per tenant, revocable; the MCP server uses only CLI profiles explicitly granted. No read-only token role found | Hatchet docs, 2026-11-03 |
| 3 | Schema and configuration as code | yes: the chart values, RabbitMQ and the cluster in `deploy/pulumi`; tasks, concurrency, priority, schedules and crons are declared in our code and registered by the workers | |
| 4 | Audit and rollback of agent edits | partly: every run and attempt is kept for the retention window (14 days on our setting) and a run can be replayed; there are no drafts, because a triggered run is the edit | |
| 5 | Events | partly: run events through the API and SDK; our own push to `/api/internal/ingest/settled` carries what the BFF needs | |
| 6 | CLI | yes: the Hatchet CLI | docs.hatchet.run/reference/cli, 2026-11-03 |
| 7 | Exit | yes: the step functions do not import the SDK; Temporal is the named exit | this ADR |

Round trip done by: nobody yet. It is part of the staging check: connect the CLI's
MCP server to the staging engine with a granted profile, trigger an
`ingest-document` run for a test office, inspect it, and replay it.
Agent surfaces in use: the SDKs for our workers; the dashboard (port-forward,
runbook) and the CLI's MCP server for Claude Code.
Exceptions: line 2 (no read-only role found) and line 4 (no draft step), accepted
because agents operate this engine for us and hold no tenant content in it;
re-check with the staging round trip.
