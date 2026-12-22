# Kubernetes deployment (Pulumi)

## 2. Prerequisites

### Storage — what it is and isn't

- **Reclaim policy is `Delete` on every class:** deleting a PVC destroys the
  volume and its data irreversibly. Two mitigations are wired/available — the
  StatefulSets pin `persistentVolumeClaimRetentionPolicy: Retain` so deleting a
  workload never cascades a PVC delete, and you can patch a live PV to survive
  even a PVC delete: `kubectl patch pv <pv> -p '{"spec":{"persistentVolumeReclaimPolicy":"Retain"}}'`.

## 2b. Managed provider (k0s) specifics — how this config accounts for them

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

## 7d. Protected resources

Pulumi refuses to delete or replace a protected resource, so a stray rename, an
accidental immutable-field change, or a `pulumi destroy` fails loudly with the
resource still standing. Lifting it is deliberate and auditable:

```bash
pulumi state unprotect 'urn:pulumi:prod::grid-oib::kubernetes:apiextensions.k8s.io/v1:CustomResource::grid-pg'
```
