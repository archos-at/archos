# Kubernetes deployment (Pulumi)

## Prerequisites

- A kubeconfig for the target cluster. **Note:** the Control-Center kubeconfig
  token is short-lived (max 2 weeks). For unattended CI/CD deploys, use a
  permanent ServiceAccount token instead — see the "Managed provider (k0s)"
  section in [`docs/deployment/kubernetes.md`](../../docs/deployment/kubernetes.md).
- The provider's **StorageClass** name — `premium` (default, 3 replicas) or
  `standard` (2). IPAX retired `single-replica` in 2026-12 and the plan refuses it.
  Confirm with `kubectl get storageclass`.
  (`lightbits` is the VolumeSnapshotClass, not a StorageClass.)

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
pulumi env set $ESC pulumiConfig.grid-oib:openrouterManagementKey "sk-or-..." --secret # one key per office; organization-scoped, or no balance is read
pulumi config set grid-oib:openrouterWorkspaceId "..." # the OpenRouter workspace of this stack, so that no stack sees another's keys
pulumi config set grid-oib:officeModelKeysFor "org_...,org_..." # the offices that run on their own key, or "all"; empty means none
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

- `filesSigningKey` is the Ed25519 key the BFF tiers sign the file service's
  caller tokens with, as PKCS#8 DER in base64
  (`openssl genpkey -algorithm ed25519 -outform DER | base64 -w0`). The file
  service gets only its public half. Unset, the stack derives one from
  `pgAppPassword` (ADR-0217).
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
- `bffSigningKey` is the key the BFF tiers alone hold, for guest sessions, an
  agent's confirmations, upload links and image links
  (`openssl rand -base64 32`). It is never derived from another secret. A stack
  moves these off `gridInternalApiToken` in three deploys, by
  `internalAuthStage`:
  1. `accept` (the default): set `bffSigningKey` and deploy. Every BFF pod then
     reads both; all still sign with the token.
  2. `issue`: the BFF signs with `bffSigningKey` and still reads the token's
     signatures. Going back to `accept` is safe.
  3. `only`: once no pod signs with the token any more, wait twelve hours, the
     longest a guest session lasts, and deploy. The token's signatures are
     refused.

  A rotation from K1 to K2 takes three deploys as well: set
  `bffAcceptedSigningKey` to K2; swap the two; twelve hours after the last pod
  signed with K1, remove `bffAcceptedSigningKey`.

### Moving a stack's secrets into ESC

A secret left in a stack file wins over ESC, so it must leave the file once it
is in ESC, and `pulumi preview` must then show no change.

- **A stack that already imports an environment** (`dev` imports `grid-oib/dev`):
  copy each remaining `secure:` value into that environment:

  ```bash
  ESC=matthiasbigl/grid-oib/dev
  pulumi env set $ESC pulumiConfig.grid-oib:pgRuntimePassword "$(pulumi config get grid-oib:pgRuntimePassword --stack dev)" --secret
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
in `Pulumi.prod.yaml` or `Pulumi.dev.yaml`. Then run the Quick start list with
`pulumi config set --secret grid-oib:<key> <value>` in place of `pulumi env set`.

Point DNS for `app.<baseDomain>` and `s3.<baseDomain>` (plus
`langfuse.<baseDomain>` when that tier is on, and `qdrant.<baseDomain>` when
the Qdrant dashboard is: by default, wherever the `otelOidc*` keys are set) at the Envoy Gateway external IP
(`kubectl -n envoy-gateway-system get svc`), and once TLS issues, flip
`useStagingIssuer` to `false` and `pulumi up` again.

## Changing `seaweedfsTopology`

Flipping it on a stack that already holds objects is a data migration, not a config change: the two topologies use
different PVCs, so the new cluster comes up empty while the old volumes sit on a claim nothing mounts, and nothing errors.
