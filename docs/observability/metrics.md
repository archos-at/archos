# Metrics

Every metric the platform produces goes to **PostHog Metrics**, through the
OpenTelemetry collector
([ADR-0119](../adr/0119-every-metric-goes-to-posthog-through-the-collector.md)).
Open **Metrics** in the PostHog project, pick a name, and filter or group by
the attributes below. Every series carries `deployment.environment.name` (the
Pulumi stack: `dev`, `prod`), so filter on the environment first: staging and
production share the project. Application and scraped series also carry
`service.name`; the kubelet and cluster-state series are named by their
`k8s.*` resource attributes instead.

Read it when you want to know what is measured, where a number comes from, or
how to add one. Logs and errors are in [`error-tracking.md`](error-tracking.md),
LLM traces in [`langfuse.md`](langfuse.md).

## Where the numbers come from

```text
every tier (Python, Node) ── OTLP ──┐
otel-agent, one per node ── OTLP ───┤
   ├ its kubelet: nodes, pods,      │
   │ containers, volumes            ▼
   └ annotated pods on its node   otel-collector ── metrics/posthog ──▶ PostHog Metrics
                                    ├ k8s_cluster: workload state from the API
                                    └ prometheus/qdrant: every Qdrant peer
```

How it is deployed, switched and secured: [`kubernetes.md`](../deployment/kubernetes.md) §9.
Switch: `grid-oib:posthogMetricsEnabled` (default on). Compose runs no
collector, so nothing is exported there and every meter is a no-op.

## The catalogue

### Application

| Metric | Attributes | From |
|---|---|---|
| `knowledge_context.unavailable` | none | The BFF, once per chat turn whose knowledge context could not be read (ADR-0173); since ADR-0175 every turn reads one, and such a turn withholds retrieval, law lookup and classification. Not counted: a failed read of an operation (`project-base-get`, `-confirm`, `classification-evaluate`), of a page (the intake's Steckbrief and its derivations, `project-profile-get`, every few seconds while open) or of a background run; each answers or carries `knowledge_unavailable` instead of an error and logs `knowledge_context_page_read=false`, never the alert's line. Any count is the `knowledge_context_available` alert's condition, a row for the Anwendung area |
| `grid.provider.limit` | `scope`, and `model` for a per-model limit | The fleet's adaptive limit of model calls in flight (`common/limiter_meters.py`, ADR-0081) |
| `grid.provider.inflight` | | Model calls holding a slot in this process |
| `grid.provider.wait_seconds` | `class` | Time a call waited for a slot, by priority class |
| `grid.provider.throttled_total` | `scope`, `model` | Calls the provider answered 429 |
| `grid.boot.phase_seconds` | `role`, `phase` | How long a backend role took to become useful, by phase (`observability/boot_timing.py`, ADR-0082) |
| `http.server.request.duration` | `http.request.method`, `http.response.status_code`, `grid.route.class` (`api`, `page`, `static`, `health`) | Every request the BFF gateway answers (`observability/http-metrics.js`) |
| `grid.http.requests_in_flight`, `grid.http.request_seconds` | `role` (`chat`, `api`), `kind` (`request`, `stream`) | Every HTTP request the Python web roles hold (`agent_host/inflight.py`): what the api tier would scale on |
| `nodejs.eventloop.delay.p99` | | Every Node process: the BFF, bff-jobs, the purger |
| `process.memory.usage` | `process.memory.type` (`rss`, `heap_used`) | The same |

### The cluster

| Metric family | What it answers | From |
|---|---|---|
| `k8s.node.*` | CPU, memory, filesystem and network of each node | `kubelet_stats` on each node's agent |
| `k8s.pod.*`, `container.*` | The same per pod and container | `kubelet_stats`. Against limits: pair `container.memory.working_set` with `k8s.container.memory_limit` (`k8s_cluster`), as the workloads alert does; the `*_limit_utilization` metrics are off, and would need `nodes/proxy` |
| `k8s.volume.*` | Free and used bytes and inodes of each mounted volume, PVCs included | `kubelet_stats` |
| `k8s.pod.phase`, `k8s.container.restarts`, `k8s.container.ready` | Is it running, is it crash-looping | `k8s_cluster` on the gateway |
| `k8s.deployment.*`, `k8s.statefulset.*`, `k8s.daemonset.*` | Desired against available replicas | `k8s_cluster` |
| `k8s.hpa.*`, `k8s.job.*`, `k8s.cronjob.*` | Autoscaler targets, job outcomes | `k8s_cluster` |
| `k8s.node.condition_*`, `k8s.node.allocatable_*` | Ready, memory, disk and PID pressure; what the scheduler can place | `k8s_cluster` |

### The services

Scraped by the node agent on the service's node, labelled `job` (the workload's
`app.kubernetes.io/name`), `k8s_namespace_name`, `k8s_pod_name` and
`k8s_container_name`, under the names each service exports.

