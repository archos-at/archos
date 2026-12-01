# What the dev deploy touches, and why each still exists (2026-12-01)

Every resource that the dev deploy (`.github/workflows/deploy.yml`, job "Pulumi up (dev)", stack `grid-oib-dev`) changes on every run must justify itself. This file records the verdict for each one and its evidence: the code at `1602c49` (develop, 2026-12-01) and the "Pulumi up (dev)" logs of deploy runs 46301534358 (fast, 2026-11-29 19:34 UTC), 46305651260 (the first slow one, 20:18), 46366421653 (11-30 06:28) and 46609733318 (12-01 08:52).

Line numbers are those of `1602c49`. The pull request that goes with this audit removes what is marked **remove**.

## Verdicts

| Resource | What it does, who depends on it | Verdict | Evidence |
|---|---|---|---|
| Secret `grid-secrets` | The app tier's env Secret; every pod reads it (`sref`, `src/app/config.ts`) | keep | Replaced only when a value changes (12-01: `~data`), 0.7 s |
| Deployment `aiq-api` | A second copy of the `api` role, kept so in-flight requests could drain after callers moved to `api` | **remove** | `index.ts:210` installs it under `LEGACY_API_TIER`. Every caller names `api`: `BACKEND_URL = http://api:8000` (`src/app/config.ts:133`), used by frontend, purger, bff-jobs and the housekeeping CronJobs (`src/app/workers.ts:21`). Prod has run the same callers since its promotion of 2026-11-27 (`origin/prod` dcc5e39, `config.ts:134`). Nothing has dialled it since |
| StatefulSet `aiq-agent` | A second copy of the `chat` role, kept so chat turns could drain (up to 45 min) after callers moved to `chat` | **remove** | `index.ts:239-245`. Callers dial `BACKEND_CHAT_URL = http://chat:8000` and `ws://chat-{i}.chat-headless` (`src/app/config.ts:135`, `:260`), on prod since 2026-11-27. No PVC (`index.spec.ts`, "keeps no files on the web role"). It sits on the critical path: it waits for `frontend` (`index.ts:243`) and `app-backfill-after` waits for it (`index.ts:327`): 32 s fast, 64–129 s slow |
| StatefulSet `chat` | The chat socket, the one route a turn runs through (ADR-0082); the gateway's WebSocket proxy dials it | keep | `BACKEND_CHAT_URL`, `src/app/config.ts:135`. ADR-0201 runs every turn on one deepagents graph, still in this tier |
| Deployment `api` | Every backend HTTP route but the chat socket, including `/v1/maintenance/housekeeping/*` (`apps/agent-host/src/agent_host/routes/jobs.py:247-271`) | keep | `BACKEND_URL` |
| Deployment `agent-worker` | Runs the Hatchet `research-run` task (`apps/agent-host/src/agent_host/jobs/research_workflow.py:28`) | keep | Deep research is retired (ADR-0202), but the same task still runs project intake (`agentType: INTAKE_AGENT_TYPE`, `apps/workspace/bff/project-intake/run.ts:61`) and every background run (`apps/workspace/bff/jobs/background-run.ts:37`). Scales from 0 on dev (`agentWorkerMinReplicas: "0"`); updates in 0.7 s |
| Deployment `ingest-worker` | The only tier that ingests documents (Hatchet `ingest-document`, ADR-0082) | keep | — |
| Deployment `bff-jobs` | The BFF's Hatchet worker pool (`bff-job`), `apps/workspace/workers/jobs/index.js` | keep | — |
| Deployment `frontend` | The Next.js app and BFF behind `appDomain` (`src/app/httproutes.ts:119-128`) | keep | Not the same as `web` |
| Deployment `web` | The public website behind `webDomain` (`src/app/httproutes.ts:245-246`) | keep | Not the same as `frontend`. 47 s fast, 209–305 s slow, off the app's critical path |
| Deployment `cms` | The website's CMS (`src/platform/cms.ts:109`) | keep | — |
| Deployment `purger` | Hard-deletes soft-deleted entities after their grace period (`apps/workspace/purger/index.js:1-20`, ADR-0011) | keep | The only consumer of `deletion_queue` |
| Deployment `code-runner` | Runs the agent's scripts; callers `chat`, `agent-worker` (`src/app/code-runner.ts:20`) | keep | — |
| Deployment `browser-renderer` | Headless browser for the code runner (`src/app/browser-renderer.ts:16`) | keep | — |
| Deployment `public-source-fetcher` | Fetches public sources for `chat`, `api`, `agent-worker` (`src/app/public-source-fetcher.ts:18`) | keep | — |
| Job `grid-app-migrate` | `drizzle-kit migrate` before any reader (`src/app/migrations-job.ts:41`) | keep; candidate for **run only on change** (owner) | Idempotent; replaced every deploy because its spec names the image. 5 s fast, 176–344 s slow, and on the critical path. Keying it on a digest of `apps/workspace/migrations` would skip it on most deploys, but a rollback by image tag must still run the older journal's checks. That needs a decision, so it is not in this PR |
| Job `grid-app-authz-catalog` | Creates the WorkOS permissions and roles the catalog lists (`provision:authz --apply`) | keep; candidate for **run only on change** (owner) | Nothing waits on it now that `grid-app-folder-grants` is gone, so it adds no deploy time |
| Job `grid-app-audit-schemas` | Reconciles the WorkOS audit-log schemas (`src/app/audit-schemas-job.ts:41`) | keep; candidate for **run only on change** (owner) | No dependants; off the critical path |
| Job `grid-app-folder-grants` | Carries the old role lists (`project_folder_grants`) over to WorkOS folder roles, ADR-0097 | **remove** | `index.ts:235-237`. Nothing writes `project_folder_grants` any more: the only app code that touches it deletes rows (`apps/workspace/bff/projects/folder-access-settings.ts:160`). The script converts only folders not yet registered and never removes a role, so "every later deploy's run is a no-op" (`docs/deployment/workos-provisioning.md`). Both stacks have run it on every deploy since 2026-10 (prod's folder resource type exists since 2026-10-10). It finished **last** on 12-01 (272 s, done at 09:07:43, 81 s after everything else). The script stays for Compose's `workos-authz` |
| Job `app-backfill-before` | Registered backfills of phase `before-readers` (today `qdrant-document-id`, expires 2026-W50), before any reader rolls | keep until expiry | `src/app/backfills.ts:176-232`. Reruns on every image tag by design (`docs/deployment/backfills.md`: "runs again whenever the image tag or a registered file changes"), which also covers a rollback. 9 s fast, 53–242 s slow, on the critical path. Its only member expires with 2026-W50; removing that directory removes the Job (`installBackfills` returns nothing for an empty phase) |
| Job `app-backfill-after` | The `after-switch` backfills: `actor-kind`, `inbox-types`, `lanes`, `mention-ids` (W50), `agent-document-namespace`, `agent-document-namespace-metadata` (W51), `document-metadata-document-id`, `qdrant-document-id-stamp` (2027-W02) | keep until expiry | `check_legacy_expiry` fails CI once a marker's week has passed. Each run finds 0, and the SQL steps take 1–2 s on a healthy cluster |
| Job `housekeeping-base-corpus-deploy` | One base-corpus sync as soon as the api tier is up, instead of waiting up to 10 min for the CronJob | keep | `src/app/workers.ts:123-142`; not awaited (`pulumi.com/skipAwait`), 0.3–0.5 s. Documented in `docs/technical-reference/oib-sync.md` |
| Job `knowledge-carry-68b4749ce4` | Carries dev's reviewed knowledge releases to another stack (ADR-0181) | **run only on change** | Named after the bundles' digest so that it "reruns only when they change" (`src/app/knowledge-carry-job.spec.ts`), but its spec held the frontend image and `KNOWLEDGE_CARRY_PROMOTION: image <tag>` (`src/app/knowledge-carry-job.ts:41`, `:80`), so every deploy replaced it (`+-` in every log above). On dev it does nothing at all: dev is the bundles' `sourceDeployment` (`config/knowledge-releases/manifest.json`), so `runCarry` only logs `skipped` (`apps/workspace/bff/base-knowledge/platform/carry.ts:77`). Now `ignoreChanges: ["spec"]`: a new image no longer reruns it |
| CronJob `housekeeping-ghost-jobs`, `-job-events`, `-chat-checkpoints`, `-base-corpus` | The backend's housekeeping sweeps (`src/app/workers.ts:219-231` → `routes/jobs.py:247-271`): reap stale jobs, expire job events, reap idle chat checkpoints, sync the base corpus | keep | All four routes still exist after ADR-0201/0202; `job_info` still carries intake and background runs, and the deepagents graph still checkpoints. 0.5 s each |
| CronJob `vector-reconcile`, `storage-alerts` | BFF sweeps: `/api/internal/maintenance/reconcile-vectors`, `/api/internal/storage/alerts` | keep | 0.5 s each |
| PVC `seaweedfs-data-size-live` (read) | Reads the live SeaweedFS PVC size to decide whether to grow it (`src/data/seaweedfs-single.ts:136`, `growPvcToConfigured`) | keep | A read, changes nothing |

## What the removals save

The critical path of a deploy runs migrate → `app-backfill-before` → the app tiers → `frontend` → `aiq-agent` → `app-backfill-after`, with `grid-app-folder-grants` hanging off `frontend` and the authz catalog. Without `aiq-agent` and `grid-app-folder-grants`, the after-switch backfill starts once `frontend` is up and nothing outlives it:

| Run | Pulumi up | `aiq-agent` on the path | folder-grants past the rest | Expected without both |
|---|---|---|---|---|
| 11-29 19:34 (fast) | 2 m 3 s | 32 s | — | about 1.5 min |
| 11-30 06:28 | 18 m 26 s | 129 s | — (after-switch ran 518 s) | about 16 min |
| 12-01 08:52 | 15 m 17 s | 66 s | 81 s | about 12.8 min |

So about 0.5 min on a healthy cluster and 2–2.5 min on the current one. On prod it also frees the CPU requests of two idle tiers: `aiq-api` at 875m, `aiq-agent` at 400m (`src/test-support/prod-cpu-requests.snapshot.json`).

## Why "Pulumi up" went from 2 to 7–23 minutes: not found in the code or CI history

What the evidence shows:

- **No program or image change explains it.** Between the last fast deploy (dfffdc4, 19:33 UTC) and the first slow one (df835c6, 20:17 UTC) the only commit is a Bun base-image bump in `apps/browser-renderer`. Nothing under `deploy/pulumi` changed between 11-28 and 12-01, and the slow runs deploy the same resource set with the same image refs (`sha-<commit>` for all six images).
- **It is not image pulls.** In the after-switch backfill the SQL steps run in the long-cached `postgres:17-alpine`, and they slowed as much as the backend-image steps: `actor-kind` 1.3 s → 62 s / 18 s, `lanes` 2 s → 7 s / 14 s, `mention-ids` 1 s → 7 s / 22 s (runs 46301534358, 46305651260, 46609733318). The Kubernetes events in PostHog show `already present on machine` for the deploy's images and no pull, scheduling or eviction events.
- **It is not the deploy alone.** Hatchet's scheduler in the `background-work` namespace, on its own Postgres cluster, starts logging `concurrency strategy … took longer than 100ms` at 4.8× its earlier rate, and new `long transaction start` and `replenishing slots took longer than 100ms` warnings, from 19:37–19:38 UTC on 11-29 onward (PostHog Logs, service `scheduler`, 19:37–22:55 against 16:00–19:30). The cluster as a whole slowed down at that minute, between the fast deploy (ended 19:36) and the first slow one.
- **It is not the in-cluster CI runners.** CI jobs run on `dev-cluster` runner pods in the same cluster (up to 6, `ciRunnersMaxRunners`, a 3-CPU limit each over a 62m request after `cpuRequestScale: 0.25`). But the fast deploy at 19:34 overlapped 2.1 busy runners on average (peak 6), and the slowest deploy (11-30 06:28, 18.5 min) and both runs on 12-01 overlapped none.

What would settle it, none of which this session can reach: `kubectl top nodes` and `kubectl describe node` (CPU steal, throttling, a node lost or replaced at 19:37 on 11-29), the hosting provider's status for that hour, and the CNPG and node metrics for that hour. The cluster ships no node or container CPU metrics (`src/platform/otel-agent.ts` has no `kubeletstats` or `hostmetrics` receiver), and that gap is why this could not be read from history. Adding one is the first proposal below.

## Proposals that need an owner

- **Find the cluster-wide slowdown that began on 2026-11-29 at 19:37 UTC** (above), and ship node and container CPU metrics so the next one shows up.
- **Run the migrate, authz-catalog and audit-schema Jobs only when their input changes** (the migrations journal, the authz catalog, the audit schemas) instead of on every image tag. Migrate is on the critical path (176–344 s in slow runs). Decide first how a rollback by image tag is then covered.
- **Drop `project_folder_grants`** with the migration that also drops the second half of Compose's `workos-authz` (`docs/deployment/workos-provisioning.md`). That destroys data, so it is not in this PR.
- **Drop the backfill directories as their weeks pass** (W50: `actor-kind`, `inbox-types`, `lanes`, `mention-ids`, `qdrant-document-id`; W51: the two `agent-document-namespace*`). Once `qdrant-document-id` goes, `app-backfill-before` disappears from the critical path.
