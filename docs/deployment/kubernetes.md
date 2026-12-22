# Kubernetes deployment (Pulumi)

This is the operator guide for running the full stack on a Kubernetes
cluster. The infrastructure is defined as code in
[`deploy/pulumi`](../../deploy/pulumi) (Pulumi / TypeScript); this document
explains the architecture, the storage/SeaweedFS decisions, how to deploy, and
— importantly — **how the agent scales**, now and later.

It is the k8s counterpart to [`docker-compose.md`](./docker-compose.md) (Docker
Compose, the other supported target).

---

## 1. Topology

One namespace (`grid`) holds every app + data workload. Platform add-ons live in
their own namespaces.

| Workload | k8s object | Replicas | Storage | Scales by |
|---|---|---|---|---|
| `aiq-agent` (the **`chat` role**, `PROCESS_ROLE=chat`: the chat socket, the only route a turn runs through, ADR-0082) | **StatefulSet** | N (default 2) | none (no PVC; ADR-0082 step A2) | Horizontally + PDB/spread — §6.4; with `chatAffinity: false` a KEDA ScaledObject on running turns, `backendReplicas`→`backendMaxReplicas` (§6.4b; prod stays at 1) |
| `aiq-api` (the **`api` role**, `PROCESS_ROLE=api`: every other backend HTTP route; `BACKEND_URL` names its Service, ADR-0082) | Deployment + HPA + PDB | `apiMinReplicas`→`apiMaxReplicas` (default 2→4; prod 1→3, dev 1→2) | — | Horizontally (CPU HPA, `apiHpaCpuTargetPercent`). Stateless: no volume. Drains for 60 s (the SSE close and short requests), not for a chat turn |
| `frontend` (Next.js + BFF + WS gateway) | Deployment + HPA | `frontendMinReplicas`→`frontendMaxReplicas` (default 2→6; prod and dev 1→3) | — | Horizontally (CPU HPA) |
| `agent-worker` (research) | Deployment + KEDA ScaledObject | `agentWorkerMinReplicas`→`agentWorkerMaxReplicas` (default 1→8; prod 1→3, dev 1→3; never 0) | — | Horizontally, on the `research-run` backlog in Hatchet (§6.3, [`hatchet.md`](hatchet.md)) |
| `folder-cards-worker` (folder cards) | Deployment + KEDA ScaledObject | `folderCardsWorkerMinReplicas`→`folderCardsWorkerMaxReplicas` (default 1→2; never 0) | — | Horizontally, on the `folder-cards-build` backlog in Hatchet (§6.3b) |
| `bff-jobs` (the BFF's background pool: reindex, rescan, IFC, rendition, report filing; no Service, no route) | Deployment + KEDA ScaledObject | `bffJobsMinReplicas`→`bffJobsMaxReplicas` (default 1→4; prod 1→4, dev 1→2; a floor below 1 fails the plan, the scheduling crons run here) | — | Horizontally, on the `bff-job` backlog in Hatchet (§6.3c) |
| KEDA (`keda` namespace) | Helm release, chart pinned to the release the plan's CRDs are validated against | 1 operator | — | n/a; what it may read and reach is §6.3d |
| `purger` | Deployment | 1 | — | n/a (SKIP LOCKED-safe) |
| `postgres` (`jobs`, `checkpoints`, `app`) | CloudNativePG `Cluster` | 1 (→3 HA) | RWO PVC | Add replicas |
| `dragonfly` (Redis-proto cache) | Deployment | 1 | — (cache) | — |
| `gotenberg` (office → PDF, ADR-0070; required to index Word, presentation, `.xls` and `.ods` files, ADR-0071; `gotenbergEnabled`, default on) | Deployment | `gotenbergReplicas` (sized to the file service's conversion ceiling, its bulk pool's at `filesBulkMaxReplicas`: prod 5, dev 3; §6.3c) | — | n/a (stateless. A conversion it drops fails that ingest retryably, so a rollout drains for up to 120s) |
| `code-runner` (the agent's `execute` tool: one fresh isolate per run, no network, nothing kept; [`agent-code-execution.md`](../design/agent-code-execution.md); `codeRunnerEnabled`, default off, set per stack in its `Pulumi.<stack>.yaml` by [`code-runner-runbook.md`](code-runner-runbook.md); CI publishes its image `code-runner` with the others) | Deployment + KEDA ScaledObject + PDB | `codeRunnerMinReplicas`→`codeRunnerMaxReplicas` (default 2→10; dev 1→3) | memory-backed emptyDir `/run/code-runner/do` (1 Gi, a run's files while it runs) and an emptyDir `/tmp`; nothing durable | Horizontally, on CPU utilisation through metrics-server (`codeRunnerCpuTargetPercent` 70); not on memory, which workerd does not hand back after a run. A rollout waits up to 200 s, so a run of the 180 s maximum finishes |
| `browser-renderer` (headless Chromium for Puppeteer in a code-runner run: one sandboxed process per run, no egress, only the code runner may reach it; [`apps/browser-renderer/README.md`](../../apps/browser-renderer/README.md); `browserRendererEnabled`, default off, needs `codeRunnerEnabled` and nodes that allow unprivileged user namespaces, [the runbook](code-runner-runbook.md#the-browser-puppeteer-in-a-run)) | Deployment + KEDA ScaledObject, no PDB | `browserRendererMinReplicas`→`browserRendererMaxReplicas` (default 1→3), 2 browsers per pod (`browserRendererSessionsPerPod`) | memory-backed emptyDir `/tmp` (512 Mi, a run's profile); nothing durable | Horizontally, on CPU and memory utilisation (`browserRendererCpuTargetPercent` 70, `browserRendererMemoryTargetPercent` 80); 500m CPU and 512 Mi requested, 2 CPU and 1.5 Gi limit |
| `files` (the file service, `apps/files`: stores, reads and indexes an office's files; internal only, the `files-callers-only` NetworkPolicy admits `frontend`, `bff-jobs`, `purger`, `chat`, `api`, `agent-worker`, `folder-cards-worker` and the deploy's backfills (`app-backfill`) on 8700, and `files-egress` lets it reach only the in-cluster stores and services it uses and public addresses on 443; every stack runs it; CI publishes its image `files` with the others. Where `filesBulkMaxReplicas` is above 0 a second Deployment of the same image, `files-bulk`, reads the bulk imports on the batch node group and admits no caller, and `files` reads everything else, §6.3d) | Deployment + PDB; `files-bulk`: Deployment + KEDA ScaledObject + PDB | `filesReplicas` (default 2); `files-bulk` 0→`filesBulkMaxReplicas` (default 0, the pool off; prod 6, dev 2) on the bulk backlog | — (its tables are schema `files` in its own database `files`, which its own role `files` owns and nothing else can reach; its objects in the documents bucket) | n/a (it migrates its own schema at start; on SIGTERM a pod claims nothing more and gives back what it is reading at once, without counting an attempt; a pod that is killed gives its work back when the lease of 30 s runs out) |
| `clamav` (clamd and freshclam, the malware scanner for what strangers send, ADR-0157; `malwareScanEnabled`, default off) | Deployment | 1 | emptyDir `/var/lib/clamav` (signatures, seeded from the image, then freshclam's) | n/a (fail closed: while no pod is ready every scan fails and is retried; ready only while its signatures are under 48 h old) |
| `qdrant` (the vector store, ADR-0115; always deployed) | StatefulSet (`Parallel`) + PDB + `qdrant-snapshot` CronJob | `qdrantReplicas` (default 3, one per node; 1 runs without cluster mode) | RWO PVC `/qdrant/storage` per peer, `Retain` | Peers by hand, shards moved by the runbook ([`qdrant-runbook.md`](qdrant-runbook.md)) |
| `seaweedfs` (filer + S3 gateway) | StatefulSet | 1 (`single`) / N (`split`) | RWO PVC `/data` (unused under the Postgres filer store) | See §4 |
| `seaweedfs-master` (`split` only) | StatefulSet | 1 (3 = HA, untested) | RWO PVC `/data` (raft + volume-id sequence) | Odd replica counts only |
| `seaweedfs-volume` (`split` only) | StatefulSet | N | RWO PVC `/data` per replica | `seaweedfsVolumeReplicas` — this is the object-capacity knob |

Platform add-ons installed by Pulumi: **cert-manager** (+ Let's Encrypt issuer,
Gateway-API-enabled), **Envoy Gateway** (Gateway API controller), and the
**CloudNativePG operator**. The HPAs need `metrics.k8s.io`, which the managed
provider already serves via its unremovable base metrics stack — so
`installMetricsServer` defaults to **false** (flip it true only on a bare
cluster with no metrics API). See §2b.

> Edge = **Gateway API**, not Ingress. The Kubernetes ingress-nginx controller
> is retired (maintenance ended 2026-03-31; no further releases or security
> patches), and the Gateway API is the project's modern successor to Ingress.
> We run **Envoy Gateway** (CNCF, Gateway-API native) with a `GatewayClass`,
> a `Gateway` (HTTP :80 for the ACME challenge + per-host HTTPS :443), and
> `HTTPRoute`s (`src/platform/gateway.ts`, `src/app/httproutes.ts`). TLS is
> issued by cert-manager's Gateway integration (`enableGatewayAPI`,
> `gatewayHTTPRoute` HTTP-01 solver). WebSocket upgrades + large uploads pass
> through natively.

Traffic:

```
Internet ──▶ Envoy Gateway ──┬─▶ app.<domain> (HTTPRoute) ──▶ frontend:3000 ──┬─▶ aiq-api:8000   (every HTTP call, BACKEND_URL)
                             │                                                   └─▶ aiq-agent:8000 (the chat WebSocket, BACKEND_CHAT_URL)
                             └─▶ s3.<domain>  (HTTPRoute) ──▶ seaweedfs:8333 (presigned browser URLs)
```

---

## Row-level security roles (ADR-0041)

The `app` database enforces tenant isolation in Postgres, and the app tier
connects as `app_rw` — DML only, no DDL, and subject to every policy.

Two credentials, and they are not interchangeable:

| Role | Used by | Can do |
|------|---------|--------|
| `aiq` (the application user, `pgAppUser`) | the migration Job only | owns the schema; DDL and backfills. Row-level security does **not** apply to a table's owner — that is what makes a backfill touch rows instead of silently touching none. |
| `app_rw` | every serving container: frontend, bff-jobs, purger | DML only. No DDL, no `CREATEROLE`, no `BYPASSRLS`, and subject to every policy. |

The three roles are declared on the CloudNativePG `Cluster` under
`spec.managed.roles`, not created by a migration. That is not a preference:
creating `app_platform` requires the creator to hold `BYPASSRLS`, which
neither credential above has. The operator reconciles them as superuser on every
pass, including `app_rw`'s password from the `pg-runtime-credentials`
Secret.

That password comes from Pulumi config `pgRuntimePassword`, which is **required
and has no fallback**. It used to default to `pgAppPassword`; that was wrong,
because Postgres authenticates by (role, password), so a shared password let
anyone holding the runtime DSN log in as the schema owner instead — and the
owner is exempt from every policy. Set it per stack, in the stack's ESC
environment (a scratch stack without one takes `pulumi config set --secret`
instead, as in [the Pulumi README](../../deploy/pulumi/README.md#a-scratch-stack-without-esc)):

```bash
pulumi env set matthiasbigl/grid-oib/<stack> pulumiConfig.grid-oib:pgRuntimePassword "$(openssl rand -base64 32)" --secret
```

A fourth login, `keda_scaler`, is declared the same way and is not an
application role: it is what KEDA's `postgresql` scaler counts the queue tables
with, SELECT on the `status` column of three tables and nothing else, with no
`BYPASSRLS` (§6.3d). Its
password is `pgScalerPassword`, or derived from `pgAppPassword` when unset.

Migration `0030` therefore only *asserts* the roles, failing with a hint rather
than half-applying the boundary. `APP_MIGRATION_DATABASE_URL` carries the
`aiq` owner credential and is set only on the migration Job — never on a
long-lived Pod.

Runbook: [row-level security](../database/row-level-security.md).

## 2. Prerequisites

- A kubeconfig for the cluster (the provider gives you this).
- The provider's **StorageClass** name for block volumes — this is your
  **Lightbits** (NVMe/TCP) class. Find it: `kubectl get storageclass`.
- Container images in a registry. CI ([`ci.yml`](../../.github/workflows/ci.yml))
  builds `grid-oib-backend`, `grid-oib-frontend`, `grid-oib-web`, `cms` and
  `code-runner`, pushes them to GHCR, and tags each `sha-<commit>` for every `develop` commit
  whose checks passed; an image whose inputs did not change is re-tagged, not
  rebuilt. Deploys pin all three to that tag
  ([cd.md](cd.md#image-pinning)). The kubelet pulls **anonymously**: if the GHCR packages are *private*, set
  `registryUsername` + `registryPassword` (a token with `read:packages`) so the
  program creates the `grid-registry-pull` imagePullSecret — otherwise every app
  pod lands in ImagePullBackOff.
- Pulumi CLI + Node 20+.

### Storage — what it is and isn't

The provider's CSI is **block** storage (NVMe/TCP, Lightbits under the hood),
exposed as **StorageClasses** that hand out fast ReadWriteOnce PVCs. It is *not*
an object store. So:

- Two classes ship, differing only in storage-level replica count:
  `premium` (**default**, 3 replicas) and `standard` (2). IPAX retired
  `single-replica` in 2026-12: a new volume on it never binds, so the plan
  refuses it (`src/config/storage-class.ts`). Set the class once via
  `grid-oib:storageClass`; dev and prod both run `premium`, billed per GB
  provisioned, used or not.
  `lightbits` is the **VolumeSnapshotClass** name (driver
  `csi.lightbitslabs.com`), *not* a StorageClass — don't set `storageClass` to it.
- **Only ReadWriteOnce** — no RWX. Every PVC here is RWO and each is mounted by a
  single pod (Postgres, SeaweedFS, Qdrant), so this is a non-issue; just don't add an RWX volume expecting
  shared mounts. Because the CSI is network-attached (NVMe/TCP), an RWO volume
  still re-attaches to a *replacement* node after a node loss.
- **Reclaim policy is `Delete` on every class:** deleting a PVC destroys the
  volume and its data irreversibly. Two mitigations are wired/available — the
  StatefulSets pin `persistentVolumeClaimRetentionPolicy: Retain` so deleting a
  workload never cascades a PVC delete, and you can patch a live PV to survive
  even a PVC delete: `kubectl patch pv <pv> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`.
- Volumes **expand online**, but for the three StatefulSets NOT via config:
  `volumeClaimTemplates` are immutable (a size change would *replace* the
  StatefulSet while the existing PVC kept its old size — the program pins
  `ignoreChanges` on the templates so that can't happen by accident).
  **SeaweedFS (`single`) grows via config**: with `seaweedfsGrowVolume: "true"`
  (dev and prod) the deploy reads `data-seaweedfs-0` and patches it to the
  larger of its current size and `seaweedfsStorageSize`, so raising the value
  grows the volume (`src/data/pvc-grow.ts`); a smaller value is a move (below). Prod sets 200Gi: grown by hand to about 100Gi, it
  was 91 % full on 2026-11-14, 74 GB of it Qdrant snapshots retaken by failed
  retries of the snapshot Job (since fixed in its script). **On a new cluster, leave `seaweedfsGrowVolume`
  unset for the first `pulumi up`**: the read fails while `data-seaweedfs-0`
  does not exist yet, and the template creates it at the configured size. Set it
  once the PVC exists. Qdrant and the
  split topology still grow by hand:
  `kubectl -n grid patch pvc <pvc> -p '{"spec":{"resources":{"requests":{"storage":"50Gi"}}}}'`,
  then update the config value so future clusters start at the new size. Only
  `pgStorageSize` (CNPG manages its own PVCs) expands via config + `pulumi up`.
  Volumes cannot shrink. **VolumeSnapshots** via the `lightbits` SnapshotClass.
- **The deploy moves a volume to a smaller size or another class.** For Qdrant,
  ClickHouse and SeaweedFS (`single`), the Job `<store>-volume-move`
  (`src/data/volume-move.ts`) runs after the StatefulSet when `storageClass` or
  the store's size changes. A volume on another class, or asking for more than
  the configured size, is copied: the store stops (every Qdrant peer at once,
  so search is down for the copy, minutes for a few GB), each volume is copied
  to a new one with `cp -a --sparse=always`, the file counts are compared, the
  new volume takes the old claim's name, with its labels, annotations and
  owner, and the store starts again. The old
  volume is kept until the store is back, then released. A failed copy leaves
  the old volume in place and restarts the store; the deploy fails. A run that
  fails after deleting a claim, or while one is still being deleted, leaves the
  store stopped rather than start
  it on an empty volume: the copy is the PV annotated
  `volume-move/claim=<namespace>/<claim>` and the next run of the Job
  binds it; the old volume is the PV annotated `volume-move/replaced`.
  The Job deletes its copy pods (`move-<claim>`) before it deletes a claim:
  Kubernetes keeps a claim that any pod still mounts, a finished one too, so a
  deletion ahead of the pod never returns. Every delete has a five-minute
  timeout, and a run first clears what an earlier one left: copy pods, the
  `-next` claim and a copy it never swapped in. Apps, backfills, Langfuse and
  SeaweedFS's bucket Job wait for the move. Its pods log unsampled to PostHog.
  The StatefulSet's `volumeClaimTemplates` keep the old class and size (they
  are immutable and `ignoreChanges`d), which matters only when a claim is
  deleted by hand: the next move after it puts it right.
- **Postgres and RabbitMQ move to a new class the same way, never to a smaller
  size.** The three CNPG clusters (app, `background-work-pg`, `cms-pg`) stop
  by hibernation (`cnpg.io/hibernation=on`), and their copy pods run as the
  postgres user (uid 26), which `cms-pg`'s restricted namespace admits.
  RabbitMQ stops with its operator paused (`rabbitmq.com/pauseReconciliation`);
  afterwards the Job deletes the StatefulSet with `--cascade=orphan` and the
  operator rebuilds it, so its template names the new class too. It does that
  without stopping a node when only the template is stale. Everything that
  reads a database (the init, rename and migration Jobs, Hatchet, the CMS)
  waits for its move. CNPG refuses a smaller `pgStorageSize` or
  `backgroundWorkPgStorageSize`, so a larger volume on the right class is left
  as it is.
- The **CSI driver / StorageClasses are provider-installed**; Pulumi only
  references a class by name. We do not install the driver.
- **S3 is provided by SeaweedFS**, which runs on top of one of these PVCs (§4).

---

## 2b. Managed provider (k0s) specifics — how this config accounts for them

The target is a **managed k0s** cluster (CNCF-conformant, standard Kubernetes
API). A handful of provider behaviours shape the manifests; each is handled so
you don't have to retrofit it.

**Automatic version upgrades drain nodes.** The provider upgrades Kubernetes and
replaces worker nodes on its own schedule, with no operator step — i.e. *routine*
voluntary node drains. Every multi-replica workload therefore carries a
**PodDisruptionBudget** (`maxUnavailable: 1`) and a soft **topologySpreadConstraint**
across `kubernetes.io/hostname` (`src/platform/scheduling.ts`, applied to
`frontend`, `aiq-api`, `agent-worker`, and the `db`-mode `aiq-agent` chat tier; the Envoy
proxy already had both). A drain can then only take one replica at a time, and
replicas sit on different nodes so a single node loss never empties a tier.
Single-replica workloads deliberately get **no** PDB — `minAvailable: 1` on one
pod would block the drain forever and deadlock the upgrade. Postgres HA is
CloudNativePG's own PDB.

**Research runs on the queue only.** Every job lives in Postgres, so the api role
can cancel and stream any of them. Research is claimed by the
`agent-worker` tier, so a provider-initiated node drain takes one replica at a
time and the durable checkpoints survive it.

**Moving image tags make `pulumi up` a no-op.** With `imageTag: latest`, a
redeploy after publishing new images changes no pod spec, so nothing rolls and
the migration Job does not re-fire — but a later pod restart (e.g. a node
drain) silently pulls the new code, possibly against an un-migrated schema.
The CI workflow avoids this by pinning rebuilt services to `sha-<commit>` per
deploy; for manual deploys, pin `imageTag` to a commit SHA the same way.
`pulumi up --refresh` does **not** help: Pulumi only asserts desired state,
and a moving tag never changes the Deployment spec, so a refresh neither rolls
the pods nor re-fires the migration Job. If you must pull a moving tag in an
emergency, do it as an explicit rollout operation — remove the per-service
pins and point the stack at the moving tag (`pulumi config rm
grid-oib:backendImage grid-oib:frontendImage grid-oib:webImage`, `pulumi
config set grid-oib:imageTag latest`, then `pulumi up`, which changes the pod
specs and flips pullPolicy to `Always`) — never a bare `pulumi up --refresh`.

**Size worker groups against the autoscaler ceilings.** The cluster autoscaler
only adds nodes within a worker group's min/max. In prod the ceilings are
frontend 3 (HPA) + agent-worker 3 + folder-cards-worker 2 + bff-jobs 4 (KEDA), plus
the chat tier's `backendMaxReplicas` (1 while affinity is on, §6.4b) and the
fixed tiers; the defaults for a stack that sets none are frontend 6, agent-worker
8, folder-cards-worker 2, bff-jobs 4 and web 4. If the sum of limits at those ceilings
exceeds the group's max capacity, the extra pods sit Pending forever. Check it
against the group product when sizing, and again whenever a `…MaxReplicas` is
raised: the ingest tier's is also bounded by the provider budget (§6.3d). A tier
pinned to a group (below) counts against that group only.

### Worker groups (IPAX)

Prod has three IPAX worker groups. IPAX labels every node
`k8s.at/node-group: <group name>`, and the value is case-sensitive:

| Group | Nodes | Size | For |
|---|---|---|---|
| `Node` | k8s1.gp.large, 4 vCPU / 16 GB | autoscale 2-6 | the app tier |
| `data` | k8s1.gp.xlarge, 8 vCPU / 32 GB | fixed, 4 | the data stores |
| `batch` | k8s1.m.xlarge, 8 vCPU / 64 GB | autoscale 2-4 | ingestion |

The groups are created, sized and deleted only in the IPAX Control Center.
Pulumi does not manage them. Pulumi only selects on the label, through three
knobs that are unset by default (no nodeSelector, so dev and any stack without
groups is unchanged): `nodeGroupApp`, `nodeGroupData`, `nodeGroupBatch`
(`onNodeGroup` in `src/platform/scheduling.ts`). Prod sets them to `Node`,
`data` and `batch`.

Every pod template in the program is pinned:

- `data`: the Postgres instances and both PgBouncers, the `qdrant` peers,
  SeaweedFS, ClickHouse and the three Dragonfly instances. Qdrant also carries
  `cluster-autoscaler.kubernetes.io/safe-to-evict: "false"` on every stack: an
  autoscaler scale-down that evicts a peer is a shard recovery with the PVC
  following the pod. A drain for a node upgrade still moves it.
- `batch`: Gotenberg, the file service's bulk pool `files-bulk` (§6.3d) and the
  legacy corpus import.
- `Node`: everything else, the chat, api and agent-worker tiers, the frontend,
  web, Langfuse, the collector, the workers and every Job.

An IPAX group cannot be tainted from the Control Center, so placement is a
nodeSelector only. It keeps a pinned tier on its group but not other pods off
it, so the data nodes stay the stores' only because every other template
selects a different group. `index-node-groups.spec.ts` fails on a workload that
selects none. The provider's volumes carry no node affinity, so a store follows
its PVC to the new group; a single-replica store is down while it restarts.

With a data group set, the Postgres instances must run on different nodes
(`podAntiAffinityType: required`) and the two PgBouncers must too
(`DoNotSchedule` spread). The group is fixed at 4 nodes, so neither rule can
strand a replica. The PgBouncer spread and its PDB select
`cnpg.io/poolerName`: the operator overwrites `app.kubernetes.io/name` on the
pods it builds, and a selector on the template's own labels matched no pod
(both PgBouncers ran on one node until 2026-10).

The operators (CloudNativePG, KEDA, cert-manager, Envoy Gateway,
metrics-server) and Hatchet are Helm releases in their own namespaces, each
pinned to an exact chart version by an exported `*_CHART_VERSION` constant.
A release without a version re-resolves the repository's latest on every `up`:
on 2026-11-18 that upgraded the CloudNativePG operator during a prod promotion,
every Postgres instance restarted, and the app tiers crash-looped for about
five minutes. `index-helm-pins.spec.ts` fails on a release without one. Move a
pin on dev first, as a change of its own.

**Cluster-autoscaler scales on *unschedulable pods*, not utilisation.** Its
documented prerequisites — an HPA as the first scaling tier, `requests`/`limits`
on every container, and `topologySpreadConstraints` — are all met: HPAs on
`frontend` and `web` (CPU), the KEDA-driven queue tiers (`agent-worker`,
`folder-cards-worker`, `bff-jobs`, `code-runner`, and the chat tier when it autoscales), requests
**and** limits on every workload, and the spread constraints above. So a burst first scales pods, and only if pods go Pending does
a node get added.

**Node loss wipes ephemeral storage; only PVCs survive.** On node replacement,
`emptyDir` / `hostPath` / container-fs are gone. This stack uses **none** of
those for durable data — no `emptyDir`, no durable `hostPath`; of the two
DaemonSets, `otel-agent` (`deploy/pulumi/src/platform/otel-agent.ts`) mounts only
its ConfigMap and `otel-logs` (`log-shipper.ts`) reads `/var/log/pods`
read-only — so the k0s kubelet-path quirk (`/var/lib/k0s/kubelet` instead of
`/var/lib/kubelet`) is a non-issue here; the only ephemeral file is the
agent-worker's `/tmp` liveness marker, which is meant to be transient. The
`emptyDir` volumes that do exist hold nothing durable: `clamav`'s signatures
(fetched again), the scratch `/tmp` of read-only-root pods, and `code-runner`'s
`/run/code-runner/do`, a `medium: Memory` (tmpfs) directory holding one run's
files only while that run lasts, counted against the pod's memory limit and
gone with the pod by design. All state
lives on PVCs (which survive) or in Postgres.

**Networking is Cilium, no kube-proxy.** All Service types work normally;
nothing in this program assumes kube-proxy. The edge Service is a
`LoadBalancer` that Cilium gives an external IP automatically. A released IP
stays **reserved for 14 days** and is reclaimable via the
`k8s.at/managed-loadbalancer-ip` annotation — set `grid-oib:loadBalancerIp` to
the assigned address after the first deploy and it's stamped onto the Envoy
Service, so DNS keeps resolving across any Gateway re-creation. (Inbound API
restriction — block / country- / IP-allowlist — and the dedicated outbound NAT
IP for egress whitelisting are Control-Center settings, not manifests.)

**Kubeconfig tokens expire (≤ 2 weeks).** The Control-Center kubeconfig is fine
for hands-on `pulumi up`, but a token baked into `grid-oib:kubeconfig` for
unattended CI/CD **will stop working within two weeks**. For automation, use the
provider's documented permanent-credential path: a ServiceAccount with a
non-expiring token Secret, then feed *that* kubeconfig to Pulumi. Least-privilege
RBAC is better than `cluster-admin` if your platform team scopes it, but at
minimum:

```bash
kubectl -n kube-system create serviceaccount grid-deployer
kubectl create clusterrolebinding grid-deployer \
  --clusterrole=cluster-admin --serviceaccount=kube-system:grid-deployer
kubectl -n kube-system apply -f - <<'EOF'
apiVersion: v1
kind: Secret
metadata:
  name: grid-deployer-token
  namespace: kube-system
  annotations: { kubernetes.io/service-account.name: grid-deployer }
type: kubernetes.io/service-account-token
EOF
# Build a kubeconfig from that token + the cluster CA/endpoint and store it:
#   pulumi config set --secret grid-oib:kubeconfig "$(cat grid-deployer.kubeconfig)"
```

Revoke it by deleting the Secret/ServiceAccount when it's no longer needed — it
does **not** expire on its own.

One interaction to plan for: the Control Center can restrict **API access**
(blocked / country-allowlist / IP-allowlist). CI deploys need the runner to
reach the cluster API — GitHub-hosted runners have changing egress IPs, so a
strict IP-allowlist will break `pulumi up` from CI. Either
keep the API open and rely on the ServiceAccount token as the credential, use a
country allowlist that covers the runners, or run deploys from a self-hosted
runner with a fixed egress IP.

**Provider add-ons.** A base **metrics** stack (serving `metrics.k8s.io`) is
always provisioned and cannot be removed, so `installMetricsServer` defaults to
**false** — installing our own would just fight it (the HPAs read the built-in
one). Managed **Backups** (Velero) and **Metrics** (Grafana) are paid Control-
Center add-ons. Prod has the backups add-on booked (below). IPAX also runs a
VictoriaMetrics agent with node-exporter and kube-state-metrics in the
`victoria` namespace.

### Cluster backups (IPAX Velero)

Prod is backed up off the cluster every night by IPAX's managed Velero. Nothing
in this repo creates or configures it. Read live on 2026-10-12:

| | |
|---|---|
| Schedule | `velero-ipax-autobackup-k8s100193`, daily at 00:30 UTC |
| Scope | every namespace except `velero`: the Kubernetes objects and every PVC |
| Kept | 30 days (`ttl: 730h`) |
| Where | backup storage location `b101294.backupspace.at` (S3, outside the cluster) |
| How | a CSI snapshot of each PVC (`--features=EnableCSI`), whose data Kopia then copies to the storage location (`snapshotMoveData: true`) |

The 2026-10-12 run copied all seven PVCs: `grid-pg-1` to `-3`,
`data-seaweedfs-0` (the documents), `data-chroma-0`, `data-clickhouse-0` and
`data-aiq-agent-0`, about 30 GB in under three minutes. A new PVC in `grid` is
included without any change here: the `data-qdrant-N` peers' volumes from the
release that replaced Chroma with Qdrant, and `data-chroma-0` while it
exists.

Each volume is snapshotted on its own, minutes apart, so a restore is
crash-consistent per volume and not across them. Postgres recovers like after a
power loss (WAL replay). Postgres and SeaweedFS can disagree about a document
uploaded during the run. For a Postgres point in time inside the day, use the
CNPG archive (§5), whose bucket sits on the SeaweedFS PVC and is copied off the
cluster with it.

Check the last run, and that every volume made it:

```bash
kubectl -n velero get backups.velero.io --sort-by=.metadata.creationTimestamp
kubectl -n velero get datauploads.velero.io \
  -l velero.io/backup-name=<backup> \
  -o custom-columns='PVC:.spec.sourcePVC,PHASE:.status.phase,BYTES:.status.progress.totalBytes'
```

A restore is `velero restore create --from-backup <backup>` (narrow it with
`--include-namespaces grid`), or a request to IPAX. Velero skips objects that
already exist, so restore into an emptied namespace or a new cluster, not over a
running one.

---

## 3. Deploy

Full command list is in [`deploy/pulumi/README.md`](../../deploy/pulumi/README.md).
In short:

```bash
task infra:install   # the program and its policy pack, each from its own lockfile
cd deploy/pulumi
pulumi stack init prod
# edit Pulumi.prod.yaml placeholders, then set --secret values (kubeconfig,
# pgAppPassword, seaweedfsSecretKey, tokens, OpenRouter/Tavily/WorkOS keys)
pulumi up
```

Then:

1. `kubectl -n envoy-gateway-system get svc` → note the Envoy proxy LoadBalancer
   external IP, and pin it as `grid-oib:loadBalancerIp`.
2. Publish DNS `A` records for `app.<baseDomain>` and `s3.<baseDomain>` (and
   `langfuse.<baseDomain>` when Langfuse is on) plus the `baseDomain` apex
   itself, pointing at that IP. `appDomain`/`s3Domain`/`langfuseDomain` exist only
   as optional per-host overrides — `grid-oib:baseDomain` is the single key a
   domain move touches.

   With `grid-oib:dnsEnabled` this is not a manual step: `src/platform/dns.ts`
   derives the record set from the same config the Gateway listeners are built
   from and writes it to Cloudflare, so a host can never have a listener without
   a record or the reverse. See § Public DNS below.
3. Leave `useStagingIssuer: true` until the ingress is reachable and a staging
   cert issues (avoids Let's Encrypt rate limits); then set it `false` and
   `pulumi up` for a trusted cert.
4. Verify: `kubectl -n grid get pods,pvc,httproute,gateway,cluster`.

The base OIB corpus is **not** shipped in the image or from git. Load it through
the platform-admin upload UI once the stack is up: the PDFs are stored in
the file service, listed in a table in the knowledge database, and read into Qdrant
by the file service, which each upload declares its file to at once (the base-corpus
housekeeping CronJob declares what is left, every ten minutes).

---

## 3b. Public DNS (`grid-oib:dnsEnabled`)

Off by default. A stack whose records are maintained by hand deploys exactly as
it always did; nothing below is required.

What it removes is step 2 above — the one whose failure mode is not a failure.
A forgotten or mistyped record leaves a perfectly healthy cluster that nobody
can reach, and a cert-manager HTTP-01 challenge that never solves because the CA
cannot resolve the name it is validating. Neither shows up in
`kubectl get pods`.

`src/platform/dns.ts` derives its record set from the same config
`src/platform/gateway.ts` builds its HTTPS listeners from, so the two cannot
drift: every listener has an A record, and no A record points at a host with no
listener (`otel.` appears only when the observability tier is deployed, and
`langfuse.` only when that tier is — §9b).

### Cloudflare operates the zone; the registrar does not change

The domain stays registered wherever it is — only its `NS` records move. For
GoDaddy specifically this is not one option among several: their Domains API is
gated behind 10+ domains or a Discount Domain Club membership, and below that
bar every DNS call returns `403 ACCESS_DENIED`, so the zone cannot be driven
from code at all while they serve it.

### Configuration

| Key | Notes |
|---|---|
| `dnsEnabled` | Master switch. Everything else is unread while false |
| `dnsZoneId` | Cloudflare zone → Overview → API section |
| `dnsZoneName` | The zone **apex** (`example.com`), which need not equal `baseDomain` — a stack may live on a subdomain of its zone |
| 🔒 `cloudflareApiToken` | Scoped to that one zone (both zones during a domain move): `Zone:DNS:Edit`, plus `Zone:Dynamic URL Redirects:Edit` on the `dnsZoneBaseline` stack. `deploy/pulumi/scripts/check-cloudflare-token.sh --stack <stack>` proves it against the API |
| `formerDnsZoneName` / `formerDnsZoneId` | During a domain move, the zone of `formerBaseDomain` when it is not this stack's zone ([`domain-cutover.md`](domain-cutover.md)) |
| `dnsTtl` | Default 600s |
| `dnsZoneBaseline` | Whether this stack owns the zone-level records (`www`, `_dmarc`, the apex). **At most one stack**, and required on the stack that serves the apex |
| `dnsDmarc` | Value of the `_dmarc` TXT record, when the baseline is owned here |
| `dnsApexRedirectTo` | Absolute URL the apex and `www` redirect to, for the window before any stack serves the apex |

`loadBalancerIp` must be pinned. An unpinned address is assigned by the provider
and can change under a Gateway re-creation; records written from it would be
wrong from that moment, with nothing in this program in a position to notice.

### Records are not proxied

Every host record is created "grey cloud" (`proxied: false`), deliberately.
Three separate things break behind Cloudflare's proxy and all three break
quietly:

- cert-manager solves ACME HTTP-01 through the Gateway. Proxying terminates TLS
  at Cloudflare with its own certificate, so the Gateway's certificate stops
  renewing and nothing says so until it expires.
- `s3Domain` carries browser uploads via presigned URLs. The free plan caps a
  request body at 100 MB; past that the upload dies at the edge, in no log this
  repo collects.
- The app tier is WebSocket-heavy (ADR-0028 pins a conversation to its owning
  replica). Proxied WebSockets work, but acquire an idle timeout the Gateway's
  own configuration no longer governs.

Enabling the proxy is a real option; it just has to be taken together with a
DNS-01 issuer and a paid upload limit.

### The apex, and the one-owner rule

Zone-level records have no stack of their own. `dnsZoneBaseline` names the stack
that owns them, and `loadConfig` refuses the combinations that would produce two
owners — because Cloudflare will not. Two stacks writing the same record is not
an API error; the later `pulumi up` overwrites the earlier one and reports
success.

`dnsApexRedirectTo` is scaffolding for the window in which no stack serves the
apex yet. It creates a proxied A record on `192.0.2.1` (RFC 5737 TEST-NET-1,
guaranteed unroutable) and a dynamic-redirect ruleset; a redirect rule only runs
on proxied traffic, and no packet is ever forwarded to the address, so a *real*
IP there would be a trap — it would silently become a traffic destination the
day the rule is removed. The redirect is a **302**: it disappears as soon as a
stack claims the apex, and a cached 301 would keep bouncing visitors off the
real site with no server-side way to undo it.

When a stack's `baseDomain` *is* the zone apex, that stack publishes a real A
record for it, `dnsApexRedirectTo` must be unset, and the stack must own the
baseline — `loadConfig` refuses anything else. `www` is not a Gateway listener,
so the owning stack keeps it proxied and redirects it to the apex with a 301
(path and query kept).

Moving the baseline between stacks is two deploys, in order: the old owner
drops `dnsZoneBaseline` and `dnsApexRedirectTo` and deploys first, deleting its
`www`, `_dmarc`, placeholder and ruleset; only then does the new owner deploy
and create its own. Reversed, the new owner's `www` CNAME and redirect
ruleset collide with records that still exist, and its deploy fails on them.
`stack-files.spec.ts` checks the committed stack files against each other,
because `loadConfig` sees one stack at a time.

### Cutover order

The delegation moves last, so the new operator is already serving the right
answers when it takes over:

**The delegation moves LAST, and this program writes the zone FIRST.** That
order is what makes the cutover verifiable instead of hopeful — Cloudflare
answers queries on a zone's assigned nameservers as soon as it holds records,
long before any registrar points at them, so the new zone can be interrogated
directly while the old operator is still authoritative.

1. `dig` the live zone for every record type — `A AAAA MX TXT CNAME SRV CAA` at
   the apex, plus `_dmarc` and any DKIM selector. The current operator's web UI
   truncates long values and the Cloudflare dashboard's auto-scan misses records
   it cannot guess the name of; neither is a substitute for asking DNS.
2. Add the zone in Cloudflare, then **delete every record its auto-scan
   imported**. Whatever this program manages it must be the sole creator of:
   Cloudflare permits two A records with the same name and round-robins between
   them, so an imported record plus a created one is not an error, it is an
   intermittently wrong answer.
3. Set `dnsZoneId` / `dnsZoneName` / `cloudflareApiToken` — the token **before**
   anything that could trigger a deploy, since `loadConfig` throws without it
   once `dnsEnabled` is set, and on a CI-deployed stack that turns a merge into
   a failed deploy.
4. `dnsEnabled: true`, then `pulumi up`. Nothing goes live: the registrar still
   delegates elsewhere.
5. Verify against Cloudflare directly, bypassing the delegation —
   `dig @<assigned-cloudflare-ns> <host>` for every host. This is the step that
   makes the cutover safe, and it has no equivalent in the other ordering.
6. Check the parent zone for DNSSEC: `dig DS <zone> +short`. If it returns a
   record, the old operator signs the zone, and Cloudflare cannot sign with the
   same key. Moving the nameservers while that DS record stands makes every
   validating resolver answer SERVFAIL for the whole zone. Remove the DS record
   at the registrar, and wait out the DS record's TTL until
   `dig DS <zone> +short` comes back empty. Turning DNSSEC off at the old
   operator removes it only when that operator is also the registrar; anywhere
   else it unsigns the zone while the DS record still stands, which is the same
   SERVFAIL.
7. Point the nameservers at Cloudflare at the registrar, having lowered any TTL
   still at an hour and waited out the *old* value first.
8. Re-verify without the `@` override once `dig NS <zone>` shows Cloudflare.
9. To sign the zone again, enable DNSSEC in Cloudflare and enter the DS record
   it shows at the registrar. Do this only after step 8, never in the same
   change as the nameserver move.

Abandonable up to step 7: everything before it is invisible to the internet, and
reverting is deleting a Cloudflare zone nobody is pointed at.

---

## 3c. Project mail (Cloudflare Email Routing, ADR-0138)

Every project of an office with the `inbound-mail` entitlement can have an
address `project+<slug>.<token>@<domain>` (`<domain>` a receiving subdomain such as
`inbox.example.org`); a project writer's own signed mail to it is filed
directly as them, and every other mail waits in the project's E-Mail-Eingang
until a person files it (ADR-0137 and its amendment of 2026-11-03,
[`inbound-mail.md`](../architecture/inbound-mail.md)). Off by default: nothing
is deployed until `inboundMailDomain` is set.

**Status (2026-11-14):** dev receives mail on `inbox.dev.piloti.at` since
2026-11-05. Prod's block in `Pulumi.prod.yaml` is on and unpaused, to go live
for all offices in ONE promotion with the November release (owner decision
2026-11-14, against the three promotions below): the scanner is not awaited,
the forwards share dev's verified destination address, and `deploy.yml`
switches subaddressing on and runs G7 (and G3 with a test address) after
`pulumi up`. What still needs a person:
[`project-mail-runbook.md`](project-mail-runbook.md), "Prod: one promotion".

**Taking it to production:** [`project-mail-runbook.md`](project-mail-runbook.md),
the owner's checklist from "off" to the first office, in order: decisions, the
Cloudflare and ESC steps, the three promotions, gates G0–G9 as a test protocol,
operating it, and what the customer sees. This section is the reference it orders.

### What it is

```text
sender ─SMTP─▶ Cloudflare Email Routing (MX of inbox.<domain>) ─rule project@─▶ Email Worker
                 subaddressing: project+<anything>@ falls back         shape check, buffer,
                 to the one literal rule project@inbox.<domain>        RFC 9421 sign, post
                                                                           │
   app.<domain> Envoy: route app-signed, Content-Length ≤ 27 MiB, no edge limit
                                                                           ▼
   frontend: POST /api/internal/signed/inbound-mail ─▶ staging ─▶ bff-jobs: receive job
                                                                        ─▶ ClamAV, /v1/mail/read
```

Pieces: `deploy/pulumi/src/platform/{inbound-mail,email-routing}.ts` and the
Worker `inbound-mail-worker.js` (uploaded verbatim); the signed route
`SIGNED_INTERNAL_ROUTE` in `src/signed-route-constants.ts`; the frontend's
`INBOUND_MAIL_{DOMAIN,LOCAL_PART,PAUSED,SIGNING_KEYS}`; the in-cluster ClamAV
(`malwareScanEnabled`, ADR-0157). Config keys and their meaning:
[`deploy/pulumi/README.md`](../../deploy/pulumi/README.md) („Project mail“ rows).
What runs in the cluster after the webhook is Hatchet's (ADR-0150): the
receive, suggest, file and follow jobs are `bff-job` runs on the `bff-jobs`
pool (each job's row in `bff_job_queue` keeps its payload; a run's input is
ids and the priority only), and project mail's sweeps are the
`inbound-mail-sweep` cron task on the same worker, every minute. There is no
scheduler container.

### Prerequisites

- **Cloudflare Workers Paid** on the account (gate O2), for CPU time, not
  memory: both plans give an isolate 128 MB, but Free allows 10 ms of CPU per
  invocation and Paid 30 s by default, up to 5 min
  ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
  read 2026-10-27). The Worker copies up to 25 MiB into an ArrayBuffer and
  hashes it with SHA-256 to sign it, which runs well past 10 ms for a large
  mail. On Free the handler then fails, which the verdict contract makes a
  temporary error, so the sender retries for days and the mail never arrives.
  A small mail may fit in 10 ms. Gate G5 measures the CPU of a 25 MiB mail.
- `cloudflareApiToken` with, on the mail domain's zone, `Zone:Zone Settings:Edit`,
  `Zone:Email Routing Rules:Edit`, `Zone:DNS:Edit` and `Zone:Zone:Read`, plus Account
  `Workers Scripts:Edit` and `Email Routing Addresses:Edit` with the account under
  the token's Account Resources.
- `inboundMailOperatorAddress`, the mailbox `postmaster@` and `abuse@` of the
  mail domain forward to (RFC 2142). Pulumi creates it as a destination
  address and the two forwarding rules; the forwards work once someone opens
  Cloudflare's verification mail to it (stack output `inboundMailOperator`).
  With `inboundMailOperatorAddressShared` the stack points the forwards at an
  address the account already holds verified and creates none (prod: dev's).
- `inboundMailDmarc`, optional: the zone apex's `_dmarc` record for a mail zone
  of its own. Refused beside `dnsDmarc` on the same zone, in one stack
  (`loadConfig`), across stacks (`stack-files.spec.ts`) and against a record
  already in the zone (the preview), because two DMARC records are none.
- The mail domain is a subdomain nothing else receives mail on, normally
  `inbox.<app zone>` (ADR-0138): the apex's MX belongs to the company's mail
  provider (Google Workspace), and Email Routing needs the MX of the domain it
  routes. On the app zone that needs `dnsEnabled` and `dnsZoneBaseline`
  (`inboundMailZoneId` may then be left out). The preview refuses a mail
  domain whose MX points anywhere but `*.mx.cloudflare.net`; the apex's MX are
  not read. Email Routing adds and locks the subdomain's MX, an SPF TXT and a
  DKIM TXT.
- **Subaddressing** on the zone: one `PATCH
  /zones/{zone}/email/routing` with `{"support_subaddress":true}`, which
  `deploy.yml` makes after `pulumi up` when it is off
  (`deploy/pulumi/scripts/inbound-mail-after-deploy.sh subaddress`; by hand, the
  runbook's §7, for a stack applied outside CI). Pulumi cannot set it: the provider's only handle onboards the apex
  (`platform/email-routing.ts` says why). Without it `project+<slug>.<token>@`
  does not reach the rule for `project@`, and every project address bounces. Gate G0
  checks it and proves it on the subdomain.
- **The scanner with or before the domain.** `loadConfig` refuses an inbound
  domain while `malwareScanEnabled` is false. Both may go in one apply: `pulumi
  up` does not wait for the `clamav` Deployment (`pulumi.com/skipAwait`), whose
  first readiness waits on freshclam's update (signatures under 48 h old), and
  until then every scan fails closed and is retried.
- The WorkOS entitlement `inbound-mail` exists (gate O1, created 2026-10-27,
  [`workos-provisioning.md`](workos-provisioning.md)). Staging: ON for all
  organizations since 2026-11-05 (the owner's decision: every office is a pilot,
  and dev is where mail is tested first). Production: OFF until prod's gates pass.
- Nothing manual for the audit trail: the deploy Job `audit-schemas-job.ts`
  runs `provision-workos-audit-schemas.mjs --apply` on every deploy and creates
  the `inbound_mail.*`, `inbound_mail_address.*` and `mail_thread.*` schemas;
  until the first deploy with the feature they are simply missing in WorkOS.
  The authz catalog Job works the same way.

### The migration's lock on `document_versions` (0196)

0196 adds `UNIQUE (id, project_id)` to `document_versions`, so a filed
message's entry can point at its Fassung with the project (the 0067 shape).
`ALTER TABLE … ADD CONSTRAINT … UNIQUE` builds the index under an `ACCESS
EXCLUSIVE` lock, and `drizzle-kit migrate` runs every pending migration in one
transaction (0039, 0149), so the lock is held until every pending migration
commits (on prod's jump from 0191 to 0235, until 0235):
every read and write of any document's versions waits for the build (uploads,
the viewer, retrieval's version reads). `CONCURRENTLY` cannot run in that
transaction, and the runner has no non-transactional step.

Measure before the deploy, on the production database:

```sql
SELECT pg_size_pretty(pg_relation_size('document_versions')) AS heap,
       (SELECT reltuples::bigint FROM pg_class WHERE relname = 'document_versions') AS rows;
```

**The deploy builds the index online first; nobody runs it by hand.** The Job
`app-online-indexes` (on both projects;
`deploy/pulumi/src/app/online-indexes-job.ts`) runs before the migration Job,
which depends on it, with the migration Job's credentials
(`APP_MIGRATION_DATABASE_URL`, the schema owner) from `postgres:17-alpine`
(the frontend image has no `psql`). For each entry of `ONLINE_INDEXES` it reads
one state and acts on it, each statement on its own outside any transaction:

| State | What it does |
|---|---|
| no table, or a column missing (a fresh database) | nothing: the migration builds it, on an empty table |
| the constraint exists (0196 applied: staging, prod after its first such deploy) | nothing |
| a valid index of that name | nothing |
| an invalid one (an interrupted build) | `DROP INDEX CONCURRENTLY`, then builds it again |
| none | `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "document_versions_id_project_id_key" ON "document_versions" ("id", "project_id")` |

It runs with `statement_timeout=0` (a build takes as long as it takes, and
blocks no reader or writer) and `lock_timeout=30s`: `CONCURRENTLY` waits for
every older transaction, and behind a long one it fails, leaves an invalid
index, and the next of its six attempts drops it and builds again. Pulumi
awaits it (50 minutes at most; `activeDeadlineSeconds` 45 minutes in the
cluster), so a build that keeps failing stops the deploy before any migration
took a lock. Its log has one line per index: `document_versions_id_project_id_key
(0196): missing`, then `built`.

0196 then adopts the index (`ADD CONSTRAINT … UNIQUE USING INDEX`), which takes
the lock only for a catalog change; that lock is still held until the whole
batch commits, so its length is the time of every migration after 0196. A later migration that wants a large index
does the same: it adopts a pre-built one by name, still builds it itself when
it is missing, and adds the entry to `ONLINE_INDEXES` (only for a table and
columns that exist before the deploy's migrations run; the spec
`index-deploy-jobs.spec.ts` checks the migration names the index).

The other locks of a batch are not moved out of the transaction (0200's scans,
0203, 0220, 0230), so deploy outside office hours all the same: the migrate Job
runs before the new pods take traffic, and a document request that waits on a
lock times out at Envoy after its route timeout.

### Setup: the first promote is paused

1. Give the token its scopes (above). Nothing on the apex changes: its MX stay
   with the company's mail provider.
2. Generate a key: `openssl rand -base64 32`. Set, in **one** promote:
   `inboundMailDomain` (`inbox.<zone>`), `inboundMailPaused: true`, the secret
   `inboundMailSigningKeys` (`{"mi-2026-10":"<key>"}`; on dev and prod in the
   stack's ESC environment with `pulumi env set … --secret --string`, never
   `pulumi config set --secret`, the runbook's §5), `inboundMailLocalPart`
   only to change the default `project`, `inboundMailZoneId` only for a domain on
   a zone of its own, `inboundMailOperatorAddress`, and `inboundMailDmarc` for a
   zone of its own. Pulumi enables Email Routing on the subdomain and creates
   the one literal rule `project@<domain>` → the Worker, the destination address
   and the two RFC 2142 forwards, and the DMARC record.
3. `npm run preview`, then `npm run up` (gate O4). Then the verification click
   and the subaddressing call (the runbook's §7).
4. With only the test office holding the entitlement, run G0, G4's paused half
   and G7 (below), then set `inboundMailPaused: false` and promote: that exposes
   no customer. Then run the gates that need mail to arrive (G1–G6). The smoke
   tool's `signed --run` expects 202s, so it cannot pass while paused.
5. Switch `inbound-mail` on (gate O7). Production: on for all
   organizations since 2026-11-14, by the owner's decision with the
   data-protection go-ahead for every office.

### The gates, in order

Owner gates are post-merge: each is a one-way door or a billing or production
change. The owner says yes, the operator runs it, and the result is recorded
below.

| # | Gate | When |
|---|---|---|
| O1 | WorkOS dashboard: create the `inbound-mail` entitlement OFF in staging and production; delete PR #831's `project-mail-inbox` | **Done 2026-10-27** except the deletion: `inbound-mail` („Project mail“, `flag_01M5Y9JMZAB7EZA8F37800ZNWW`) exists; staging switched ON for all organizations on 2026-11-05 (owner), production ON for all organizations on 2026-11-14 (O7). `project-mail-inbox` still exists (its staging switch on, production off); deleting it waits on the owner. `.github/workflows/workos-drift.yml` (weekly, staging) checks the flag registry against WorkOS and is what catches a missing flag |
| O2 | Cloudflare Workers Paid | before O4 |
| O3 | `task langfuse:provision -- --apply` (score config `mail-thread-match`, the decision score (`DECISION_SCORE_NAME`) subject `inbound_mail_suggestion`) | after the merge |
| O4 | `npm run up` with `malwareScanEnabled` (the scanner), then with `inboundMailDomain`, the keys and `inboundMailPaused: true` | after the merge |
| O5 | DNS: Email Routing on the subdomain writes its MX and TXT records, Pulumi the zone's DMARC record (`inboundMailDmarc`); then subaddressing switched on with one API call and the operator's destination address verified with one click (the runbook's §7) | with O4 |
| O6 | Launch gates G0–G9, then unpause | after O4 and O5, with a named pilot office for G9 |
| O7 | The `inbound-mail` entitlement on | **Done 2026-11-14**: ON for all organizations in Production, by the owner's decision with the data-protection go-ahead for every office (the runbook's §9) |

Launch gates, run with `deploy/pulumi/scripts/inbound-mail-smoke.ts` (usage in
[`deploy/pulumi/README.md`](../../deploy/pulumi/README.md#project-mails-launch-gates);
`plan` prints every gate's steps, nothing is sent without `--run`, and the
probes are held mail in the TEST office, never a customer's):

| Gate | Check |
|---|---|
| G0 | Subaddressing reaches the subdomain's rule: `g0` reads both MX sets over public DNS (the subdomain's Cloudflare's, the apex's unchanged), `support_subaddress`, the rules, the forwards' verified destination, exactly one DMARC record at the apex, and prints the test mail; one plain mail to `project+smoke.aaaaaaaaaaaa@<domain>` while paused gets a temporary failure (the Worker answered), not "Address does not exist" (no rule matched). A permanent refusal stops the launch: take ADR-0138's fallback, a dedicated mail domain with an apex catch-all |
| G1 | A DKIM-signed test mail arrives `*_verified` with its `signed_headers` (DKIM survives into `message.raw`) |
| G2 | A throwing Worker gives a temporary failure, and the retry delivers |
| G3 | 24 MiB is held, 26 MiB refused by Cloudflare, a truncated body gives `body-truncated`, unsigned and unknown-key requests 401 |
| G4 | While paused, a temporary failure; after the unpause the mail is delivered |
| G5 | Worker CPU time for a 25 MiB message (Workers Paid; Free allows 10 ms). A failure blocks the launch: there is no fallback that drops the digest |
| G6 | EICAR through the full path; a limit-exceeding archive and a stale signature database each give `failed`, never `clean`; an infected original's download is refused. Known engine gap (ClamAV 1.5.4): a zip member over `MaxFileSize` (100 MB) is scanned only up to that size and answers `OK` with no alert, gzip alerts (ADR-0157) |
| G7 | The one literal rule `project@<domain>` → the Worker; literal `postmaster@<domain>` and `abuse@<domain>` rules (RFC 2142) forward to the operator's verified mailbox (`inboundMailOperatorAddress`, created by Pulumi); no other rule on the receiving domain |
| G8 | G1 and G2 again after any `COMPATIBILITY_DATE` bump of the Worker (a spec fails once the date is a year old) |
| G9 | The aligned-DKIM share of a pilot office's real project mail, counted offline from an archive's `Authentication-Results` (`dkim-share`). It sets expectations for the trust labels and following |

Record of runs: none yet.

### Operating

- **Alerts** (BFF log lines and PostHog `inbound_mail_refused.reason`, `.stage`
  and `.error`; the `[Projekt-E-Mail]` rules of the Product incidents alert and
  `[Objektspeicher]` of the Infrastructure incidents alert,
  [`deploy/posthog/README.md`](../../deploy/posthog/README.md#alerts), on every stack):
  three or more refusals of ours on a host in an hour (`unavailable`, storage
  or database, among them); a host that has only refused for six hours; one
  refusal for `misconfigured`, `body_truncated`, `body_overlong`, `bad_digest`
  or `cap_reached`; and no mail taken for 24 hours by a host that took mail on
  three of the last seven days. The last two are in
  `deploy/posthog/alerts/product-incidents.sql` but run only once the file is
  pasted into the live insight. `bad-signature` (a key or `BFF_URL` mismatch)
  has no alert: it is refused before the handler and sends no PostHog event,
  and shows as the BFF's 401 in the Worker's line in Cloudflare's Workers
  Logs. The receive log line per delivery carries ids, sizes and the outcome
  code only.
- **A dependency that does not answer delays mail, it does not degrade it.**
  The receive job gives a WorkOS, DNS, reader, object-store or database fault
  (for the object store: no answer, a timeout or a 5xx; a 4xx is a bug and spends
  an attempt) back to the queue without spending an attempt and tries again after 1, 2, 4,
  8, 16 and 32 minutes, then hourly, about six hours in all
  (`lib/inbound-mail/receive-faults.ts`); DNS for DKIM waits only 2 and 10
  minutes, since a sender's own nameserver can fail at will, and then its
  transient reason stands. Each wait is a `bff-jobs` warning
  `[inbound-mail] mail <id>: the <dependency> did not answer (<n> of <budget>)`
  (11, or 2 for `dkim_dns`). A `mail <id>: the verifier threw` error is a
  mailauth exception on that message, held unverified at once. Past
  the budget the mail is held anyway: a sender WorkOS could not place is
  flagged `sender_unchecked` (30 days, for the writers, never filed directly),
  a text the reader did not answer for keeps `reader_fault_at` and sweep 15
  reads it again every 15 minutes while the mail waits, five a tick within 45 s
  (`rereads: … deferred <n>` in its log line counts those left for the next). Alert on the warning
  rate, and on any `sender_unchecked` or `reader_fault_at` row
  (`SELECT count(*) FROM inbound_mails WHERE status = 'waiting' AND (reader_fault_at IS NOT NULL OR 'sender_unchecked' = ANY (sender_flags))`).
- **Retention sweeps** run in the `inbound-mail-sweep` cron task, one log
  line per sweep that acted (§6.3c).
- **The scanner's image.** The ClamAV pin lives in `deploy/pulumi/src/config.ts`
  (and the Compose service); read it there rather than from a doc. trivy's
  changed-pins scan fails when a pinned image gets a fixable HIGH or CRITICAL
  finding; the fix is to re-pin to the upstream rebuild of the same version
  after checking its package versions (the 1.5.4 rebuild of 2026-10-26 fixed
  brotli-libs and libcurl), in Pulumi and Compose together.

### Signing-key rotation

1. Add the successor to `inboundMailSigningKeys` (two entries at most).
2. Set `inboundMailSigningKeyId` to the successor's keyid, promote. The BFF
   accepts both keys meanwhile; the Worker signs with the new one.
3. Remove the old entry, promote.

Never edit the Worker's binding in the Cloudflare dashboard: the next `up`
restores it from state. The Worker must post to the origin of
`WORKOS_REDIRECT_URI` (both come from `appOrigin(cfg)` in
`src/app/config.ts`); a domain move without it is a `bad-signature` on every
delivery, which the senders retry.
The bounce's help and privacy links come the same way: the Worker's
`LANDING_URL` binding and the frontend's `LANDING_URL` are both
`cfg.ingress.webOrigin`, the website at `webDomain`, so a domain move updates the
bounce text with the same `up`.

### Incidents

0. **Direct filing misbehaves** (a way past the sender rule, a filing that
   goes wrong): `inboundMailDirectFiling: false`, promote. Mail is still
   received; a verified writer's mail keeps its class but is queued no
   sender job, so it waits for any of the project's writers (wait reason
   `paused`), and a sender job already queued files nothing. Mail held
   meanwhile keeps waiting for the writers after it is switched back on: it
   is not filed retroactively, unless a re-scan or a re-read (sweeps 7 and 15)
   queues its sender's filing again after that. This is the first lever;
   pausing receipt is the next.
1. **Pause**: `inboundMailPaused: true`, promote. The Worker answers a
   temporary failure before reading anything, effective as soon as Cloudflare
   has the binding (no frontend rollout needed for that half), and the BFF
   answers 503. Senders retry for days; nothing bounces.
2. A leaked project address: a manager replaces it (Settings › Dokumente,
   „Neue Adresse erzeugen“, or `inbound-mail-address-rotate`); the old one
   stops at once and every follow on the project ends.
3. A leaked signing key: rotate it (above).
4. One office: switch its `inbound-mail` entitlement off; its addresses then
   bounce as unknown, and what is held stays held.

### Turning it off

Set `inboundMailEnabled: false` and promote. The rule is updated in place to
disabled, so no rule matches and Cloudflare refuses the addresses at SMTP time
(never Drop, which accepts and discards), and Pulumi deletes the Worker
afterwards (deletions run last). The frontend loses `INBOUND_MAIL_DOMAIN`. Only
then unset `inboundMailDomain`, if it is for good. Email Routing itself is
`retainOnDelete`: its delete is zone-level. Reversing migration 0196
needs every staged object and kept original erased first
([`schema.md`](../database/schema.md#reversing-0196)).

### Privacy settings at Cloudflare

Workers Logs keep the Worker's own line per delivery (ids and the outcome),
and invocation logs, which record the envelope sender and recipient, are off
(`observability.logs.invocationLogs: false` in `platform/inbound-mail.ts`; G7
checks it); no Logpush. Cloudflare keeps Email Routing's activity log (sender, recipient,
time, outcome). Cloudflare is a transit processor of project mail: the
sub-processor row and the customer notice belong to gate O7
([`docs/compliance/inbound-mail-review-2026-10.md`](../compliance/inbound-mail-review-2026-10.md)).

### Known unknowns

- What Cloudflare checks before the Worker runs. Its docs (Email Service →
  Postmaster, "Mail authentication requirement"; Email handler,
  "Authentication results"; read 2026-11-03) say Email Routing refuses mail
  that passes neither SPF nor DKIM, refuses mail failing the sender's DMARC
  policy, and prepends an `Authentication-Results` header of its own. ADR-0138
  was written assuming no verdict at all; the BFF still computes its own from
  the raw message and never reads that header. For support: a correspondent
  whose domain publishes neither SPF nor DKIM is bounced by Cloudflare, before
  the product sees the mail ([`project-mail-runbook.md`](project-mail-runbook.md) §0, B3).
- That a thrown error in an email Worker is a temporary SMTP failure is not
  documented by Cloudflare; G2 proves it and G8 re-proves it.
- The email handler's wall-clock limit is undocumented; the Worker gives up on
  the BFF at 90 s and throws (a retry).
- G5's numbers for a 25 MiB message.

## 4. SeaweedFS — two topologies, and the migration between them

`grid-oib:seaweedfsTopology` selects one of two layouts (ADR-0043). New stacks
default to `split`; both existing stacks pin `single` in their own
`Pulumi.<stack>.yaml`, because switching is a data migration.

### `single` — one process, one PVC

One `weed server -s3` running master + volume + filer + gateway as a 1-replica
StatefulSet on a durable Lightbits PVC. This is the layout every deployment ran
before ADR-0043 and it remains the right choice for a small one: fewer moving
parts, nothing to coordinate, no Postgres on the storage path.

What it cannot do: grow by adding replicas, and put the chunk encryption keys
anywhere other than the disk holding the chunks they open. The filer's embedded
leveldb store lives at `/data`, beside the volume files, so
`seaweedfsEncryptVolumeData` buys crypto-erasure there and not at-rest
protection. See § Encryption posture.

### `split` — master, volume and filer as separate workloads

```
  app tier ──S3:8333──►  seaweedfs (filer + gateway)  ──gRPC:19333──►  seaweedfs-master
                              │      │                                       ▲
                              │      └──filer.toml──► grid-pg (seaweedfs_filer DB)
                              └──HTTP:8080──► seaweedfs-volume ────heartbeat──┘
```

- **`seaweedfs-master`** — Raft topology and the volume-id sequence, on a small
  PVC (`seaweedfsMasterStorageSize`, default 1Gi). `seaweedfsMasterReplicas`
  must be odd; 1 means no HA, 3 is the HA value and **has not been exercised on
  a live cluster** — treat it as untested.
- **`seaweedfs-volume`** — the bytes. `seaweedfsVolumeReplicas` is the capacity
  knob. Each replica gets its own `seaweedfsStorageSize` PVC and reports its
  Kubernetes node as its SeaweedFS *rack*, which is what lets
  `seaweedfsDefaultReplication: "010"` mean "two copies on two machines" rather
  than "two copies on two pods".
- **`seaweedfs`** — the filer, carrying the S3 gateway in-process. Keeps the
  bare name so `SEAWEED_ENDPOINT=http://seaweedfs:8333` and the edge
  NetworkPolicy are unchanged.

**Volume sizing.** `seaweedfsVolumeSizeLimitMB` defaults to 1024, not
SeaweedFS's own 30000. The volume server derives its writable-slot count from
`free / volumeSizeLimit`, so a 30 GB limit on a 20 Gi PVC computes ONE slot and
on a 10 Gi PVC computed zero — which showed up live as "No writable volumes and
no free volumes left" on every upload. `seaweedfsVolumeMinFreeSpace` must exceed
one volume, or the disk can hit ENOSPC mid-growth before the read-only brake
engages; `loadConfig` refuses the combination.

**Filer store.** `seaweedfsFilerStore: postgres` (the default) puts the
namespace in a dedicated `seaweedfs_filer` database on the existing CNPG
cluster, owned by its own role with `CONNECT` revoked from `PUBLIC`. That
database holds an AES key for every chunk in the object store, which is why it
is neither one of the three application databases nor reachable with the
application login. `leveldb` keeps the embedded store on the filer's own PVC and
is single-replica only — each replica would keep a private namespace and the
same object would exist or not depending on which pod answered.

**Health probes.** The master's `/cluster/healthz` and the volume server's
`/healthz` are readiness ONLY. The master answers `423 Locked` while the leader
holds a topology child lock, and the volume server answers 503 when a *peer*
holding a replica is unreachable — as liveness probes, the second would turn one
node going away into a restart cascade across every surviving replica holder.
TCP liveness sits underneath both. The filer's `/healthz` round-trips its own
store and does both jobs.

### Migrating SeaweedFS to the split topology

**Read this before flipping the knob.** The two topologies use different PVCs.
A stack that switches without migrating comes up with an EMPTY object store
while every existing object sits on a PersistentVolumeClaim nothing mounts —
and nothing errors. The endpoint answers, the probes pass, and the app reports
that the tenant has no files. That is why both existing stacks pin `single`.

Rehearse the whole thing on dev first. Budget a maintenance window: step 3
requires writes to be stopped, because SeaweedFS cannot take a consistent
point-in-time copy of a bucket (ADR-0042) and a document written between the
metadata dump and the object copy lands in neither.

1. **Verify the backup is real.** `seaweedfsBackupEnabled: true`, and a LOGICAL
   inventory of the offsite bucket accounts for every current object. "The pod is
   running" is not evidence — `filer.backup` has no initial full-copy phase.

   Not an object count. The sink is `is_incremental`, so it keeps historical
   copies and never propagates deletions, and the nightly `fs.meta.save` dump
   lands in the same bucket — so the offsite count is EXPECTED to exceed the
   source, and can match it by coincidence while current keys are missing.
   Compare current `(key, size)` pairs, newest date directory winning, and
   exclude the snapshot prefix:

   ```shell
   # Source: every bucket the ledger records, not just grid-documents.
   for b in $(psql -At -d `app` -c \
     "SELECT DISTINCT coalesce(storage_bucket, 'grid-documents') FROM documents"); do
     aws --endpoint-url http://seaweedfs:8333 s3api list-objects-v2 --bucket "$b" \
       --query 'Contents[].[Key,Size]' --output text | sed "s|^|$b/|"
   done | sort > /tmp/source.inventory

   # Offsite: the mirror lays objects out as <date>/buckets/<bucket>/<key>.
   # Strip the date so the newest copy of each key wins, and drop the snapshots.
   aws --endpoint-url https://s3.example.com s3api list-objects-v2 \
     --bucket grid-documents-backup --query 'Contents[].[Key,Size]' --output text \
     | grep -v '\.meta$' \
     | sed -E 's|^[0-9]{4}-[0-9]{2}-[0-9]{2}/buckets/||' \
     | sort -u > /tmp/offsite.inventory

   # Anything present in the source and absent offsite is a gap.
   comm -23 /tmp/source.inventory /tmp/offsite.inventory
   ```

   Empty output is the pass condition. Anything listed is an object the mirror
   does not have, which means the change log was incomplete when the mirror
   started — see ADR-0042's risk note.

   **If no offsite mirror is configured yet.** This is the ordinary situation for
   a first migration: `filer.backup` has no initial full-copy phase, so a mirror
   turned on today does not contain yesterday's objects and cannot be verified
   against them however long you wait. Enabling it first does not solve step 1;
   it only moves the unverified window. So the migration can proceed without it,
   with the safety net named explicitly rather than assumed:

   - **The old PVC is the backup.** The `single` topology's claim is not deleted
     by the switch — it is left unmounted. Confirm that before starting, and
     confirm nothing will reclaim it:

     ```shell
     kubectl -n grid get pvc -o custom-columns=\
     'NAME:.metadata.name,SIZE:.spec.resources.requests.storage,SC:.spec.storageClassName'
     kubectl -n grid get pv -o custom-columns=\
     'NAME:.metadata.name,CLAIM:.spec.claimRef.name,POLICY:.spec.persistentVolumeReclaimPolicy'
     ```

     Any volume backing the SeaweedFS claim must read `Retain`, not `Delete`. If
     it reads `Delete`, patch it before touching the topology — a `Delete` policy
     turns the rollback path into permanent loss the moment the claim is
     released:

     ```shell
     kubectl patch pv <name> -p \
       '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'
     ```

     Keep `grid-oib:protectDataResources: true` set for the same reason.

   - **Rollback is the flip back.** Because the claim survives, returning
     `seaweedfsTopology` to `single` and re-applying restores the previous object
     store. That is the whole recovery plan, and it is only true while the claim
     exists — which is why the check above is not optional.

   - **Copy the metadata dump off-cluster anyway.** Step 2's `fs.meta.save`
     output is small and is the only thing that makes the namespace
     reconstructible if both claims are lost. `kubectl cp` it somewhere that is
     not this cluster before step 3, even without a mirror to put it in.

   - **Take the local inventory regardless.** Run the source half of the
     comparison above and keep `/tmp/source.inventory`. Without an offsite side
     to compare against it is not a pass condition, but after step 5 it is the
     only way to answer "did everything arrive?" with something other than a
     count.

   Enable the mirror after the migration, once there is a stable topology for it
   to run against, and treat its first verification as a separate exercise.

2. **Take a metadata snapshot and keep it off-cluster.**
   ```
   kubectl -n grid exec deploy/seaweedfs-backup -- \
     sh -c 'echo "fs.meta.save -o /tmp/pre-split.meta /" | weed shell -master=seaweedfs:9333'
   kubectl -n grid cp seaweedfs-backup-<pod>:/tmp/pre-split.meta ./pre-split.meta
   ```
   This is the only artefact that makes a botched migration reversible. Check it
   is non-empty; `weed shell` exits 0 even when the command inside it failed.

3. **Stop writes.** Scale the frontend, purger and agent-worker to zero.

4. **Record the object inventory of EVERY bucket**, so step 7 has something to
   check against. With per-organization buckets enabled the set is not
   `grid-documents` alone, and it is not derivable from the org id either — the
   ledger is what knows (ADR-0043):

   ```shell
   BUCKETS=$(psql -At -d `app` -c \
     "SELECT DISTINCT coalesce(storage_bucket, 'grid-documents') FROM documents")

   for b in $BUCKETS; do
     aws --endpoint-url http://seaweedfs:8333 s3api list-objects-v2 --bucket "$b" \
       --query 'Contents[].[Key,Size]' --output text | sed "s|^|$b/|"
   done | sort > /tmp/pre-split.inventory

   wc -l /tmp/pre-split.inventory
   ```

   Keep the file, not just the number: step 7 compares contents, because a count
   can match while the contents differ.

5. **Set the filer store credential and the topology**, then apply:
   ```
   pulumi config set --secret grid-oib:seaweedfsFilerDbPassword "$(openssl rand -base64 24)"
   pulumi config set grid-oib:seaweedfsTopology split
   pulumi up
   ```
   The three new workloads come up empty. The old `seaweedfs` StatefulSet is
   replaced by the filer of the same name, but **its PVC is not adopted**: the
   single-node claim is `data-seaweedfs-0` and the split filer's is
   `filer-data-seaweedfs-0`, deliberately (see the note on the
   `volumeClaimTemplate` in `src/data/seaweedfs-split.ts`). Retained by policy
   and unclaimed by anything, `data-seaweedfs-0` is what step 6 reads from.

6. **Move the data.** Two ways, and the right one depends on how much there
   is. Whichever you pick, the bucket name and the object-key layout are
   unchanged, so nothing about the application has to know a migration
   happened.

   **6a — S3-to-S3 sync (default).** Run a throwaway single-node `weed server`
   with `data-seaweedfs-0` mounted read-write at `/data` and its S3 port under
   a different Service name (`seaweedfs-legacy`), then `rclone sync` from that
   endpoint to `seaweedfs:8333`. It
   needs its own `s3.json`; the simplest source is the existing
   `seaweedfs-s3-config` Secret.

   Simple, verifiable object by object, and it re-encrypts every chunk under
   the new store's keys as a side effect. Cost: it reads and rewrites every
   byte, so it scales with corpus size.

   **6b — metadata load, keeping the volume files (large corpora).** SeaweedFS's
   own store-migration path: `fs.meta.save` from the old filer,
   `fs.meta.load` into the new one, with the volume `.dat`/`.idx` files moved
   across (rebind the retained PV to `seaweedfs-volume-0`'s claim, or copy the
   files into it). O(metadata) rather than O(bytes).

   **The two are not interchangeable under encryption.** With
   `seaweedfsEncryptVolumeData` on, each chunk's AES key lives in the FILER
   metadata, not with the chunk. So 6b is only correct if the metadata load
   actually happens — volume files moved WITHOUT their metadata are ciphertext
   nobody can open, and there is no master key and no escrow. If you take 6b,
   verify the load before you delete anything: open a document written before
   the migration, not just one written after.

7. **Compare the inventory** against step 4 — the file, not the number:

   ```shell
   for b in $BUCKETS; do
     aws --endpoint-url http://seaweedfs:8333 s3api list-objects-v2 --bucket "$b" \
       --query 'Contents[].[Key,Size]' --output text | sed "s|^|$b/|"
   done | sort > /tmp/post-split.inventory

   diff /tmp/pre-split.inventory /tmp/post-split.inventory
   ```

   No output is the pass condition. Not "the sync finished", and not a matching
   count: two inventories of the same length can differ in which keys they hold.

8. **Bring the app back up**, upload one document, preview it, download it, and
   delete it. Then confirm the offsite mirror picked up all four events.

**Rolling back** is step 5 with `single`, plus an S3 sync in the other
direction. The old PVC is still there; nothing in this procedure deletes it.
Delete it deliberately, later, once you are sure.

### Per-organization buckets

Off by default (`seaweedfsPerOrgBuckets`). Independent of the topology knob —
either layout can run either way — but they land together because they are the
same subsystem.

Turning it on is NOT a cutover and NOT a migration. The bucket each document
lives in is recorded on its row (`documents.storage_bucket`, migration 0033);
NULL means the shared bucket. Enabling the flag changes where the NEXT object is
written and nothing else, and disabling it again is equally uneventful — which
holds only because two things are deliberately NOT gated on the flag: the S3
grants (`Read:grid-org-*` and friends are always issued, so a rollback does not
revoke access to what was written while it was on) and the erasure sweep (which
always visits both buckets, so a rollback cannot silently leave a tenant's
objects behind). An organization keeps objects in both buckets indefinitely;
that is the design, not a loose end.

Requires `seaweedfsTenantAdminSecretKey`: bucket creation and deletion are a
single `Admin` action in SeaweedFS and cannot be granted separately, so they get
an identity of their own rather than living on the credential the upload path
carries.

---

## 5. Postgres (CloudNativePG)

A single `Cluster` hosts all three logical databases. `jobs` is the
bootstrapped app DB; `checkpoints` and `app` are created (owned by the
`aiq` role) at bootstrap via `postInitSQL`. An idempotent Job creates the job +
checkpoint tables; the frontend's `drizzle-kit migrate` Job owns `app`'s
schema.

- **HA:** `grid-oib:pgInstances: 3` (the prod default) runs one primary + two
  streaming replicas with automatic failover; `primaryUpdateStrategy:
  unsupervised` with `primaryUpdateMethod: switchover` lets CNPG roll on its
  own: replicas first, then the primary hands over to the most aligned replica
  instead of restarting in place. A 1-instance cluster (dev) has no replica to
  hand to, so its primary is recreated and clients see a restart. An operator
  upgrade rolls nothing: the operator runs with
  `ENABLE_INSTANCE_MANAGER_INPLACE_UPDATES`, which swaps the instance manager
  inside the running pods and leaves the postmaster up. With `switchover`,
  CNPG refuses a change to `imageName` and PostgreSQL parameters in one
  update; make them in two deploys. Replicas use `preferred` pod anti-affinity on `kubernetes.io/hostname`
  so they spread across worker nodes. Both routes below follow the current
  primary through a failover.
- **Two routes to the primary (ADR-0083).** `grid-pg-pooler-rw` is a CloudNativePG
  `Pooler` running PgBouncer in **transaction** mode, and `grid-pg-rw` is the
  primary itself. Every DSN picks one (`via: "pooler" | "direct"`, no default in
  `data/postgres.ts`). Pooled: `NAT_JOB_STORE_DB_URL`, `CHECKPOINT_DB`,
  `SUMMARY_DB` and `APP_DATABASE_URL`. Direct:
  `LISTEN_DB_URL` (LISTEN/NOTIFY), `LOCK_DB_URL` (session advisory
  locks), `APP_MIGRATION_DATABASE_URL`, the KEDA scaler DSNs, the init and
  grants Jobs, Langfuse and the SeaweedFS filer. Anything that needs the same
  server connection across statements must be direct: through the pooler a
  session lock leaks and a LISTEN hears nothing, with no error. Transaction
  locks (`pg_advisory_xact_lock`) and `FOR UPDATE SKIP LOCKED` are fine pooled.
- **Pooler sizing.** `pgPoolerInstances` (default 2; dev 1) PgBouncers, spread
  across nodes with a PodDisruptionBudget when there is more than one, each
  opening at most `pgPoolerPoolSize` (default 12) server connections per
  (database, role) pair. The plan refuses a stack whose pooler worst case plus
  the direct reserve passes `max_connections` (200): `assertPgConnectionBudget`
  prints every part. Prod is 74 pooled + 67 direct = 141; a fresh stack with
  everything on is 181. Clients past the pool wait in PgBouncer instead of
  failing, so saturation shows as waiting clients rather than errors:
  PgBouncer's `SHOW POOLS` reports them as `cl_waiting`, and a value above 0 for
  long means raise `pgPoolerPoolSize` (and the budget with it). The image is
  CloudNativePG's PgBouncer, pinned by tag and digest and scanned by the
  `image-scan` job.
- **A dead client's session is closed, and its locks with it.** A node that
  dies closes no TCP connection, so with the OS keepalive default (7200 s) the
  primary kept those clients' sessions, their session advisory locks and open
  transactions for 16 to 55 minutes, and ingestion and the api's start-up
  waited behind them (2026-10). The Cluster sets `tcp_keepalives_idle` 60,
  `tcp_keepalives_interval` 10 and `tcp_keepalives_count` 6 (a dead client is
  dropped after about two minutes; a live idle one answers the probes) and
  `idle_in_transaction_session_timeout` 10min; the Pooler sets PgBouncer's
  `idle_transaction_timeout` to 600 s. All are reload-level, so changing them
  restarts nothing. There is deliberately no `statement_timeout` and no
  `idle_session_timeout`: a session-lock holder on `LOCK_DB_URL` sits idle
  for minutes on purpose. The values live in `POSTGRES_TUNING` and
  `POSTGRES_POOLER` (`src/constants.ts`).
- **Backups (PITR) — IMPLEMENTED, with an honest scope.** With
  `grid-oib:pgBackupsEnabled: true` (prod default) CNPG archives WAL
  continuously and takes a nightly base backup (plus one immediately on
  creation, so a PITR baseline exists from day one) via its Barman object-store
  integration. The default target is the in-cluster SeaweedFS
  `grid-pg-backups` bucket (auto-created; the Cluster is gated on it so
  archiving never races the bucket): that protects against **Postgres PVC
  loss/corruption**. The archive itself lives on the SeaweedFS PVC, which the
  nightly Velero backup copies off the cluster (§2b, "Cluster backups"), so a
  lost cluster leaves last night's archive, not a point in time after it. For
  continuous offsite PITR, point `pgBackupEndpoint` (+ `pgBackupBucket`,
  `pgBackupAccessKey`/`pgBackupSecretKey`) at an external S3.
  Tune with `pgBackupRetention` (default `30d`; prod `7d`, since Velero keeps
  30 nightly copies of the volumes and the archive is only the point-in-time
  window, which at 30 days held 46 GB of the 211 GB SeaweedFS disk on
  2026-12-09) and `pgBackupSchedule` (6-field cron, default `0 0 2 * * *`). Restore is `kubectl cnpg` / a bootstrap
  `recovery` from the same object store.

  **The archive is not encrypted by default, and on the in-cluster destination
  it cannot be.** It is a byte-for-byte copy of all three databases — every
  conversation, every LangGraph checkpoint, WAL included — so this is the
  largest single at-rest exposure in the stack when backups are on.
  `grid-oib:pgBackupEncryption` (`AES256` or `aws:kms`, unset by default) sets
  CloudNativePG's `barmanObjectStore.{wal,data}.encryption` — note it lives on
  `wal`/`data`, not at the top level, and its CRD enum has no empty member, so
  "off" is the key being absent. barman-cloud turns it into an
  `x-amz-server-side-encryption` header, which encrypts nothing unless the
  destination implements SSE; SeaweedFS 3.80 does not (SSE-S3/KMS/C arrive in
  3.97, and no KMS is configured here on any image) and would answer `200` while
  storing plaintext. `loadConfig` therefore **refuses** the setting against an
  in-cluster endpoint rather than let the spec claim an encryption that is not
  happening, and warns on every deploy where backups are on without it. Set it
  only alongside an external S3 destination that documents SSE support. Full
  picture in §7e.

- **Document backups (ADR-0042) — IMPLEMENTED, opt-in.** Every bucket under
  `/buckets` is backed up in two layers — `grid-documents` and, when
  per-organization buckets are on, each `grid-org-*` — because `filer.backup`
  runs with `-filerPath=/buckets` and mirrors the whole subtree. Both layers
  default to `false`, because both need an **external** S3 target to mean
  anything:

  ```
  pulumi config set grid-oib:seaweedfsBackupEnabled true
  pulumi config set grid-oib:seaweedfsBackupEndpoint https://s3.example.com
  pulumi config set grid-oib:seaweedfsBackupBucket   grid-documents-backup
  pulumi config set --secret grid-oib:seaweedfsBackupAccessKey "…"
  pulumi config set --secret grid-oib:seaweedfsBackupSecretKey "…"
  ```

  `loadConfig` **refuses** an endpoint pointing at the in-cluster SeaweedFS —
  that would put the backup on the volumes it exists to survive losing.

  **Layer A — object mirror.** A `seaweedfs-backup` Deployment runs
  `weed filer.backup` against `/buckets`, writing to the external bucket with
  `is_incremental = true`, so files land under `YYYY-MM-DD/` and **deletions are
  not propagated** (a plain mirror faithfully replicates `rm -rf`).

  > ⚠️ **`filer.backup` has no initial full-copy phase.** It replays the filer's
  > metadata change log, so it converges to a complete mirror only while that log
  > is intact. `fs.log.purge`, or a filer-store migration via `fs.meta.load`
  > (which does not regenerate the log), silently leaves the mirror with a
  > partial baseline and reports nothing. **After the first sync settles, compare
  > a LOGICAL inventory against the source** — see § 4 step 1 for the commands. A
  > raw object count will not do it: the sink is `is_incremental` and the nightly
  > metadata dump lands in the same bucket, so the offsite count is expected to
  > exceed the source and can match it by coincidence while current keys are
  > missing. A running pod is not evidence either.

  **Layer B — metadata snapshot.** A `seaweedfs-meta-snapshot` CronJob
  (`seaweedfsMetaSnapshotSchedule`, default `0 3 * * *`) runs `fs.meta.save` —
  the only point-in-time primitive SeaweedFS has — and writes the dump back into
  the documents bucket so Layer A carries it offsite. It asserts the file is
  non-empty, because **`weed shell` exits 0 even when the command inside it
  failed**.

  **Neither layer is point-in-time consistent.** SeaweedFS keeps the namespace
  (filer) and the bytes (volumes) in separate subsystems with no coordinated
  snapshot; upstream guidance is to pause writes if you need the two halves to
  agree.

  **Restore — two procedures, do not mix them.**

  1. *From the object mirror (the one to rehearse).* Stand up an empty cluster,
     recreate **every** bucket, then sync each one back **through the new
     cluster's S3 API**, oldest date directory first so later versions win.

     Every bucket, not `grid-documents`: with per-organization buckets enabled
     the tenant objects live in `grid-org-*` buckets, and the mirror already
     covers them (`filer.backup` runs with `-filerPath=/buckets`, so it mirrors
     the whole subtree and the layout is `<date>/buckets/<bucket>/…`). What is
     easy to miss is the RESTORE, because the bucket set is not a constant.

     Take it from the mirror itself rather than from a naming rule — the rule
     depends on the current prefix and hash width, and the mirror knows what is
     actually there.

     **Two endpoints means two commands.** `aws s3 sync` has ONE `--endpoint-url`
     and it applies to both URIs, so `sync s3://mirror/... s3://bucket/` with the
     new cluster's endpoint reads the mirror from the new cluster — where the
     mirror bucket does not exist, or worse, where a same-named bucket does. Every
     object therefore lands via a staging directory: one sync out of the mirror,
     one sync into the cluster. The two also need different credentials, which the
     single-endpoint form cannot express either; below they are two named
     profiles.

     ```shell
     # ~/.aws/config: [profile mirror] → the offsite provider's keys
     #                [profile cluster] → this cluster's admin S3 keys
     MIRROR='aws --profile mirror --endpoint-url https://s3.example.com'
     CLUSTER='aws --profile cluster --endpoint-url http://seaweedfs:8333'
     STAGE=$(mktemp -d)   # sized for ONE bucket-slice, not the whole corpus

     # Every bucket that appears in the mirror.
     BUCKETS=$($MIRROR s3api list-objects-v2 \
       --bucket grid-documents-backup --query 'Contents[].Key' --output text \
       | tr '\t' '\n' | sed -nE 's|^[0-9-]{10}/buckets/([^/]+)/.*|\1|p' | sort -u)

     for b in $BUCKETS; do
       echo "s3.bucket.create -name $b" | weed shell -master=seaweedfs-master:9333
     done
     echo 's3.bucket.list' | weed shell -master=seaweedfs-master:9333   # verify

     # Oldest date directory first, so a later version of a key overwrites an
     # earlier one rather than the reverse.
     for d in $($MIRROR s3 ls s3://grid-documents-backup/ \
                  | awk '{print $2}' | tr -d / | sort); do
       for b in $BUCKETS; do
         # Never --delete on either hop: the mirror is incremental, so a deletion
         # was never propagated to it, and an older date directory legitimately
         # holds keys a newer one does not.
         $MIRROR s3 sync "s3://grid-documents-backup/$d/buckets/$b/" "$STAGE/$b/"
         $CLUSTER s3 sync "$STAGE/$b/" "s3://$b/"
         rm -rf "$STAGE/$b"   # keeps peak disk at one bucket-slice
       done
     done
     rmdir "$STAGE"
     ```

     The staging hop is also the only place to verify the bytes left the mirror
     intact, so if a restore is being done under pressure this is where to spot a
     truncated object rather than after it is already in the cluster.

     If the database survived, cross-check the restored set against the ledger —
     it is the record of which bucket each document's bytes are in, and a bucket
     present in the ledger but absent from the mirror is a gap you want to know
     about before declaring the restore done:
     ```shell
     psql -At -d `app` -c \
       "SELECT DISTINCT coalesce(storage_bucket, 'grid-documents') FROM documents" \
       | sort > /tmp/ledger.buckets
     comm -23 /tmp/ledger.buckets <(echo "$BUCKETS")
     ```

     Verify with `s3.bucket.list` (sizes and counts) and `volume.fsck`.
  2. *From a metadata snapshot.* `fs.meta.load` is **only** correct when the
     matching volume `.dat`/`.idx` files are restored alongside it. The dump
     references chunk file-ids; loading it against volumes it does not match
     produces a namespace where every GET 404s. Use this only for filer-store
     recovery, never as a substitute for (1).

  A restore that has never been executed is a hypothesis. Rehearse (1) on dev.

- **Document encryption at rest — ON by default (ADR-0042).** SeaweedFS writes
  each chunk with its own AES-256-GCM key
  (`grid-oib:seaweedfsEncryptVolumeData`, default `true`). Two operational
  consequences:

  1. **New writes only.** Objects already in the bucket stay plaintext and keep
     working — each chunk carries its own key, or none. There is no bulk-encrypt
     tool; encrypting an existing corpus means rewriting every object (download
     and re-upload through the document service). Turning the flag off again is
     safe for reads: already-encrypted chunks keep their keys and still decrypt.
  2. **The filer metadata store is now the key store for every object.** There
     is no master key, no escrow and no recovery path. Losing or corrupting that
     store turns the entire bucket into ciphertext nobody can open — including
     the offsite mirror, which holds the same encrypted chunks.

  Because of (2), the metadata snapshot in Layer B stops being a nicety and
  becomes the thing standing between a filer-store failure and total loss.
  `pulumi up` warns on every deploy where encryption is on and
  `seaweedfsBackupEnabled` is false. Treat that warning as a to-do, not noise.

  Note what this protects against, which depends on where the filer store is.
  It protects against someone obtaining volume disks *without* the filer store.
  Under `seaweedfsTopology: single` — and under `split` with
  `seaweedfsFilerStore: leveldb` — that separation does not exist: on `single`
  the filer's leveldb sits on the SAME PVC as the volume data, so the gain is
  GDPR erasure (drop the metadata and the bytes become undecryptable) and not
  disk theft. Under `split` with the Postgres store the keys move to a separate
  database on separate disks behind a different credential, which is what turns
  it into at-rest protection (ADR-0043, § 4). `pulumi up` warns on every deploy
  in the configurations where it is the weaker property. Provider-level PVC
  encryption remains the control that matches "the disks are encrypted".

- **Volume snapshots — still worth adding.** A `VolumeSnapshotClass`
  (`lightbits`) exists but nothing schedules it. CSI snapshots are not consistent
  with the layers above, but they are the fastest way back from a bad in-place
  migration.

### Moving the app archive off-cluster

Production's app archive (WAL and base backups of `grid-pg`) still goes to the
in-cluster SeaweedFS: one pod, on the same Delete-reclaim storage as the
database, and the pod that restarted five times on 2026-11-02. The background-work
cluster (`background-work-pg`, ADR-0150) has no in-cluster default at all. Both
read the same knobs through `loadBarmanBackups`
(`deploy/pulumi/src/config/barman-backups.ts`): `pgBackup*` for the app,
`backgroundWorkPgBackup*` for Hatchet's.

Two refusals hold the move in place:

- An endpoint outside the cluster without its own `…BackupAccessKey` and
  `…BackupSecretKey` fails the plan. Without them the app archive would sign for
  the external bucket with the SeaweedFS identity and fail at the first WAL
  segment.
- On the `prod` stack, once any off-cluster endpoint is set (`pgBackupEndpoint`
  or `backgroundWorkPgBackupEndpoint`), a plan that keeps the app archive on the
  SeaweedFS fails (`refuseInClusterAppArchive`). The SeaweedFS's public route
  (`s3Domain`) counts as in-cluster. Until such an endpoint exists, prod plans
  as before.

**Move it.**

1. Create a bucket at an S3-compatible provider outside this cluster (for
   example `grid-pg-backups`), with versioning off and an access key scoped to
   that bucket only. The bucket must be empty: CloudNativePG refuses to archive
   WAL into a destination that already holds a WAL archive for the same server.
2. Set the four knobs. On prod the secret goes to ESC, never to the stack file
   (`deploy/pulumi/README.md`):

   ```bash
   cd deploy/pulumi
   # The CLI puts a key without a namespace in the project's.
   pulumi config set pgBackupEndpoint  https://<endpoint> --stack prod
   pulumi config set pgBackupBucket    <bucket>           --stack prod
   pulumi config set pgBackupAccessKey <access-key-id>    --stack prod
   # Only if the provider documents server-side encryption:
   pulumi config set pgBackupEncryption AES256 --stack prod
   # The secret, in the ESC environment Pulumi.prod.yaml imports:
   NS=$(awk '/^name:/ {print $2}' Pulumi.yaml)
   ESC_ENV=<the environment named under `environment:` in Pulumi.prod.yaml, with its org>
   pulumi env set "$ESC_ENV" "pulumiConfig.$NS:pgBackupSecretKey" "<secret>" --secret
   ```

   The commented block under `pgBackupSchedule` in `Pulumi.prod.yaml` is the same
   list.
3. `npm run preview -- --stack prod` shows the `grid-pg` Cluster's
   `backup.barmanObjectStore` and the `grid-pg-backup-s3` Secret changing, and
   nothing else. Apply through the normal pipeline.
4. Take a base backup at once. The ScheduledBackup fires immediately only when it
   is created, so without this the new archive has WAL and no base until 02:00:

   ```bash
   kubectl cnpg backup grid-pg -n grid
   kubectl -n grid get backups.postgresql.cnpg.io --sort-by=.metadata.creationTimestamp | tail -3
   kubectl cnpg status grid-pg -n grid   # "Continuous Backup status": WAL archiving OK, first recoverability point set
   ```

5. Keep the old SeaweedFS `grid-pg-backups` bucket until the new archive is
   older than `pgBackupRetention` (7 days on prod); it is the only recovery point before
   the move.

**Restore drill (do it after the move, then quarterly).** Restore into a new
cluster beside `grid-pg`, never over it:

```bash
cat <<'EOF' | kubectl apply -n grid -f -
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: grid-pg-restore-drill
spec:
  instances: 1
  imageName: ghcr.io/cloudnative-pg/postgresql:17
  storage: { size: 20Gi }
  bootstrap:
    recovery:
      source: grid-pg
      # recoveryTarget: { targetTime: "2026-11-03 10:00:00+00" }   # a point in time; omit for the latest
  externalClusters:
    - name: grid-pg
      barmanObjectStore:
        serverName: grid-pg
        destinationPath: s3://grid-pg-backups/
        endpointURL: https://<endpoint>
        s3Credentials:
          accessKeyId: { name: grid-pg-backup-s3, key: ACCESS_KEY_ID }
          secretAccessKey: { name: grid-pg-backup-s3, key: SECRET_ACCESS_KEY }
        wal: { compression: gzip }
EOF
kubectl cnpg status grid-pg-restore-drill -n grid        # wait for "Cluster in healthy state"
for db in app jobs checkpoints; do
  kubectl cnpg psql grid-pg-restore-drill -n grid -- -d "$db" -Atc \
    "SELECT '$db', count(*) FROM pg_stat_user_tables"
done
kubectl cnpg psql grid-pg-restore-drill -n grid -- -d app -Atc "SELECT max(created_at) FROM documents"
kubectl -n grid delete cluster grid-pg-restore-drill    # and its PVC, once the numbers are recorded
```

The drill passes when the restored cluster comes up, each database has its
tables, and the newest document is within minutes of the time you started. Write
the date, the duration and the recovery point into the PR or incident that asked
for it. The drill cluster carries no NetworkPolicy exception, so no app pod can
reach it; delete it the same day, because it holds a full copy of every office's
data.

---

## 6. How the agent scales — the important part

The agent (`aiq-agent`) is the token-heavy core and the thing you most want to
scale. Its scaling story has two phases. This is grounded in
[`../audit/scaling-review-2026-07.md`](../audit/scaling-review-2026-07.md),
which inventories exactly what pins work to one process.

### 6.1 Today: vertical scaling (wired and working)

The agent was a **hard singleton** — it embedded its vector store and in-process
job/citation state — so you scaled it **up**, not out (the vectors have since
moved to a shared store, §6.3):

- **CPU / memory:** `backendRequestsCpu/Memory`, `backendLimitsCpu/Memory`.
- **Admission control (protects the pod under load):** `backendMaxActiveJobsPerOrg`
  bounds concurrent deep-research runs of one organization. A burst of users then
  degrades gracefully (429 / friendly message) instead of starving the event
  loop or exhausting provider rate limits.

Two preconditions for *any* scaling are already done in this deployment, so you
never have to retrofit them:

- **Postgres everywhere, never SQLite** — job store, checkpoints, summaries, the
  SSE `LISTEN` DSN, and durable deep-research checkpoints (`DEEP_CHECKPOINT_DB`)
  all point at CloudNativePG. Restarts no longer lose durable state.
- **A shared Redis cache** (Dragonfly) is wired into both tiers, so cross-replica
  caches are consistent the moment a second replica appears.

For a large majority of real workloads, a well-resourced single agent pod plus
these admission caps is enough — especially after the low-effort event-loop fix
below lands.

### 6.2 The highest-impact code change (do this first)

Per scaling-review §6.2, the single biggest capacity defect is that
`LlamaIndexRetriever.retrieve` (`packages/knowledge-layer/src/knowledge_layer/search/retriever.py`)
does a **synchronous** embedding call + vector query on the only event loop —
one user's retrieval stalls every other user's chat stream. Wrapping it in
`asyncio.to_thread` (hours of work, no behaviour change) is the difference
between "one slow tenant degrades everyone" and healthy concurrency. This is a
backend code change, tracked separately from this deployment.

### 6.3 Horizontal research execution — IMPLEMENTED

The token-heavy workload (deep research) now scales out:

- **Research runs on Hatchet** (ADR-0021, ADR-0150): submission writes a
  `SUBMITTED` `job_info` row and starts a `research-run` task
  (`apps/agent-host/src/agent_host/jobs/research_workflow.py`) whose input holds
  ids, the priority and the encrypted payload; dedicated **`agent-worker`**
  replicas (same image, `PROCESS_ROLE=worker`) run a Hatchet worker that runs
  the same `run_agent_job` body. Hatchet keeps it fair per organization and
  reassigns the runs of a lost worker. The web tier runs no research jobs.
- **Cancellation works from any replica** — the cancel route flips `job_info` to
  INTERRUPTED and cancels the Hatchet run; the runner's 1 s `CancellationMonitor`
  honors it. No scheduler is involved.
- **Shared vectors**: the Qdrant cluster (ADR-0115) means workers and web
  replicas read/write one store.
- **Citation registry** already shares cross-replica via Dragonfly (ADR-0020).

- **Dispatch is fair, and a full cluster waits** (ADR-0150). The `research-run`
  task's concurrency is `GROUP_ROUND_ROBIN` on `input.organization_id`: when an
  office has more runs than its share, its runs wait and the next free slot
  rotates to the next office. Inside one office a `bulk` run (a scheduled fire,
  `Priority.LOW`) goes after an `interactive` one (`Priority.HIGH`). A run over
  capacity waits in Hatchet, and a scheduled task is not skipped for it.
  `backendMaxActiveJobsPerOrg` is the per-organisation cap (runs at once). The
  one refusal left is
  `backendMaxQueuedJobsPerOrg` (default 50), a bound on how many jobs one
  organisation may have waiting.
- **KEDA scales `agent-worker` on the `research-run` backlog in Hatchet**
  (ADR-0150), replacing the CPU HPA, which an LLM-bound job barely moves: its
  `postgresql` trigger counts the runs queued or held by a worker and asks for
  ceil(runs / `agentWorkerConcurrency`) replicas between `agentWorkerMinReplicas`
  and `agentWorkerMaxReplicas`. Out at once, in a pod a minute; dev's floor is 0
  and prod's is 1. It reads through `hatchet-queue-auth`, the
  TriggerAuthentication every worker tier shares.
- **A drain gives work back.** On SIGTERM the worker waits
  `agentWorkerDrainSeconds` for the runs it holds; Hatchet reassigns what a lost
  worker held, up to the task's retries, and the on-failure task writes FAILURE
  when they are spent. The old `research_job_queue` table stays, unread, until
  a migration drops it ([`hatchet.md`](hatchet.md), "Cutover from the claim queues").

`agentWorkerMinReplicas` /
`agentWorkerMaxReplicas` / `agentWorkerConcurrency` size the worker tier.

### 6.3b Folder cards: a worker of their own (ADR-0150)

Documents are read by the file service (`apps/files`), not by a Python tier. What
it learned about a document reaches the knowledge database through
`POST /v1/documents/learned` on the `api` role
([`document-ingestion.md`](../technical-reference/document-ingestion.md)). The one
piece of background work the Python side keeps for documents is the folder cards:

- **A dedicated `folder-cards-worker` tier** (same image,
  `PROCESS_ROLE=folder-cards-worker`, no port, no PVC) is the only process that
  serves the Hatchet workflows `folder-cards-build`, `folder-cards-sweep` (a cron,
  every minute, which starts a build for each collection with a changed folder)
  and `folder-cards-reconcile` (a cron, nightly). The `chat` and `api` roles only
  start runs.
- **KEDA scales it on the backlog** of `folder-cards-build`
  (`hatchetBacklogQuery`, §6.3d): ceil(runs / `folderCardsWorkerConcurrency`)
  replicas between `folderCardsWorkerMinReplicas` and
  `folderCardsWorkerMaxReplicas` (1 and 2). The floor is at least 1 and the plan
  fails below it: a cron adds nothing to the backlog KEDA reads, so at zero no
  sweep would run and no build would ever be queued.
- **A worker builds `folderCardsWorkerConcurrency` collections at once** (2,
  `FOLDER_CARDS_WORKER_SLOTS`), and one organization one collection at a time
  (the `folder-cards-org` limit). It runs on the app worker group with the
  defaults 250m / 1Gi requested and 1 CPU / 2Gi limits, on the OpenRouter key of
  the background workload (`openrouterIngestKey`, §6.3e).

### 6.3c BFF background jobs — a pool of frontend-image pods running `bff-job` (ADR-0079, ADR-0150)

A project reindex and "Rescan failed ingestions" used to walk up to ten
thousand documents inside one HTTP request on a frontend pod: a request that
died half way left no record of which half. Both are now jobs, and a job is one
`bff-job` run on Hatchet (the kind in its input), fair across offices by
`GROUP_ROUND_ROBIN` on `input.organization_id` and ordered inside one by run
priority ([`hatchet.md`](hatchet.md)). Each job's row in `bff_job_queue` (app
database, migration 0104) is what a run takes and leaves behind; its `lane` is
the organisation.

- **The request enqueues and answers 202.** `POST /api/projects/{id}/reindex`
  and `POST /api/organization/documents/reingest-failed` check access, start
  one job for the organisation, and return `{ jobId }`. A second click returns the open job. The UI
  says the work started; each document's own status is where it reports.
- **A job is a sequence of slices.** A slice is one page of 25 documents,
  declared to the file service again with priority `bulk` (so an upload in the
  same organisation is read first); the job saves its place (a keyset
  cursor and the counts) after every slice, so whichever worker claims it next
  resumes there.
- **The `bff-jobs` Deployment runs them.** The frontend image, command
  `node workers/jobs/index.js`: one process that loads the BFF's services,
  bundled at image build into `dist-jobs/slice.mjs`, and runs the Hatchet
  worker for `bff-job` and the scheduling tasks (`bff/jobs-queue/slice-entry.ts`).
  It answers the probes' `/api/healthz` itself. Fairness across organisations
  and interactive before bulk are the task's concurrency and run priority, not
  a claim query (`bff/jobs-queue/task.ts`). **There is no Service and no
  HTTPRoute**, and the work runs here, never on the pods that proxy chat.
- **A run takes the job's row, runs one slice and leaves the row as it found
  it.** The row in `bff_job_queue` (migration 0104) stays the job's record and
  saved progress; a run holds it per attempt (`run/retry@worker`) and beats its
  heartbeat every 15 s (`bff/jobs-queue/task-run.ts`). A slice that is not done
  saves its place and triggers the next run, at its `notBefore` when it waits
  (a wake waiting on the person's running turn), so every slice queues again
  behind the other offices' work. On SIGTERM the worker stops taking runs, lets
  the ones in hand finish for `bffJobsDrainSeconds` (60), and gives back the
  rows of the slices it cut off (`releaseInFlightJobs`), so Hatchet's retry on
  another pod takes them at once; the pod's grace period is the drain plus
  30 s. A row whose holder went silent past `BFF_JOBS_STALE_SECONDS` (at least
  the slice timeout plus 60 s) is taken over. A handler that threw or a slice
  past `BFF_JOBS_SLICE_TIMEOUT_MS` spends an attempt, and Hatchet retries the
  run after `BFF_JOBS_RETRY_BACKOFF_SECONDS`, doubling, at most 15 minutes.
  After `BFF_JOBS_MAX_ATTEMPTS` the row is marked `dead` with its reason in
  `last_error` and its payload (a report, the requester, storage keys) reduced
  to ids; it is deleted `BFF_JOBS_DEAD_RETENTION_DAYS` later, or at once with
  its project. Each death is a `[bff-jobs] … now dead` ERROR line on the pod;
  Hatchet is told only the category and the error's class. A row no run is
  coming for is started again by the dispatch sweep every `bff-jobs` replica
  runs (`dispatchStrandedJobs`).
- **KEDA scales it on the backlog.** A `postgresql` trigger counts the
  `bff-job` runs Hatchet holds queued or running (`hatchetBacklogQuery`, through
  the shared `hatchet-queue-auth`) and asks for ceil(runs / `bffJobsConcurrency`)
  replicas between `bffJobsMinReplicas` and `bffJobsMaxReplicas` (prod 1 to 4,
  dev 1 to 2; never below 1, because the pool also runs the scheduling crons,
  which add nothing to the backlog). Out at once, in a pod a minute. The scaler connects to
  `background-work-pg` as its read-only `keda_scaler` (§6.3d) and reads no
  tenant table.

**Two more kinds run here as the system** (ADR-0079), because the person's
permission was checked when the work was requested, one step each:

| Kind | Replaces | Priority | The row it keeps true |
|---|---|---|---|
| `bim_extract` | the detached IFC parse in the upload's pod | `interactive` | `documents.status` (`processing`, then the state of the declared digest, or `failed`) and the `bim_models` row. A restart no longer strands the model at `extracting` |
| `file_research_report` | rendering the PDF inside the research outcome callback and the report GET | `interactive` | `task_runs.filing_status`: `queued`, then `filed`, `refused` or `failed` |

- **A row names its job.** A document at `processing` remembers
  `metadata.bffJobId`. A step that throws is retried by the queue; on the last
  attempt it writes `failed` on the row first, so nothing stays `processing` or
  `queued` after the queue gave up. A step whose failure a retry would not
  change (a converter that refuses the file, a requester who may no longer
  file) says so on the row and finishes.
- **A sweep recovers what predates the jobs.** The `reconcile-background-work` Hatchet task of
  the bff-jobs worker (`bff/scheduling/sweeps.ts`) runs every minute: a
  document at `processing` for 15 minutes with no live job gets a new `bulk`
  one, a document whose job is dead is failed with its reason, and a report
  filing `queued` for 15 minutes whose job is gone ends as `filed` (the report
  is there after all) or `failed`. A row whose job is queued or running is left
  alone however long it waits. The same call runs project mail's retention
  sweeps (`lib/inbound-mail/sweep.ts`, ADR-0137), and the scheduler logs one
  line per sweep that acted or failed, counts by name:
  `[job-scheduler] background work sweep, project mail expired: checked 3, errors 0, expired 2, parts 5`.
- **The pod's memory limit is 2Gi** because an IFC model is parsed here, up to
  several times its own size. Office conversion is not this pool's: the file
  service converts, and Gotenberg is sized by it (`filesReplicas` times
  `FILES_CONVERTING_AT_ONCE`, 2, plus `filesBulkMaxReplicas` times the bulk
  pool's 1, at most two conversions per `gotenbergReplicas`, which defaults to
  that; `gotenberg.spec.ts` asserts it for both stack files).

Debugging a stuck job: open the run in the Hatchet dashboard
([`hatchet.md`](hatchet.md), "Reaching the dashboard"); every attempt's error is
on it. A job left in the old table from before the cutover:

```sql
-- as the schema owner; RLS does not apply to it
SELECT job_id, kind, lane, status, attempts, claimed_by, heartbeat_at, last_error
FROM bff_job_queue ORDER BY created_at;
```

A `dead` row there is a job that failed every attempt: `last_error` says why.
Fix the cause, then delete the row and run the action again from the UI.

### 6.3d KEDA across every ScaledObject (ADR-0079)

Five tiers are scaled by KEDA: `folder-cards-worker`, `agent-worker` and `bff-jobs` on
their Hatchet workflow's backlog (ADR-0150, [`hatchet.md`](hatchet.md)),
`files-bulk` on the file service's bulk backlog, `aiq-agent` on running turns. What they share is one module
(`deploy/pulumi/src/app/keda-scaling.ts`), so they cannot drift apart in the
parts that are not about their own signal, and `keda-scaling.spec.ts` holds it.

- **The chart is pinned.** `KEDA_CHART_VERSION` (`src/platform/keda.ts`, 2.21.0)
  is the Helm chart's version, which is KEDA's own, and the release whose CRDs
  `scripts/validate-crs.mjs` checks the plan against; the script reads the same
  constant. Upgrading KEDA is changing it, after reading the release notes for
  `fallback` and the `postgresql` scaler.
- **A trigger KEDA cannot read has a `fallback`.** Three failed polls (45 s) hold
  the tier at a third of its ceiling, never below its floor or one replica
  (`currentReplicasIfHigher`: a tier already above that keeps its pods rather than
  being scaled in under the jobs it runs). Without it a dead scaler leaves a tier
  at whatever count it had while its queue grows. The one exception is the chat
  tier: KEDA refuses `fallback` beside a `cpu` trigger, so a trigger it cannot
  read makes the HPA hold the current count there, which a tier that holds live
  sockets should do anyway.
- **`cooldownPeriod` is one step.** It is how long after the last active trigger a
  tier is held before it goes from 1 replica to 0, so it does nothing where the
  floor is 1 (prod). Every step from N down to 1 is the HPA's `scaleDown`: a pod a
  minute after a five-minute stabilisation window, because each pod that leaves
  drains for up to its tier's budget.
- **The scaler cannot write.** KEDA counts each worker tier's backlog in
  Hatchet's own database, `background-work-pg`, as `keda_scaler` there: a login
  whose rights are SELECT on the columns the count reads (`action_id` of
  `v1_queue_item`, `id`, `inserted_at` and `action_id` of `v1_task`, `task_id` and
  `task_inserted_at` of `v1_task_runtime`), granted by the
  `background-work-pg-grants` Job once Hatchet's migrations made the tables. Its
  DSN sits in the `background-work-keda-scaler` Secret, which no pod
  references, behind the one TriggerAuthentication `hatchet-queue-auth`. The
  claim-queue depth triggers, their grants Job (`keda-scaler-grants`) and the
  `grid-keda-scaler` Secret are gone. On the app cluster `grid-pg` the rename
  Jobs keep a `keda_scaler` role too, which reads the file service's backlog
  alone: SELECT on `bulk`, `gone`, `failed`, `held`, `done`, `asked`, `due` and
  `lease_until` of `files.document` (`FILES_BACKLOG_COLUMNS`), granted by the
  schema's owner in the Job `files-scaler-grants-<digest>` after each migration,
  behind the TriggerAuthentication `files-bulk-backlog-auth` and the Secret
  `files-keda-scaler`.
- **The file service's bulk imports have a pool of their own.** Where
  `filesBulkMaxReplicas` is above 0, `files-bulk` runs the file service's image
  on the batch node group with `FILES_CLAIMS=bulk`, and `files` on the app group
  with `FILES_CLAIMS=interactive`, so an upload never waits behind an import. A
  bulk document that is forgotten is the interactive pods' again, so erasure
  waits behind no import. The pool counts the bulk documents that wait or are
  being read (`FILES_BULK_BACKLOG_QUERY`: neither parked by a busy provider nor
  held, failed or settled), one pod per `filesAtOnce`, from 0 up to
  `filesBulkMaxReplicas`. Its pods tell neither listener: they leave out
  `FILES_CHANGES_URL` and `FILES_AGENT_CHANGES_URL`, so the interactive pods
  alone push what changed and no push is sent twice. Each converts one Office
  file at a time on a pool of 4 connections. The ceiling of 6 on prod is what
  the shared limits leave room for: grid-pg's budget stands at 187 of 200 with
  it ((6 + 1) × 4 = 28 connections), Gotenberg runs 5 replicas for the 10
  conversions of both Deployments, and the ingest key carries at most 6 × 32
  model calls in flight from the pool (`FILES_MODEL_CALLS_PER_KEY`); a provider
  that refuses parks the documents it refused, which leave the count, so the
  pool shrinks while the provider is busy. A pod that leaves gives back the up
  to 8 reads it held; they are read again from the start by another pod.
- **A drain is given time to give back.** The grace period of `folder-cards-worker`,
  `agent-worker` and `bff-jobs` is the tier's `…DrainSeconds` plus 30 s
  (`DRAIN_GIVE_BACK_SECONDS`, `agentWorkerRollout`), so the claims a drain did not
  finish are released without an attempt before the kubelet's SIGKILL.
- **The provider budget is stack config.** `providerLimitCeiling` and
  `providerModelLimitCeiling` reach the Python pods as `PROVIDER_LIMIT_CEILING`
  and `PROVIDER_MODEL_LIMIT_CEILING`: model calls in flight fleet-wide, all
  models together and any one model.
- **KEDA reaches exactly its triggers' targets.** NetworkPolicies admit the
  KEDA **operator** pod (the metrics server and the webhooks in `keda` poll
  nothing): `background-work-pg` on 5432 when any queue tier runs, `grid-pg` on
  5432 when the file service's bulk pool runs (`allow-keda-to-postgres`), and the
  backend on 8000 when the chat tier autoscales. Nothing else in `grid` is open to the `keda`
  namespace. `code-runner` scales on CPU and memory, which KEDA reads from
  metrics-server, so it needs no route to the runner's pods.

- **The scaler login is a direct connection.** KEDA's DSNs name
  `background-work-pg-rw.background-work.svc.cluster.local` and grid-pg's `-rw`
  Service, with no pooler in front, and the role's connection limit (8,
  `KEDA_SCALER_CONNECTION_LIMIT`) is counted in each cluster's connection budget.

Debugging a tier that does not scale: `kubectl describe scaledobject <tier>`
(its conditions say whether the trigger is readable and whether `fallback` is
active), `kubectl -n keda logs deploy/keda-operator` (a refused login or a
missing table is named there), and
`kubectl -n background-work logs job/background-work-pg-grants` or, for
`files-bulk`, `kubectl logs job/files-scaler-grants-<digest>`.

### 6.3e One OpenRouter key per workload

On 2026-10-12, 10-19 and 11-02 OpenRouter answered HTTP 402 "would exceed your
available credits given your current in-flight requests" to chat, research and
ingest in the same minute: all three spent one key, and a bulk ingest held its
balance in flight. A key has its own credit limit in OpenRouter, so each
workload now spends its own:

| Stack secret | Workload | Tiers | The pod reads it as |
|---|---|---|---|
| `openrouterChatKey` | the conversation | `aiq-agent` (chat), `aiq-api`, `frontend` and `bff-jobs` (model catalog reads only, no completions) | `OPENROUTER_API_KEY`, and on the Python tiers also `EMBED_API_KEY`, `VLM_API_KEY` |
| `openrouterResearchKey` | research | `agent-worker` | the same three names |
| `openrouterIngestKey` | reading documents (vision, embeddings) and the folder cards | `files`, `folder-cards-worker` | the same three names |

Each falls back to `openrouterApiKey` while unset, so a stack changes nothing
until an operator sets one. The env names are the ones the code already reads;
only which key stands behind them differs per tier
(`deploy/pulumi/src/app/model-keys.ts`, held by `model-keys.spec.ts`). An
organization's own key (BYOK) still wins over all of them: credential resolution
asks for it first (`common/credential_resolution.py`), and the in-flight 402
backoff (`common/credit_retry.py`) runs on whichever key the call carries.

**Setting it up.**

1. In OpenRouter (Settings, API Keys), create three keys, named for the stack
   and workload (`grid-prod-chat`, `grid-prod-research`, `grid-prod-ingest`),
   each with a credit limit. Size the ingest key so a bulk upload can spend what
   it needs and no more; give chat the headroom, because it is what a person
   waits on. The limits are OpenRouter's; this program only chooses the key.
2. Store them. Dev and prod keep every secret in their ESC environment
   (`deploy/pulumi/README.md`); a `pulumi config set --secret` there writes
   ciphertext into the stack file, which shadows ESC:

   ```bash
   cd deploy/pulumi
   NS=$(awk '/^name:/ {print $2}' Pulumi.yaml)
   ESC_ENV=<the environment named under `environment:` in Pulumi.prod.yaml, with its org>
   pulumi env set "$ESC_ENV" "pulumiConfig.$NS:openrouterChatKey"     "sk-or-..." --secret
   pulumi env set "$ESC_ENV" "pulumiConfig.$NS:openrouterResearchKey" "sk-or-..." --secret
   pulumi env set "$ESC_ENV" "pulumiConfig.$NS:openrouterIngestKey"   "sk-or-..." --secret
   ```

   On a stack without ESC: `pulumi config set --secret openrouterChatKey "sk-or-..."`,
   and the same for the other two.
3. Apply. `npm run preview -- --stack prod` shows the `grid-secrets` Secret and
   the secret checksum on every consuming pod template changing; the normal
   pipeline then rolls them. Check one pod per tier without printing a key:
   `kubectl -n grid exec deploy/folder-cards-worker -- sh -c 'printf %s "$OPENROUTER_API_KEY" | sha256sum'`
   matches `printf %s "sk-or-<ingest key>" | sha256sum` on your machine. In
   OpenRouter's Activity view, a bulk upload now spends only the ingest key.
4. Keep `openrouterApiKey` until all three are set; then it is only the fallback.
   Revoke a workload's key in OpenRouter and set a new one the same way to rotate it.

### 6.4 Multi-replica chat tier — IMPLEMENTED

The backend's HTTP routes are the `api` Deployment's (ADR-0082): it scales
on CPU between `apiMinReplicas` and `apiMaxReplicas`, holds no volume, and rolls
without waiting on a chat turn. What follows is the `chat` tier.

The api tier's work mostly waits on model calls and SSE streams, so CPU can stay
low while it is saturated. `grid.http.requests_in_flight{role="api",kind="request"}`
(`apps/agent-host/src/agent_host/inflight.py`) is the candidate scaling signal: the
requests a replica is serving now. Job SSE streams are counted apart as
`kind="stream"`, since a research run keeps one open for its whole length. The api
HPA stays on CPU until a week of readings shows how in-flight requests and CPU
relate under load; `grid.http.request_seconds` is the duration of the same count.

In `db` mode the `aiq-agent` chat tier now runs `backendReplicas` replicas
(default 2). The chat/retrieval path is replica-safe:

- **Vectors** are shared (Qdrant, §6.3); **job/checkpoint state** is in
  Postgres; **caches + citation registry** are in Dragonfly.
- **How far a document is read** is the file service's to say. Each state it
  pushes is recorded in `document_learned_revisions` in the knowledge database,
  so any replica answers which files are still being read.
- **The knowledge TTL-cleanup thread is single-runner**: it
  (`knowledge/base.py` via `knowledge/leader_lock.py`) elects one runner per
  cycle with a Postgres advisory lock, so N replicas don't race
  `delete_collection` against the shared store.
- **The ghost-job reaper, the job-event cleanup and the chat checkpoint reaper
  are not in the web replicas at all**: they run only as the `housekeeping-*`
  CronJobs, each a call to a one-cycle backend route (ADR-0082 step A1).

It stays a StatefulSet, with no PVC: chat affinity hashes a conversation onto a
pod ordinal (ADR-0028, ADR-0080), which needs the stable per-pod DNS and ordinals
only a StatefulSet gives. It becomes a Deployment when the chat tier stops
depending on that routing (ADR-0082).

**The backend keeps no files (ADR-0082 step A2).** The base corpus is files of
the organisation `platform` in the file service plus one table,
`oib_corpus_files`, in the knowledge database; the vectors are in the shared
Qdrant cluster, always deployed: there is no embedded store, which would be
wiped at every restart. A replica holds no corpus file on disk and no
object-store key: it reads a page or a PDF from the file service when one is
asked for, so every replica lists, serves, exports and re-ingests the same corpus
and an upload is no longer lost to the replica that received it. An upload
stores the file in the file service; what is not yet indexed is declared to it as a document, by the
upload or by the `housekeeping-base-corpus` CronJob, and the file service reads it;
there is no thread at boot and no reading in any Python process. See [`oib-sync.md`](../technical-reference/oib-sync.md).

**Rolling this out on a cluster that has the PVC.** The StatefulSet loses its
`volumeClaimTemplates`, an immutable field, so the first `pulumi up` plans a
**replace** of `aiq-agent` (delete-before-replace: a short outage of the chat
tier). The old `data-aiq-agent-*` claims are retained by Kubernetes and nothing
the new pods mount them. A one-shot Job carried the corpus off
`data-aiq-agent-0` into the corpus store on staging and on production
(2026-10-11); it, its `grid-oib:legacyCorpusClaim` key and the importer
(`agent.legacy_corpus_import`, removed 2026-11) are gone. Deleting the old
`data-aiq-agent-*` claims stays an operator step.

### 6.4b Chat scale-out: affinity off, KEDA on running turns (ADR-0080)

By default (`chatAffinity: true`) nothing in §6.4 changes: the gateway hashes the
conversation id onto a replica (`BACKEND_REPLICAS`, `BACKEND_POD_WS_TEMPLATE`),
so the count is part of the routing and stays at `backendReplicas`. Setting
`grid-oib:chatAffinity: "false"` (it needs `conversationBus`, which is on) lets
the tier autoscale:

- **Routing.** The gateway sends every socket to the `aiq-agent` Service
  (`CHAT_AFFINITY=0` on the frontend). A socket on any replica is a relay
  for the conversation's Dragonfly stream; the replica that receives a question
  runs that turn and publishes its frames. A running turn never moves.
- **One running turn per conversation.** A newer question stops the stale one,
  takes `conv:<id>:running`, and only then runs (`CHAT_RUNNING_TTL_SECONDS`,
  `CHAT_SUPERSEDE_WAIT_SECONDS`). If the stale turn has not stopped in time,
  the question is refused with a retry hint; with Dragonfly down and affinity off
  it is refused too, because nothing else can say no.
- **The owner fences itself.** A turn that cannot renew its marker (Dragonfly
  unreachable from its replica for most of `CHAT_RUNNING_TTL_SECONDS`, or the
  marker gone) stops writing the conversation's thread, its frames and its
  persisted outcome on a local deadline, and ends cancelled, before a newer turn
  on another replica can take the marker. A failed renewal is retried every
  second, and the renewal is never refused by the bus's fail-fast window, so one
  slow command does not cost a turn its window. The cost is that a Dragonfly
  outage longer than the TTL minus 6 s (6 s at the default 12) ends the answers
  running at that moment; with affinity on nothing is fenced, because one process holds
  both turns.
- **The signal.** `GET /v1/internal/chat-occupancy` on any replica returns the
  fleet's running turns (`activeTurns`, the global admission pool). KEDA's
  `metrics-api` trigger holds `backendTurnsPerReplica` of them per replica
  (AverageValue), and a `cpu` trigger at `backendCpuTargetPercent` sits beside it
  for work that is not a turn. The route is internal-token only (a
  `TriggerAuthentication` reads `INTERNAL_API_TOKEN` from `grid-secrets`),
  a NetworkPolicy lets the KEDA operator pod reach port 8000 of the backend pods,
  and an unreadable count is a 503, which makes the HPA hold the current count.
- **Floor and ceiling.** `backendReplicas` is the floor and `backendMaxReplicas`
  (default 3) the ceiling. The ScaledObject exists only with
  affinity off and a ceiling above the floor, and then owns `spec.replicas`
  (`ignoreChanges`). Prod keeps affinity on and `backendMaxReplicas: 1` until the
  cross-replica path (reconnect, clarifier round trip, Stop, supersede, a
  replica draining mid-turn) has been run on dev with the flag off and two
  replicas: the unit tests use an in-memory bus and fakeredis, not Dragonfly.
- **Slow in, a pod at a time.** Scale-out adds one pod a minute (a StatefulSet
  rolls its pods in order, and each boots for minutes); scale-in waits 15
  minutes and removes one pod per 5, and Kubernetes removes the **highest
  ordinal**, not the idlest.
- **Drain.** On SIGTERM the pod has already left the Service endpoints. It
  waits up to `CHAT_DRAIN_SECONDS` (`backendDrainSeconds`) for the turns it
  runs, cancelling what is left, while relays on other replicas keep streaming
  them. The grace period is that plus the endpoint wait and slack, so every
  rolling update also waits for the longest running turn, one pod at a time
  (about 46 minutes per pod at the default `backendDrainSeconds` of 2730, and
  only while a turn is running; the Pulumi update timeout allows for it). With
  affinity on the default is 20 s (the 90 s grace the tier has always had): a
  StatefulSet starts the replacement only after the old pod is gone, so a
  singleton serves nobody while it drains. With affinity off, other replicas
  serve meanwhile, but a floor of one replica still has that gap when a turn is
  running at a rollout: keep `backendReplicas` at 2 or more if that matters.

What lives on a replica, and what that means for scale-in: the in-process socket
registry, the clarifier future and the running LangGraph task belong to a turn
that is running, and the drain waits for it. An idle conversation has none of
them, and its checkpoints are in Postgres, so the next question on any replica
picks it up. A replica holds no files that matter: the corpus is in SeaweedFS and
a table, and its cache of corpus files is rebuilt on demand, so no replica's
disappearance makes a document unreachable. Chat reads the cache only through
`look`, which fetches a missing PDF on demand.

### 6.5 Frontend tier — what actually bounds it

The `frontend` Deployment (Next.js UI + BFF + WS gateway, one Node process per
pod) is stateless and HPA-scaled on CPU, `frontendMinReplicas`→`frontendMaxReplicas`
(default 2→6; prod and dev set 1→3). Two things determine
whether that works, and neither is obvious from reading the Deployment:

**1. `requests.cpu` is the HPA's divisor, not just a scheduling hint.**
`averageUtilization` is a percentage of *requests*. With the old `100m` request,
the 70% target meant **70 millicores — 7% of the pod's own 1-core limit**, which
an SSR pod clears the instant it serves anything. The HPA had no proportional
range: idle sat at `minReplicas`, any traffic pinned it to `maxReplicas`. The
same number also told the scheduler each pod was tiny, so all six could land on
one node — and `topologySpreadConstraints` is `ScheduleAnyway` (soft), so it
would not have stopped that, defeating what the PDB and spread policy assume.

Requests are now `925m` at a 38% target: the same 350m trigger (~35% of the
limit), with the request at 1.5× the measured peak. `index-cpu-requests.spec.ts`
pins each tier's trigger in millicores, so a request changes with its target.
`assertHpaTargetIsProportional` in `deploy/pulumi/src/config/resources.ts` fails the
preview if this ratio regresses. Tune from `kubectl top pods` — the invariant is
`requests ≈ steady state`, `limits ≈ 2× requests`.

`grid-oib:cpuRequestScale` (dev: `0.25`) shrinks every CPU request for
scheduling only. To keep this divisor honest, the same helper
(`src/config/cpu-requests.ts`) divides each CPU HPA and KEDA target by the
scale, so 70% of 500m becomes 280% of 125m: the tier scales out at the same
350m it would at scale 1. Limits and memory do not change.

**2. A rolling update is a self-inflicted reconnect herd.** Every WebSocket on a
draining pod is severed, and each re-upgrade resolves the session, runs FGA
checks and reads budgets (ADR-0020). `WS_UPGRADE_RATE_LIMIT` does not cover
this: it is keyed on client IP, and the herd arrives from thousands of distinct
IPs. Three bounds now apply — jittered client backoff
(`apps/workspace/shared/utils/backoff.ts`), per-pod single-flight memoisation
of the scope lookup (`WS_SCOPE_CACHE_TTL_MS`), and a global in-flight
ceiling that sheds with `503` + `Retry-After` rather than queueing
(`WS_UPGRADE_MAX_INFLIGHT`). Covered by
`apps/workspace/tests/gateway/ws-upgrade-admission.test.ts`.

**Known gap — CPU is the wrong signal for two of the three workloads.** Holding
idle WebSockets is memory/fd/event-loop, not CPU; SSR awaiting the Python
backend is I/O wait, not CPU. Only rendering is CPU-bound, so a pod can be at its
connection or event-loop limit while the HPA sees a quiet CPU. Scaling on active
WS connections and event-loop lag needs a `custom.metrics.k8s.io` provider, and
this cluster serves `metrics.k8s.io` (metrics-server) and, since ADR-0076,
KEDA's `external.metrics.k8s.io` — but no Prometheus adapter, so there is no
`Pods`-type metric for connections or loop lag yet; one would report
`<unknown>` and never scale. KEDA can now carry such a trigger once the gauge is
emitted somewhere it can read; see §10.

---

## 7. Security & hardening (what's wired)

- **Pod Security:** the `grid` namespace enforces the `baseline` standard, and
  every first-party workload container runs with a restricted-compliant
  securityContext (`runAsNonRoot`, `allowPrivilegeEscalation: false`,
  `capabilities.drop: [ALL]`, `seccompProfile: RuntimeDefault`) — see
  `src/platform/security.ts`. Bootstrap Jobs get the same minus the fixed UID.
  Third-party workloads (CNPG, SeaweedFS, Dragonfly) keep their images'
  own contexts (Qdrant runs as uid 1000 on a read-only root, `data/qdrant.ts`), which is why the namespace stays at `baseline` not `restricted`.
- **NetworkPolicies** (`grid-oib:networkPolicies`, default **on**): a
  default-deny for ingress plus least-privilege allows — intra-namespace, the
  edge (Envoy) to `frontend`/`seaweedfs`, and the CNPG operator to its pods:
  `allow-cnpg-operator` selects pods carrying `cnpg.io/cluster` (instances and
  a cluster's jobs), `allow-cnpg-operator-to-pooler` those carrying
  `cnpg.io/poolerName` (the PgBouncers). Until 2026-11-18 it selected every pod
  in the namespace, so `cnpg-system` could reach `code-runner`, `gotenberg` and
  `clamav`; `src/app/code-runner.spec.ts` now evaluates every policy's selector
  against the runner's labels and fails when any but `code-runner-agent-only`
  admits ingress to it.
  Egress is deliberately open (the agent calls many external LLM/search APIs);
  tightening it is the one item that needs a live-cluster validation pass first.
  The exception is `gotenberg` (`gotenberg-files-only`): it parses untrusted
  office files that can link external URLs, needs no network of its own, and so
  gets ingress from the file service alone, its only caller,
  and no egress at all, DNS included.
  With `networkPolicies` off that policy is gone; Gotenberg's
  `--libreoffice-deny-private-ips` and `--libreoffice-deny-public-ips` flags
  still refuse every URL LibreOffice would fetch.
  `clamav` (`clamav-bff-only`, when `malwareScanEnabled`) is withheld from the
  intra-namespace allow too: clamd authenticates nobody and opens hostile files
  for a living, so it admits the frontend and the `bff-jobs` pool alone. Its
  egress stays open, because freshclam fetches signatures from
  `database.clamav.net`, a CDN no NetworkPolicy can name (ADR-0157).
  `code-runner` (`code-runner-agent-only`, when `codeRunnerEnabled`) runs code
  the agent wrote, so it is withheld from the intra-namespace allow, admits the
  pods that run the agent's tools alone (the chat tier, `chat` and `aiq-agent`,
  and `agent-worker`) on 8080, and has no egress at all, DNS included. The api
  tier is not admitted: it runs only the agent's read tools. The pod also has no
  service account token, no Secret, no environment from the platform and a
  read-only root.
- **Dragonfly authentication** (`grid-oib:dragonflyPassword` and
  `grid-oib:rateLimitStorePassword`, both **required**): `requirepass` on both
  instances, delivered as `DFLY_requirepass` from a Kubernetes Secret rather
  than a container arg (a pod spec is readable by anything with `get pod`).
  Consumers get the password inside `REDIS_URL`, which for that reason moved
  into the `grid-secrets` Secret. The two passwords must differ — see §7e for
  why, and for what stays plaintext on the wire. `allowUnauthenticatedRedis`
  is the explicit, warned opt-out; there is no silent one.
- **Backend authentication** (`grid-oib:requireAuth`, default **on**): every
  backend tier (`aiq-agent`, `aiq-api`, `agent-worker`, `folder-cards-worker`) gets
  `REQUIRE_AUTH` and `WORKOS_CLIENT_ID` from the same values as the frontend
  (`backendEnv` in `src/app/config.ts`). With it on, the backend enforces job
  access control (owner, or the project or conversation the BFF signed;
  ADR-0084) and the signed-envelope rule (see `docs/deployment/security-config.md`).
  The backend refuses to boot without a WorkOS client id while auth is required.
  Jobs a user submitted directly before this change were recorded under the
  generic caller type, not the user, so no one reaches them as their owner once
  the flag is on. Those that recorded their organization and project are still
  reachable by the project's members; those that did not are reachable by no
  one. Scheduled and commissioned runs keep their owner.
- **Image pull policy** resolves to `Always` for the moving `latest` tag (so a
  rescheduled pod never silently runs a stale image) and `IfNotPresent` for a
  pinned SHA. Pin `imageTag` to a SHA in prod for reproducible deploys — the
  deploy workflow already pins staging services to SHA tags.
- **Edge rate limiting** (`grid-oib:rateLimitEnabled`, default **on**;
  ADR-0040 L1): Envoy Gateway's global rate limit service, backed by a
  **dedicated** Dragonfly (`dragonfly-ratelimit`) that is deliberately not the
  ADR-0020 cache — that one runs `--cache_mode=true`, so ordinary cache pressure
  would evict rate-limit counters and silently lift the limits. Per-route,
  per-client-IP budgets attach to the existing `BackendTrafficPolicy` objects
  (`src/app/httproutes.ts`); the `envoy-gateway-system → dragonfly-ratelimit`
  allow is NetworkPolicy rule 5c, and without it every lookup fails and — fail-open
  — nothing is enforced while the config reads as correct.

  **It ships in shadow mode** (`rateLimitShadowMode`, default `true`): rules
  evaluate and emit telemetry, nothing is refused. Read the would-have-blocked
  counts off the edge's rate-limit telemetry, pick real numbers, then set it false.

  **Verify client-IP preservation before trusting any per-IP number.**
  `xffNumTrustedHops` defaults to 0 — correct only if the managed LoadBalancer
  preserves the source IP. If it SNATs instead, every caller is bucketed as the
  LB and a per-client limit silently becomes a per-product one.
- **Edge compression, landing site only.** `grid-web-timeouts` (the web
  route's `BackendTrafficPolicy`) carries `compressor: [Brotli, Gzip]`, Brotli
  winning the tie when a browser weighs both equally. Envoy's default
  content-type list applies, so HTML, CSS, JS, JSON, SVG and text are
  compressed and WebP and WOFF2 pass through. `compressor` is the Envoy Gateway
  v1.6+ field (`compression` is its deprecated predecessor); `gateway-helm` is
  unpinned, and an older controller prunes the unknown field without an error,
  so check the live site rather than the plan:
  `curl -sI -H 'Accept-Encoding: br, gzip' https://<webDomain>/ | grep -i content-encoding`
  must print `br`. The app route has no compressor on purpose: it streams chat
  through the BFF, and nobody has measured what a compressor does to that
  stream. The S3 route serves presigned PDFs and images, which do not shrink.
- **Static caching is the web image's job, not Envoy's.** The container runs
  `apps/website/runtime/server.mjs`, which sets `Cache-Control` on files that
  exist (`runtime/cache-control.mjs`): `/_astro/*` `public, max-age=31536000, immutable`,
  `/media/*` `public, max-age=604800, stale-while-revalidate=86400`, HTML left at
  `public, max-age=0` with an ETag so every view revalidates. An HTTPRoute
  `ResponseHeaderModifier` would stamp the same header on a 404, and during a
  surge rollout a new page can request an asset from an old pod that does not
  have it yet. The Deployment sets no `command`; the image's `CMD` is the one
  place the entry file is named.

## 7b. Rolling updates — how a deploy actually lands

A Kubernetes workload with default settings does not roll safely, and the
defaults are silent about it. Everything below is set explicitly in
`src/platform/rollout.ts`, which is the single home for the numbers and the
reasoning; the tier modules only pick a profile.

**The five defaults this replaces**

| Default behaviour | What it costs here | What the stack sets |
|---|---|---|
| A pod is "available" the instant it first passes readiness | A crash-on-first-request image rolls through the whole fleet before anything notices | `minReadySeconds` (15–30s) — the replacement must stay Ready before the next old pod is touched, so a bad rollout STALLS after one pod |
| `maxUnavailable: 25%` | Capacity drops the moment the roll starts, before the replacement serves | `maxUnavailable: 0, maxSurge: 1` — surge first, prove healthy, then retire |
| No progress deadline | A wedged rollout hangs until the client gives up, with no reason | `progressDeadlineSeconds` — Kubernetes reports `ProgressDeadlineExceeded`, which is what Pulumi's await surfaces as the failure |
| SIGTERM races EndpointSlice removal | The gateway keeps routing to a pod that is already stopping → a few 502s on every deploy | a `preStop` sleep on Service-backed tiers (frontend, aiq-agent) that holds the container open while the data plane converges |
| `terminationGracePeriodSeconds: 30` | SIGKILL mid-drain | per-tier grace budgets, and for research workers an operator knob (below) |

**The one that mattered most.** The research worker stops claiming on SIGTERM
and then *awaits its in-flight jobs* (`agent_host/jobs/worker.py`). Deep-research
runs take minutes, so the 30s default killed them — every deploy, every node
drain, silently. `grid-oib:agentWorkerDrainSeconds` (default 600, staging 180)
is now that budget, and the pod's grace period is that plus 30 s to give back
what is still running (it is requeued without costing an attempt, and another
worker starts it over). The cost is deploy latency: workers roll one at a time
and a draining pod holds its slot for up to the full budget, so `pulumi up` on
this tier can take (drain × replicas) in the worst case. That is the trade being
made deliberately — lower it only if repeating in-flight research is preferable
to waiting.

**Secret rotation is a rollout, not a no-op.** Values injected with
`secretKeyRef` are read once, at container start. Before this, rotating a key
(`pulumi config set --secret grid-oib:openrouterApiKey …` + `pulumi up`) updated
the `grid-secrets` object, reported success, and left every pod serving with the
old credential indefinitely. Each consumer's pod template now carries a
`grid.bigls.net/secret-checksum` annotation derived from the Secret's contents,
so a rotation changes the pod template and triggers an ordinary, gated rolling
update. The digest is a one-way SHA-256 and is deliberately *not* marked secret,
so `pulumi preview` shows you the restart before you approve it.

**Frontend WebSocket drain.** `server.js` honours `SHUTDOWN_DRAIN_MS` (set
to 30s by the deployment; 2s locally). On SIGTERM it starts failing
`/api/healthz`, refuses new WebSocket upgrades, and lets in-flight streaming
answers finish. The pod's grace period (60s) covers preStop + that drain.

**The edge rolls too.** Everything above protects the app tiers *behind* the
gateway. The Envoy data plane is a Deployment as well — generated by Envoy
Gateway from the `EnvoyProxy` CR, not authored here — and it inherited the stock
`maxUnavailable: 25%`, so any change to that CR (or a `gateway-helm` bump; the
chart is deliberately unpinned) retired one of the two proxies immediately,
along with every connection it was terminating. It now carries the same
surge-only strategy as the app tiers plus a pinned `shutdown` budget
(`minDrainDuration: 10s`, `drainTimeout: 60s` — `EDGE_SHUTDOWN` in `rollout.ts`)
so a departing proxy drains instead of resetting. Both are also the upstream
defaults; they are written down because "the default happens to be right" is not
a property a chart bump preserves.

**Endpoint-programming race → edge retries.** In the seconds between a pod being
marked for deletion and Envoy's cluster dropping that endpoint, a request can be
dispatched at a socket that is already gone. Both routes now carry a retry
budget (`EDGE_RETRY`, 3 attempts, 100ms→1s backoff). The trigger list is
narrowed on purpose to `connect-failure`, `refused-stream` and
`reset-before-request` — the cases where Envoy knows the request never reached
the upstream. Envoy's *default* set includes `unavailable` and 503, which would
replay non-idempotent BFF POSTs (chat sends, ingest, skill mutations); plain
`reset` would replay a half-streamed answer.

### What "zero downtime" does and does not mean here

For request/response traffic the answer is yes, and it was already yes:
surge-only + a readiness soak means no HTTP request is ever dispatched at a pod
that isn't serving. The three paragraphs above close the remaining gaps at the
edge.

**An open WebSocket is a different guarantee.** Surge-first keeps the old pod
alive until the new one is proven — but it does not keep it alive *forever*, and
when it finally exits, every socket it terminated goes with it. Nothing in
Kubernetes or Envoy can migrate an established TCP connection to another pod. So
a chat socket is re-established once per deploy, by design. The question is only
whether the user notices, and that is a client-side budget: the reconnect curve
of the chat socket used to allow 3 attempts, i.e. it surrendered ~4–7 seconds
after the drop and put "Unable to connect to the server" in front of every open
chat on every deploy. It is now sized to outlast a roll of both tiers
(`apps/workspace/ui/adapters/api/turn-socket.ts`: 12 attempts ≈ 2–4 min,
jittered), and the reopened socket re-attaches a running turn from its last
`seq`. Anything longer than that is a genuinely wedged rollout and should still
surface as an error.

**And the agent tier is not interchangeable.** `aiq-agent` keeps per-conversation
WS delivery, human-in-the-loop futures and the running LangGraph task *in
process*, so `server.js` pins each conversation to a specific replica by hash
(ADR-0028, `BACKEND_POD_WS_TEMPLATE`). When replica *i* rolls, that
conversation cannot be served by replica *j* — surging a replacement does not
help, because there is no interchangeable peer. Each affected conversation sees
a real gap of (drain + cold start), which is what the client budget above is
sized against. Closing that gap for real means letting the WS proxy fall
back to the load-balanced Service when the pinned replica is unreachable, which
trades away the in-process state ADR-0028 exists to preserve — a product
decision, not a Pulumi setting.

**Two traps when changing these on a LIVE cluster.** Both cost a real deploy to
find, because a from-scratch plan cannot show them:

- **Never write an immutable StatefulSet field.** Kubernetes permits only
  `replicas`, `ordinals`, `template`, `updateStrategy`,
  `persistentVolumeClaimRetentionPolicy` and `minReadySeconds` to change in
  place. Setting `podManagementPolicy` — even to the value it already has —
  makes Pulumi plan a **replace** of seaweedfs and clickhouse. It is left unset
  (`OrderedReady` is the default anyway) and the policy pack now blocks it. The
  one exception is `qdrant`, created with `Parallel` and never changed.
- **Do not flip a live Deployment to `Recreate`.** The API server defaults
  `spec.strategy.rollingUpdate` on every RollingUpdate Deployment, and
  server-side apply will not remove a field this program never owned, so the
  merged object is rejected with `spec.strategy.rollingUpdate: Forbidden: may
  not be specified when strategy type is 'Recreate'`. Use `surgeRollout`
  instead, or clear the defaulted field first with
  `kubectl -n grid patch deploy <name> --type=json -p '[{"op":"remove","path":"/spec/strategy/rollingUpdate"}]'`.
  Only the purger uses `Recreate`, and it was already on it.

**Verifying a rollout**

```bash
kubectl -n grid rollout status deploy/frontend --timeout=15m
kubectl -n grid rollout status deploy/aiq-api --timeout=25m
kubectl -n grid rollout status statefulset/aiq-agent --timeout=25m
# What changed, and why a pod restarted:
kubectl -n grid get pods -o custom-columns=\
NAME:.metadata.name,CHECKSUM:.metadata.annotations.grid\.bigls\.net/secret-checksum
# Undo the last rollout without touching Pulumi state (emergency only — the
# next `pulumi up` re-asserts the declared state):
kubectl -n grid rollout undo deploy/frontend
```

The supported rollback is a deploy of an older image: run the **Deploy
(staging)** workflow with the `imageTag` input set to a previous
`sha-<40-hex>` (pinning all three services to it). The workflow verifies the
tag is published for **all three** images before deploying, so a rollback to a
commit that only built some images fails fast instead of rolling the others
into ImagePullBackOff. It goes through the same gates as a forward deploy.

## 7c. Guardrails — CrossGuard policy pack

`deploy/pulumi/policy/` is a Pulumi **CrossGuard** policy pack that runs inside
`pulumi preview` and `pulumi up` (CI passes `--policy-pack ./policy`). It exists
because the settings in §7b are easy to lose — a new workload copy-pasted from
an old one, a "temporary" strategy tweak — and losing them is invisible until an
incident.

| Policy | Level | Blocks |
|---|---|---|
| `deployment-rollout-gated` | mandatory | a Deployment with no `minReadySeconds`. `progressDeadlineSeconds` is not required: apps/v1 defaults it to 600, and our tiers set their own (`rollout.ts`). A vendor manifest's controller that serves nothing is exempt by name (`UPSTREAM_SOAK_EXEMPT`) |
| `deployment-no-capacity-dip` | mandatory | `maxUnavailable != 0`, or `Recreate` on a multi-replica tier. An unset `maxUnavailable` at one replica passes: the 25% default rounds down to 0 |
| `statefulset-rollout-gated` | mandatory | `updateStrategy: OnDelete` (updates the template and rolls nothing), or no soak |
| `statefulset-no-immutable-field-writes` | mandatory | writing `podManagementPolicy` — immutable, so on a live StatefulSet it plans a **replace**, not an update |
| `workload-graceful-termination` | mandatory | an unstated (or <5s) `terminationGracePeriodSeconds` |
| `container-resources-bounded` | mandatory | a container missing CPU/memory requests or limits (autoscaler prerequisite, §1) |
| `moving-tag-must-repull` | mandatory | a `latest`/untagged image without `imagePullPolicy: Always` |
| `network-policy-except-in-cidr` | mandatory | an `ipBlock.except` the API server would refuse as outside its `cidr`, an IPv4-mapped range under `::/0` included |
| `port-name-length` | mandatory | a container port name over 15 characters |
| `no-edge-request-buffer` | mandatory | a `BackendTrafficPolicy` that buffers request bodies in Envoy |
| `prefer-immutable-image-tags` | advisory | any moving tag (currently: the app images on the stack default, SeaweedFS, Dragonfly) |
| `workload-health-probes` | advisory | a container with no probe at all (a port-less worker proves its loop with a liveness file, as the purger and folder-cards-worker do) |

A `mandatory` violation fails the plan **before anything touches the cluster**.
Helm-rendered charts (cert-manager, Envoy Gateway, CNPG) arrive as a single
opaque `Release` resource and are out of scope by construction.

```bash
task infra:install   # once
cd deploy/pulumi && pulumi preview --policy-pack ./policy
```

## 7d. Protected resources

`grid-oib:protectDataResources` (default **true**, `false` on the staging stack)
applies Pulumi's `protect` to the resources whose loss is not recoverable by
re-running `pulumi up`:

- the **CloudNativePG `Cluster`** — the operator owns its PVCs, so deleting the
  CR destroys every database, irreversibly on a `Delete`-reclaim StorageClass
  and completely when `pgBackupsEnabled` is off;
- the **SeaweedFS** and **Qdrant** StatefulSets — their PVCs are pinned
  `Retain`, but a delete/replace is still a full outage for object storage and
  the vector index.

Removing a protected resource from the program fails the `up` the same way.
The release that replaced Chroma with Qdrant deleted the `chroma`
StatefulSet, so a stack with this on had to unprotect it first; its claim
`data-chroma-0` was never a Pulumi resource.

A changed Secret is re-created, and Pulumi re-creates with it every workload that
reads one of its outputs. The StatefulSets therefore name their Secrets by a
constant and roll on the checksum annotation instead
(`deploy/pulumi/index-secret-replace.spec.ts`).

Pulumi refuses to delete or replace a protected resource, so a stray rename, an
accidental immutable-field change, or a `pulumi destroy` fails loudly with the
resource still standing. Lifting it is deliberate and auditable:

```bash
pulumi state unprotect 'urn:pulumi:prod::grid-oib::kubernetes:apiextensions.k8s.io/v1:CustomResource::grid-pg'
```

## 7e. Encryption posture

What is and is not encrypted, per store and per channel. Written to be cited in
a security review, so it errs toward saying "no" — a control that only *looks*
like encryption is listed as absent, with the reason.

Three things are true of this whole table and are easy to miss:

- **"Server-side encryption" is a request, not a guarantee.** An S3 client that
  sends `x-amz-server-side-encryption` gets a `200` from a store that ignores
  it, and the object is plaintext. The header is only worth what the
  *destination* implements.
- **Encryption at rest and encryption in transit are different questions.** A
  store can be authenticated and still speak cleartext on the wire.
- **The PVCs underneath everything are the base layer.** If they are not
  encrypted (see below), then "at rest" for Postgres, SeaweedFS and Qdrant all
  bottom out at the same unencrypted disk.

### At rest

| Store | Encrypted? | Detail |
|---|---|---|
| BYOK LLM credentials | **Yes** | WorkOS Vault (`byokSecretBackend`), or AES-256-GCM under `BYOK_LOCAL_KEK` in the local backend. ADR-0022. |
| DB-claimed job payloads | **Yes** | AES-256-GCM under `JOB_PAYLOAD_KEK`; they carry the user auth token. The deploy refuses to run without the KEK unless `allowPlaintextJobPayloads` opts out. |
| SeaweedFS chunk data | **Yes — and what it protects depends on the topology** | `-filer.encryptVolumeData` (`seaweedfsEncryptVolumeData`, default **on**). Per-chunk AES-256-GCM, **new writes only** — objects written before it was enabled stay plaintext, and there is no bulk-encrypt tool. The per-chunk keys live in the **filer metadata store**, so where that store is decides what the feature is worth. Under `seaweedfsTopology: single` (and under `split` with `seaweedfsFilerStore: leveldb`) the store sits on a PVC in the same cluster — on `single`, the *same* PVC as the volume data — so anyone who obtains the volume obtains the keys beside it: this is crypto-erasure, not disk-theft protection. Under `split` with the Postgres store the keys move to a separate database on separate disks reachable with a different credential, which is what makes it at-rest protection. `pulumi up` warns in the configurations where it is not. ADR-0042, ADR-0043. |
| Postgres data files (tables, indexes, WAL on disk) | **No** | Postgres has no native TDE. Confidentiality at rest here is entirely the PVC's (see below). |
| **Postgres PITR archive** (`pgBackupsEnabled`) | **No by default** | The archive is a byte-for-byte copy of all three databases — every conversation, every LangGraph checkpoint, the whole `app` schema, WAL included. `pgBackupEncryption` (`AES256` \| `aws:kms`) sets CloudNativePG's `barmanObjectStore.{wal,data}.encryption`, which becomes an SSE request header. **It is refused when the destination is the in-cluster SeaweedFS**, because SeaweedFS has no SSE at all on the pinned 3.80 image (SSE-S3/KMS/C first appear in 3.97, and this program configures no KMS for them on any image): it would answer `200` and store plaintext while the Cluster spec read `encryption: AES256`. So the archive is encrypted **only** when it goes to an external S3 destination that documents SSE support *and* `pgBackupEncryption` is set. With the default in-cluster destination it is as protected as the SeaweedFS volumes under it, and no more. `pulumi up` warns on every deploy in that state. |
| SeaweedFS offsite documents backup (`seaweedfsBackupEnabled`) | **Destination's problem** | The mirror is pushed over `https://` (enforced at config load), so it is encrypted in transit. Whether the target bucket encrypts at rest is a property of that bucket, which this program does not configure. |
| **SeaweedFS filer namespace** (`split` + `seaweedfsFilerStore: postgres`) | **No — and it is the key store** | The `seaweedfs_filer` database holds a decryption key for every encrypted chunk in the object store, in ordinary Postgres rows with no application-level encryption. Confidentiality at rest is the PVC's, exactly as for the three application databases. It is separated by *credential* rather than by encryption: its own role, its own database, `CONNECT` revoked from `PUBLIC`, so the application logins cannot reach it and it cannot reach `app`. Its inclusion in the PITR archive is the reason the `pgBackupEncryption` row above matters more than it used to. ADR-0043. |
| Qdrant vector store | **No** | Persisted on a PVC per peer, no application-level encryption. It holds every office's chunk text beside the embeddings, so treat it as sensitive as the documents. Its shard snapshots in the `qdrant-snapshots` bucket inherit SeaweedFS's chunk encryption. |
| Retained Chroma volume (`data-chroma-0`, where not yet deleted) | **No** | The retired store's PVC, unmounted since the release that removed Chroma: the same chunk text and embeddings. Nothing reads it; delete it where `kubectl -n grid get pvc data-chroma-0` still finds it. |
| Kubernetes Secrets in etcd | **Unknown to this repo — operator action** | Every credential above (DSNs, S3 keys, the KEKs themselves, the Dragonfly passwords) is a Kubernetes Secret, which is **base64, not encryption**. Encrypting them at rest needs an `EncryptionConfiguration` on the API server, which is a control-plane file on a managed cluster and is not reachable from this program. **Ask the provider whether etcd encryption-at-rest is enabled**, and treat the answer as the ceiling on every "encrypted" row in this table — the KEKs are stored there. |
| **PVCs (all of them)** | **Unknown to this repo — operator action** | The StorageClass is provider-supplied (`grid-oib:storageClass`, e.g. `premium` / `single-replica`, Lightbits NVMe/TCP) and **nothing in this repo creates a StorageClass**. Kubernetes has no per-PVC encryption field: whether volumes are encrypted is decided by the StorageClass's `parameters`, which are fixed when the class is created. There is therefore no config key here that could enable it, and adding one would be a setting that does nothing. **Operator action:** obtain (or have the provider create) an encrypted StorageClass and point `grid-oib:storageClass` at it; `kubectl get storageclass <name> -o yaml` shows the parameters actually in force. This remains the control that actually matches "encrypted at rest", and it is the one ADR-0042 named as the better answer than volume-chunk encryption. |

### In transit

| Channel | Encrypted? | Detail |
|---|---|---|
| Browser → edge (app, S3, landing site, Langfuse) | **Yes** | TLS terminated at the Gateway, certs from Let's Encrypt via cert-manager. |
| App → Postgres | **Yes** | Every DSN carries `sslmode=require`; CloudNativePG serves TLS on 5432 with a cert it manages. `require` encrypts but does **not** verify the CA — it closes passive sniffing, not active MITM. `verify-full` is the documented follow-up and needs the CNPG internal CA distributed to five clients (node, asyncpg, psycopg, psql, barman). |
| App → SeaweedFS S3 | **No** | `http://seaweedfs:8333` inside the pod network. |
| App → Dragonfly (cache / conversation bus) | **No — but authenticated** | Plaintext RESP on 6379. Dragonfly is not configured with TLS here. What *did* change: `requirepass` is now **required** (`dragonflyPassword`, or an explicit `allowUnauthenticatedRedis` opt-out), so a pod that can open the socket can no longer read the ADR-0028 conversation bus (every WebSocket frame of every chat, with a replayable 500-event backlog), the cached WorkOS directory (`directory:<orgId>` — email, name, avatar), authorization decisions or budget state. The password reaches consumers inside `REDIS_URL`, which for that reason now lives in the `grid-secrets` Secret rather than inline on each pod spec. |
| Envoy rate limit service → counter store | **No — but authenticated** | Same plaintext RESP. `rateLimitStorePassword` is a **separate** credential from `dragonflyPassword` and is enforced distinct: every app pod holds the cache password in its `REDIS_URL`, and sharing it would let the app tier authenticate to the counter store and flush its own rate limits. It reaches the rate limit service as `REDIS_AUTH` (Envoy Gateway's `RateLimitRedisSettings` has no password field — only `url`, `urlRef`, `tls` — so it is injected via `provider.kubernetes.rateLimitDeployment.container.env`). An auth failure here is **fail-open**: limits stop enforcing, traffic keeps flowing. |
| Frontend → backend (BFF/HTTP) | **No** | `http://aiq-api:8000` (the `api` role) inside the pod network. |
| Frontend → backend (WebSocket chat) | **No** | `ws://` to the `chat` role (`BACKEND_CHAT_URL`), per-replica via the headless service (ADR-0028 conversation affinity). This is the full chat transport, including prompts and answers. |
| Producers → OTel Collector, Collector → Langfuse | **No** | Plain OTLP on `http://otel-collector:4318`, and the collector's export to `http://langfuse-web:3000`. This traffic carries **prompts, retrieved snippets, LLM output and live presigned S3 URLs**, so it is the most sensitive plaintext channel in the namespace; Langfuse's store is likewise kept off-limits only by NetworkPolicy, which is why `langfuseEnabled` refuses to deploy with `networkPolicies=false`. |
| Frontend and `bff-jobs` → Gotenberg | **No, and unauthenticated** | `http://gotenberg:3000`. It carries the bytes of every office file converted, and anyone who can reach it can have LibreOffice parse a file of their choosing. NetworkPolicy admits the frontend and the `bff-jobs` pool only. |
| Chat tier and `agent-worker` → code runner | **No, and unauthenticated** | `http://code-runner:8080`, when `codeRunnerEnabled`. It carries the module the agent wrote and the files handed to the run, and anyone who can reach it can run code of their choosing in an isolate with no network. NetworkPolicy admits the chat tier and `agent-worker` only (`code-runner-agent-only`). |
| Frontend and `bff-jobs` → ClamAV | **No, and unauthenticated** | `tcp://clamav:3310`, when `malwareScanEnabled`. It carries every attachment and raw message scanned, and anyone who can reach it can have clamd parse a file of their choosing. NetworkPolicy admits the frontend and the `bff-jobs` pool only (ADR-0157). |
| App → Qdrant | **No, but authenticated** | `http://qdrant.grid.svc.cluster.local:6333` (and gRPC 6334) with the read-write API key, which an observer of the pod network could read off the wire. NetworkPolicy admits the named callers only (`allow-app-to-qdrant`); the peers' p2p traffic (6335) is plaintext too, between the peers alone (`qdrant-peers`). The keyless metrics port (6336) admits the collector alone. |
| Cluster egress (OpenRouter, Tavily, WorkOS, GitHub, from the frontend komoot's public Photon at `photon.komoot.io`, ADR-0151, and with the malware scanner `database.clamav.net`) | **Yes** | All HTTPS. The geocoder call carries every address typed into the project dialog. |

Everything in the "No" rows above is confined to the pod network of a
single-tenant namespace, and the intra-namespace NetworkPolicy is what bounds
it. That is a real control, but it is **one** control: it stops traffic from
outside `grid`, not a compromised pod inside it. Closing the in-namespace rows
properly means mTLS between services — i.e. a service mesh — which is a
deliberate non-goal here (§10), not an oversight.

## 8. CI/CD

`.github/workflows/deploy.yml` deploys the **dev** stack automatically after a
**green CI push run** on `develop`: a run that passed every check and tagged
the commit's three images ([ci.md](../contributing/ci.md#images-and-deploys)).
Before `pulumi up` it runs a **preflight** that the committed stack file is
configured (see below), `bun run typecheck` (tsrs: typed manifests, TypeScript 7.1), and two checks on the
*same commit* the apply runs: `scripts/validate-crs.mjs` (schema-validates
every CustomResource against the real upstream CRD schemas) and the
**CrossGuard policy pack** (§7c). The plan is previewed with the same image
pins the apply deploys, resolved by
`deploy/pulumi/scripts/resolve-image-refs.sh`: all three at the commit's
`sha-<40-hex>` tag, and a resolved image older than the stack output
`deployedImages` fails the job ([cd.md](cd.md#image-pinning)). The
apply then runs on the same runner (`pulumi up --yes`) — the policy pack does
not re-run on the apply (accepted residual, see
`docs/deployment/pulumi-cloud-feature-audit.md`). Because the
state backend is Pulumi Cloud, the update lands in the console's **Activity**
tab with full logs and diffs regardless of where the CLI ran. Manual
`workflow_dispatch` is refused outside `develop`
(no images exist for other branches) and accepts an optional **`imageTag`
input** — the supported rollback path, which pins **all three** services to
the supplied tag through the identical gates, after verifying the tag is
published for all three images. Prod is promoted manually.

**Pulumi stack config is file-based for plaintext, ESC-based for secrets — the
configured stack file must be committed.** `Pulumi.dev.yaml` holds the
non-secret values plus an `environment:` import of the `grid-oib/dev` ESC
environment, which holds the secrets (Pulumi Cloud stores state, the
secrets-decryption key, and the ESC values). CI reads the *checked-out* file
and resolves the import at open time, so the one-time setup is:
`pulumi stack init matthiasbigl/grid-oib/dev` → edit the placeholder values →
`pulumi config env init --stack dev --keep-config` to move the secrets into
ESC (kubeconfig must be the **non-expiring ServiceAccount
token** from §2b, not the ≤2-week Control-Center download) → delete the
duplicated `secure:` blocks → **commit the updated `Pulumi.dev.yaml` to
`develop`** → add the `PULUMI_ACCESS_TOKEN` repo secret.

Know where each of those is caught, because it is not all the same step. The
workflow's **preflight** only inspects the committed stack file: placeholder
values, and that secrets resolve from either a `secure:` entry under `config:`
or an `environment:` import of `grid-oib/dev` — so an unconfigured or
uncommitted `Pulumi.dev.yaml` fails there, with instructions. The
**`PULUMI_ACCESS_TOKEN`** is Pulumi Cloud state that the
preflight cannot see; a missing one fails later, when the gates and the apply
call Pulumi Cloud. One more infrastructure prerequisite: the `staging` GitHub
environment (created on first run; note that adding required reviewers to it
turns the "automatic" deploy into an approval-gated one).

### CI runners in the dev cluster (`ciRunnersEnabled`, ADR-0184)

Off by default, and meant for the dev stack only. When on, the program installs
GitHub's actions-runner-controller (`arc-systems`) and one runner scale set
(`arc-runners`) that CI jobs reach with
`runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}`: set the repository variable
`CI_RUNNER` to the scale set's name to move them, unset it to move them back.
The code is `deploy/pulumi/src/platform/ci-runners.ts`; the keys are in
[the program's README](../../deploy/pulumi/README.md#configuration-reference).

Every runner runs a pull request's code, so it runs in ARC's plain mode (no
Docker daemon, no container hooks, no privileged pod), as a non-root user with
no service-account token and every capability dropped, behind a NetworkPolicy
that allows the internet and cluster DNS and nothing else: no address in 10/8,
172.16/12, 192.168/16, 100.64/10, 169.254/16 or 127/8, so none of staging's
services and not the metadata endpoint. The program refuses to plan the runners
without `networkPolicies`. Their PriorityClass, `ci-runner`, is below every
other pod's and never preempts: staging evicts a runner, never the reverse.

On a public repository a fork's pull request can name the scale set in its own
copy of a workflow. While the repository is public, every outside contributor's
run waits for a maintainer's approval (Settings → Actions → General), and that
setting holds before the deploy that registers the scale set. The rollout order
is in ADR-0184.

### What has been validated without the provider cluster

The full program was smoke-deployed against a real single-node cluster on the
provider's exact Kubernetes version (**v1.33.9**), with NetworkPolicies
enforced and prod-shaped config (backups on, shared
Chroma, the vector store of the time):

- **Green end-to-end:** namespaces, NetworkPolicies, cert-manager (Gateway
  integration up after the Envoy-Gateway CRD ordering), Envoy Gateway
  controller from the unpinned OCI chart, EnvoyProxy HA fleet (2 replicas +
  PDB), `Gateway` PROGRAMMED with a LoadBalancer address, HTTPRoute
  host-routing (verified with live requests), CNPG operator + webhook-wait Job,
  `Cluster` bootstrap to "healthy" incl. the **Barman backup spec accepted by
  the live latest operator**, `pg-init-tables` DDL Job, Dragonfly, SeaweedFS,
  Chroma, PVC binding, PDBs, and the PVC-retention pins.
- **Expected sandbox-only failures:** ACME registration (the test sandbox
  intercepts TLS; real clusters have direct egress) and app-tier image pulls
  (GHCR images are private; the manifests themselves were accepted by the API
  server). Neither involves the config.
- The smoke run also **caught and fixed a real first-deploy blocker** (a shell
  syntax error in the multi-bucket init Job) — the reason this kind of live
  validation exists.

## 9. Observability — OTel Collector (ADR-0029)

> **The Aspire dashboard is retired.** It was an in-memory ring buffer that a
> restart emptied, with no alerting, behind its own host and a Connect
> application. Traces now live in Langfuse (§9b), logs go to PostHog, and
> nothing in the cluster stores or evaluates metrics. A stack that still carries the
> dashboard's keys (`otelPrimaryApiKey`, `otelDomain`, `dashboardImage`,
> `dashboardMaxLogCount`, `dashboardMaxTraceCount`) ignores them; remove them
> from the stack file. The next `pulumi up` deletes the dashboard, its
> SecurityPolicy, the `https-otel` listener and certificate and the
> `otel.<baseDomain>` DNS record (when `dnsEnabled`). One manual step: remove
> `https://otel.<baseDomain>/oauth2/callback` from the Connect application's
> redirect URIs in WorkOS.
>
> **err2issue is retired too.** PostHog error tracking replaces it
> ([`observability/error-tracking.md`](../observability/error-tracking.md)), and
> the feedback form's GitHub issue filing, which borrowed its token, goes with
> it. The `err2issue*` and `feedbackIssues*` keys are ignored; the next
> `pulumi up` deletes the sink's Deployment, Secret and NetworkPolicy and the
> collector's `logs/err2issue` pipeline, and the frontend loses
> `GITHUB_TOKEN` and `FEEDBACK_ISSUES_REPO`. Delete the ESC secrets
> `err2issueGithubToken` and `err2issueAnthropicApiKey` and revoke the PAT.

**Gating:** `grid-oib:observabilityEnabled` (default `true`) is the product
decision. The collector is deployed when it also has a *consumer*, and needs
nothing else:

| Consumer | Signal | Switch |
|---|---|---|
| Langfuse (§9b) | traces | `langfuseEnabled` and its credentials |
| PostHog Logs | logs | `posthogLogsEnabled` plus `posthogHost` and `posthogProjectToken` |
| PostHog Metrics | metrics | `posthogMetricsEnabled` plus `posthogHost` and `posthogProjectToken` |
| PostHog Tracing | traces of the Next tiers | `posthogTracesEnabled` plus `posthogHost` and `posthogProjectToken` |

With none of them `pulumi preview` logs a warning and nothing is deployed: no
collector, and no `OTEL_*` env on any producer (so the frontend's
`src/instrumentation.ts` no-ops). Producers pointed at an absent collector would
only retry exports forever.

The stack deploys two components, the topology the OpenTelemetry Helm charts
call gateway and agent:

- **`otel-collector`** (`deploy/pulumi/src/platform/otel-collector.ts`), the
  gateway: one replica, the cluster's single OTLP ingestion point and the only
  thing that exports out of it. All producers, the agents included, send plain
  OTLP in-cluster; the collector batches, applies memory back-pressure, and is
  the ONLY holder of the credentials its consumers need (Langfuse's ingestion
  key, by `secretKeyRef`). With PostHog metrics on it also reads workload
  state from the API (`k8s_cluster`), which is why it is one replica: a second
  would report every workload twice.
- **`otel-agent`** (`deploy/pulumi/src/platform/otel-agent.ts`), a DaemonSet on
  every node, deployed only with PostHog metrics on. It reads its node's
  kubelet (`kubelet_stats`) and scrapes the annotated pods scheduled on its node
  (`prometheus/pods`), and sends both to the gateway. It holds no credential.
- **`otel-logs`** (`deploy/pulumi/src/platform/log-shipper.ts`), a DaemonSet on
  every node in its own namespace `observability`, deployed with PostHog logs
  on (`grid-oib:namespace` may not be `observability`; `loadConfig` refuses it). It tails the container logs of the app namespaces and sends them to the
  gateway (below, "Container logs and Kubernetes events"). It holds no PostHog
  token; it mounts a Kubernetes service-account token, to read pod metadata.

The config each one runs is composed from one fragment per consumer or source
(`collector-config.ts`), which also holds the invariants every collector
carries: a `nop` pipeline for each OTLP signal nothing consumes,
`memory_limiter` first and `batch` last in every pipeline, no component
declared twice. Swapping or adding a backend is a fragment in the gateway, not
an app change. `collector-validate.spec.ts` runs every config the program can
render through the pinned collector's own `validate` (CI's infra job installs
the binary).

**Signals actually emitted today** (ADR-0029 Amendment 3): traces from
backend-chat and grid-agent-worker (the agent runtime's tracing exporter), to Langfuse;
request traces from the Next tiers (grid-ui, grid-bff-jobs) to PostHog Tracing
(below); logs from all five tiers - the Python tiers via the
`otelcollector_logs` logging method
(`packages/agent/src/agent/observability/otlp_logging_method.py`, attaches to the root
logger) and the Node tiers (grid-ui, bff-jobs, purger) via the
`apps/workspace/observability/otel-logs.js` console bridge. **Metrics, every
one of them, to PostHog Metrics** ([ADR-0119](../adr/0119-every-metric-goes-to-posthog-through-the-collector.md),
[`observability/metrics.md`](../observability/metrics.md) for the catalogue):

- *The application meters.* Every Python process installs one meter provider,
  once (`packages/agent/src/agent/observability/otlp_metrics.py`), so the `grid.queue.*`,
  `grid.provider.*` and `grid.boot.*` instruments report; the Node tiers
  install theirs at start (`apps/workspace/observability/otel-metrics.js`) with
  event loop delay and memory, and the gateway in `server.js` records
  `http.server.request.duration`.
- *The cluster.* Each node's agent reads its kubelet (node, pod, container and
  volume CPU, memory, network and filesystem) and scrapes the pods on its node
  annotated `prometheus.io/scrape: "true"`; the gateway reads workload state
  (pod phases and restarts, availability, HPAs, jobs, node conditions).
- *Qdrant.* The gateway's `prometheus/qdrant` receiver scrapes every peer's
  keyless metrics port (6336) by headless name every 30 s (job `qdrant`, label
  `peer`). Those series go to PostHog with the rest, and are also re-exposed on
  `otel-collector:8889/metrics` for the alert rules in the
  `qdrant-alert-rules` ConfigMap; `kubectl port-forward svc/otel-collector
  8889` reads them by hand ([`qdrant-runbook.md`](qdrant-runbook.md)).
  A peer down for 15 minutes is a row of the data-store alert in PostHog
  ([`metrics.md`](../observability/metrics.md#alerts), created disabled until
  metrics arrive). **The finer Qdrant rules are still not active on any stack,
  and connecting them is a precondition for prod**: they are PromQL, which
  PostHog does not evaluate, so either point a `vmalert` at
  `otel-collector:8889` and load `qdrant.rules.yaml`, or rewrite them as rows
  of that alert. The runbook's "Alerts" says how and how to prove it pages
  someone.

The gateway stamps `deployment.environment.name` with the stack on every
series, so dev and prod stay apart in the one PostHog project. Application and
scraped series also carry `service.name` (the tier, or the scraped workload's
`app.kubernetes.io/name`); the kubelet and cluster-state series are named by
their `k8s.*` resource attributes instead.

```text
grid-ui / backend-chat / grid-agent-worker / grid-bff-jobs / grid-purger
        │  plain OTLP (in-cluster, no key): traces, logs, metrics
        ▼
  otel-collector ──▶ traces  ──▶ Langfuse
   (gateway)     ──▶ logs    ──▶ PostHog Logs (WARN+)
     ▲  ▲  ▲     ──▶ metrics ──▶ PostHog Metrics   (+ Qdrant on :8889)
     │  │  └── k8s_cluster: workload state from the API
     │  └───── scrape every 30 s: qdrant-0 / qdrant-1 / qdrant-2 (port 6336)
     │ OTLP
  otel-agent (one per node) ◀── its kubelet (:10250) and its annotated pods
     │ OTLP
  otel-logs (one per node, ns observability) ◀── /var/log/pods of grid, background-work, cms
```

A signal no consumer takes ends in the collector's own `nop` exporter, because
the OTLP receiver answers a signal that has no pipeline with an error that every
producer would log on each export.

**Log consumer.** The collector's logs signal has one consumer, on a pipeline of
its own so that a second consumer added later never inherits its severity
filter:

| Pipeline | Exporter | Filter | Switch |
|---|---|---|---|
| `logs/posthog` | `otlp_http/posthog` | below WARN dropped (`severity_number < 13`, records without a severity too); then `transform/posthog_redact` withholds the text: the body keeps only a leading `[area]` tag, attributes only code location, exception and error type and HTTP status (`POSTHOG_LOG_ATTRIBUTES`; positive control `posthog-log-redaction.spec.ts`); `resource/logs_environment` names the stack in `deployment.environment.name`, as on metrics and traces, so a query reads `resource_attributes['deployment.environment.name'] = 'prod'` (logs before 2026-11-17 have none) | `posthogLogsEnabled` (default `true`) plus `posthogHost` and `posthogProjectToken` (both default to the platform's project; an empty `posthogHost` opts the stack out) |

**Container logs and Kubernetes events** reach the same exporter on two more
pipelines, so a failed rollout can be read in PostHog
([`observability/debug-a-failed-rollout.md`](../observability/debug-a-failed-rollout.md)):

| Pipeline | Source | What it keeps |
|---|---|---|
| `logs/containers` | OTLP from `otel-logs` on a port of its own, 4319 (`otlp/shipper`), which marks every row `collector.log.source=container`; the SDK pipeline reads only 4318, so an SDK row goes through the redaction whatever it claims to be | the line as written. The shipper's `filelog/pods` reads `/var/log/pods/<ns>_*` for `appNamespaces(cfg)` only, skips the OTLP-instrumented containers (`LOG_SHIPPER.otlpInstrumentedContainers`; `log-shipper.spec.ts` fails if a container with `OTEL_EXPORTER_OTLP_ENDPOINT` is missing from it), the collectors and the noisy stores; the `container` parser and `k8sattributes` stamp `k8s.namespace.name`, `k8s.pod.name`, `k8s.container.name`, `k8s.deployment.name`, and `service.name` is the container name. Debug dropped, warn and above kept, info sampled at 10%, lines cut at 16 KiB after CRI recombination. `k8s.deployment.name` is best effort: a new pod's first lines can come before `k8sattributes` has seen the pod, and carry the path's pod name only |
| `logs/k8s_events` | `k8sobjects/events` on the gateway: a watch on `events.k8s.io` events in the app namespaces | one row per watch notification, so an event that repeats comes again with its count raised (`k8s.event.count`, from `series.count`) (Warning as warn, Normal as info), body the note, attributes `k8s.event.reason`, `k8s.event.type`, `k8s.object.kind`, `k8s.object.name`; `service.name` `k8s-events`, `k8s.pod.name` on the resource for a pod's events. Deletions dropped |

Excluding the instrumented containers rather than filtering their stdout keeps
the redaction whole (their stdout carries office text) and costs only their
pre-SDK crash output, which the events cover (`BackOff`, `Unhealthy`). The
shipper lives in its own namespace because a `hostPath` volume is refused by the
app namespace's `baseline` admission: `observability` enforces `privileged` and
warns at `baseline`, and the pod itself runs as UID 10001 with no capabilities,
a read-only root, and group 0 only to read the kubelet's `0640 root:root` files.
It reads pod metadata through a ClusterRole of get/list/watch on pods,
namespaces and replicasets; `allow-log-shipper-to-collector` lets it through the
app namespace's default-deny to port 4319. The events are read by the gateway
alone, which is one replica (a second would ship every event twice; a surge
rollout overlaps for seconds), through a Role of get/list/watch on events in
each app namespace, bound to `otel-collector`.

PostHog Logs takes `{posthogHost}/i/v1/logs` with `Authorization: Bearer
<project token>`. The token is PostHog's public `phc_` key, the same one the
browser bundle carries, so it sits in the collector ConfigMap as plain config:
no env var on the pod. The collector reads its config once, at start, so the
pod template carries a digest of it (with the Langfuse key's): a changed token,
or a changed Qdrant peer count, rolls the collector. No traces go: LLM traces reach
PostHog through Langfuse's own integration. The WARN
floor and the 1000-batch bounded queue are what keep the signal inside
PostHog's 10 GB free tier and a PostHog outage out of the rest of the
collector. Not done: the `k8sattributes` processor on application signals;
the producers already name their pod (`service.instance.id`) and tier
(`service.name`).

**Metrics consumer.** `metrics/posthog` on the gateway, exporter
`otlp_http/posthog_metrics` to `{posthogHost}/i/v1/metrics`, the same bearer
token, its own bounded queue. Its receivers are the OTLP receiver (the tiers
and the agents), `k8s_cluster` and, with Qdrant deployed, `prometheus/qdrant`.
Switch: `posthogMetricsEnabled` (default `true`), with the same dependencies as
the logs; it also deploys the agents. With it on the gateway runs as the
`otel-collector` ServiceAccount and the agents as `otel-agent`, each bound to
a ClusterRole of get/list/watch rules (`collector-identity.ts`); with it off
the gateway mounts no API token, as before. The agents reach each kubelet on
its host IP, port 10250, with the service account's token and
`insecure_skip_verify` (a kubelet's serving certificate is self-signed and
names no IP).

Egress needs no NetworkPolicy change: egress is open by design
(`network-policies.ts`), so the collector, the frontend and the Python tiers
reach PostHog on 443 as they reach OpenRouter.

**One PostHog configuration.** `posthogHost` and `posthogProjectToken` are read
once (`loadConfig`) and handed to every runtime: `NEXT_PUBLIC_POSTHOG_*` on the
frontend and bff-jobs, `POSTHOG_HOST` and `POSTHOG_PROJECT_TOKEN` on
`aiq-agent`, `aiq-api`, `agent-worker` and `folder-cards-worker` (`posthogEnv` in
`deploy/pulumi/src/app/config.ts`), and the logs exporter above. Both keys or
neither: with one unset every runtime stays off. Changing either rolls the pods,
because they are literal env values in the pod template.

### The platform Connect application

Langfuse's route is gated at the edge, and its UI signs in, against a
**dedicated WorkOS Connect application**, not the app's AuthKit client. The
Qdrant dashboard's route, on by default on every stack with this application, is gated by
the same application, for the operator permission alone. That is
a hard requirement, not a preference: WorkOS's `/user_management/*` endpoints
read client credentials only from the request body, while Envoy Gateway
hardcodes HTTP Basic for the token exchange, so that pairing fails at the
callback with `OAuth flow failed.` A Connect application's issuer is a
spec-complete OIDC provider that accepts `client_secret_basic`. The
`otelOidc*` keys below keep the name they had when the dashboard shared the
application; Langfuse is now their only reader, and it is deployed only when all
three are set.

Access is the `platform:organizations:view` permission — the same test the
application's own `isPlatformOwner` accepts (ADR-0016) — or
`platform:observability:view` for read-only analysts (§9b), enforced at the
edge by the `grid-langfuse-auth` **SecurityPolicy** on the Envoy Gateway:
`oidc` authenticates, `jwt` verifies the forwarded access token against the
issuer's JWKS, and `authorization` default-denies everything without a
matching scope.

> **Bare membership of the platform org is not enough**, and neither is the
> `org-platform-owner` role on its own if the permission is not attached to it.
> If nobody holds `platform:organizations:view`, nobody can open Langfuse.
> `PLATFORM_OWNER_EMAILS` is an application-level bootstrap and does **not**
> apply at the Gateway.

One-time setup, in the WorkOS dashboard under **Connect**:

1. Create an OAuth application, **confidential** client (a public PKCE-only
   client has no secret, and the SecurityPolicy requires one).
2. Generate a client secret.
3. Redirect URIs: the two Langfuse callbacks listed in §9b ("One-time WorkOS
   setup"), and Qdrant's dashboard callback, on every stack that has not set
   `qdrantDashboardEnabled=false`:

   ```text
   https://qdrant.<baseDomain>/oauth2/callback   # Envoy's OIDC callback for the Qdrant dashboard
   https://cms.<baseDomain>/oauth2/callback      # Envoy's OIDC callback for the website's CMS, where cmsEnabled
   ```

   Only that one: the dashboard has no login of its own behind the gate. The
   rest of turning it on, and which Qdrant key to paste, is the Qdrant runbook's
   [Dashboard](qdrant-runbook.md#dashboard).
4. Under **Scopes**, assign the `platform:organizations:view` and
   `platform:observability:view` permissions — the SecurityPolicy requests both
   and an unassigned scope fails the login for everyone (§9b, "Giving analysts
   read-only access").

Then point the stack at it:

```bash
pulumi config set          grid-oib:otelOidcIssuer       https://<tenant>.authkit.app
pulumi config set          grid-oib:otelOidcClientId     client_...
pulumi config set --secret grid-oib:otelOidcClientSecret <secret>
```

**Verifying access after a deploy** — the first thing to run if login breaks:

```bash
ISSUER=$(pulumi config get grid-oib:otelOidcIssuer)
CID=$(pulumi config get grid-oib:otelOidcClientId)
LANGFUSE_DOMAIN=langfuse.$(pulumi config get grid-oib:baseDomain)
# Same callback and scopes the SecurityPolicy sends, so this exercises the
# deployed configuration rather than a laxer variant of it.
curl -s -o /dev/null -w '%{redirect_url}\n' \
  "$ISSUER/oauth2/authorize?client_id=$CID\
&redirect_uri=https%3A%2F%2F$LANGFUSE_DOMAIN%2Foauth2%2Fcallback\
&response_type=code\
&scope=openid+profile+email+offline_access+platform%3Aorganizations%3Aview&state=x"
```

It must redirect to the AuthKit login UI. `application_not_found` means the
client id is wrong; `invalid_redirect_uri` means step 3 was missed.

**Scope:** traces from the two Python tiers (`aiq-agent` chat/web,
`agent-worker` deep-research jobs), which share the agent runtime's config. The Next.js BFF's
request spans never reach Langfuse: the `traces` pipeline drops every span whose
`service.name` is `grid-ui` or `grid-bff-jobs` (`filter/drop_app_spans`), and
`traces/posthog` sends exactly those to PostHog Tracing instead (ADR-0029
Amendment 6). The BFF sends no `traceparent`: the Python tiers never continued
the BFF's trace, and a root there is an agent-runtime span with no parent
(`test_a_chat_root_needs_no_incoming_trace_context`). Logs appear as separate
resources via `OTEL_SERVICE_NAME` (`grid-ui` / `backend-chat` /
`grid-agent-worker`). The `server.js` WS proxy is not instrumented.

**Wiring:**

- `configs/config_oib_openrouter.yml` enables the `otelcollector_redaction`
  tracing exporter (spans only, OTLP/HTTP).
- Pulumi injects `OTEL_SERVICE_NAME` + `OTEL_EXPORTER_OTLP_ENDPOINT` into the
  app tiers (only when the collector is deployed — see Gating above). Endpoint
  asymmetry (intentional): the Python tiers get the
  FULL path (`http://otel-collector:4318/v1/traces` — the agent runtime's exporter posts
  as-is); the frontend gets the BASE URL (`http://otel-collector:4318` —
  `otel-logs.js` derives `/v1/logs` from it).
- The only credential the collector holds is Langfuse's precomputed Basic-auth
  header, in the `langfuse-secrets` Secret, referenced by `secretKeyRef` —
  never a plain env value. Producers hold no key.
- The collector's receivers sit under the wholesale `allow-same-namespace`
  allow (any in-namespace pod can post spans to it — accepted, see ADR-0029
  residual risks).

**Caveats:**

- Single replica; an observability outage loses no application data. The
  `batch` processor only groups telemetry — the durability that exists comes
  from the exporters' `exporterhelper` defaults (`sending_queue`, bounded;
  `retry_on_failure`: 5s→30s backoff for up to 300s). Beyond those limits — a
  full queue or a consumer down longer than the retry window — **exports are
  dropped**, which is the intended trade: telemetry is never in a request path.
- No alerting from the cluster itself; PostHog alerts on the logs it receives.

**Non-obvious deployment facts** (see ADR-0029 §"Verified deployment facts" for
the full list): the agent runtime's exporter posts OTLP/HTTP to the endpoint as-is, so the
full `/v1/traces` path is required on the Python tiers.

## 9b. Langfuse — durable LLM observability (ADR-0044)

Langfuse is where traces live: the store that outlives a restart, with
sessions, users, per-model cost, prompt management, datasets and evals, over
history you can query. (It replaced the Aspire dashboard, an in-memory ring
buffer, which section 9 records as retired.)

**It is the free, self-hosted OSS build.** No licence key is set anywhere. The
one consequence that shows up operationally is at the end of this section.

**Gating (flag AND capability):** deployed only when
`grid-oib:langfuseEnabled` is on — default **`true`** — and every credential
below is set, including the `otelOidc*` Connect application of section 9, **and**
`grid-oib:observabilityEnabled` is not `false`. Langfuse has no receiver of its
own here; the collector is what feeds it, and Langfuse is what brings the
collector up. Miss anything and `pulumi preview` warns naming it and skips the
tier entirely: no workloads, no `https-langfuse` listener or certificate, no
collector exporter, and no identity attributes on any span.

### What it deploys

| Workload | Notes |
|---|---|
| `langfuse-web` | UI + public API + the OTLP receiver. Runs the migrations; single replica for that reason. |
| `langfuse-worker` | Drains the ingestion queue into ClickHouse. Migrations disabled; ordered behind the web tier. |
| `clickhouse` | **New stateful technology.** Single node, its own PVC. Langfuse v3 has no Postgres-only mode. |
| `dragonfly-langfuse` | A THIRD Redis-protocol instance. Eviction is OFF — an evicted queue entry is a trace that silently never arrives. |

Reusing what already exists: a `langfuse` database and `langfuse_app` role on the
CNPG cluster, and one `langfuse` bucket on SeaweedFS reached by a dedicated
`grid-langfuse` S3 identity scoped to that bucket alone.

### DNS

Nothing to do by hand on a stack with `dnsEnabled` (§3b): `langfuse.<baseDomain>`
is derived from the Gateway's `https-langfuse` listener like every other host, so
enabling this tier publishes its A record in the same `pulumi up`. The
whole-program test asserts that pairing rather than trusting it
(`index-dns.spec.ts`).

On a stack that still maintains records by hand, add
`langfuse.<baseDomain>` → the Envoy Gateway external IP **before** enabling the
tier. Not doing so is the quiet failure §3b describes: everything deploys
healthy, cert-manager's HTTP-01 challenge never solves because the CA cannot
resolve the name, and the host simply never serves.

### One-time WorkOS setup

Langfuse signs in against **the platform Connect application** (§9) —
do not create a second one. Add **both** of these redirect URIs to it:

```text
https://langfuse.<baseDomain>/oauth2/callback          # Envoy's OIDC callback
https://langfuse.<baseDomain>/api/auth/callback/custom # Langfuse's own SSO (NextAuth)
```

Both are required, and the second is the one that is easy to skip. Being behind
Envoy's completed session does not exempt it: WorkOS validates `redirect_uri`
against the application's allowlist on every authorization request, and the
docs are explicit — *"Without a valid redirect URI, your users will be unable
to sign in."* Omit it and the edge gate passes, then Langfuse's SSO button dies
at `/oauth2/authorize`, leaving only the break-glass password account working.
That reads as "SSO is broken" rather than "a URI is missing".

Access requires `platform:organizations:view` (the operator permission, as in
§9) **or** `platform:observability:view` (read-only observability), enforced at
the edge. Langfuse's own SSO alone would admit anyone who can sign in to the
WorkOS environment at all — the narrowing is the Envoy SecurityPolicy, so do not
remove it on the grounds that "Langfuse has its own login".

### Giving analysts read-only access

Business analysts and the Fachbereich get Langfuse without the platform-operator
permission. Who holds what (`apps/workspace/bff/authz/catalog.ts`):

| WorkOS role (GRID Platform org) | `platform:observability:view` | Also |
|---|---|---|
| `org-platform-owner` | yes | every platform permission |
| `org-platform-support` | yes | the read-only platform views |
| `org-platform-observability-analyst` ("Observability Analyst") | yes | nothing else |

**Once per environment, in this order:**

1. Provision the permission and the role. The deploy does this (Job
   `grid-app-authz-catalog`); by hand, `task workspace:provision:authz` shows the drift
   and `task workspace:provision:authz -- --apply` writes it (ask first; it writes to
   WorkOS).
2. Assign `platform:observability:view` to the **Connect application** as a
   scope (WorkOS dashboard → the Connect application → Scopes), next to
   `platform:organizations:view`. Do this **before** the `npm run up` that ships
   the widened policy: the Langfuse route now requests that scope, and WorkOS
   answers a request for an unassigned scope with `invalid_scope`, so every
   Langfuse login fails, operators' included, until it is assigned.
3. Check the gate refuses who it should. Sign in to `https://langfuse.<baseDomain>`
   as a user who holds neither permission (a tenant user): the edge must answer
   `403 RBAC: access denied`. WorkOS's Connect documentation says scopes "do not
   enforce the user's role-based permissions", which contradicts what this gate
   relies on (`platform-oidc.ts`). If that user gets through, the gate admits
   every WorkOS user to cross-tenant traces: stop, and take the route down
   (`langfuseEnabled: false`) until it gates on something the user's role decides.

**Per analyst:**

1. Add them to the GRID Platform organization with the Observability Analyst
   role.
2. They open `https://langfuse.<baseDomain>`, pick the GRID Platform
   organization at the WorkOS sign-in (the permission is issued for the selected
   organization only), then use Langfuse's **WorkOS** button.
3. That first sign-in creates their Langfuse account inside the seeded org and
   project (`langfuseOrgId` / `langfuseProjectId`) as **VIEWER**
   (`LANGFUSE_DEFAULT_*`, `grid-oib:langfuseDefaultRole`): traces, sessions,
   scores, dashboards, read-only.

**Promotion is Langfuse's, not WorkOS's.** An owner (the break-glass init
account, or anyone promoted since) raises a person to MEMBER (may annotate,
score and edit datasets) or ADMIN in Langfuse → Organization settings → Members.
The default applies only when an account is created or first linked to SSO and
never overwrites an existing membership, so deploys do not revert a promotion,
and changing `langfuseDefaultRole` affects only accounts created afterwards.
Anyone who signed in **before** the default existed has an account with no
membership; add them by hand once. OSS Langfuse has no per-project roles (an
Enterprise entitlement), so the organization role is the one that counts.

**Revoking** is the WorkOS role: without the permission the edge refuses the
next token, within the five-minute access-token lifetime. The Langfuse account
stays behind, unreachable; remove it in Langfuse to keep the member list honest.

Analysts in the platform org also pass the app's platform-staff check
(`isPlatformStaff`), so the app shows them the platform area and its nav. Every
section's data route requires its own permission and answers them 403; hiding
the area from observability-only staff is an open UI follow-up.

### Configuration

```bash
# TWO of these are HEX, not base64, and both for reasons that bite at runtime
# rather than at config time:
#
#   langfuseEncryptionKey      must be exactly 64 hex chars (a 256-bit key);
#                              a 44-char base64 value crash-loops the web
#                              container without naming the variable.
#   langfuseClickhousePassword must be URL-safe. Langfuse's ClickHouse migrator
#                              interpolates it into a connection-string query
#                              parameter with no encoding, and base64 always
#                              ends in `=` and often contains `+`.
#
# `loadConfig` rejects both at preview time, so a mistake here is a message,
# not a CrashLoopBackOff.
pulumi config set --secret grid-oib:langfuseEncryptionKey      "$(openssl rand -hex 32)"
pulumi config set --secret grid-oib:langfuseClickhousePassword "$(openssl rand -hex 32)"

# The rest are ordinary base64 secrets — nothing interpolates them unencoded.
for k in langfuseSalt langfuseNextAuthSecret langfuseDbPassword \
         langfuseQueuePassword langfuseS3SecretKey langfuseInitUserPassword; do
  pulumi config set --secret "grid-oib:$k" "$(openssl rand -base64 32)"
done

# Project API keys. The prefixes are validated by Langfuse, not decorative.
pulumi config set --secret grid-oib:langfusePublicKey "pk-lf-$(openssl rand -hex 16)"
pulumi config set --secret grid-oib:langfuseSecretKey "sk-lf-$(openssl rand -hex 16)"

pulumi config set grid-oib:langfuseInitUserEmail ops@example.com

# The flag defaults to true, so the credentials above are what actually turns
# the tier on. Set it explicitly only to opt OUT:
#   pulumi config set grid-oib:langfuseEnabled false
```

`loadConfig` refuses, at preview time rather than at runtime:

- an encryption key that is not exactly 64 hex characters;
- a ClickHouse password containing anything outside `A-Za-z0-9._~-`, because
  the migrator interpolates it into a query string unencoded;
- an API key without its `pk-lf-` / `sk-lf-` prefix;
- `langfuseQueuePassword` equal to `dragonflyPassword` or
  `rateLimitStorePassword` — every app pod holds the cache URL, and a shared
  password would let anything that reads one pod's env drain the ingestion
  queue;
- `langfuseS3SecretKey` equal to any other SeaweedFS secret — SeaweedFS
  authenticates by key, so sharing one grants this tier that identity's bucket
  scope instead of its own.

NetworkPolicies are required. There is no separate check for it here: the tier
depends on §9, whose guard already refuses `networkPolicies=false`.

### Traps worth knowing before the first deploy

- **Web and worker images must be the same Langfuse version.** They are two
  config keys because upstream publishes two images; digests are opaque, so
  nothing can verify it for you. Both defaults are pinned from the same tag
  (4.96.0). Bump them together.
- **ClickHouse must run UTC.** On any other server timezone Langfuse's queries
  return empty or shifted results — a dashboard reporting "no data" for a system
  that is plainly running. `TZ=UTC` is pinned on the container; do not override.
- **`CLICKHOUSE_CLUSTER_ENABLED=false` is a schema decision.** It makes the
  migrator emit plain `MergeTree` rather than `Replicated*`. Moving to a real
  ClickHouse cluster later is a migration, not a replica-count change.
- **First boot is slow.** The web tier runs Postgres and ClickHouse migrations
  before it listens; its startup probe allows ten minutes. A pod killed mid-way
  restarts the migration from the top.
- **The ingestion keys are seeded, not minted.** Headless initialization creates
  the org, project and API keys from config on first boot, which is what lets
  the collector hold a working credential in the same `pulumi up`. Rotating
  `langfuseSalt` invalidates every stored API key, including that one.

### Upgrading to Langfuse v4

The defaults moved from 3.225.11 to v4 (first 4.48.0, now **4.56.0**), because
no 3.x release fixes the `next/og` remote code execution in Next 16.2.11
(GHSA-vcvr-r3jv-pc5j). v4 changes the ClickHouse data model, so the upgrade is
upstream's three-stage migration ([guide](https://langfuse.com/self-hosting/upgrade/upgrade-guides/upgrade-v3-to-v4)),
and the first stage runs on the next `npm run up`.

What the program already does:

- **ClickHouse goes to 26.8 LTS first.** v4 needs 25.12 or newer, and v3 runs on
  it unchanged. The Langfuse Deployments depend on the ClickHouse Service, which
  depends on the StatefulSet, so one `up` finishes the ClickHouse roll before the
  v4 pods start. 26.8 adds one always-written system log,
  `background_schedule_pool_log`, which gets the same 14-day TTL as the rest.
- **The ClickHouse login needs no new grants.** The image creates it without a
  `<grants>` list, which in ClickHouse means every privilege, so the extra
  grants v4 asks for are already held.
- **Writes go to v4's events table only** (`LANGFUSE_MIGRATION_V4_WRITE_MODE=events_only`,
  fixed in `langfuse.ts`; there is no stack key, and a stack that still sets
  the removed `langfuseV4WriteMode` is refused at load time). The collector
  sends `x-langfuse-ingestion-version: 4`, so its spans reach v4 directly.
  Historic traces are **not** rewritten (`langfuseV4HistoricBackfill: false`),
  because upstream asks for about three times the current ClickHouse disk as
  headroom, so traces written only to v3's tables before the cutover do not
  show in the v4 views.

What you do before that `up`. None of it can be undone after v4's schema
migrations run, short of a restore:

1. **Back up both stores**: the `langfuse` Postgres database (a CNPG backup)
   and the ClickHouse PVC (a volume snapshot).
2. **Confirm v3 finished its background migrations.** In the `langfuse`
   database, this must return no rows:
   `SELECT name, failed_at, failed_reason FROM background_migrations WHERE finished_at IS NULL;`
3. After the `up`, check that v4's propagation is healthy:
   `kubectl exec deploy/langfuse-worker -- wget -qO- 'localhost:3030/api/health?failIfEventPropagationStuck=true'`
   answers 200, not 503.

**The cutover to events only is done, and it is one-way.** The deploy that
first carries it stops writing v3's tables; take the Postgres backup and the
ClickHouse snapshot above before that `up` on each stack. The dual-write phase
existed to keep a rollback to v3 open, and nothing needs one any more: the
legacy public APIs (`/api/public/traces`, `/observations`, `/sessions`,
`/scores`, `/metrics`) answer 404 to reads, and nothing in this repo reads
them. Traces arrive over OTLP, the Python SDK only reads prompts, score WRITES
(`POST /api/public/scores`, from the BFF and the agent, ADR-0089) work in every
write mode (checked against the 4.56.0 source), and the erasure workers list
through `GET /api/public/v2/observations` and delete through
`DELETE /api/public/traces`, both v4-safe (`apps/workspace/workers/langfuse-traces.js`).
Writing one data model instead of two also halves the ClickHouse write load,
on a disk that has filled once. Langfuse's PostHog export reads this events
table (its "Enriched observations" source). After the cutover, going back
means restoring the backups.

### Recommended owner step: move to `events_only`

Both stacks run the default, `dual` (neither stack file sets
`langfuseV4WriteMode`). This repo changes no stack; the step below is the
owner's, per stack, dev first.

**What `events_only` means.** The program sets
`LANGFUSE_MIGRATION_V4_WRITE_MODE=events_only` and
`LANGFUSE_MIGRATION_V4_NATIVE_OTEL_BEHAVIOUR=direct` on `langfuse-web` and
`langfuse-worker` (`langfuseV4MigrationEnv`, `deploy/pulumi/src/platform/langfuse.ts`).
Spans from the collector then land in v4's events table alone. v3's tables stop
receiving anything, the v3 views stop updating, and the legacy public read APIs
(`/api/public/traces`, `/observations`, `/sessions`, `/scores`, `/metrics`)
answer 404. Score writes, prompt reads and the OTLP ingestion path are
unaffected.

**It is one-way.** Upstream's rollback ends at the cutover (see above): after
it, only the backups go back. Setting the key to `dual` again would write v3's
tables from that moment, with no copy of what arrived in between. That is why
the backup comes first.

**Why recommend it.** Nothing in this repo reads v3's tables (traces arrive over
OTLP, the Python SDK reads prompts only, and the BFF and the agent write
scores), so `dual` pays a second copy of every span, on a ClickHouse volume that
has no retention policy and no scheduled backup (see "Operating it"), for a
rollback path nobody intends to take.

**Before the `up`:**

1. **Back up both stores**, exactly as for the v4 upgrade above: a CNPG backup
   of the `langfuse` Postgres database, and a volume snapshot of the ClickHouse
   PVC. ClickHouse has no scheduled backup, so this snapshot is the only
   rollback.
2. **Decide the historic backfill first.** History reaches v4's views only
   through `langfuseV4HistoricBackfill: true`, which upstream sizes at about
   three times the current ClickHouse disk as headroom. Check
   `df -h /var/lib/clickhouse` (see "Operating it") before turning it on.
3. **Look at the v4 views with real data.** With the v4 views opted in, a
   recent chat turn must show its generations, scores, user and session, and
   the propagation health check from the upgrade section must answer 200.
4. **If the PostHog integration is enabled** (ADR-0100), confirm that its next
   hourly export still lands `langfuse observation` events after the cutover.
   That export is Langfuse's own; this repo does not run it, and it was not
   exercised against `events_only` when this was written.

**Then** `pulumi config set grid-oib:langfuseV4WriteMode events_only` and `up`
(the env change rolls both Langfuse Deployments). Watch dev for a release cycle
before moving prod.

### Signals and attribution

Only **traces** go to Langfuse, and Langfuse has the collector's traces
pipeline to itself. WARN+ logs go to PostHog when enabled, see §9; exceptions go
to PostHog error tracking
([`observability/error-tracking.md`](../observability/error-tracking.md)); nothing
sends metrics.

Consequence to know: a Langfuse outage long enough to fill the exporter's
bounded sending queue (2000 batches) drops spans. Nothing is in a request path.

When the tier is on, the agent tiers get `TRACE_IDENTITY_ATTRIBUTES=true`,
which stamps `langfuse.user.id`, `langfuse.session.id` and the organization onto
every span. Without it Langfuse receives traces that are anonymous — technically
working, and missing most of the point. It is deliberately keyed off *this* tier
rather than the collector: attaching a user id to telemetry makes traces
attributable to named individuals, and a stack that exports only PostHog logs
gets none of it.

Session grouping and input/output capture need no configuration — the agent runtime already
emits `session.id` and OpenInference `input.value`/`output.value`, both of which
Langfuse maps natively.

### When Langfuse shows nothing — diagnose from the far end

A turn touches four layers before it becomes a Langfuse row: the agent runtime's
exporters in the agent tier, the collector, `langfuse-web`'s OTLP receiver, and the
BullMQ queue that drains into ClickHouse. Diagnose from the far end backwards,
because a break at any one of them looks identical in the UI: an empty project.
The producer is almost never the culprit — the agent tiers emit spans for every
run unconditionally, and their exporter logs `Started exporter
'otelcollector_redaction'` per turn either way, which proves nothing about
delivery.

The ingestion-tier failure seen on 2026-08-24 had this signature. The queue
Redis (`dragonfly-langfuse`) was missing
`--default_lua_flags=allow-undeclared-keys`, so every BullMQ Lua script failed:

```text
ERR script tried accessing undeclared key, key: bull:otel-ingestion-queue:<n>
```

in the `langfuse-web` / `langfuse-worker` logs, which made the OTLP receiver
answer **HTTP 500**, which made the collector log `Exporting failed. Dropping
data.` for `otlp_http/langfuse` and silently discard every trace batch. All of
them — frontend included. An observation like "only grid-ui arrives, the Python
tiers produce zero spans" during such a window is a memory of two different
eras, not a producer split: check whether anything arrived *recently* before
chasing the wrong layer. The fix lives in the deployment program
(`allowUndeclaredLuaKeys` on the Langfuse Dragonfly instance); the cache and
counter stores must not get it — only the Langfuse queue runs BullMQ scripts.

A second signature with the same empty UI, seen on dev 2026-09-12: the
ClickHouse PVC at 100% with `system.trace_log` (17 GiB) and `system.text_log`
as the bulk — the server's OWN diagnostic logs, not trace data, which the
stock image ships with no TTL ("by default, table growth is unlimited"). The
worker then logs `Cannot reserve ... not enough space` and drops every batch
(`Max attempts reached, dropped N ... records`), so the project stays on
"Waiting for first trace" with all pods Ready:

```bash
kubectl -n grid exec clickhouse-0 -- df -h /var/lib/clickhouse
kubectl -n grid exec clickhouse-0 -- clickhouse-client --query "SELECT table, formatReadableSize(sum(bytes_on_disk)) AS size FROM system.parts WHERE active GROUP BY table ORDER BY sum(bytes_on_disk) DESC LIMIT 10"
kubectl -n grid logs deploy/langfuse-worker --tail=20  # Cannot reserve ... ?
```

The deployment TTL-bounds every system log table at 14 days
(`system-log-ttl.xml` in `src/data/clickhouse.ts`), so the server's logs
self-clean and only trace data can still fill the disk. A disk that filled
before that change still needs one manual clear, and it is a DROP plus a
restart, not a TRUNCATE: on startup with the new TTLs the server renames
the old tables aside (`trace_log_0`, `text_log_0`, ...) and rebuilds fresh
ones, so the bytes sit in detached tables no TTL will ever drain — and a
bare DROP left `df` unchanged here, because the orphaned objects in
`store/` are only released when the server restarts. So: `DROP TABLE
system.<name>_0` for each renamed table, then delete the pod. Afterwards
the TTLs keep it free.

Two sharp edges found while landing this, kept here so the next one does not
re-learn them:

- `opentelemetry_span_log` is the one system table a standalone `<ttl>` must
  NOT touch: the image defines it with a custom `<engine>`, and `<ttl>` next
  to `<engine>` fails the server at startup with Code 36 (BAD_ARGUMENTS) —
  CrashLoopBackOff with all pods otherwise healthy. It stays unbounded on
  purpose (46 KiB, no producer behind it).
- A crashing ClickHouse logs to FILES (`/var/log/...`, ephemeral), so
  `kubectl logs` ends right after "Logging errors to ..." with no error. To
  see the real message, patch the live ConfigMap with
  `<logger><console>1</console></logger>`, delete the pod, and read the
  crashed container's log. Do not ship that section: it duplicates every log
  line to stdout permanently.

Ground truth is a single ClickHouse query — rows here within seconds of a chat
turn mean every layer works, whatever the UI's dashboard filters claim:

```bash
kubectl -n grid exec clickhouse-0 -- clickhouse-client --user langfuse \
  --query "SELECT environment, type, count(), max(start_time)
           FROM langfuse.observations WHERE start_time > now() - INTERVAL 3 HOUR
           GROUP BY environment, type ORDER BY 3 DESC"
```

Agent turns appear as `CHAIN` rows (the `<workflow>` root, per-agent steps) and
`GENERATION` rows named by model id; token usage rides on each `GENERATION` in
`usage_details`. Each knowledge search adds a `retrieve.knowledge_search`
observation carrying the query, the collections searched, the budgets and the
picked chunk ids/files/scores — metadata only, no chunk text (ADR-0058,
Amendment 2).

The frontend tier exports **no spans at all** (ADR-0029, Amendment 5): one
trace per HTTP request — health probes, RSC navigations, BFF POSTs — flooded
the project under the `default` environment, and every fact those spans held
arrives better elsewhere (backend-tier spans, the OTel log bridge). It first
dropped them at creation with a sampler, then, since that left a provider that
recorded nothing, stopped registering one. If you see `grid-ui` SPAN rows under
`default`, they predate that amendment; filter them out or let retention...
there is none on the OSS build, so prune by hand.

**Model costs stay $0.00 until the model ids are priced.** Token counts land
regardless, but the self-hosted OSS build ships no price catalog entry for the
OpenRouter slugs (e.g. `openai/gpt-5.6-luna`), so `total_cost` stays NULL and
every cost view reads zero. Add input/output prices per model id under
Settings → Models in the Langfuse UI; that is configuration, not deployment.

### Operating it — the retention problem

**Trace data never expires.** Data-retention policies are an Enterprise feature, so on the
free build the trace store grows for as long as the deployment runs. The server's
own diagnostic logs are the exception: every system log table carries a 14-day TTL
(`system-log-ttl.xml` in `src/data/clickhouse.ts`), so ClickHouse chatter self-cleans
and only observations can still fill the disk.

So treat `grid-oib:clickhouseStorageSize` (default `50Gi`) as a number to watch,
not to set once:

```bash
kubectl -n grid exec -it clickhouse-0 -- df -h /var/lib/clickhouse
```

Growing it is a PVC patch (the `volumeClaimTemplates` is immutable and
`ignoreChanges`d — same procedure as SeaweedFS and Qdrant, §4). Pruning is a
manual ClickHouse partition drop. And note the store has **no backup**: Postgres
has PITR (§5) and the raw events are archived in SeaweedFS, but ClickHouse has
neither. Its PVC is `Retain` + `protect`ed, and that is the whole of its
durability story.

### Local development

Compose runs the tier behind an opt-in profile:

```bash
cd deploy/compose
docker compose --env-file ../.env -f docker-compose.yaml --profile langfuse up -d
# http://localhost:3100 — sign in with LANGFUSE_INIT_USER_* from deploy/.env
```

There is no ingestion path locally: no collector runs, and the backend's OTLP
exporter is gated off in compose by design (§9, ADR-0029). The profile is for
developing against the Langfuse UI and API, not for reproducing ingestion.

## 9c. The platform MCP gateway (ADR-0154)

`mcpGatewayEnabled`, off by default: agentgateway on `platform-mcp.<baseDomain>`,
where platform staff's agents reach Langfuse's MCP server (and the in-cluster
servers that follow) signed in with WorkOS, without any of them getting a public
host. WorkOS setup, the stack keys, connecting a client and the first-deploy
checks: [`platform-mcp-gateway.md`](platform-mcp-gateway.md).

## 10. Out of scope (deliberate follow-ups)

- **Capping the job SSE streams.** Each open stream holds one direct `LISTEN`
  connection for as long as its job runs (§5). The budget reserves 20 for them,
  an allowance: nothing in the code caps the streams, and running jobs are
  bounded only by the research tier (3 in prod) times the viewers each has. The
  `api` role holds them, so its replica count spreads them without adding any. If
  the allowance is ever the thing that fails, cap streams per replica rather than
  raising the reserve.
- **A rehearsed SeaweedFS split-topology cutover.** The `split` layout exists
  and is the default for new stacks (§4, ADR-0043), but no `pulumi up` has
  applied it and both existing stacks pin `single`. Multi-master Raft
  (`seaweedfsMasterReplicas: 3`) is likewise wired and unexercised. Until dev
  has been migrated and a restore rehearsed, treat both as untested. Under
  `single`, the PVC survives node loss (NVMe/TCP re-attach), so a node drain is
  a brief reschedule, not data loss.
- **Per-ORGANIZATION S3 credentials.** Per-organization *buckets* ship here;
  the credential reaching them is still one wildcard-scoped identity. The
  blocker is that SeaweedFS's runtime IAM store lives under `/etc` in the
  filer, which the offsite mirror deliberately excludes — see ADR-0043
  § Alternatives.
- Egress NetworkPolicies (needs per-endpoint validation on a live cluster).
- **In-namespace mTLS (a service mesh).** The plaintext channels in §7e —
  `ws://` chat, `http://aiq-agent`, `http://aiq-api`, `http://qdrant`, plaintext RESP to
  Dragonfly, OTLP — are bounded by the NetworkPolicy set, which stops traffic
  from outside `grid` but not a compromised pod inside it. Closing them
  properly means mTLS between every pair of services; that is a mesh (Cilium,
  Linkerd, Istio) with its own control plane, upgrade cadence and failure
  modes, and it is not a per-service TLS flag anyone can just switch on. A
  deliberate non-goal for a single-tenant namespace, listed here so the gap is
  a decision on record rather than an omission.
- **`EncryptionConfiguration` for Kubernetes Secrets in etcd**, and an
  **encrypted StorageClass for the PVCs** (§7e). Both are control-plane /
  provider-side; neither is reachable from this program, and inventing config
  for them would produce settings that do nothing. Confirm both with the
  provider — they are the ceiling on every at-rest claim in this document.
- A metrics/alerting stack (Prometheus/Grafana/Loki) — nothing consumes the
  application's meters today (§9). Envoy Gateway, cert-manager, CNPG, and
  SeaweedFS all expose Prometheus metrics, so this is a natural next layer —
  and the provider's paid Metrics (Grafana) add-on is the quick option.
- **Autoscaling the frontend on WS connections / event-loop lag (§6.5).**
  Blocked on the item above, not on app code. KEDA is installed now (ADR-0076,
  for the ingest tier), so the cluster-side provider is decided; what is
  missing is a store KEDA can read the gauge from (Prometheus, or a KEDA
  `metrics-api` endpoint on the frontend). The OTel collector already
  carries a metrics pipeline (§9), so the app-side emission is the small half of
  this; the cluster-side provider is the decision.
