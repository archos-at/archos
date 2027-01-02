# Kubernetes deployment (Pulumi)

## 2. Prerequisites

### Storage — what it is and isn't

- **Reclaim policy is `Delete` on every class:** deleting a PVC destroys the
  volume and its data irreversibly. Two mitigations are wired/available — the
  StatefulSets pin `persistentVolumeClaimRetentionPolicy: Retain` so deleting a
  workload never cascades a PVC delete, and you can patch a live PV to survive
  even a PVC delete: `kubectl patch pv <pv> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`.

**What empties the object store.** The CronJob `file-store-cleanup` removes
uploads that broke off and Langfuse's raw files past the trace retention, every
night. SeaweedFS frees nothing of a volume it mounted read-only, as it does
after a crash in the middle of a write: the files go, the space stays. On
2027-01-02 that was 75 GB on prod. `volume.fsck -collection <bucket>` in
`weed shell` names each volume's orphans and changes nothing. Delete a volume with
`volume.delete` only when its `orphan` count equals its `entries` count: the
percentage is rounded, so one live file in 20,000 still shows as 100.00 %.
Afterwards `volume.fsck -findMissingChunksInFiler` must report nothing missing.

## 2b. Managed provider (k0s) specifics — how this config accounts for them

### Worker groups

IPAX creates, sizes and deletes the groups in its console. The program only pins
pods to one by its label (`grid-oib:nodeGroupApp`, `nodeGroupData`,
`nodeGroupBatch`), and a pod pinned to a group without nodes stays Pending.

| Group | Prod | Holds |
|---|---|---|
| `Node` (4 vCPU / 16 GB) | 4 to 6 | the app, its workers, Gotenberg, the bulk file readers, ClamAV, Hatchet, RabbitMQ |
| `data` (8 vCPU / 32 GB) | 4, and 3 are enough | Postgres, the pooler, Qdrant, SeaweedFS, ClickHouse, Dragonfly |

`deploy/pulumi/index-node-fit.spec.ts` packs prod's requests onto 4 `Node` and 3 `data` nodes:
with a node lost, during a deploy, and with every autoscaler at its ceiling.
Change a count there together with the console.

- **`Node` does not go below 4.** With 3, the autoscalers' ceilings no longer fit,
  and losing one node leaves too little memory for what is running. The console's
  minimum is what keeps it: the provider's autoscaler removes nodes whose
  requests are low.
- **`data` does not go below 3.** Qdrant and Postgres keep three instances on
  three different nodes. With a node lost, one of each waits for its return and
  the other two serve.
- **A group of its own for bulk work** is `grid-oib:nodeGroupBatch`: create the
  group in the console, then name it there. Do it when bulk imports slow the app.
- **A group of its own for the CI runners** (dev) is `grid-oib:ciRunnersNodeGroup`.
  A full CI run wants about 25 runners at once, and one run's jobs waited 3 minutes
  each (median, 2026-11-30) when 6 to 12 runners shared staging's nodes. Only with
  the group may `ciRunnersScratchOnNodeDisk` put a job's files on the node's own
  disk. IPAX cannot taint a group, so name staging's group in `nodeGroupApp`,
  `nodeGroupData` and `nodeGroupBatch` first, or its pods move onto the runners' nodes.
  A runner requests 8Gi and may use 16Gi, so 15 fit on a 125 GiB node: a job's
  memory peaked at 3.5 GiB in the median and 8.8 GiB at most (2026-12-31).
- **A machine of its own for the jobs that hold secrets** (dev) is the group `ci-release`:
  [ci-release-runners.md](ci-release-runners.md).

### Which runners CI uses

The repository variable `CI_RUNNER` moves the jobs that may run here. Unset, every job runs on
GitHub's. A hand run overrules it for that run alone, takes any branch, and reports
`CI OK (by hand)`, so it never counts for a pull request:

```bash
gh workflow run ci.yml --ref <branch> -f runner=dev-cluster
```

Before setting the variable, fill the cache: a branch reads `develop`'s entries, so run `ci.yml`
and `testmon.yml` that way with `--ref develop`.

While the cluster is down nothing merges, because jobs wait for a runner that never comes, `Plan`
first. Unset the variable, cancel the waiting runs (`gh run cancel <id> --force` if `CI OK` stays
queued), then **Re-run all jobs** or push. Not **Re-run failed jobs**: it keeps what `Plan` decided.

### The release runners

Jobs that hold a secret or write go to a second pool on a machine that never runs a pull request's
code: the repository variable `RELEASE_RUNNER` (`dev-release`). Unset, they run on GitHub's. Only
`develop` and `prod` go there: a push, the schedule, the run that follows a push to `develop`, a
hand run of `develop`. `tests/test_ci_workflows.py` holds every job to it and names the ones that
stay on GitHub, with the reason.

