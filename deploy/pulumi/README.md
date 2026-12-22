# Kubernetes deployment (Pulumi)

TypeScript Pulumi program that deploys the entire agent stack to a Kubernetes
cluster: the `aiq-agent` backend (the chat tier), the Next.js frontend/BFF, the purger,
the bff-jobs workers, plus CloudNativePG Postgres, a Dragonfly cache, and
SeaweedFS object storage — behind Envoy Gateway (Gateway API) with automatic Let's Encrypt TLS.

> Operator walkthrough (prereqs, DNS, day-2, scaling roadmap):
> [`docs/deployment/kubernetes.md`](../../docs/deployment/kubernetes.md).

## What it creates

| Layer | Resources |
|-------|-----------|
| Platform | namespace `grid` (+ default-deny NetworkPolicies), cert-manager (Gateway-API) + Let's Encrypt `ClusterIssuer`, Envoy Gateway, observability (ADR-0029: `otel-collector` Deployment + Service + ConfigMap — only when `observabilityEnabled` **and** something consumes it: Langfuse, `posthogLogsEnabled`, `posthogMetricsEnabled` or `posthogTracesEnabled`; with metrics, ADR-0119, an `otel-agent` DaemonSet and a read-only ServiceAccount and ClusterRole for each), Langfuse (ADR-0044: `langfuse-web` + `langfuse-worker` Deployments, `clickhouse` StatefulSet, a dedicated ingestion queue, HTTPRoute + SecurityPolicy — only when `langfuseEnabled` **and** its config deps are set; flag **on by default**), (metrics-server only on bare clusters) |
| Data | CloudNativePG operator + `Cluster` (`jobs`, `checkpoints`, `app`) with optional PITR backups to SeaweedFS (`ScheduledBackup`), Dragonfly, SeaweedFS (one StatefulSet under `seaweedfsTopology=single`; master + volume + filer StatefulSets, and a `seaweedfs_filer` CNPG database + role, under `split`) + bucket-init Job, Qdrant, the one vector store (ADR-0115: `qdrant` StatefulSet + headless and ClusterIP Services + PDB + `qdrant-snapshot` CronJob + `qdrant-alert-rules` ConfigMap, always; operating it: [`qdrant-runbook.md`](../../docs/deployment/qdrant-runbook.md)). No Chroma: its one-time move into Qdrant has run on every deployment |
| App | `chat` StatefulSet (no PVC; +PDB/spread in db mode), `api` Deployment + HPA + PDB, `frontend` Deployment + HPA + PDB, `agent-worker` Deployment + HPA + PDB (db mode), `purger`, a one-shot `drizzle-kit migrate` Job, a one-shot WorkOS audit-schema reconcile Job (when `requireAuth`) |
| Edge | Gateway API (Envoy Gateway, HA: 2 replicas + PDB) + HTTPRoutes with cert-manager TLS for `app.<baseDomain>` and `s3.<baseDomain>` |
| DNS | Cloudflare A records for exactly the Gateway's HTTPS listener hosts, plus optionally the zone-level `www` / `_dmarc` / apex-redirect records — only when `dnsEnabled` (off by default; records are otherwise maintained by hand) |
| Mail | Project mail at Cloudflare (ADR-0138): Email Routing on the receiving subdomain (`inbox.<zone>`, by default in the app zone), its one literal rule `project@<domain>`, and the Email Worker that refuses addresses that are not project-shaped (`project+<slug>.<token>@<domain>`) and posts the rest, RFC 9421-signed, to the BFF; the RFC 2142 forwards `postmaster@`/`abuse@` to the operator's destination address; and, when set, the zone apex's DMARC record — only when `inboundMailDomain` is set (off by default). The zone's subaddressing setting is one API call outside Pulumi, which `deploy.yml` makes after `pulumi up` (`scripts/inbound-mail-after-deploy.sh`; the provider's only handle onboards the apex) |

## Prerequisites

- Pulumi CLI + Node 20+.
- A kubeconfig for the target cluster. **Note:** the Control-Center kubeconfig
  token is short-lived (max 2 weeks). For unattended CI/CD deploys, use a
  permanent ServiceAccount token instead — see the "Managed provider (k0s)"
  section in [`docs/deployment/kubernetes.md`](../../docs/deployment/kubernetes.md).
- The provider's **StorageClass** name — `premium` (default, 3 replicas) or
  `standard` (2). IPAX retired `single-replica` in 2026-12 and the plan refuses it.
  Confirm with `kubectl get storageclass`.
  (`lightbits` is the VolumeSnapshotClass, not a StorageClass.)
- Images published to a registry (CI pushes them to GHCR and tags every one
  `sha-<commit>` for every `develop` commit whose checks passed).

## Quick start