| Service | Port | What it adds |
|---|---|---|
| Postgres (every CloudNativePG instance) | 9187 | Connections, replication lag, WAL, database and table sizes (`cnpg_*`, `pg_*`) |
| PgBouncer (every pooler) | 9127 | Pools, client and server connections, wait time (`cnpg_pgbouncer_*`) |
| Dragonfly (cache, rate limit, Langfuse queue) | 6379 | Memory, keys, hits and misses, clients, command latency (`dragonfly_*`). Served without the password; the console beside it is not |
| SeaweedFS (each process) | 9327 | Requests and latency by S3 action, volume and filer operations, disk (`SeaweedFS_*`) |
| ClickHouse (Langfuse's trace store) | 9363 | Queries, merges, parts, memory (`ClickHouse*`), on a listener that takes no queries |
| Gotenberg | 3000, `/prometheus/metrics` | Conversions, their durations, LibreOffice restarts |
| The file service | 8700, `/metrics` | Its work queue and reads ([below](#the-file-service)) |
| KEDA operator | 8080 | Errors and values per ScaledObject (`keda_scaled_object_errors_total`, `keda_scaler_detail_errors_total`, `keda_scaler_metrics_value`): whether a trigger can read its queue |
| Qdrant (every peer) | 6336 | Collections, points, search latency, Raft (`collection_*`, `rest_responses_*`). Scraped by the gateway by peer name, not by annotation, and also re-exposed on `otel-collector:8889` for the alert rules |

Charts that annotate their own pods with `prometheus.io/scrape` (in any
namespace) are scraped the same way, without a change here, provided the
annotated port is one the container declares: the agent keeps only that target,
so a pod with several ports is scraped once.

Scraped names are the exporter's own. Whether the collector's Prometheus
receiver keeps a counter's `_total` and a unit suffix such as `_bytes` depends on
its translation settings, so a query that must not break on an upgrade matches
both spellings, as the alerts do.

### The file service

The Rust file service (`apps/files/service/src/observe/meters.rs`) records through the
`metrics` crate and answers them on its own port, beside its API. The gauges are
sampled from its database every 30 s, so every replica reports the same queue:
take the `max` across pods, not the `sum`.

| Metric | Labels | What it answers |
|---|---|---|
| `files_documents` | `state` (`queued`, `working`, `waiting`, `held`, `failed`) | Documents in each state of their read |
| `files_documents_crashed` | | Documents whose read crashed the reader and is retried no more |
| `files_queue_oldest_seconds` | | How long the longest-waiting queued document has waited |
| `files_documents_outdated_cut` | `recut` (`pending`, `skipped`, `unswept`) | Searchable documents whose indexed passages an older `passages::CUT_VERSION` cut: `unswept` the sweep does not take now (a read is queued or running, or the shown file or round is not the declared one; a read cuts it anew), `pending` the sweep still cuts again, `skipped` it could not (no kept page reads, a file that does not open, or a cut that ended the service 3 times; `files.document.recut_skipped_why` says which) and only a new read cuts. `pending` falls to 0 after a deploy that raised the version; it stays above 0 while reads keep the queue busy |
| `files_outbox_backlog` | `outbox` (`web_app`, `agent_host`, `usage`) | Changes not yet told to the web app or the agent host, and model calls not yet booked |
| `files_breakers_open` | `dependency` (`store_unreachable`, `index_unreachable`, `provider_busy`, `provider_refused_payment`, `converter_unreachable`, `database_unreachable`, `key_unreachable`, `allowance_spent`) | Breakers this replica holds open now, by what they wait for; one per office that asks with its own key, so `provider_busy` can read more than 1 |
| `files_leases_lost_total` | | Reads this replica gave up because another took over their claim |
| `files_read_seconds` | `outcome` | How long each read took, by how it settled |

Its two rules, `FilesQueueStale` and `FilesReadsFailing`, are rendered into the
ConfigMap `files-alert-rules` (`deploy/pulumi/src/app/files-alerts.ts`).

#### Health rows for the file service

The platform sees these within one check (hourly,
[Alerts](#alerts)). The two metric rows are in `platform-health.sql` (area
Hintergrundjobs); the two event rows are in
[`product-incidents.sql`](../../deploy/posthog/alerts/product-incidents.sql),
because a query over `events` and `posthog.metrics` is refused
([`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts)).

| Row | Reads | Fires when | Why this number |
|---|---|---|---|
| `File service reads stuck` | `files_queue_oldest_seconds` | the oldest queued document has waited 30+ min, in every sample of 15 min | A read holds a lease (`FILES_LEASE_SECONDS`, 30 s) that its replica renews as it works, up to `FILES_READ_DEADLINE_SECONDS` (60 min). A read whose replica died, or that no replica claims, lets the lease lapse after 30 s and counts as queued again, so this gauge is the age of a stuck read. It cannot fire at 30 s: a bulk upload queues thousands of documents, each waits for a free reader, and waiting longer than one lease is the normal case. 30 min is `FilesQueueStale`'s limit, and the 15-minute window is the Hintergrundjobs rules' (one sample is not an outage). A read that runs past the deadline is no queue entry but settles as `gave_up`, which the failure rule below counts |
| `File service stopped asking an outside dependency` | `files_breakers_open` | the breaker was open in at least half of a replica's samples over 15 min | A trip pauses the dependency (store, index, database, converter or model provider) for 15 s, doubling to 120 s while it stays down, and each pause ends with one probe that trips it again if it fails. The gauge is 0 for the instant between a pause and its probe, so a continuous outage does not read 0 in every sample: "every sample" (as `lo15` rules ask) would miss it, "half" catches it, and a blip of one pause (15 s in 15 min, 1 of 30 samples) does not. Each dependency is a series of its own, so the row names the dependencies that stayed open, on any replica |
| `[Ingest] Grund <reason>` | `document_ingest_finished`, `status = failed` | 3 or more different documents failed with one reason in the last hour | Counted per document: a poison file fails again with every retry and is one failure. Not counted: `encrypted`, `unreadable`, `unsupported` (the file's own content: a flood of them is the overall `[Ingest]` rule's, more than 20 failures or 10 % of 20 or more runs) and `allowance_spent` (the office's own budget, which the overall rule leaves out too). `bytes_missing` has its row below. Every other reason, one added later included, counts: `crashed`, `gave_up`, `refused`, `dispatch_failed`, `extraction_failed`, `unknown`. Three documents is far under the overall rule at ordinary volume, which is what the row is for: one reason failing for several unrelated documents before the total moves |
| `[Ingest] bytes_missing` | `document_ingest_finished`, `error_reason = bytes_missing`, named by `settled_by` | 1 document in the last hour | A document whose stored file is gone, wherever it was found: the file service reporting the object gone (`push`, `read`, `sweep`), a declaration the service refused `no_such_file` or that found a row naming no file (`declaration`), or the switch's copy job finding an old object gone (`copy_job`). The BFF announces each row it fails itself (`markFailed` in `documents/repository/failing.ts`), so every one of them reaches this row; the rule text lists the finders. Nothing legitimate produces one, so one is enough |

`files_documents{state=waiting}` and `files_read_seconds{outcome}` carry no
reason, so nothing in `posthog.metrics` splits a failure rate by reason or a
breaker by dependency; the events above are the by-reason source. No PromQL
alert was added: every signal reachable in Prometheus is reachable here.

## Adding a metric

**In application code**, measure through the OpenTelemetry API. The process
already has a meter provider wherever a collector exists; nothing to install.

- Python: `metrics.get_meter("agent.<module>")`, then
  `create_counter`/`create_histogram`/`create_observable_gauge`. The provider
  is installed when the first workflow is built; an instrument made before that
  forwards once it exists.
- Node: `metrics.getMeter("grid.<module>")`, created after `initOtelMetrics`,
  because the JS API has no proxy meter: an instrument made before the provider
  stays a no-op. `http-metrics.js` creates its histogram on first use for that
  reason.

Name it `grid.<area>.<what>` with a unit, or by the OpenTelemetry semantic
conventions when one exists. **Keep attributes bounded**: every distinct
combination is a series PostHog stores and charts. A route class, a status, a
queue, a model are fine; an organization, a user, a document, a path segment or
a job id are not. That detail belongs in a trace or a log.

**For a service that exports Prometheus metrics**, add
`scrapeAnnotations(port, path)` (`deploy/pulumi/src/platform/scrape.ts`) to its
pod template and declare the port on its container. If `network-policies.ts`
withholds the pod from the namespace (rule 2), add a rule admitting
`otel-agent` to that port alone. `index-scrape-targets.spec.ts` fails if
either is missing.

## Alerts

One alert in PostHog, **Platform health (prod)**, on the insight
[`tqqimEor`](https://eu.posthog.com/project/269895/insights/tqqimEor) on the
[Platform health (prod)](https://eu.posthog.com/project/269895/dashboard/1040252)
dashboard. The insight is a SQL query over `posthog.metrics`, kept in
[`deploy/posthog/alerts/platform-health.sql`](../../deploy/posthog/alerts/platform-health.sql)
(edit the file, then paste it into the insight), that evaluates
one row per rule and folds them into a single row: `rule` lists every rule
that fired, each prefixed by its area and naming what breaks it, and `breach`
counts them. The alert fires when `breach` is above 0, and its notification
carries the `rule` text, so it says which pod, queue or node. One row because
PostHog's scheduled check errored on every run of the multi-row version
([`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts)). It checks hourly (the free plan's fastest),
production only, emails its subscriber and posts to `#alerts-prod`.

It used to be five alerts, one per area. The plan allows five insight alerts
in total, and support and costs need two of them
([`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts)), so the
five areas are now rows of one query. The per-area insights below stay on the
dashboard for reading, one row per rule. Each holds its area's block of the file,
the part inside `SELECT concat('[<area>] ', rule) AS rule, breach FROM (…)`,
under a three-line comment naming it, so a threshold changes in the file first
and is pasted into both. Joined bare, these blocks read 23 to 50 GiB each on
2026-11-17; narrowed, 0.02 to 0.13 GiB.

A check reads about 0.3 GiB (2026-11-17). Every label lookup joins a
`metric_series` subquery cut to the hours the rule reads, `prod` and the
metric names. Joined bare, `metric_series` (one row per series and hour, 30
days, every stack) was read whole once per reference: 75 GiB a check on
2026-11-05, and PostHog's 139.7 GiB per-query limit on 2026-11-14.
`tests/test_posthog_alert_sources.py` refuses a bare join in an alert.

| Area (prefix, per-area insight) | Rules |
|---|---|
| Workloads ([`EHKZOYDv`](https://eu.posthog.com/project/269895/insights/EHKZOYDv)) | A container restarted 3+ times in an hour; a pod Pending or Failed for 15 min, except a Job's pod, which counts only when Pending for the whole hour (a failed Job is Infrastructure incidents' `[Jobs]` rule; a failed kopia maintenance pod kept this firing for four hours on 2026-11-05 after its retry had succeeded); a Deployment, StatefulSet or DaemonSet below its desired count for 15 min; a node not Ready or under memory, disk or PID pressure; a PVC over 85% full; a container above 90% of its memory limit for 15 min |
| Hintergrundjobs ([`cc8ZCJlX`](https://eu.posthog.com/project/269895/insights/cc8ZCJlX)) | A queue's oldest job waiting 30+ min for 15 min; any job moved to dead; any KEDA ScaledObject error (a trigger it cannot read); an HPA pinned at its maximum for 30 min; the file service's oldest queued document waiting 30+ min for 15 min; its breaker open in half the samples of 15 min ([thresholds](#health-rows-for-the-file-service)) |
| Datenbanken ([`66kuIQ3u`](https://eu.posthog.com/project/269895/insights/66kuIQ3u)) | A Postgres exporter reporting down; a replica 60+ s behind for 15 min; PgBouncer clients waiting for 15 min; a Qdrant peer down for 15 min; the rate-limit or Langfuse Dragonfly over 90% of its memory (the cache evicts by design); the Langfuse queue evicting anything (lost traces) |
| Anwendung ([`Z7X5CRIF`](https://eu.posthog.com/project/269895/insights/Z7X5CRIF)) | The BFF answering 5%+ with 5xx over an hour of 200+ requests; a Node event loop's p99 delay above 0.5 s for 15 min; 30+ provider 429s in an hour |
| Telemetrie ([`CFVybMF0`](https://eu.posthog.com/project/269895/insights/CFVybMF0)) | No metric labelled `prod` from `grid-ui`, `grid-bff-jobs` or `grid-purger` in 20 min; one of them silent for 20 min after it had sent in the last 24 h; cluster state silent for 20 min; a node the cluster lists whose agent is silent |

Telemetrie is the area that reads silence as a failure. The others read a
missing metric as healthy, so without it an exporter that died would look like
a quiet night. Its first rule was added on 2026-10-27: the other heartbeat
rules only notice a service that sent and then stopped, so a production that
never sent anything (metrics export not yet deployed there) looked healthy for
a week. It watches the Node tiers, which report their runtime every 30 s, not
the Python ones, which may export nothing while idle. Until 2026-11-17 the live
query named `grid-skill-scheduler`, which no service sends as, in place of
`grid-bff-jobs`, so a silent jobs tier went unnoticed.

A rule that names a metric the cluster never sends returns `breach = 0`
forever, so once production sends metrics, open the insight and look for the
rows, not only the zeros.

## Known gaps

- **The file service's PromQL rules** in `files-alert-rules` are evaluated by
  nothing yet, like Qdrant's below: they need the same `vmalert`. Their signals
  are rows now: `FilesQueueStale` is the Hintergrundjobs row `File service reads
  stuck`, and a failing share of reads is seen by reason in `product-incidents.sql`
  ([the rows](#health-rows-for-the-file-service)).
- **The Qdrant PromQL rules.** PostHog does not evaluate PromQL. The data-store
  alert covers a peer being down; the finer rules in `qdrant-alert-rules`
  (`data/qdrant-alerts.ts`) still need a `vmalert` at `otel-collector:8889`, or
  a rewrite as rows of that alert ([`qdrant-runbook.md`](../deployment/qdrant-runbook.md)).
- **Alert cadence.** Hourly is the free plan's fastest check, so an outage can
  run an hour before anyone is mailed. Error-tracking and log alerts are
  separate products and can be faster.
- **Langfuse web and worker** export no Prometheus metrics; their health is the
  container and request numbers above.
- **Retention.** PostHog Metrics is in open alpha and keeps 30 days.