Not `release/*`, which anyone who may write can push. A release branch's build, tags and release
notes run on GitHub with the run's own token and no environment secret: it needs no builder there,
and it gets no translation key, so it ships the translations `develop` committed. A note written on
the release branch itself stays English.

The image builds and the runner image also need `IMAGE_BUILDER` (`tcp://<host>:<port>`, a BuildKit
in the cluster), since these runners have no Docker daemon. Without it they build on GitHub. A pull
request's image builds stay on GitHub either way.

GitHub lets a workflow on any branch name `dev-release`, so the pool itself refuses a job that is
not a trusted run, before its first step. What an unmerged branch cannot reach either way is an
environment limited to other branches, so the secrets belong in these:
[ci-environments.md](ci-environments.md).

On the Team plan a private repository keeps environment secrets and branch limits, not required
reviewers or a merge queue: `production` then deploys without an approval.

While the cluster is down, deploys and the runner image are sent to GitHub, which builds and
deploys only while the plan's minutes last:

```bash
gh workflow run deploy.yml --ref develop -f target=staging -f runner=ubuntu-latest
gh workflow run ci-runner-image.yml --ref develop -f runner=ubuntu-latest
```

For the automatic runs, unset `RELEASE_RUNNER` (deploys alone: `DEPLOY_RUNNER=ubuntu-latest`).
`DEPLOY_RUNNER` does nothing else.

### What a private repository runs on GitHub

Its minutes are paid for, so what a public one does for every pull request happens on request:

- **Image builds**, the CI runner and BuildKit images' too: label the pull request `ci:full` and push. A broken
  build otherwise shows on `develop`, where no image of that commit is tagged, nothing deploys it,
  and CI opens or updates the issue "Images of develop are not published".
- **The staging preview**: label the pull request `infra:preview` and push, or run
  `gh workflow run ci.yml --ref <branch>`.

The browser renderer's container suites, which test that container's hardening, run there on a
promotion or a hand run, and on a pull request that changes the renderer's tests or is labelled `ci:full`.

A hand deploy of `develop` with no `imageTag` takes the images of the newest commit CI ran on (a
`[skip ci]` commit has none of its own), or nothing. Older images under the current program need
`-f imageTag=sha-<40-hex>`.

The staging and production deploys refuse a plan that replaces or deletes data, public or private
(production: [rollback.md](rollback.md)). If that is meant on staging:

```bash
gh workflow run deploy.yml --ref develop -f target=staging -f allowStateLoss=true
```

### The CI runners' cache

`grid-oib:ciCacheEnabled` runs a server in namespace `ci-cache` that speaks
GitHub's cache protocol, so `actions/cache` on these runners stays in the cluster:
a 330 MB cache took 3 s to save and 4 s to restore, against 42 s and 13 s to
GitHub (2026-12-31). Artifacts pass through it to GitHub.

- It reads the branch from the token GitHub signs for each job and keeps GitHub's
  scoping: a branch or pull request writes its own entries only, and may read
  develop's. The release runners' jobs restore no cache a pull request's pool can write.
- Its entries do not show in GitHub's cache API.
- A runner asks for the server once, as it starts, and uses GitHub's cache if
  there is no answer. A server that stops later fails the `upload-artifact` steps
  of runners that are already up.
- The runner overwrites the address a job gets, so its start command renames that
  variable in `Runner.Worker.dll`. A runner version where the name is not found
  exactly once stays on GitHub's cache.

`grid-oib:ciCacheImageMirror` pulls the runner image through a read-only mirror of
ghcr.io on node port 30500, so a new node pulls it in about 40 s, not 7 to 8 min.
The first pull of a new image digest is as slow as before. While the mirror is
down, a new node cannot pull the image.

Before a group or node goes, check that no pod of ours is left on it
(`kubectl get pods -A -o wide --field-selector spec.nodeName=<node>`). From `data`
take a node without SeaweedFS and ClickHouse: each runs once and stops while it
moves. The console only takes a count and does not say which node goes, so ask
IPAX support to remove the node you name. It is done when `kubectl -n grid get pods -l app.kubernetes.io/name=qdrant`
and `kubectl get clusters.postgresql.cnpg.io -A` show every instance ready.

### Cluster backups (IPAX Velero)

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

## 3. Deploy