Staging (`dev`) and `prod` keep their secrets in their Pulumi ESC environment
(`grid-oib/<stack>`, imported by the stack file's `environment:` block), and
the committed `Pulumi.<stack>.yaml` holds non-secret config, apart from the two
`dev` exceptions named below. Stack config
wins over ESC on a conflict, so never run `pulumi config set --secret` on these
two stacks: it writes ciphertext into the committed file and shadows the ESC
value. Set each secret with `pulumi env set`, or edit them together with
`pulumi env edit grid-oib/<stack>` (under `values.pulumiConfig`, as `fn::secret`).
One exception today: `Pulumi.dev.yaml` still holds `pgRuntimePassword` as a
`secure:` value, and it wins over ESC until it is moved ("Moving a stack's
secrets into ESC" below).

```bash
task infra:install   # the program and its policy pack, each from its own lockfile
cd deploy/pulumi
pulumi stack select prod   # `pulumi stack init prod` the first time
```

Edit the non-secret placeholders in `Pulumi.prod.yaml` (`storageClass`,
`baseDomain`, `letsEncryptEmail`, `imageTag`, …), then set the secrets:

```bash
ESC=matthiasbigl/grid-oib/prod
pulumi env set $ESC pulumiConfig.grid-oib:kubeconfig             "$(cat ~/.kube/grid-config)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:pgAppPassword          "$(openssl rand -base64 24)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:pgRuntimePassword      "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:seaweedfsSecretKey     "$(openssl rand -base64 24)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:gridInternalApiToken   "$(openssl rand -hex 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:gridAdminToken         "$(openssl rand -hex 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:openrouterApiKey       "sk-or-..." --secret
pulumi env set $ESC pulumiConfig.grid-oib:tavilyApiKey           "tvly-..." --secret
pulumi env set $ESC pulumiConfig.grid-oib:workosApiKey           "sk_live_..." --secret
pulumi env set $ESC pulumiConfig.grid-oib:workosCookiePassword   "$(openssl rand -hex 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:jobPayloadKek          "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:dragonflyPassword      "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:rateLimitStorePassword "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:seaweedfsFilerDbPassword "$(openssl rand -base64 24)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:seaweedfsTenantAdminSecretKey "$(openssl rand -base64 24)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:qdrantApiKey           "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:qdrantReadOnlyApiKey   "$(openssl rand -base64 32)" --secret
pulumi env set $ESC pulumiConfig.grid-oib:qdrantS3SecretKey      "$(openssl rand -base64 32)" --secret
pulumi preview
pulumi up
```

What each secret is for, and which are required:

- `jobPayloadKek` encrypts the job payloads claimed from the database. The
  deploy fails closed without it (`allowPlaintextJobPayloads=true` overrides,
  for dev or a single node).
- `dragonflyPassword` and `rateLimitStorePassword` are the `requirepass` of the
  cache and of the edge rate-limit store. The deploy fails closed without them
  (`allowUnauthenticatedRedis=true` opts out). The two must differ: every app
  pod holds the cache password in its `REDIS_URL`, and sharing it would let the
  app tier flush the edge rate-limit counters.
- `filesSigningKey` is the Ed25519 key the BFF tiers sign the file service's
  caller tokens with, as PKCS#8 DER in base64
  (`openssl genpkey -algorithm ed25519 -outform DER | base64 -w0`). The file
  service gets only its public half. Unset, the stack derives one from
  `pgAppPassword` ([ADR-0217](../../docs/adr/0217-callers-of-the-file-service-prove-their-office-by-a-token-the-bff-signs.md)).
  The tiers roll independently, so a rotation from the old key K1 to a new
  key K2 takes three deploys, and every files pod accepts a key before any
  tier signs with it:
  1. Keep `filesSigningKey` at K1 (when it was derived, set it to the value
     `FILES_SIGNING_KEY` holds in the app secret), set `filesAcceptedSigningKey`
     to K2, and deploy. Every files pod then accepts both keys; the BFF tiers
     still sign with K1.
  2. Set `filesSigningKey` to K2 and `filesAcceptedSigningKey` to K1, and
     deploy. The BFF tiers sign with K2; K1's tokens are still accepted.
  3. Once no pod signs with K1 any more, wait three hours, the longest an
     agent run's grant lasts. Then remove `filesAcceptedSigningKey` and deploy.
- `filesAcceptedSigningKey` is a second signing key, in the same form, whose
  tokens the file service accepts beside those of `filesSigningKey`. Only the
  public half reaches the file service, and nothing signs with it. Set only
  during a rotation.
- `filesGrantToken` is the token the agent tiers and the backfills show to ask
  the BFF for a file service grant (`GET /api/internal/files/grant`). The file
  service pod never gets it. Unset, the stack derives one from `pgAppPassword`.
- `filesCallbackToken` is the token the file service shows when it calls the
  BFF and the agent host; only the routes it calls accept it (four on
  `frontend`, two on `api`), and the files pod holds no `INTERNAL_API_TOKEN`.
  Unset, the stack derives one from `pgAppPassword`. The files Deployment
  waits for the `frontend` and `api` rollouts (`index.ts`,
  `index-rollout-order.spec.ts`). Changing the value, the old files pods are
  refused from when `frontend` and `api` hold the new one until files has
  rolled.
- `seaweedfsFilerDbPassword` is the login of the `seaweedfs_filer` role that
  owns the filer namespace, required with `seaweedfsTopology=split` and
  `seaweedfsFilerStore=postgres`, both defaults on a new stack.
- `seaweedfsTenantAdminSecretKey` is the only identity allowed to create and
  drop tenant buckets, required with `seaweedfsPerOrgBuckets=true`.
- `qdrantApiKey`, `qdrantReadOnlyApiKey` and `qdrantS3SecretKey` are required
  on every stack, each its own value (ADR-0115). Rotating `qdrantApiKey` takes
  three deploys through `qdrantAltApiKey`:
  [`qdrant-runbook.md`](../../docs/deployment/qdrant-runbook.md), "Rotate the API key".
- Optional: `posthogPersonalApiKey` (product feedback tickets, ADR-0118),
  `byokLocalKek` (the local BYOK backend), and `openrouterChatKey`,
  `openrouterResearchKey`, `openrouterIngestKey` (one OpenRouter key per
  workload, each falling back to `openrouterApiKey`).

### Moving a stack's secrets into ESC

A secret left in a stack file wins over ESC, so it must leave the file once it
is in ESC, and `pulumi preview` must then show no change.

- **A stack that already imports an environment** (`dev` imports `grid-oib/dev`):
  copy each remaining `secure:` value into that environment:

  ```bash
  ESC=matthiasbigl/grid-oib/dev
  for key in pgRuntimePassword; do
    pulumi env set $ESC "pulumiConfig.grid-oib:$key" "$(pulumi config get "grid-oib:$key" --stack dev)" --secret
  done
  ```

  Then delete those `secure:` blocks from `Pulumi.dev.yaml`. Only then does the
  preview read the values from ESC, so only then does a no-op prove they arrived:

  ```bash
  pulumi preview --stack dev
  ```

- **A stack with no environment yet**: `pulumi config env init --stack <stack>
  --keep-config` creates one and copies the values; then delete the `secure:`
  blocks and preview. `--keep-config` leaves the values in both places, so
  the deletion is not optional.

A non-empty preview means a key did not make it across: restore the stack file
from git and retry.

### A scratch stack without ESC

Only a stack with no ESC environment takes its secrets as stack config. Select
or create that stack first, so the ciphertext lands in its own file and never
in `Pulumi.prod.yaml` or `Pulumi.dev.yaml`:

```bash
pulumi stack init scratch   # or `pulumi stack select scratch`
pulumi config set --secret grid-oib:kubeconfig             "$(cat ~/.kube/grid-config)"
pulumi config set --secret grid-oib:pgAppPassword          "$(openssl rand -base64 24)"
pulumi config set --secret grid-oib:pgRuntimePassword      "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:seaweedfsSecretKey     "$(openssl rand -base64 24)"
pulumi config set --secret grid-oib:gridInternalApiToken   "$(openssl rand -hex 32)"
pulumi config set --secret grid-oib:gridAdminToken         "$(openssl rand -hex 32)"
pulumi config set --secret grid-oib:openrouterApiKey       "sk-or-..."
pulumi config set --secret grid-oib:tavilyApiKey           "tvly-..."
pulumi config set --secret grid-oib:workosApiKey           "sk_live_..."
pulumi config set --secret grid-oib:workosCookiePassword   "$(openssl rand -hex 32)"
pulumi config set --secret grid-oib:jobPayloadKek          "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:dragonflyPassword      "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:rateLimitStorePassword "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:seaweedfsFilerDbPassword "$(openssl rand -base64 24)"
pulumi config set --secret grid-oib:seaweedfsTenantAdminSecretKey "$(openssl rand -base64 24)"
pulumi config set --secret grid-oib:qdrantApiKey           "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:qdrantReadOnlyApiKey   "$(openssl rand -base64 32)"
pulumi config set --secret grid-oib:qdrantS3SecretKey      "$(openssl rand -base64 32)"
pulumi preview
pulumi up
```

Then point DNS for `app.<baseDomain>` and `s3.<baseDomain>` (plus
`langfuse.<baseDomain>` when that tier is on, and `qdrant.<baseDomain>` when
the Qdrant dashboard is: by default, wherever the `otelOidc*` keys are set) at the Envoy Gateway external IP
(`kubectl -n envoy-gateway-system get svc`), and once TLS issues, flip
`useStagingIssuer` to `false` and `pulumi up` again.

With `dnsEnabled` those records are written by this program instead — see
[§3b](../../docs/deployment/kubernetes.md) — and the host set is derived from
the Gateway's own listeners, so a new tier's host arrives in DNS without anyone
remembering to add it.

## Configuration

There are exactly three places values live — if you're looking for a number,
it is in one of these, in this order:

1. **`Pulumi.<stack>.yaml`** — *your* per-environment values (edit these).
2. **`src/config.ts`** and **`src/config/`** — every knob's declaration + default
   (the table below): `config.ts` assembles `DeployConfig`, and each concern
   (Postgres, SeaweedFS, Qdrant, Langfuse, the chat tier, …) declares and
   validates its own keys in `src/config/<concern>.ts`.
3. **`src/constants.ts`** — fixed platform decisions (ports, UIDs, resource
   envelopes for helpers, shared timeouts) with the reasoning attached. Not
   knobs on purpose; promote one to `config.ts` if an environment genuinely
   needs it to differ.

### Configuration reference

All keys live under the `grid-oib:` namespace. **Bold** = required (no default).
🔒 = secret — lives in the ESC environment (`pulumi env edit grid-oib/<stack>`); `pulumi config set --secret` still works but writes ciphertext into the stack file.

| Key | Default | What it does |
|---|---|---|
| **Cluster & images** | | |
| 🔒 **`kubeconfig`** | — | Target-cluster kubeconfig. For CI use the non-expiring SA token (guide §2b) |
| `namespace` | `grid` | Namespace for all app + data workloads |
| `imageRegistry` | `ghcr.io/archos-at` | Registry for the app images |
| `imageTag` | `latest` | Tag for all images. CI pins `sha-<commit>` |
| `backendImage` / `frontendImage` / `webImage` | — | Full image-ref overrides (registry+tag ignored) |
| `imagePullPolicy` | auto | Explicit override only; the default derives per image ref — `Always` for a moving tag (`latest`/untagged), `IfNotPresent` for a pinned one — so mixed refs (SHA `imageTag` + `:latest` override) each get the right policy |
| `registryUsername` + 🔒 `registryPassword` | — | Only for PRIVATE app images: creates the `grid-registry-pull` dockerconfigjson Secret and wires it as `imagePullSecrets` on every app workload (the kubelet pulls anonymously, so private GHCR packages need this — a PAT/OAuth token with `read:packages` works as the password). Omit both for public images |
| **Storage** | | |
| **`storageClass`** | — | Provider class for every PVC: `premium` (3 replicas) / `standard` (2). `single-replica` is retired at IPAX (2026-12): a new volume on it never binds, so the plan refuses it (`src/config/storage-class.ts`), here and in `ciRunnersScratchStorageClass`. The deploy moves every store's volumes onto a new class by copying them with the store stopped: Qdrant, ClickHouse, SeaweedFS (`single`), the three Postgres clusters (hibernated) and RabbitMQ (its operator paused) ([moving a volume](../../docs/deployment/kubernetes.md#storage--what-it-is-and-isnt)) |
| **Ingress / TLS** | | |
| **`baseDomain`** | — | Single source for every public host: `app.`/`s3.`/`otel.` subdomains derive from it, so a domain move is a one-key change. The **apex** itself is the public website's host (apps/website) |
| `formerBaseDomain` | _(unset)_ | During a domain move only: the domain this stack served before. Its apex and `app.` host get a TLS listener each and answer 301 to `webDomain` / `appDomain`, path kept (`src/app/former-domain.ts`). Off by default. Runbook: [`docs/deployment/domain-cutover.md`](../../docs/deployment/domain-cutover.md) |
| `appDomain` / `s3Domain` / `webDomain` | derived from `baseDomain` | Optional per-host overrides (e.g. an S3 endpoint on a different zone); `webDomain` defaults to the bare `baseDomain` |
| **`letsEncryptEmail`** | — | ACME account email (placeholder rejected) |
| `useStagingIssuer` | `true` | LE staging CA until DNS/TLS verified, then flip false |
| `installMetricsServer` | `false` | Only for bare clusters; the provider ships metrics already |
| `loadBalancerIp` | — | Pin the Envoy LB IP via `k8s.at/managed-loadbalancer-ip` |
| `xffNumTrustedHops` | `0` | Trusted hops when deriving the client IP from `X-Forwarded-For`. **Every per-IP limit rests on this.** 0 = trust Envoy's downstream address (correct when the LB preserves the source IP); 1 when a SNATing proxy appends one hop. Verify on a live cluster — wrong low buckets the whole internet as one client, wrong high lets a client forge its address |
| `maxConnectionsPerProxy` | `10000` | Max concurrent downstream connections per Envoy replica (0 = unbounded) |
| `networkPolicies` | `true` | Default-deny ingress + least-privilege allows |
| **Public DNS (Cloudflare)** | | |
| `dnsEnabled` | `false` | Manage the stack's A records in Cloudflare instead of by hand. The record set is derived from the same config the Gateway listeners are, so the two cannot drift. Requires a pinned `loadBalancerIp`. Off = records are maintained manually, exactly as before |
| `dnsZoneId` | — | Cloudflare zone id (zone → Overview → API). Required when enabled |
| `dnsZoneName` | — | The zone **apex** — not necessarily `baseDomain`, since a stack may live on a subdomain of its zone. Every managed host is checked to fall inside it: the Cloudflare API treats a name outside the zone as relative and appends the zone, creating a record that resolves nowhere and reporting success |
| 🔒 `cloudflareApiToken` | — | Scoped to that one zone (both zones during a domain move): `Zone:DNS:Edit`, plus `Zone:Dynamic URL Redirects:Edit` when `dnsApexRedirectTo` is set. With `inboundMailDomain` set it adds, on the mail domain's zone, `Zone:Zone Settings:Edit`, `Zone:Email Routing Rules:Edit` and `Zone:Zone:Read`, plus Account `Workers Scripts:Edit` with the account listed under the token's Account Resources (a token scoped to the zone alone lacks it). Check it with `scripts/check-cloudflare-token.sh --stack <stack>` |
| `formerDnsZoneName` / `formerDnsZoneId` | this stack's zone | During a domain move only, when `formerBaseDomain` lies in another zone: that zone, where the former apex and `app.` host keep their A records at the Gateway so their 301s answer. Both or neither |
| `dnsTtl` | `600` | TTL for unproxied records |
| `dnsZoneBaseline` | `false` | Whether this stack owns the zone-level records (`www`, `_dmarc`, the apex). **At most one stack** — two stacks writing the same record is not an API error, the later `up` silently wins |
| `dnsDmarc` | — | Value of the `_dmarc` TXT record, when the baseline is owned here |
| `dnsApexRedirectTo` | — | Absolute URL the apex and `www` redirect to (302) while no stack serves the apex. Unset it once one does — `loadConfig` refuses both at once |
| **Project mail (Cloudflare Email Routing, ADR-0138)** — taking it to production: [`docs/deployment/project-mail-runbook.md`](../../docs/deployment/project-mail-runbook.md); reference: [`docs/deployment/kubernetes.md` §3c](../../docs/deployment/kubernetes.md#3c-project-mail-cloudflare-email-routing-adr-0138) | | |
| `inboundMailDomain` | — | The receiving domain of the project addresses, normally a subdomain of the app zone (`inbox.example.org`): the apex's MX stay with the company's mail provider. Setting it turns the feature on: Email Routing on that domain, its one literal rule and the Worker at Cloudflare, `INBOUND_MAIL_DOMAIN` on the frontend and `bff-jobs`. Email Routing adds and locks the domain's MX and SPF records and a DKIM TXT. **Must lie in `inboundMailZoneId`** (its apex or a subdomain; refused at load time for a domain outside `dnsZoneName` on the DNS zone's id, at preview for any other mismatch). On the app zone it needs `dnsEnabled` and `dnsZoneBaseline`. Refused while `malwareScanEnabled` is false: every part of a mail is scanned before it can be filed. Refused at preview if the domain has MX records pointing anywhere but `*.mx.cloudflare.net`. Needs the zone's **subaddressing** on, one `PATCH …/email/routing`: `deploy.yml` makes it after `pulumi up` when it is off (`scripts/inbound-mail-after-deploy.sh subaddress`; by hand for a stack applied outside CI, the runbook's §7). Each organization also needs the `inbound-mail` WorkOS entitlement. At most one stack per mail zone. **Never unset it to turn the feature off**: set `inboundMailEnabled: false` first |
| `inboundMailLocalPart` | `project` | The local part of the one routing rule and of every project address, in front of the `+`: `project+<slug>.<token>@<domain>`. 1 to 32 of `[a-z0-9-]`, no hyphen at either end. Reaches the frontend and `bff-jobs` as `INBOUND_MAIL_LOCAL_PART` and the Worker as `ADDRESS_LOCAL_PART`. Changing it changes every project's address |
| `inboundMailZoneId` | `dnsZoneId` when `inboundMailDomain` is `dnsZoneName` or a subdomain of it | Cloudflare zone `inboundMailDomain` lives in. Set it only for a domain on a zone of its own. 32 hex digits (dashboard → the zone → Overview → API); anything else, a placeholder included, is refused at load time |
| `inboundMailOperatorAddress` | — | **Required with the domain**, switched off too: the mailbox `postmaster@<domain>` and `abuse@<domain>` forward to (RFC 2142). One plain address, not on the receiving domain itself. Pulumi creates it as an account-level destination address (kept on delete: other zones' rules may use it; one that already exists is imported, the runbook's §4) and the two forwarding rules. Cloudflare mails it a verification link; the rules exist from the first `up` and deliver once someone clicks. Stack output `inboundMailOperator` says what Pulumi last read. With `inboundMailOperatorAddressShared` it is not created here |
| `inboundMailOperatorAddressShared` | `false` | `true`: `inboundMailOperatorAddress` is a destination address the account already holds, owned elsewhere (another stack's, or added by hand), so this stack declares none and the forwards point at it: no verification mail, no apply that stops at the forwards with Cloudflare error 2054. The preview refuses it unless the account holds it **verified** (`getEmailRoutingAddresses`, Account · Email Routing Addresses · Read). `stack-files.spec.ts` refuses a shared address no committed stack owns. Prod shares dev's since 2026-11-14 |
| `inboundMailDmarc` | — | The `_dmarc.<zone apex>` TXT record, published by the mail block for a mail zone of its own (`v=DMARC1; p=none; sp=none; adkim=r; aspf=r; rua=mailto:<operator>`). Unset: no record. Refused unless it parses as DMARC (RFC 7489 §6.3), without `inboundMailDomain`, and beside `dnsDmarc` on the same zone (two DMARC records are none): at load time in one stack, in `stack-files.spec.ts` across stacks, and at preview when the name already holds a DMARC record this stack did not write |
| `inboundMailEnabled` | `true` | The managed off switch. `false` keeps the domain and Email Routing, updates the rule in place to disabled (no rule then matches, and Cloudflare refuses the addresses at SMTP time; never Drop, which loses mail silently), deletes the Worker after that, and takes the domain off the frontend. The keys are then not needed |
| `inboundMailPaused` | `false` | The incident lever: the Worker answers every project address with a temporary failure before reading it, and the BFF answers 503 (`INBOUND_MAIL_PAUSED`). Senders retry for days; nothing bounces. The promote that first sets the domain sets this too; unpause after launch gates G0–G9 (`scripts/inbound-mail-smoke.ts`) |
| `inboundMailDirectFiling` | `true` | The kill switch of direct filing alone (`INBOUND_MAIL_DIRECT_FILING`, frontend and `bff-jobs`): `false` keeps receiving mail but queues no sender job, so a verified writer's mail waits for any of the project's writers instead of being filed as them (ADR-0137, amendment of 2026-11-03). The first lever for a sender-rule incident, before `inboundMailPaused` |
| 🔒 `inboundMailSigningKeys` | — | Required with the domain while enabled. JSON, keyid → base64 secret of at least 32 bytes, one or two entries: `{"mi-2026-10":"<openssl rand -base64 32>"}`. Reaches the frontend as `INBOUND_MAIL_SIGNING_KEYS`; the Worker gets only the entry it signs with, as a `secret_text` binding. Checked as the BFF checks it (a map it cannot use is a 503 on every delivery). Rotate: add the successor, set `inboundMailSigningKeyId` to it, promote; then remove the old entry and promote. Never edit the Worker's binding in the dashboard: the next `up` restores it from state |
| `inboundMailSigningKeyId` | the only key | The keyid the Worker signs with. Required while the map holds two keys |
| **Edge rate limiting (ADR-0040 L1)** | | |
| `rateLimitEnabled` | `true` | Deploy the global rate limit service + its counter store and attach the per-route rules. Off = the app-layer limiters are the only ones |
| `rateLimitShadowMode` | `true` | Evaluate every rule and emit its telemetry, but never refuse. **Ships on**: pick real numbers from the would-have-blocked counts, then flip it off |
| `rateLimitFailClosed` | `false` | Refuse traffic when the rate limit service is unreachable. Fail-open is right for abuse bounds — a counter-store blip must not read as an outage |
| `rateLimitApp` | `600`/min | Catch-all budget per client IP on the app host (deliberately loose — stops runaway clients, does not shape traffic) |
| `rateLimitAppAuth` | `20`/min | `/api/auth/*` — the credential-stuffing surface |
| `rateLimitAppWsUpgrade` | `30`/min | `/websocket` upgrades; mirrors `WS_UPGRADE_RATE_LIMIT` |
| — | — | `/api/internal/signed/*` (the RFC 9421 signed internal routes, today the project mail webhook) has a route of its own and **no** edge bucket: all of it arrives from Cloudflare's shared egress, so a per-client bucket would let other Cloudflare traffic defer mail. Its edge ceiling is a `Content-Length` of at most 27 MiB matched on the header (Envoy answers 413 otherwise, without buffering a byte), and its upstream budget is 120 s (`SIGNED_INTERNAL_ROUTE` in `src/signed-route-constants.ts`). The BFF limits per signing key, address and organization after the signature |
| `rateLimitS3` | `300`/min | Presigned preview/download URLs (one preview fans out into many GETs) |
| `rateLimitWeb` | `120`/min | Landing site + blog |
| `rateLimitWebEnquiryPerHour` | `5`/hour | The website's contact and demo forms (`/api/enquiry`) per client IP. Enforced even with `rateLimitShadowMode` on: each send can mail a confirmation to an address the visitor typed |
| `rateLimitStoreMaxmemory` | `256mb` | Counter-store dataset cap (floor 256mb — Dragonfly's per-thread boot minimum) |
| `rateLimitStoreMemoryLimit` | `384Mi` | Counter-store pod memory limit; must exceed maxmemory |
| `protectDataResources` | `true` | Pulumi `protect` on the CNPG Cluster + SeaweedFS/Qdrant StatefulSets: refuses any delete/replace, so a stray rename or `pulumi destroy` fails loudly instead of destroying data. `false` on scratch stacks; lift one resource with `pulumi state unprotect <urn>` |
| `nodeGroupApp` / `nodeGroupData` / `nodeGroupBatch` | unset (prod: `Node` / `data` / `batch`) | IPAX worker group, as the value of the node label `k8s.at/node-group` (case-sensitive), that the app tier (everything not below) / the stores / the document converter and the malware scanner are pinned to by nodeSelector. Unset renders no nodeSelector. A data group also makes the Postgres anti-affinity and the PgBouncer spread required. The groups themselves are managed in the IPAX Control Center ([kubernetes.md §2b](../../docs/deployment/kubernetes.md#worker-groups-ipax)) |
| **Postgres (CNPG)** | | |
| `pgInstances` | `1` (prod template: 3) | 1 = single primary; 3 = HA with auto-failover |
| `pgStorageSize` | `20Gi` | Per-instance volume (expandable via config — CNPG manages PVCs) |
| `pgPoolerInstances` | `2` (dev: 1) | PgBouncers in the transaction pooler (`grid-pg-pooler-rw`, ADR-0083), spread across nodes with a PDB when more than 1 |
| `pgPoolerPoolSize` | `12` | Server connections each PgBouncer opens per (database, role) pair. The plan fails when `pgPoolerInstances x (3 pooled pairs x this + 1)` plus the direct reserve passes `max_connections` (200): prod 74 + 76 = 150, a fresh stack with everything on 196 (`assertPgConnectionBudget`) |
| `pgPoolerImage` | digest-pinned `ghcr.io/cloudnative-pg/pgbouncer:1.26.2@sha256:…` | PgBouncer image, must be 1.21 or newer (prepared statements in transaction mode). Scanned by the trivy `image-scan` job; override only for a deliberate upgrade |
| `pgAppUser` | `aiq` | Role owning all three databases |
| 🔒 **`pgAppPassword`** | — | Role password; drives every DSN |
| `pgPrimaryUpdateStrategy` | `unsupervised` | CNPG rolls a changed pod spec (image, restart-requiring parameter, resources) on its own: replicas first, then a switchover to the most aligned replica (`primaryUpdateMethod: switchover`); a 1-instance cluster restarts its primary. `supervised` stops before the primary for a manual `kubectl cnpg promote`. An operator upgrade restarts nothing: the operator chart (`CNPG_CHART_VERSION`, pinned) runs with `ENABLE_INSTANCE_MANAGER_INPLACE_UPDATES`. With `switchover`, change `imageName` and PostgreSQL parameters in separate deploys |
| `pgBackupsEnabled` | `false` (prod template: true) | Continuous WAL + nightly base backups (PITR) |
| `pgBackupEndpoint` | in-cluster SeaweedFS | Point at external S3 for offsite PITR |
| `pgBackupBucket` | `grid-pg-backups` | Backup bucket (auto-created on in-cluster SeaweedFS) |
| `pgBackupAccessKey` / 🔒 `pgBackupSecretKey` | SeaweedFS keys | Credentials for an external endpoint |
| `pgBackupRetention` | `30d` | Barman retention window |
| `pgBackupSchedule` | `0 0 2 * * *` | 6-field CNPG cron (sec min hour …) |
| `pgBackupEncryption` | unset | Server-side encryption on the PITR archive: `AES256` or `aws:kms`, written to `barmanObjectStore.{wal,data}.encryption`. **Refused against the in-cluster SeaweedFS**, which has no SSE and would answer 200 while storing plaintext — use it only with an external S3 that documents SSE. Unset (the default) means the archive is unencrypted and `pulumi up` warns. See `docs/deployment/kubernetes.md` §7e |
| 🔒 `pgScalerPassword` | derived from `pgAppPassword` | Password of `keda_scaler` on the app cluster, kept by the rename Jobs. KEDA reads the file service's bulk backlog through it while `filesBulkMaxReplicas` is above 0, as SELECT on the columns of `files.document` the count reads (`files-scaler-grants-<digest>`); the worker tiers scale on Hatchet's backlog (below) |
| 🔒 `pgFilesPassword` | derived from `pgAppPassword` | Password of `files`, the owner of the database `files`: only the Job `files-migrate-*` logs in as it |
| 🔒 `pgFilesRuntimePassword` | derived from `pgAppPassword` | Password of `files_rw`, the role the file service's pods log in as: the rows of its schema, no table |
| **Background work: Hatchet (ADR-0150)** | | Always deployed, in the `background-work` namespace: the `hatchet-ha` chart (API, gRPC engine, controllers, scheduler, two replicas each with PDBs; the dashboard behind a ClusterIP Caddy, no route), the `background-work-pg` CloudNativePG cluster (database and role `hatchet`), a three-node `RabbitmqCluster` from the RabbitMQ Cluster Operator as Hatchet's message queue, the `hatchet-token-sync` Job that copies the worker token into `hatchet-client-token` in the app namespace, the namespace's NetworkPolicies and the `background-work-alert-rules` ConfigMap. Runbook: [`hatchet.md`](../../docs/deployment/hatchet.md) |
| `hatchetChartVersion` | `0.21.0` | The `hatchet-ha` chart from `https://hatchet-dev.github.io/hatchet-charts`. Move it with `hatchetImageTag`, on dev first |
| `hatchetImageTag` | `v0.114.2` | Hatchet's image tag for every component (the chart's `sharedConfig.image.tag`); also the Compose `hatchet-lite` pin |
| `hatchetAdminEmail` | `letsEncryptEmail` | The dashboard's seeded admin login |
| 🔒 `hatchetAdminPassword` | derived from `pgAppPassword` | Its password. Unset, an HMAC of `pgAppPassword`; read it back from the `hatchet-shared-config` Secret (`ADMIN_PASSWORD`) |
| `hatchetRabbitmqStorageSize` | `10Gi` | Each RabbitMQ node's volume. Initial size only, like every StatefulSet claim |
| `backgroundWorkPgInstances` | `2` | Instances of `background-work-pg`: a primary and a replica |
| `backgroundWorkPgStorageSize` | `20Gi` | Its PVC per instance |
| `backgroundWorkPgCpu` / `backgroundWorkPgMemory` | `2` / `4Gi` | Its CPU and memory limits (memory requested at its limit, CPU requested at 500m) |
| 🔒 `backgroundWorkPgPassword` | derived from `pgAppPassword` | Password of `hatchet`, the role that owns database `hatchet`; its `CONNECTION LIMIT` comes from `backgroundWorkPgConnectionBudget` |
| 🔒 `backgroundWorkPgScalerPassword` | derived from `pgAppPassword` | Password of `keda_scaler` on `background-work-pg`, the read-only login the worker tiers' ScaledObjects count Hatchet's backlog with (column SELECT on `v1_queue_item`, `v1_task`, `v1_task_runtime`). In the `background-work-keda-scaler` Secret, which no pod reads |
| `backgroundWorkPgBackupsEnabled` | `false` | PITR archive of `background-work-pg`. Unlike `pgBackupsEnabled` it has no in-cluster default: it needs an endpoint outside the cluster |
| `backgroundWorkPgBackupEndpoint` / `backgroundWorkPgBackupAccessKey` / 🔒 `backgroundWorkPgBackupSecretKey` | — | Required with the archive on |
| `backgroundWorkPgBackupBucket` / `backgroundWorkPgBackupRetention` / `backgroundWorkPgBackupSchedule` / `backgroundWorkPgBackupEncryption` | `background-work-pg-backups` / `14d` / `0 30 2 * * *` / unset | As the `pgBackup*` keys |
| **Dragonfly (cache)** | | |
| `dragonflyMaxmemory` | `512mb` | Dataset cap (cache evicts above it) |
| `dragonflyMemoryLimit` | `768Mi` | Pod memory limit; must exceed maxmemory |
| 🔒 **`dragonflyPassword`** | — | REQUIRED. `requirepass` for the cache. Without it any pod in the namespace can read the conversation bus (every chat frame), the cached user directory, authz decisions and budget state |
| 🔒 **`rateLimitStorePassword`** | — | REQUIRED while `rateLimitEnabled`. `requirepass` for the counter store; enforced DISTINCT from `dragonflyPassword` |
| `allowUnauthenticatedRedis` | `false` | Dev-only escape hatch for both passwords above (warns on every deploy) |
| **Qdrant (vectors, ADR-0115)** | | The only vector store, always deployed; [`qdrant-retrieval-design.md`](../../docs/architecture/qdrant-retrieval-design.md) §9 has the reasoning. Every stack gets the `qdrant` StatefulSet, its Services, PDB, NetworkPolicies (`allow-app-to-qdrant`, `qdrant-peers`, and `allow-collector-to-qdrant-metrics` when the collector is deployed), the `qdrant-snapshots` bucket and `grid-qdrant` S3 identity, the `qdrant-snapshot` CronJob and the `qdrant-alert-rules` ConfigMap (Prometheus rules, rendered against `qdrantMemory`; inert: nothing stores the metrics or evaluates the rules on any stack, and connecting the provider's metrics stack or a vmalert to `otel-collector:8889` with these rules is a precondition for prod, see the runbook's "Alerts"), a scrape of every peer's keyless metrics port (6336) by the OTel collector, re-exposed on `otel-collector:8889/metrics`, and `QDRANT_URL` + `QDRANT_API_KEY` on every backend tier. The dashboard's public route follows `qdrantDashboardEnabled`, on by default wherever the `otelOidc*` Connect application is set. `chromaEnabled`, `chromaImage`, `chromaMigration`, `chromaMigrationScratchSize`, `chromaMigrationTimeoutMinutes`, `chromaStorageSize`, `qdrantEnabled` and `vectorBackend` are retired: a stack that still sets one fails the plan with the keys to `pulumi config rm` |
| `qdrantImage` | `qdrant/qdrant:v1.19.2` | Pinned. Self-hosted Qdrant upgrades one minor at a time and a snapshot restores only into the same or the next minor; diff `data/qdrant.ts` against `qdrant-helm` on each minor |
| `qdrantReplicas` | `3` | Peers, one per node (required anti-affinity once `nodeGroupData` is set). `3` keeps Raft quorum through one failure, runs in cluster mode with `ENFORCE_INTERNAL_AUTH`, and hands the backend `QDRANT_SHARD_NUMBER=6` / `QDRANT_REPLICATION_FACTOR=2` for the collections it creates; `1` runs without cluster mode, for small stacks; `2` is refused. Going from 1 to 3 later turns cluster mode on over existing storage: plan it as a migration, not a knob |
| `qdrantCpu` / `qdrantMemory` | `4` / `16Gi` | Per peer, request = limit (Guaranteed QoS). OOM during optimisation is the most reported Qdrant failure |
| `qdrantStorageSize` | `100Gi` | Data PVC per peer, on `storageClass`, `Retain`. Size at 2x the data: snapshots are staged on it before upload. Grow by patching the PVC; a smaller value is applied by the deploy's `qdrant-volume-move` Job, which stops every peer and copies its volume ([moving a volume](../../docs/deployment/kubernetes.md#storage--what-it-is-and-isnt)) |
| 🔒 `qdrantApiKey` / 🔒 `qdrantReadOnlyApiKey` | — | REQUIRED, and must differ. In the `qdrant-credentials` Secret (rolls the peers on rotation); the read-write key also reaches the backend tiers as `QDRANT_API_KEY` through `grid-secrets` |
| `qdrantS3AccessKey` / 🔒 `qdrantS3SecretKey` | `grid-qdrant` / — | The snapshot identity: object CRUD on `qdrant-snapshots` and nothing else. The secret is REQUIRED and must differ from every other SeaweedFS secret |
| `qdrantSnapshotSchedule` | `30 1 * * *` | 5-field cron for `qdrant-snapshot`: first `GET /aliases` recorded as `aliases/aliases-<timestamp>.json` (aliases are in no snapshot), then every collection snapshotted on every peer (a collection snapshot holds that peer's shards only) and uploaded to `qdrant-snapshots`. Restoring from them: the runbook |
| `qdrantSnapshotRetentionDays` | `7` | The same CronJob deletes snapshots and alias records older than this, by the timestamp in their names: through Qdrant for each collection, then, after a run in which every snapshot succeeded, every `*.snapshot` key in the bucket, so a dropped collection's snapshots go too. Prod sets `2`: Velero keeps 30 nightly copies of the qdrant volumes |
| `qdrantQuotaMemoryPercent` / `qdrantQuotaDiskPercent` | `90` / `85` | Qdrant's quotas: above either share of the memory limit or of the data volume, a peer refuses writes with HTTP 507 and reports `quota_exceeded{resource}` (the alert `QdrantQuotaExceeded`), instead of an OOM kill or a full disk. Whole percentages 1-99. They seed the quota manager on a cluster's first start only; on a running cluster change them with `PUT /quotas` too (the runbook's "Quotas") |
| 🔒 `qdrantAltApiKey` | — | Unset outside a key rotation. While set, every peer also accepts it as a read-write key, on the API and on p2p, so `qdrantApiKey` can be rotated in three deploys without a refused write (the runbook's "Rotate the API key"). Its arrival and its removal each roll the peers. Must differ from `qdrantReadOnlyApiKey` |
| `qdrantLowMemoryMode` | — | `no_resident` or `no_populate`: Qdrant's `storage.low_memory_mode` on every peer, to get one that OOMs while loading its segments back up (the runbook's "OOM crash loop"). Recovery only: remove it once the peer is up. Anything else is refused, because Qdrant refuses it at start |
| `qdrantDashboardEnabled` | `true` | Qdrant's built-in web dashboard on a public host: an `https-qdrant` listener (certificate `grid-qdrant-tls`), its DNS record under `dnsEnabled`, the `grid-qdrant-dashboard` HTTPRoute to `qdrant:6333`, the `grid-qdrant-dashboard-auth` SecurityPolicy (the platform Connect application of `otelOidc*`, operator permission only, no analysts), the `qdrant-dashboard-oidc` Secret and the `allow-edge-to-qdrant-dashboard` NetworkPolicy (edge to 6333 only). Off, none of these exist. On by default only where the three `otelOidc*` keys are set: without them the route is skipped with a warning, and an explicit `true` fails the plan instead. `false` keeps it off. The route strips `Authorization` and `Cookie`, so no WorkOS token reaches Qdrant, and injects no Qdrant key: the operator pastes one into the dashboard. The WorkOS redirect URI it needs first, which key to paste, and the port-forward when it is off: the runbook's "Dashboard" |
| `qdrantDashboardDomain` | `qdrant.<baseDomain>` | Its public host. Register `https://<host>/oauth2/callback` as a redirect URI on the **same** WorkOS Connect application as Langfuse before turning the flag on |
| **Gotenberg (office → PDF, ADR-0070)** | | |
| `gotenbergEnabled` | `true` | Office → PDF converter. Required for indexing Word, presentation, `.xls` and `.ods` files, which the backend reads only from the PDF (ADR-0071). `false` drops the workload and the file service's `GOTENBERG_URL`: those files are then marked failed with a retryable reason, and `.xlsx`/`.xlsm` index without preview or thumbnail. With `networkPolicies` on it admits the file service alone and has no egress (`gotenberg-files-only`); its flags refuse LibreOffice's outbound fetches either way. Drains a conversion in flight for up to 120s on a rollout |
| `gotenbergReplicas` | `ceil((filesReplicas × FILES_CONVERTING_AT_ONCE + filesBulkMaxReplicas × 1) / 2)` (2 by default) | Converter replicas. A replica is sized for 2 conversions (one running, one ready behind it, `GOTENBERG_SLOTS_PER_REPLICA`), so its capacity is twice this, and the file service's ceiling (`filesReplicas × FILES_CONVERTING_AT_ONCE` plus the bulk pool's one per pod at its ceiling, `renditionCeiling`) may not exceed it (`gotenberg.spec.ts` holds both stacks to it). Unset, it follows the file service; raise `filesReplicas` or `filesBulkMaxReplicas` past it and the converter must follow, or conversions queue inside it and run out their API timeout |
| `gotenbergImage` | `<imageRegistry>/gotenberg:<imageTag>` | A full image reference instead of the commit's own build; the staging deploy sets it to the digest it resolved. The image is `deploy/gotenberg/Dockerfile`: the stock LibreOffice-only `gotenberg/gotenberg:8.x-libreoffice`, pinned by digest, with the brand default's faces installed so Office previews show General Sans. No Chromium, so no HTML/URL → PDF routes; the container args are 8.x flag names, and an unknown flag (any `--chromium-*` on this variant) stops it at boot. Compose builds the same Dockerfile (`gotenberg.spec.ts` checks). It is private like the other images and pulled with the registry pull Secret: the first CI push creates the GHCR package `gotenberg`, which the pull account must be able to read, as for `code-runner` ([runbook §1](../../docs/deployment/code-runner-runbook.md#1-the-image-exists-and-the-cluster-may-pull-it)) |
| **Geocoder (address search, ADR-0151, ADR-0159)** | | |
| `geocoderUrl` | _(empty: off)_ | The [Photon](https://github.com/komoot/photon) instance behind the project dialog's address search, passed to the frontend alone as `GEOCODER_URL` (the `bff-jobs` pool does not get it). komoot's public instance needs no account; the adapter asks it for the Austrian bounding box and drops every hit outside AT. Nothing runs in the cluster for it: the frontend reaches it over its open HTTPS egress. Empty (the default since ADR-0159: every keystroke goes to the geocoder, and komoot is in no processor register) leaves address search off, and the dialog's address stays a plain text field, stored as unconfirmed; set `https://photon.komoot.io` to opt a stack in; a value that is no http(s) URL fails the plan |
| **Malware scanner (ClamAV, ADR-0157)** | | |
| `malwareScanEnabled` | `false` | clamd and freshclam in a `clamav` Deployment of one (`src/app/clamav.ts`), and `MALWARE_SCAN_URL=tcp://clamav:3310` on the frontend and the `bff-jobs` pool. Off, every scan fails closed (`not-configured`) and nothing that needs a clean scan is filed. Requests 2 GiB of memory; freshclam needs HTTPS egress to `database.clamav.net`. The pod is ready only while its signatures are under 48 hours old. With `networkPolicies` on it admits the frontend and the `bff-jobs` pool alone (`clamav-bff-only`). Its config is `deploy/compose/clamav/{clamd,freshclam}.conf`, shared with Compose |
| `malwareScanImage` | `clamav/clamav:1.5.5@sha256:…` | The official image with its signatures baked in. Refused unless pinned by digest; keep it equal to the Compose pin. `malwareScanUrl` is refused on every stack: the URL is always the stack's own clamd |
| **SeaweedFS (S3)** | | |
| `seaweedfsImage` | `chrislusf/seaweedfs:4.54` | Prod pins 3.80 (storage engine): change it only with a SeaweedFS upgrade plan |
| `seaweedfsStorageSize` | `20Gi` | Object-store volume. Grown to it under `seaweedfsGrowVolume`; under `single`, a smaller value is applied by the deploy's `seaweedfs-volume-move` Job, which stops SeaweedFS and copies its volume |
| `seaweedfsBucket` | `grid-documents` | Documents bucket (auto-created + verified) |
| `seaweedfsAccessKey` / 🔒 **`seaweedfsSecretKey`** | `grid` / — | S3 identity |
| **SeaweedFS topology** (ADR-0043) | | |
| `seaweedfsTopology` | `split` | `single` runs master, volume, filer and S3 gateway as one `weed server` process on one PVC; `split` runs master, volume and filer+gateway as separate StatefulSets, which is what turns capacity into a replica count and lets the filer store live off the disk holding the chunks it decrypts. **Flipping this on a stack that already holds objects is a data migration, not a config change** — the two topologies use different PVCs, so the new cluster comes up empty while the old volumes sit on a claim nothing mounts, and nothing errors. Both stack templates pin `single`; `split` is the default only for stacks that do not exist yet |
| `seaweedfsMasterReplicas` | `1` | Masters in the Raft quorum (`split` only). Rejected unless odd: two voters tolerate no more failures than one and add a way to deadlock, so "adding HA" that way reduces availability. `1` = no HA |
| `seaweedfsVolumeReplicas` | `1` | Volume servers (`split` only). **The capacity knob** — growing the object store is adding a replica, not patching a PVC |
| `seaweedfsFilerReplicas` | `1` | Filer + S3 gateway pods (`split` only). Rejected above `1` while `seaweedfsFilerStore` is `leveldb`: each replica would keep its own namespace on its own PVC, so the same object would exist or not depending on which pod the Service picked |
| `seaweedfsMasterStorageSize` | `1Gi` | PVC for the master's raft log and volume-id sequence. No object data lands here, so it stays small regardless of how big the store grows |
| `seaweedfsFilerStore` | `postgres` | Where the filer keeps the namespace (`split` only). `postgres` gives it a dedicated database and role on the CNPG cluster, so the per-chunk AES keys stop sharing a disk with the ciphertext they open and inherit Postgres' backups; `leveldb` embeds it on the filer's own PVC — fewer moving parts, single replica only, keys back beside the chunks |
| `seaweedfsFilerStorageSize` | `10Gi` | PVC for the filer's `-defaultStoreDir` (`split` only). Larger than the master's default and deliberately its own knob: under `seaweedfsFilerStore=leveldb` this disk holds the metadata entry **and** the per-chunk AES key for every object in the deployment, and a full filer store stops every write. Under `postgres` the namespace lives in Postgres and this claim holds almost nothing — but it is still mounted, so it still has a size. Initial size only, like every `volumeClaimTemplates` value: grow it by patching the PVC |
| 🔒 `seaweedfsFilerDbPassword` | — | Login for the dedicated `seaweedfs_filer` Postgres role. REQUIRED when `seaweedfsTopology=split` and `seaweedfsFilerStore=postgres`; without it the deploy fails at plan time instead of shipping a filer that boots and cannot reach its store |
| `seaweedfsVolumeSizeLimitMB` | `1024` | Cap on one volume file. A volume server derives its writable-slot count from `free / limit`, so SeaweedFS's own `30000` default computes **one** slot on a 20Gi PVC and zero on 10Gi — which surfaces as "No writable volumes and no free volumes left" on every upload. Volumes grow lazily, so a small limit costs nothing. Ceiling `30000` (`weed master` fatals above it) |
| `seaweedfsVolumeMaxCount` | `512` with `seaweedfsPerOrgBuckets`, else `64` | Writable volume slots a volume server will hold open (`-max`). Applies to **both** topologies — `single` hardcoded 8 until staging ran out of them. A bucket is a SeaweedFS COLLECTION and each one needs a writable volume of its own, so with `seaweedfsPerOrgBuckets` on, this number is the ceiling on how many organizations can ever be onboarded. SeaweedFS grows a new collection by up to 7 volumes at once, so 64 slots hold about nine buckets, platform buckets included; the per-organization default is 512 after the tenth failed (2026-10-20), where the app reports „Object storage is unavailable“. Hitting it looks nothing like a capacity problem: `/dir/status` reports `Max:8 Free:0`, the new org's collection shows `writables: null`, and its first write fails with a bare S3 `InternalError` while the disk sits all but empty. Slots are a ceiling, not a reservation — SeaweedFS grows volumes lazily, so raising this costs nothing until the volumes are used |
| `seaweedfsSingleRequestsMemory` / `seaweedfsSingleLimitsMemory` | `256Mi` / `1Gi` | Memory of the `single` topology's one `weed server` process; CPU stays the constant. Prod sets `1Gi` / `4Gi` after 2026-11-02, when eight ingest pods downloading at once took it to 1,062 MB of 1 GiB and it restarted five times in 15 minutes, failing every download in those seconds. A change restarts the only storage server, so apply it in a quiet hour. The split topology sizes each role separately (`DATA_RESOURCES`) |
| `seaweedfsVolumeMinFreeSpace` | `2GiB` | Free space at which a volume server marks all of its volumes read-only. Rejected below one `seaweedfsVolumeSizeLimitMB`: the brake has to engage before a growing volume can hit ENOSPC mid-write, not after. A bare number means *percent* to SeaweedFS and is left unchecked |
| `seaweedfsDefaultReplication` | `000` | Copy placement, `<diffDataCenter><diffRack><sameRack>`. Each volume pod reports its Kubernetes **node** as its rack, so `010` is what actually lands the two copies on two machines. Refused when it asks for more copies than there are volume servers — otherwise volume growth starts failing once the first volume fills, which reads as uploads spontaneously breaking rather than as a config error |
| **SeaweedFS per-organization buckets** (ADR-0043) | | |
| `seaweedfsPerOrgBuckets` | `false` | Put each organization's objects in its own bucket instead of a key prefix inside the shared one: erasing a tenant becomes one `DeleteBucket` rather than a paginated sweep that can half-finish, a key-construction bug stops crossing tenants, and usage becomes readable per tenant at the storage layer. Not a cutover — the bucket is recorded on each document row (`documents.storage_bucket`, NULL = the shared bucket), so turning it on changes where the *next* object goes and moves nothing. Reaches the **frontend only** as `SEAWEED_PER_ORG_BUCKETS` — the purger reads the buckets its documents recorded rather than deriving them, so it needs neither the flag nor the naming rule |
| `seaweedfsTenantBucketPrefix` | `grid-org-` | Leading segment of every tenant bucket name — and the string the tenant grants are wildcarded on (`Read:<prefix>*`), matched by plain string prefix. Refused when it is also a prefix of a platform bucket: `grid-` would hand `grid-documents` **and** `grid-pg-backups`, the Postgres PITR archive, to every identity holding a tenant scope. Must be lowercase alphanumeric/hyphen, ≤32 chars, ending in `-`. Reaches the **frontend only** as `SEAWEED_TENANT_BUCKET_PREFIX` (see above) |
| `seaweedfsTenantAdminAccessKey` / 🔒 `seaweedfsTenantAdminSecretKey` | `grid-tenant-admin` / — | The one identity scoped `Admin:<prefix>*`, i.e. the only one that can create or drop a tenant bucket. Separate from the object credential because SeaweedFS's `Admin:<bucket>` authorises CreateBucket and DeleteBucket together and cannot express one without the other — a distinct key is the only way to keep "drop a tenant" off the request path, and it is why the purger never receives it. The secret is REQUIRED when `seaweedfsPerOrgBuckets` is `true` |
| **Agent (backend web tier)** | | |
| `cpuRequestScale` | `1` (dev and prod: `0.25`) | Multiplies every container CPU **request** the program sets (`cpuRequest`/`scaledCpuRequest` in `src/config/cpu-requests.ts`), rounded up to a whole millicore, never below 10m. CPU limits and all memory stay as set; CPU HPA/KEDA targets are divided by it, so a tier scales out at the same absolute CPU. Above 0, at most 1. Dev sets 0.25: idle staging requested its four 4-vCPU app nodes full and no rolling update's surge pod fit (2026-11-18). Prod since 2026-12-15: it reserved 36.5 vCPU and used about 1, and the reservations, not the use, kept ten nodes up. `index-cpu-requests.spec.ts` holds prod's render to a snapshot and fails on any request set without the helper |
| `backendRequestsCpu/Memory`, `backendLimitsCpu/Memory` | 1 / 2Gi / 4 / 8Gi | Vertical scaling (prod: 1400m CPU) |
| `backendMaxActiveJobsPerOrg` | 3 | Research jobs one organization runs at once (0 = off). It is the workers' claim cap: a job over it waits in the queue (ADR-0079), it is not refused |
| `backendMaxQueuedJobsPerOrg` | `50` | `db` execution: research jobs one organisation may have waiting (`MAX_QUEUED_JOBS_PER_ORG`), the only 429 left. 0 = off |
| `backendConfigFile` | `config_oib_openrouter.yml` | Baked backend config path |
| `backendReplicas` | `2` | Chat replicas. The floor once the chat tier autoscales |
| `chatAffinity` | `true` | `CHAT_AFFINITY` (ADR-0080): the gateway pins a conversation to a replica by hash (the replica count is then static). `false` sends sockets to the `aiq-agent` Service and lets the conversation bus decide per turn; needs `conversationBus`. Prod keeps `true` until the cross-replica path is validated on dev |
| `backendMaxReplicas` | `3` | Ceiling KEDA scales the chat tier to. Used only with `chatAffinity: false` and a ceiling above `backendReplicas`; prod pins `1` |
| `backendTurnsPerReplica` | `8` | Fleet-wide running chat turns per replica that the KEDA `metrics-api` trigger aims for (`GET /v1/internal/chat-occupancy`) |
| `backendCpuTargetPercent` | `70` | CPU utilisation (% of requests) of the KEDA `cpu` trigger beside it |
| `backendDrainSeconds` | `20` with `chatAffinity: true`, `2730` with it off | `CHAT_DRAIN_SECONDS`: how long a terminating replica waits for its turns. The pod grace period is this plus 10 s of endpoint drain and 60 s of slack, so the autoscaled value covers the longest chat turn (`CHAT_TURN_DEADLINE_SECONDS`, 2700). Floor 10 |
| **Research execution** | | |
| `conversationBus` | `true` | Dragonfly pub/sub chat bus (ADR-0028) |
| 🔒 `jobPayloadKek` | — | REQUIRED for db mode (encrypts job payloads at rest) |
| `allowPlaintextJobPayloads` | `false` | Dev-only escape hatch for the KEK requirement |
| `agentWorkerRequestsCpu/Memory`, `agentWorkerLimitsCpu/Memory` | 375m / 2Gi / 4 / 8Gi | Worker sizing |
| `agentWorkerMinReplicas` / `agentWorkerMaxReplicas` | 1 / 8 | KEDA bounds for the worker tier, which scales on the `research-run` backlog in Hatchet (not CPU). 0 lets it idle while nothing waits; dev sets 0 |
| `agentWorkerConcurrency` | `1` | Jobs per worker process; KEDA asks for one replica per this many open jobs |
| `agentWorkerDrainSeconds` | `600` | Seconds a terminating worker may spend finishing the research runs it holds (the Hatchet SDK waits for them on SIGTERM; no env variable carries it); the grace period is this plus 30 s. A run still going when it ends is a lost worker's, which Hatchet assigns again, so the budget decides how much work a deploy repeats. Costs deploy latency — workers roll one at a time. Floor 30 |
| **The api tier** (ADR-0082): `api`, every backend HTTP route but the chat socket, which `BACKEND_URL` names | | |
| `apiMinReplicas` / `apiMaxReplicas` | 2 / 4 (prod 1 / 3, dev 1 / 2) | Bounds of its CPU HPA. A ceiling below the floor fails the plan |
| `apiHpaCpuTargetPercent` | `40` | HPA target average CPU, as a percentage of requests (`apiRequestsCpu`): 40% of 875m scales out at 350m a pod. Change it with the request, so that number holds (`index-cpu-requests.spec.ts`) |
| `apiRequestsCpu/Memory`, `apiLimitsCpu/Memory` | 875m / 1536Mi / 2 / 6Gi | Sizing |
| **Folder-cards worker, BFF pool and KEDA** (ADR-0079, ADR-0150) | | |
| `folderCardsWorkerMinReplicas` / `folderCardsWorkerMaxReplicas` | 1 / 2 | KEDA bounds for the `folder-cards-worker` tier, which scales on the `folder-cards-build` backlog in Hatchet. The floor must be at least 1, or the plan fails: it is the only worker of the `folder-cards-sweep` and `folder-cards-reconcile` crons, and a cron adds nothing to that backlog |
| `folderCardsWorkerRequestsCpu/Memory`, `folderCardsWorkerLimitsCpu/Memory` | 250m / 1Gi / 1 / 2Gi | Sizing |
| `folderCardsWorkerConcurrency` / `folderCardsWorkerDrainSeconds` | 2 / 180 | `FOLDER_CARDS_WORKER_SLOTS`: collections one worker builds cards for at once (also KEDA's runs-per-replica target) / SIGTERM budget; the grace period is the drain plus 30 s |
| `bffJobsEnabled` | `true` | Must stay `true`: `false` fails the plan. The `bff-jobs` pool runs project reindex, failed-ingestion rescan, IFC extraction, Office → PDF rendition, and the scheduling crons (every scheduled automation's fire and every maintenance sweep), which no other worker runs |
| `bffJobsRequestsCpu/Memory`, `bffJobsLimitsCpu/Memory` | 250m / 512Mi / 1 / 2Gi | Sizing. The limit is double a frontend pod's because an IFC model is parsed in the pod, several times its own size in memory, `bffJobsConcurrency` of them at once |
| `bffJobsMinReplicas` / `bffJobsMaxReplicas` | 1 / 4 | KEDA bounds for the `bff-jobs` pool, which scales on the `bff-job` backlog in Hatchet. The floor must be at least 1, or the plan fails: a cron adds nothing to that backlog, so at zero no automation fires and no sweep runs |
| `bffJobsConcurrency` / `bffJobsDrainSeconds` | 2 / 60 | Jobs per pod (also KEDA's target) / SIGTERM budget; the grace period is the drain plus 30 s |
| `bffJobsMaxPerOrg` | `0` | Most jobs one organisation may run fleet-wide at once; 0 = no cap (the claim is fair regardless) |
| `installKeda` | `true` | Install KEDA (chart pinned in `src/platform/keda.ts`, the release the plan's CRDs are validated against). `false` when the cluster already runs one, which must then be the same release |
| **Provider budget** (ADR-0076, ADR-0081) | | |
| `providerLimitCeiling` / `providerModelLimitCeiling` | 128 / 32 | `PROVIDER_LIMIT_CEILING` / `PROVIDER_MODEL_LIMIT_CEILING`: model calls in flight fleet-wide, all models together and any one model; where the adaptive limiter starts and what it recovers to |
| **Frontend** | | |
| `frontendRequestsCpu/Memory`, `frontendLimitsCpu/Memory` | 925m / 512Mi / 1 / 1536Mi | Sizing |
| `frontendMinReplicas` / `frontendMaxReplicas` | 2 / 6 | HPA bounds |
| `frontendHpaCpuTargetPercent` | `38` | HPA target: 38% of 925m scales out at 350m a pod. Change it with the request, so that number holds (`index-cpu-requests.spec.ts`) |
| **Web (the public website, apps/website)** | | |
| `webRequestsCpu/Memory`, `webLimitsCpu/Memory` | 50m / 128Mi / 250m / 256Mi | Sizing — static-first Astro site, near-idle CPU |
| `webMinReplicas` / `webMaxReplicas` | 2 / 4 | HPA bounds |
| `webHpaCpuTargetPercent` | `70` | HPA target |
| **LLM / models** | | |
| 🔒 **`openrouterApiKey`** / 🔒 **`tavilyApiKey`** | — | Provider keys |
| 🔒 `openrouterChatKey` / 🔒 `openrouterResearchKey` / 🔒 `openrouterIngestKey` | `openrouterApiKey` | One OpenRouter key per workload, each with its own credit limit in OpenRouter: chat, api and the frontend; the agent-worker; the file service and the folder-cards worker. Each pod gets only its own, as `OPENROUTER_API_KEY` (and `EMBED_API_KEY`, `VLM_API_KEY`). Runbook: `docs/deployment/kubernetes.md` §6.3e |
| `pgBackupEndpoint` / `pgBackupBucket` / `pgBackupAccessKey` / 🔒 `pgBackupSecretKey` | in-cluster SeaweedFS, `grid-pg-backups` | The app cluster's PITR archive. An external endpoint needs its own key pair; on `prod`, once any off-cluster backup endpoint is set, the in-cluster SeaweedFS is refused. Runbook: `docs/deployment/kubernetes.md`, "Moving the app archive off-cluster" |
| `embedModel` / `embedBaseUrl` | text-embedding-3-large / OpenRouter | Embeddings |
| `vlmModel` / `vlmBaseUrl` | gpt-6-luna / OpenRouter | Vision model |
| **Auth / platform** | | |
| `requireAuth` | `true` | WorkOS AuthKit enforcement |
| **`workosClientId`** / 🔒 `workosApiKey` / 🔒 `workosCookiePassword` | — | WorkOS |
| `platformOwnerEmails` / `platformOrgExternalId` | — / `grid-platform` | Platform tier |
| `disableSelfServeOrgs` | `false` | Tenancy toggle |
| *(feature flags)* | — | No stack keys. Every feature is a WorkOS flag per organization (`apps/workspace/bff/authz/feature-flags.ts`), read from the WorkOS environment `requireAuth` signs in against. The retired keys `enforceFeatureFlags`, `skillsEnabled`, `collaborationEnabled`, `mailImportEnabled`, `agentAuthoredDocumentsEnabled`, `ifcModelsEnabled` and `memoryReflectionEnabled` are ignored |
| `auditLogsEnabled` | `false` | WorkOS audit-log emission from the frontend (`AUDIT_LOGS_ENABLED`) — default OFF |
| `byokSecretBackend` / 🔒 `byokLocalKek` | — | BYOK backends |
| `allowAgentOrgMemory` | `false` | Org-memory write path |
| 🔒 **`gridInternalApiToken`** / 🔒 **`gridAdminToken`** | — | Cross-service tokens |
| **Agent Skills & Jobs** (the `skills` flag decides whether they exist) | | |
| `skillMinIntervalMinutes` | `15` | Floor on how often a job may be scheduled to fire |
| **Storage alerts** (ADR-0042) | | |
| `storageAlertsEnabled` | `true` | Creates the hourly `storage-alerts` CronJob, which calls `POST /api/internal/storage/alerts`. Default-**on**: the quota already refuses the upload that crosses it, so without the alert the first person to learn about the limit is whoever breaks mid-task. An org with no quota is skipped, so on a deployment that sets none the sweep emits nothing |
| `storageAlertThresholdPercent` | `80` | Share of quota at which an organization is warned. Reaches the frontend as `STORAGE_ALERT_THRESHOLD_PERCENT`. Escalation at 90% and 100% is automatic. **Rejected at load time** if outside `(0, 100]` — the BFF would clamp it back to 80, which is right at runtime and wrong at deploy time, where somebody is present to read the error |
| `storageAlertSchedule` | `0 * * * *` | 5-field cron for the sweep. Hourly because the condition changes on the timescale of an ingest and a live alert suppresses re-emission, so a shorter period costs queries without telling anyone anything new |
| **Vector maintenance** | | |
| `vectorReconcileEnabled` | `true` | Creates the `vector-reconcile` CronJob, which calls `POST /api/internal/maintenance/reconcile-vectors`: the same pass a platform owner can start from Platform → Search index maintenance: every document of every organization is declared to the file service again from its rows, so a declaration a request failed to make (a rename, a move, the bin, a restore, a licence hold) is made. Default-**on**: what it repairs is invisible in the product, so nobody knows to start the manual run |
| `vectorReconcileSchedule` | `0 3 * * *` | 5-field cron for the pass. Nightly, 03:00 UTC. A declaration that already agrees changes nothing in the file service, and a missed one stays wrong until the next run, so a document is out of step with its row for a day at most, at the cost of one declaring call per 500 documents |
| **Observability** (ADR-0029) | | |
| `observabilityEnabled` | `true` | Feature flag for the OTel Collector. Deployed when the flag is on **AND** something consumes it: Langfuse, `posthogLogsEnabled`, `posthogMetricsEnabled` or `posthogTracesEnabled`. With no consumer `preview` warns and nothing is provisioned, including the producers' OTLP env. The Aspire dashboard and err2issue it used to feed are retired; their keys (`otelPrimaryApiKey`, `otelDomain`, `dashboardImage`, `dashboardMaxLogCount`, `dashboardMaxTraceCount`, and every `err2issue*` and `feedbackIssues*` key) are ignored and can be deleted from the stack file |
| **`otelOidcIssuer`** | — | Issuer of the platform WorkOS **Connect** application (the environment's AuthKit domain, `https://<tenant>.authkit.app`). Read by Langfuse alone now, which is deployed only when all three `otelOidc*` keys are set |
| **`otelOidcClientId`** | — | Client id of that Connect application (confidential client) |
| 🔒 `otelOidcClientSecret` | — | Its client secret. The Gateway SecurityPolicy exchanges the code with `client_secret_basic`, so a public/PKCE-only client cannot be used |
| `collectorImage` | digest-pinned `otel/opentelemetry-collector-contrib@sha256:…` (0.167.0) | OTel Collector image (single OTLP ingestion point); override only for a deliberate upgrade |
| **Langfuse** (ADR-0044) — durable LLM observability, self-hosted **free/OSS** build. No licence key is set anywhere; the visible cost is that data-retention policies are an Enterprise feature, so trace data never expires and `clickhouseStorageSize` is a number to watch (the server's own system logs self-clean after 14 days). Full operator guide: [`docs/deployment/kubernetes.md` §9b](../../docs/deployment/kubernetes.md) | | |
| `langfuseEnabled` | `true` | Feature flag. Deployed only when the flag is on **AND** every 🔒 key below is set **AND** `observabilityEnabled` is not `false` **AND** the `otelOidc*` Connect application is set (its UI signs in against it) — Langfuse has no receiver of its own, the collector feeds it, and Langfuse is what brings the collector up on a stack with no dashboard. Otherwise `preview` warns naming what is missing and nothing is provisioned (no workloads, no `https-langfuse` listener, no collector exporter, no identity attributes). Default-**on**, so setting the 🔒 keys is all a stack needs; set the flag to `false` to opt out of four workloads and a PVC that grows |
| `langfuseDomain` | `langfuse.<baseDomain>` | Public host. Register `https://<host>/oauth2/callback` as a redirect URI on the **same** WorkOS Connect application as `otelOidc*` — not a second one |
| 🔒 `langfuseEncryptionKey` | — | `ENCRYPTION_KEY`. **64 HEX characters** — the only secret here that is not base64. `openssl rand -hex 32`. Rejected at load time otherwise, because Langfuse's own failure is a crash loop that never names the variable |
| 🔒 `langfusePublicKey` / `langfuseSecretKey` | — | Project API keys, pre-seeded by headless init so the collector has a working ingestion credential in the same `pulumi up`. Prefixes `pk-lf-` / `sk-lf-` are validated at load time — Langfuse validates them too, later and less helpfully |
| 🔒 `langfuseSalt` | — | `SALT`, hashes stored API keys. Rotating it invalidates every key including the collector's |
| 🔒 `langfuseNextAuthSecret` | — | Signs the Langfuse session cookie |
| 🔒 `langfuseDbPassword` | — | Login for the dedicated `langfuse_app` Postgres role, which owns the `langfuse` database and nothing else (it runs its own Prisma migrations, so it holds DDL rights) |
| 🔒 `langfuseClickhousePassword` | — | ClickHouse login. **URL-safe characters only** (`A-Za-z0-9._~-`), enforced at load time: Langfuse's ClickHouse migrator interpolates it into a connection-string query parameter with no encoding, so the house `openssl rand -base64 32` — which always ends in `=` — corrupts the URL and crash-loops langfuse-web on the migration. Use `openssl rand -hex 32` |
| 🔒 `langfuseQueuePassword` | — | `requirepass` for the ingestion queue. **Must differ** from `dragonflyPassword` and `rateLimitStorePassword` (refused at load time): every app pod holds the cache URL, and a shared password would let anything reading one pod's env drain the queue |
| 🔒 `langfuseS3SecretKey` | — | Secret for the `grid-langfuse` S3 identity, scoped to the `langfuse` bucket alone. **Must differ** from every other SeaweedFS secret (refused at load time) — SeaweedFS authenticates by key, so sharing one confers that identity's wider bucket scope |
| `langfuseS3AccessKey` | `grid-langfuse` | Its access key. An identity NAME, so it must match the entry in `s3.json` — hence a default |
| 🔒 `langfuseInitUserPassword` | — | Break-glass Langfuse account created at headless init, for when SSO itself is what is broken. A real credential behind the edge gate, not a placeholder |
| `langfuseInitUserEmail` | `letsEncryptEmail` | That account's email |
| `langfuseOrgId` / `langfuseProjectId` | `grid` / `grid-oib` | Headless-init identifiers. Deliberately not derived from the hostname: headless init matches on them, so a value that moved with the domain would create a SECOND project and orphan every stored trace |
| `langfuseDefaultRole` | `VIEWER` | Role a NEW Langfuse user gets in `langfuseOrgId` / `langfuseProjectId` on first SSO sign-in (`LANGFUSE_DEFAULT_ORG_ROLE` and `_PROJECT_ROLE`). `OWNER`, `ADMIN`, `MEMBER`, `VIEWER` or `NONE`, refused at load time otherwise, because Langfuse refuses to start on an unknown one. `NONE` joins the org with no access and no project. Applied only when an account is created or first linked, so a promotion made in the Langfuse UI is never reverted. See kubernetes.md §9b, "Giving analysts read-only access" |
| `langfuseWebImage` / `langfuseWorkerImage` | digest-pinned `ghcr.io/langfuse/langfuse{,-worker}@sha256:…` (4.96.0) | Two keys because upstream publishes two images — but they **must be the same version**, and digests are opaque so nothing can check it. Bump together. Both are scanned by the trivy `image-scan` job |
| `clickhouseImage` | digest-pinned `clickhouse/clickhouse-server@sha256:…` (26.8 LTS) | Single-node analytical store. Langfuse v4 needs 25.12 or newer. `CLICKHOUSE_CLUSTER_ENABLED=false` makes the migrator emit plain `MergeTree`, so growing to a real cluster is a migration, not a replica count |
| `clickhouseStorageSize` | `50Gi` | The trace store is the tier's unbounded resource — see the retention note above. The server's own system logs are TTL-bounded at 14 days (`system-log-ttl.xml` in `src/data/clickhouse.ts`) and cannot fill the disk the way `system.trace_log` did on dev in August 2026. Growing the PVC is a PVC patch (`volumeClaimTemplates` is immutable and `ignoreChanges`d); a smaller value is applied by the deploy's `clickhouse-volume-move` Job, which stops ClickHouse and copies its volume |
| `langfuseV4HistoricBackfill` | `false` | Rewrite historic traces into v4's tables. Needs about three times the current ClickHouse disk as headroom |
| `langfuseQueueMaxmemory` / `langfuseQueueMemoryLimit` | `512mb` / `1Gi` | Ingestion-queue dataset cap and pod memory limit. Eviction is OFF, so "full" means ingestion stops (loudly) rather than oldest-drops (silently) |
| **The website's CMS** (ADR-0155) — Payload in namespace `cms`: the `cms` Deployment (one replica, `Recreate`; image `cms`, built by CI from `apps/cms`; read-only root; migrations and provisioning on start), the `cms-pg` CloudNativePG cluster, the `cms-files` bucket and `cms` S3 identity, the `https-cms` listener and the `cms` HTTPRoute, the namespace's NetworkPolicies plus two in the app namespace (to SeaweedFS's S3 port and to the website), and the website's `web-cms` Secret and `CMS_*` env. Off by default | | |
| `cmsEnabled` | `false` | Deploy the CMS. Takes effect only with `networkPolicies` on; otherwise the plan warns and deploys none of it |
| `cmsDomain` | `cms.<baseDomain>` | The admin panel, the REST API and the MCP server (`/api/mcp`) |
| `cmsImage` | `<imageRegistry>/cms:<imageTag>` | A full image reference instead of the commit's own build: a rollback or a hotfix of the CMS alone |
| `cmsCpu` / `cmsMemory` | `1` / `1Gi` | The CMS's limits; memory requested at its limit, CPU at 250m |
| `cmsPgInstances` / `cmsPgStorageSize` | `1` / `5Gi` | `cms-pg`'s instances and volume |
| 🔒 `cmsSecret` / `cmsAdminPassword` / `cmsPgPassword` / `cmsS3SecretKey` / `cmsWebsiteApiKey` / `cmsSocialHandoffApiKey` / `cmsRevalidateToken` / `cmsPreviewSecret` | HMACs of `pgAppPassword` | Each defaults to its own one-way HMAC, so the CMS needs no new secret; set one to rotate it alone. `cmsAdminEmail` defaults to `letsEncryptEmail` |
| `cmsPgBackupsEnabled` / `cmsPgBackupEndpoint` / `cmsPgBackupAccessKey` / 🔒 `cmsPgBackupSecretKey` / `cmsPgBackupBucket` / `cmsPgBackupRetention` / `cmsPgBackupSchedule` / `cmsPgBackupEncryption` | `false` / — / — / — / `cms-pg-backups` / `30d` / `0 15 2 * * *` / unset | `cms-pg`'s PITR archive, to object storage outside the cluster, as the `backgroundWorkPg*` keys. Turn it on before the first post is written there |
| **The website's forms** (`apps/website`, contact and demo): the `web-mail` Secret and the website's `SMTP_*` / `ATTIO_API_KEY` env. Unset, both forms hand off to the visitor's mail program | | |
| `websiteSmtpUser` / 🔒 `websiteSmtpPassword` | unset | The Google Workspace user the forms send through `smtp.gmail.com`, and its app password. Set both or neither; on `dev` and `prod` in the stack's ESC environment (`pulumi env set $ESC pulumiConfig.grid-oib:websiteSmtpPassword … --secret`). The user must be allowed to send as the site's contact address (Gmail, "Send mail as"), or Gmail rewrites the confirmation's sender |
| 🔒 `attioApiKey` | unset | An Attio API key with write access to people and notes: each enquiry upserts the person by email and attaches the enquiry as a note |
| **The code runner** (`apps/code-runner`): the `code-runner` Deployment, Service, PDB and KEDA ScaledObject behind the agent's `execute` tool, and the `code-runner-agent-only` NetworkPolicy. Image `code-runner`, built by CI from `apps/code-runner`. Off by default | | |
| `codeRunnerEnabled` | `false` | Deploy the runner and set `CODE_RUNNER_URL` on the chat tier, `agent-worker` and `frontend` (the MCP door's `script-run`) |
| `codeRunnerImage` | `<imageRegistry>/code-runner:<imageTag>` | A full image reference instead of the commit's own build; the staging deploy sets it to the ref it resolved |
| `codeRunnerMinReplicas` / `codeRunnerMaxReplicas` | `2` / `10` | The ScaledObject's bounds |
| `codeRunnerCpuTargetPercent` | `70` | CPU utilisation the ScaledObject scales on (CPU only: an idle pod already holds more than its memory request would allow a memory trigger) |
| `browserRendererEnabled` | `false` | Needs `codeRunnerEnabled`. Deploy the `browser-renderer` Deployment (headless Chromium, `apps/browser-renderer`), Service, KEDA ScaledObject and the `browser-renderer-code-runner-only` NetworkPolicy (ingress from `code-runner` only, no egress), open the runner's egress to it, and set `BROWSER_RENDERER_ADDR` on the runner. No PDB. The container is the browser's sandbox: `RuntimeDefault` seccomp, no capabilities, read-only root, and Chromium runs `--no-sandbox` ([runbook](../../docs/deployment/code-runner-runbook.md#the-browser-puppeteer-in-a-run)) |
| `browserRendererImage` | `<imageRegistry>/browser-renderer:<imageTag>` | A full image reference instead of the commit's own build; the staging deploy sets it to the ref it resolved |
| `browserRendererMinReplicas` / `browserRendererMaxReplicas` | `1` / `3` | The ScaledObject's bounds |
| `browserRendererSessionsPerPod` | `2` | Browsers one pod runs at once; the next run is answered `busy` |
| `browserRendererCpuTargetPercent` / `browserRendererMemoryTargetPercent` | `70` / `80` | Utilisation the ScaledObject scales on |
| `filesImage` | `<imageRegistry>/files:<imageTag>` | A full image reference instead of the commit's own build; the staging deploy sets it to the ref it resolved |
| `filesReplicas` | `2` | Pods of the file service (`apps/files`), which every stack runs: its Deployment, Service, PDB and the `files-callers-only` NetworkPolicy (ingress from `frontend`, `bff-jobs`, `purger`, `chat`, `api`, `agent-worker`, `folder-cards-worker` on 8700) and the `files-egress` NetworkPolicy, which lets its pods reach DNS, its database, SeaweedFS, Qdrant, Dragonfly, the frontend, `api`, Gotenberg and Langfuse in the cluster and public addresses on 443 for the model providers, and nothing else. Its destinations are the table in `src/app/files-egress.ts`; `files.spec.ts` holds each to a row of the data-flow register (`configs/subprocessors/`) and every address `filesEnv` gives the pod to a destination, so a new host needs a register row first. Not by FQDN: an office's own key may name any public HTTPS host, which the service itself checks (`BYOK_ALLOW_PRIVATE_BASE_URLS`). Those tiers get its address as `FILES_URL` (`src/app/files-address.ts`). It connects to the app database directly as its owner and migrates its schema `files` at start; each replica and one surge replica count its pool of 5 (`FILES_DB_CONNECTIONS`) in the Postgres budget (`src/config/pg-connection-budget.ts`) |
| `filesAtOnce` | `8` | Files one pod works on at once (`FILES_AT_ONCE`), and the bulk backlog per `files-bulk` pod KEDA scales to |
| `filesBulkMaxReplicas` | `0` (prod `6`, dev `2`) | Ceiling of the file service's bulk pool, `files-bulk` (§6.3d of `docs/deployment/kubernetes.md`). Above 0 it deploys the pool on `nodeGroupBatch` with `FILES_CLAIMS=bulk`, a KEDA ScaledObject from 0 on the bulk backlog in `files.document`, the grants Job that lets `keda_scaler` read it, and the `allow-keda-to-postgres` NetworkPolicy; `files` then claims `interactive` alone. Each pod and one surge pod count a pool of 4 in the Postgres budget and one conversion in Gotenberg's ceiling, which is what bounds it: prod stands at 187 of 200 connections with 6. 0 turns the pool off and `files` claims every read |
| **CI runners** (ADR-0184): actions-runner-controller and one runner scale set for CI jobs, in `arc-systems` and `arc-runners`. Dev stack only; while the repository is public, only with approval required for every outside contributor's workflow run. Off by default | | |
| `ciRunnersEnabled` | `false` | Install the controller, the scale set, its NetworkPolicy and the `ci-runner` PriorityClass. On, it needs `networkPolicies`, the three GitHub App keys and a digest-pinned `ciRunnersImage`, or the plan fails naming the missing one |
| `ciRunnersImage` | — | `ghcr.io/archos-at/ci-runner@sha256:…`, built from `deploy/ci-runner` by the `CI runner image` workflow; a tag is refused |
| `ciRunnersGithubAppId` / `ciRunnersGithubAppInstallationId` / 🔒 `ciRunnersGithubAppPrivateKey` | — | The GitHub App the controller registers runners with: Actions and Administration read/write on this repository. The key goes into a Secret of its own, not the Helm release's values |
| `ciRunnersGithubConfigUrl` | `https://github.com/archos-at/archos` | Where the scale set registers |
| `ciRunnersScaleSetName` | `dev-cluster` | The `runs-on` label, and the value of the repository variable `CI_RUNNER` |
| `ciRunnersMinRunners` / `ciRunnersMaxRunners` | `0` / `3` | Idle runners cost a pod each; at zero a job waits for one to start. `dev` sets 6: at 3, a full run took 29.5 minutes on 2026-11-25, and staging's nodes had room for 6 by request. `dev` keeps 2 warm: a cold runner held each wave of jobs 0.3 to 1.6 minutes (2026-11-30). `dev` allows 12 since 2026-12-01: with the setup fixed, jobs ran 1 to 3 minutes and waited up to 11 for one of six runners; a runner the nodes have no room for stays Pending at the lowest priority and takes no job |
| `ciRunnersRequestsCpu/Memory`, `ciRunnersLimitsCpu/Memory` | 250m / 4Gi / 3 / 7Gi | Per runner; the CPU request is scaled by `cpuRequestScale` like every other. The CPU limit is also pytest's worker count (`PYTEST_XDIST_AUTO_NUM_WORKERS`), since `-n logical` counts the node's CPUs |
| `ciRunnersScratchStorageClass` / `ciRunnersScratchSize` | `storageClass` / `15Gi` | Each runner's ephemeral volume for the checkout, caches and `/tmp`, off the node's disk |
| `ciRunnersNodeGroup` | (unset) | A worker group for the runners alone. Unset, they share staging's nodes at the lowest priority |
| **Platform MCP gateway** (ADR-0154): agentgateway behind Envoy, where platform staff's agents reach in-cluster MCP servers signed in with WorkOS. Runbook: [`docs/deployment/platform-mcp-gateway.md`](../../docs/deployment/platform-mcp-gateway.md) | | |
| `mcpGatewayEnabled` | `false` | The `https-platform-mcp` listener (certificate `platform-mcp-tls`), its DNS record under `dnsEnabled`, the `platform-mcp-gateway` HTTPRoute, Deployment (2 replicas), Service, ConfigMap and session Secret, and the `allow-edge-to-platform-mcp-gateway` and `allow-platform-mcp-gateway-to-langfuse` NetworkPolicies. Off, none of these exist. On, it needs `workosAuthkitDomain`, Langfuse, and the two keys below, or the plan fails naming the missing one |
| `mcpGatewayDomain` | `platform-mcp.<baseDomain>` | Its public host. Must stay under the WorkOS resource indicator `https://<host>/*` |
| `mcpGatewayPlatformOrgId` | — | WorkOS id (`org_…`) of the platform organization: a token with any other `org_id` gets 403. Not `platformOrgExternalId` |
| `mcpGatewayLangfuseTraceOrgs` | — | Whose agent traces `/langfuse/mcp` reads (ADR-0160, amendment of 2026-11-17). Unset, none. `*`, every trace (staging). Comma-separated WorkOS ids (`org_…`), only theirs: each `listObservations` call must pin `tags` to their `org:<id>`, and `getObservation` is not offered. Never list a customer's office |
| 🔒 `mcpGatewaySessionKey` | — | 64 hex characters (`openssl rand -hex 32`). agentgateway encrypts MCP session ids with it, and both replicas share it. Rotating it ends open sessions; clients reconnect |

## Validation (no target cluster required)

```bash
bun run typecheck   # tsrs (TypeScript 7.1, ADR-0209): every typed manifest, incl. Gateway/Envoy CRD specs,
                    # the launch-gate tool, and the Email Worker against
                    # @cloudflare/workers-types (tsconfig.worker.json)
npm run validate    # pulumi preview → schema-check every CustomResource in the
                    # plan against the real upstream CRD schemas (CNPG + KEDA)
npm run policy      # pulumi preview --policy-pack ./policy → CrossGuard
                    # guardrails (rollout safety, resource bounds, pull policy)
```

`validate` and `policy` need a selected stack (its config feeds the plan) but
work even when the kubeconfig points at an unreachable cluster. The deploy
workflow runs all three as its gates before the apply; the apply itself is a
plain `up` on the same runner, so the policy pack does **not** re-run there —
the gate preview is the policy checkpoint (accepted residual, see
`docs/deployment/pulumi-cloud-feature-audit.md`).

### Project mail's launch gates

`scripts/inbound-mail-smoke.ts` runs the launch gates G0–G9 of project mail
against a deployed stack, after the promote that set `inboundMailDomain`
with `inboundMailPaused: true` and before the unpause, and again after any
bump of the Worker's `COMPATIBILITY_DATE` (G8). It never writes to
Cloudflare and sends nothing without `--run`; its header lists the
environment it reads. Never point it at a customer office's address: the
probes are held mail in the test office. The order to run them in, and what to
do when one fails: [`docs/deployment/project-mail-runbook.md`](../../docs/deployment/project-mail-runbook.md) §8.

```bash
bun scripts/inbound-mail-smoke.ts plan                # every gate's steps
bun scripts/inbound-mail-smoke.ts g0                  # G0: both MX sets over public DNS, subaddressing, the rules, the test mail (read-only)
bun scripts/inbound-mail-smoke.ts cloudflare          # G7: subaddressing, the rule and the RFC 2142 forwards, MX, Worker settings (read-only)
bun scripts/inbound-mail-smoke.ts signed --run        # G3 at the BFF and the edge
bun scripts/inbound-mail-smoke.ts signed --run --expect-paused   # G4, while paused
bun scripts/inbound-mail-smoke.ts malware --run       # G6: EICAR and a limit-exceeding archive
bun scripts/inbound-mail-smoke.ts dkim-share ./export # G9, offline, over .eml / .mbox
```

`deploy.yml` runs two of them after every `pulumi up` of a stack with mail on,
through `scripts/inbound-mail-after-deploy.sh gates` (the job summary has the
lines): `cloudflare` always, and `signed --run` (`--expect-paused` while
paused) once the GitHub environment's secret `INBOUND_MAIL_TEST_ADDRESS` names a
test-office address; without it that half says it was skipped. Both read the
stack output `inboundMailCloudflare` and use the deploy token. `g0` stays a
person's run: it reads public DNS, which caches the subdomain's NXDOMAIN for
30 minutes after a first apply, and it ends in a mail to send.

### Rollout safety

Every workload declares how it rolls rather than inheriting the defaults —
surge-only updates (`maxUnavailable: 0`), a readiness soak, a progress deadline,
a preStop endpoint drain on Service-backed tiers, and an explicit shutdown
budget. The numbers and the reasoning live in one place,
`src/platform/rollout.ts`; `policy/` enforces that no workload drops them. Two
consequences worth knowing:

- **Rotating a secret restarts pods.** Each consumer stamps a
  `grid.bigls.net/secret-checksum` annotation derived from `grid-secrets`, so a
  credential rotation is a real rolling update instead of a Secret nobody
  re-reads. `pulumi preview` shows the annotation change before you approve it.
- **Research workers drain.** `agentWorkerDrainSeconds` is the time a
  terminating worker gets to finish claimed jobs, so rolling that tier can take
  minutes by design. See `docs/deployment/kubernetes.md` §7b.

The whole program was additionally smoke-deployed end-to-end against a real
single-node cluster running the provider's exact Kubernetes version
(v1.33.9): platform + data tiers came up green — CNPG bootstrap + Barman backup
config accepted by the live operator webhook, Envoy fleet HA config applied,
Gateway programmed with a LoadBalancer IP, HTTPRoute host-routing verified, and
the bootstrap Jobs ran to completion under enforced NetworkPolicies.

## Layout

```
index.ts                 wiring + stack outputs
src/config.ts            typed config: DeployConfig and loadConfig
src/config/              one module per concern: its keys, defaults and checks
src/platform/            provider, namespace, cert-manager, gateway (Envoy),
                         dns (Cloudflare records for the Gateway's hosts),
                         inbound-mail (Email Routing's one rule + the Email
                         Worker, inbound-mail-worker.js, uploaded verbatim),
                         email-routing (the mail domain + its MX guard),
                         metrics-server, scheduling (PDB/spread), rollout
                         (update strategy, drain, secret checksum)
policy/                  CrossGuard policy pack (own package.json + bun.lock)
src/data/                postgres (CNPG), dragonfly, seaweedfs, qdrant
src/app/                 config (Secret + env), migrations Job,
                         audit-schemas Job, backend, frontend (+HPA),
                         workers, httproutes
src/names.ts             every object name the program creates. The running
                         project `grid-oib` takes the legacy column; the second
                         column is the brand-free set ADR-0147 plans and is not
                         a second stack
scripts/                 deploy.yml's helpers: GHCR tag lookup, the staging
                         image resolver + downgrade guard (reads the
                         `deployedImages` output), CR schema validation,
                         inbound-mail-smoke.ts (project mail's launch
                         gates G0–G9, below)
```

This directory is the only Pulumi project CI deploys: `grid-oib`, stacks
`matthiasbigl/grid-oib/dev` and `matthiasbigl/grid-oib/prod`. ADR-0147 plans a
later move of the namespace; that second project is not in the tree, and the
deploy workflow does not select, create or preview it.

## Notes

- **State-safe secrets:** every secret is a `pulumi.Output` sourced from
  `--secret` config, so it stays encrypted in state and is only materialised
  inside the `grid-secrets` Kubernetes Secret.
- **Migrations** run once in a Job (not per frontend pod) so replicas never race.
- **WorkOS audit schemas** are reconciled by their own one-shot Job, for the
  same reason and with the same shape: an action the code emits without a
  registered schema is rejected by WorkOS and the audit trail silently thins
  out (issues #255/#256). The script reads before it writes, so a deploy that
  changes nothing writes nothing. Nothing depends on the Job — an audit outage
  must not block a release — and since agent-authored documents shipped that is
  a deliberate trade rather than a free choice: `document.generated` uses the
  throwing emitter, so a rejected event unfiles the document instead of losing a
  line. The window and the reasoning are in the Job's own header; the compose
  stacks make the opposite call. See `docs/deployment/workos-provisioning.md` §5.
- **SeaweedFS** ships two topologies (`seaweedfsTopology`, ADR-0043). A new
  stack defaults to `split` — separate master, volume and filer workloads, so
  capacity is a replica count. Both stack templates pin `single`, the
  single-process topology every deployment ran before ADR-0043, because moving
  an existing stack across is a data migration: the two use different PVCs, so
  a flip without the runbook starts an empty cluster and reports healthy.