```bash
task infra:install   # the program and its policy pack, each from its own lockfile
cd deploy/pulumi
pulumi stack init prod

# edit Pulumi.prod.yaml placeholders, then set the secrets in the ESC environment (deploy/pulumi/README.md, Quick start)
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
   a record or the reverse.
3. Leave `useStagingIssuer: true` until the ingress is reachable and a staging
   cert issues (avoids Let's Encrypt rate limits); then set it `false` and
   `pulumi up` for a trusted cert.
4. Verify: `kubectl -n grid get pods,pvc,httproute,gateway,cluster`.

## 3c. Project mail (Cloudflare Email Routing, ADR-0138)

### Signing-key rotation

1. Add the successor to `inboundMailSigningKeys` (two entries at most).
2. Set `inboundMailSigningKeyId` to the successor's keyid, promote. The BFF
   accepts both keys meanwhile; the Worker signs with the new one.
3. Remove the old entry, promote.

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
([project-mail-runbook.md](project-mail-runbook.md)).

## 5. Postgres (CloudNativePG)

- **Backups (PITR) — IMPLEMENTED, with an honest scope.** With
  `grid-oib:pgBackupsEnabled: true` (prod default) CNPG archives WAL
  continuously and takes a nightly base backup (plus one immediately on
  creation, so a PITR baseline exists from day one) via its Barman object-store
  integration. The default target is the in-cluster SeaweedFS
  `grid-pg-backups` bucket (auto-created; the Cluster is gated on it so
  archiving never races the bucket): that protects against **Postgres PVC
  loss/corruption**. The archive itself lives on the SeaweedFS PVC, which the
  nightly Velero backup copies off the cluster ("Cluster backups" above), so a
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
  only alongside an external S3 destination that documents SSE support.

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
  pulumi env set matthiasbigl/grid-oib/<stack> pulumiConfig.grid-oib:seaweedfsBackupAccessKey "…" --secret
  pulumi env set matthiasbigl/grid-oib/<stack> pulumiConfig.grid-oib:seaweedfsBackupSecretKey "…" --secret
  ```

  `loadConfig` **refuses** an endpoint pointing at the in-cluster SeaweedFS —
  that would put the backup on the volumes it exists to survive losing.

  **Layer A — object mirror.** A `seaweedfs-backup` Deployment runs
  `weed filer.backup` against `/buckets`, writing to the external bucket with
  `is_incremental = true`, so files land under `YYYY-MM-DD/` and **deletions are
  not propagated** (a plain mirror faithfully replicates `rm -rf`).
  So Langfuse's raw files outlive their 30 days there: make
  the bucket expire them before you switch the mirror on, or the subprocessor
  annex is untrue.

  > ⚠️ **`filer.backup` has no initial full-copy phase.** It replays the filer's
  > metadata change log, so it converges to a complete mirror only while that log
  > is intact. `fs.log.purge`, or a filer-store migration via `fs.meta.load`
  > (which does not regenerate the log), silently leaves the mirror with a
  > partial baseline and reports nothing. **After the first sync settles, compare
  > a LOGICAL inventory against the source** . A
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
  it into at-rest protection (ADR-0043). `pulumi up` warns on every deploy
  in the configurations where it is the weaker property. Provider-level PVC
  encryption remains the control that matches "the disks are encrypted".

### Moving the app archive off-cluster

**A PostgreSQL parameter and `imageName` change in separate deploys.** CNPG rolls a changed pod
spec by switchover.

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

## 7b. Rolling updates — how a deploy actually lands

### What "zero downtime" does and does not mean here

**Verifying a rollout**

```bash
kubectl -n grid rollout status deploy/frontend --timeout=15m
kubectl -n grid rollout status deploy/api --timeout=25m
kubectl -n grid rollout status statefulset/chat --timeout=25m

# What changed, and why a pod restarted:
kubectl -n grid get pods -o custom-columns=\
NAME:.metadata.name,CHECKSUM:.metadata.annotations.grid\.bigls\.net/secret-checksum

# Undo the last rollout without touching Pulumi state (emergency only — the

# next `pulumi up` re-asserts the declared state):
kubectl -n grid rollout undo deploy/frontend
```

The supported rollback is a deploy of an older image: run the **Deploy
(staging)** workflow with the `imageTag` input set to a previous
`sha-<40-hex>` (pinning every service to it). The workflow verifies the
tag is published for **every** image the stack runs before deploying, so a rollback to a
commit that only built some images fails fast instead of rolling the others
into ImagePullBackOff. It goes through the same gates as a forward deploy.

## 7d. Protected resources

Pulumi refuses to delete or replace a protected resource, so a stray rename, an
accidental immutable-field change, or a `pulumi destroy` fails loudly with the
resource still standing. Lifting it is deliberate and auditable:

```bash
pulumi state unprotect 'urn:pulumi:prod::grid-oib::kubernetes:postgresql.cnpg.io/v1:Cluster::grid-pg'
```

## 9b. Langfuse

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

The frontend tier exports **no spans at all** (ADR-0100): one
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
