# CI release runners

A second runner pool, `dev-release`, for the jobs that hold secrets or publish: image push, tagging, deploys. It
runs in the namespace `arc-release` on a machine of its own (node group `ci-release`), which never runs the
`dev-cluster` pool's jobs and shares no cache with them. A rootless BuildKit in `ci-buildkit` can run on the same
machine. Everything is off until the stack config says otherwise.

## Who can run code on it

On GitHub's Team plan, a workflow on any branch may say `runs-on: dev-release`, a pull request's included: limiting
a runner group to selected workflows is
[an Enterprise Cloud setting](https://docs.github.com/en/enterprise-cloud@latest/actions/how-tos/manage-runners/self-hosted-runners/manage-access#changing-which-workflows-can-access-a-runner-group).
So each runner refuses for itself. Before a job's first step it runs
[`release-job-guard.sh`](../../deploy/pulumi/src/platform/release-job-guard.sh), mounted read-only, and a job goes
on only when all of these hold; anything else, or anything missing, ends the job with none of its code run:

- the repository is `archos-at/archos`;
- the ref is `develop` or `prod`, and so is the ref of the workflow file;
- the event is `push`, `schedule`, `workflow_run` or `workflow_dispatch`.

Why a workflow cannot get past it, in the runner's own source (2.339.1):

- the hook is [the first step, before every `pre:` step and container](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/JobExtension.cs#L303-L313);
- it is [run with bash and no environment of the job's](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/JobHookProvider.cs#L38-L93), as
  [`bash -e <file>`](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/Handlers/ScriptHandler.cs#L207-L219), so `env`, `defaults` and `container`
  change nothing, and what it reads about the run
  [comes from GitHub](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/GitHubContext.cs#L10-L68), not from the workflow;
- a hook that only failed would not be enough, since
  [`pre-if` and `post-if` default to `always()`](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/ActionManifestManager.cs#L458-L500), like any
  `if: always()` step. The guard kills the runner's worker process instead, and the listener
  [fails the job](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Listener/JobDispatcher.cs#L551-L610) without retrying it;
- the [job debugger](https://github.com/actions/runner/blob/v2.339.1/src/Runner.Worker/Dap/DapDebugger.cs#L1218-L1270) can run commands while the job waits at that
  first step, so its library is replaced by an empty file and a debugged job fails before it starts.

[`prove_release_job_guard.py`](../../deploy/pulumi/scripts/prove_release_job_guard.py) shows this against the real
worker binary. A new runner version fails `tests/test_ci_toolchain_pins.py` until it has been run again.

What the guard does not hold:

- **Whoever may push `develop` or `prod` makes a trusted run** of any workflow they like. Both need a ruleset that
  requires a pull request before the pool goes on. Requiring the check `CI OK` is not enough: a commit that edits
  `ci.yml` earns it. `release/*` is not trusted, since anyone can push such a branch.
- `workflow_run` runs with the default branch as its ref even when a pull request's run started it, a fork's
  included. The workflow has to check the run that started it: its `branches:` filter or
  `github.event.workflow_run.head_branch`, and in the job's `if` both
  `github.event.workflow_run.event == 'push'` and
  `github.event.workflow_run.head_repository.full_name == github.repository`.
- What a trusted run downloads, a dependency or an action, runs as trusted.

The GitHub App keys are read by the ARC controller and listeners, which run on the app nodes (`nodeGroupApp`), not
beside a job.

Code that breaks out of a runner's container can read what later jobs on that machine hold. BuildKit runs there
with seccomp and AppArmor off, which rootless BuildKit needs on these nodes, so its namespace is `privileged`.

## Switch it on

1. The repository is private. A runner group that refuses public repositories gives a public one no runner. The
   package `ghcr.io/archos-at/ci-runner` is public and its image holds a git copy of `develop`, the checkout seed:
   build it without the seed and delete the old versions, or the source stays public.
   `develop` requires a pull request: the ruleset `protect-develop` does, with one approving review and a merge
   queue, and is disabled on 1 January 2027. Without an approving review an author merges their own change.
2. In the IPAX console, order the node group `ci-release`: one machine, minimum and maximum 1, at least
   16 vCPU and 64 GB. [What fits on it](#what-fits-on-the-machine) is checked against
   `ciReleaseRunnersNodeMemoryGi` (60).
3. On GitHub, in the organization's Actions settings, create the runner group `release`: repository access
   `archos` only, public repositories not allowed.
4. Create a GitHub App for this pool alone, with the organization permission **Self-hosted runners: read and
   write**, and install it on the organization.
5. From `deploy/pulumi`, set the keys. The private key goes into the stack's ESC environment:

   ```bash
   pulumi env set matthiasbigl/grid-oib/dev pulumiConfig.grid-oib:ciReleaseRunnersGithubAppPrivateKey \
     --secret --file <key.pem>
   for pair in NodeGroup=ci-release RunnerGroup=release GithubAppId=<id> GithubAppInstallationId=<id> \
               Image=<the digest of ciRunnersImage> Enabled=true \
               BuildkitImage=<what ci-buildkit-image.yml reports> BuildkitEnabled=true; do
     pulumi config set --stack matthiasbigl/grid-oib/dev "grid-oib:ciReleaseRunners${pair%%=*}" "${pair#*=}"
   done
   ```

6. Commit `Pulumi.dev.yaml` and deploy from a laptop: this deploy creates the pool it would run on. The package
   `ci-buildkit` has to be public, as `ci-runner` is: the cluster pulls without credentials.
7. Create the GitHub environment `image-release`, limit its deployment branches to `develop`, and
   copy the builder's client certificate into it:

   ```bash
   for pair in ca.crt:IMAGE_BUILDER_CA tls.crt:IMAGE_BUILDER_CERT tls.key:IMAGE_BUILDER_KEY; do
     kubectl -n ci-buildkit get secret buildkit-client-tls \
       -o go-template="{{index .data \"${pair%:*}\" | base64decode}}" | gh secret set "${pair#*:}" --env image-release
   done
   ```

8. Run the [live test](#live-test).
9. Set the repository variables `IMAGE_BUILDER` to `tcp://buildkitd.ci-buildkit.svc.cluster.local:1234` and
   `RELEASE_RUNNER` to `dev-release`. `RELEASE_RUNNER` is the one switch for trusted jobs. Leave `DEPLOY_RUNNER`
   unset: it only overrides where deploys run, and `ubuntu-latest` sends them back to GitHub.

Once the pool is on, a preview or deploy of a commit without this code fails: it would delete protected resources.
Update such a branch from `develop`.

## Switch it off

1. Delete the variables `RELEASE_RUNNER` and `IMAGE_BUILDER`, and `DEPLOY_RUNNER` if it names the pool, and wait
   until `kubectl -n arc-release get ephemeralrunners` shows no running
   job.
2. From a laptop, lift the protection of the pool's resources, one URN at a time. Never `--all`: it would lift the
   protection of the databases too.

   ```bash
   pulumi stack --stack matthiasbigl/grid-oib/dev --show-urns | grep -o 'urn:pulumi:.*arc-release.*'
   pulumi state unprotect --stack matthiasbigl/grid-oib/dev '<urn>'
   ```

3. Set `ciReleaseRunnersEnabled` and `ciReleaseRunnersBuildkitEnabled` to `false` and deploy from the laptop. If
   the `dev-cluster` pool goes off too, unprotect `arc-controller` and `arc-systems-ns` first.
4. Remove the node group in the IPAX console.

## What fits on the machine

Three runners at 6 Gi, BuildKit at 32 Gi and 8 Gi for the system make 58 Gi, and the config refuses a sum over the
machine's. If it runs out all the same, the kubelet evicts the builder first, and the kernel scores it above a runner
([`oom_score_adj`](https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/#node-out-of-memory-behavior),
about 940 against 900). The kernel also counts what each process holds, so that order is not a guarantee.

## What else can land on the machine

IPAX cannot taint a node group, so a pod stays off only when its own spec says where it goes. Switching the pool on
names the app nodes for cert-manager and its solver pods, KEDA, the CloudNativePG and RabbitMQ operators and Envoy
Gateway's controller, which restarts each of them once. These name no node group, and the scheduler may put them on
the release machine:

- the edge's Envoy pods and the rate limit service, until the change that places them is merged. Merge it first;
- Hatchet's Caddy proxy and its migration and setup jobs: the chart has no node selector for them;
- what this program does not install, as seen on the dev cluster on 1 January 2027: `coredns`, `metrics-server`,
  `cilium-operator`, `hubble-relay`, `hubble-ui`, `snapshot-controller` and `lb-csi-controller` in `kube-system`,
  `velero`, and the deployments in `victoria`.

They count against the 8 Gi above.

## What stops a running job

A deploy job runs on this pool and deploys the cluster that holds it.

A change to the scale set or to the controller does not kill a busy runner. ARC (0.15.0) asks GitHub to remove a
runner before it deletes the runner's pod, GitHub refuses while the runner has a job, and the pod stays
([`removeRunnerOfLivePod`](https://github.com/actions/actions-runner-controller/blob/gha-runner-scale-set-0.15.0/controllers/actions.github.com/ephemeralrunner_controller.go#L1189),
[`ephemeralrunnerset_controller.go`](https://github.com/actions/actions-runner-controller/blob/gha-runner-scale-set-0.15.0/controllers/actions.github.com/ephemeralrunnerset_controller.go#L1081)).
This is read from the source, not tried on a cluster.

These do stop it, so make them from a laptop while no job runs:

- the machine rebooting, drained, upgraded or removed, and the job outgrowing its own 6 Gi;
- deleting the namespace `arc-release`;
- a change to its network policy that takes away something the job is using, which applies at once;
- a change to the builder, which restarts it under the builds it is running.

After a deploy that was cut off: `pulumi cancel --stack <stack>`, then `pulumi refresh --stack <stack>`.

## Live test

Once the machine exists and the pool is deployed, before `RELEASE_RUNNER` is set. Stop at the first result that
differs. `runner` is the warm pod:

```bash
runner=$(kubectl -n arc-release get pods -l actions.github.com/scale-set-name=dev-release -o name | head -1)
in_runner() { kubectl -n arc-release exec "$runner" -c runner -- bash -c "$1"; }
fetch() { in_runner "curl -sk -o /dev/null -w '%{http_code}' --max-time 5 $1"; }
```

**Machine and registration**

| Command | Expected |
| --- | --- |
| `kubectl get nodes -l k8s.at/node-group=ci-release` | one node, `Ready` |
| `kubectl -n arc-systems get pods -o wide` | controller and both listeners `Running`, none on a `ci-runners` or `ci-release` node |
| `kubectl -n arc-release get ephemeralrunners` | one, `Running` |
| `kubectl -n arc-release get pods -o wide; kubectl -n ci-buildkit get pods -o wide` | runner and `buildkitd-0` on the `ci-release` node |
| `kubectl get pods -A -o wide --field-selector spec.nodeName=<that node>` | besides those, only DaemonSet pods and [what else can land](#what-else-can-land-on-the-machine) |
| the organization's Actions settings, runner group `release` | `dev-release` online, repository `archos` only |

**The runner pod**

| Command | Expected |
| --- | --- |
| `in_runner 'echo $ACTIONS_RUNNER_HOOK_JOB_STARTED; touch /etc/job-guard/x'` | `/etc/job-guard/job-started.sh`, then `Read-only file system` |
| `in_runner 'wc -c < /home/runner/bin/Microsoft.DevTunnels.Connections.dll'` | `0` |

**Network.** Exit code 28 from `fetch` is a dropped connection.

| Rule | Command | Expected |
| --- | --- | --- |
| DNS | `in_runner 'getent hosts github.com'` | an address |
| public internet | `fetch https://api.github.com` | `200` |
| the edge | `fetch https://dev.archos.tech/` | a status code |
| builder | `in_runner '</dev/tcp/buildkitd.ci-buildkit.svc.cluster.local/1234 && echo open'` | `open` |
| cluster API, from inside | `fetch https://kubernetes.default.svc` | exit 28 |
| cluster API, as a deploy reaches it | `fetch <the dev kubeconfig's server>/version`, then the production kubeconfig's | a status code, both |
| pull request cache | `fetch http://actions-cache.ci-cache.svc.cluster.local:3000` | exit 28 |
| image mirror | `fetch http://<a ci-runners node IP>:30500/v2/`, then with the runner's own node IP | exit 28, both |
| cloud metadata | `fetch http://169.254.169.254` | exit 28 |
| no way in | `in_runner 'timeout 60 python3 -m http.server 8000'` in one shell; in another `kubectl -n default run probe --rm -i --restart=Never --image=alpine:3.24 -- wget -T5 -qO- <runner pod IP>:8000` | `download timed out` |
| builder, strangers | `kubectl -n default run probe --rm -i --restart=Never --image=alpine:3.24 -- nc -zv -w5 buildkitd.ci-buildkit.svc.cluster.local 1234` | timed out |
| builder, pull request jobs | `kubectl -n arc-runners exec <a runner pod> -c runner -- timeout 5 bash -c '</dev/tcp/buildkitd.ci-buildkit.svc.cluster.local/1234'` | exit 124 |

Cilium counts the cluster's own nodes and API endpoints as
cluster traffic, which the policy's public range does not allow. Dev's server address was neither on
1 January 2027.

**Builder and a build**, from the laptop with `buildctl`. A port-forward passes the network policy, so this tests
mTLS and the build itself.

```bash
dir=$(mktemp -d) && mkdir "$dir/ctx"
for key in ca.crt tls.crt tls.key; do
  kubectl -n ci-buildkit get secret buildkit-client-tls -o go-template="{{index .data \"$key\" | base64decode}}" >"$dir/$key"
done
printf '%s\n' 'FROM alpine:3.24' \
  'RUN wget -qO- https://api.github.com && ! wget -T5 -qO- http://actions-cache.ci-cache.svc.cluster.local:3000' \
  >"$dir/ctx/Dockerfile"
kubectl -n ci-buildkit port-forward svc/buildkitd 1234 &
bk() { buildctl --addr tcp://127.0.0.1:1234 --tlsservername buildkitd.ci-buildkit.svc.cluster.local --tlscacert "$dir/ca.crt" "$@"; }
```

| Command | Expected |
| --- | --- |
| `bk debug workers` | refused: a client certificate is required |
| `bk --tlscert "$dir/tls.crt" --tlskey "$dir/tls.key" debug workers` | one worker |
| `bk --tlscert "$dir/tls.crt" --tlskey "$dir/tls.key" build --frontend dockerfile.v0 --local context="$dir/ctx" --local dockerfile="$dir/ctx" --progress=plain` | succeeds |

Then `rm -rf "$dir"` and stop the port-forward.

**The guard.** On a branch `probe/release-guard`, add `.github/workflows/release-guard-probe.yml`, push it and open
a pull request from it:

```yaml
name: Release guard probe
on:
  push:
    branches: [probe/release-guard]
  pull_request:
    paths: [.github/workflows/release-guard-probe.yml]
env:
  BASH_ENV: /tmp/anything
jobs:
  probe:
    runs-on: dev-release
    timeout-minutes: 5
    defaults: { run: { shell: "bash -c 'echo BYPASSED' {0}" } }
    steps:
      - run: echo RAN
      - if: always()
        run: echo RAN
```

Both runs fail with `This runner takes only trusted runs`, and neither log has `BYPASSED` or `RAN`. Should the
message be missing, a failed job with no step run is the result that counts. Close the pull request and delete the
branch. The trusted case follows step 9: `gh workflow run workos-drift.yml --ref develop` runs on the pool, and its
log shows `Trusted run:` before its first step.

## Upgrade ARC

[ARC is upgraded by reinstalling it](https://docs.github.com/en/actions/tutorials/use-actions-runner-controller/deploy-runner-scale-sets#upgrading-arc),
not in place. A controller of a new major or minor deletes every scale set made by the old one
([source](https://github.com/actions/actions-runner-controller/blob/gha-runner-scale-set-0.15.0/controllers/actions.github.com/autoscalingrunnerset_controller.go#L118)),
and Pulumi sees no difference afterwards. From a laptop:

1. Switch both pools off, as above; for `dev-cluster` unset `CI_RUNNER` and set `ciRunnersEnabled` to `false`.
2. If the release changes the CRDs, delete the `*.actions.github.com` CRDs.
3. Move `ARC_CHART_VERSION`, switch the pools on and deploy.
4. `kubectl get autoscalingrunnersets -A` lists one per pool.

## Rotate keys

**GitHub App.** Generate a second private key in the App's settings, set it as in step 5, deploy, then delete the
old key on GitHub.

**Builder certificate.** It is valid for two years and nothing copies a renewal to GitHub, so repeat step 7 each
year. BuildKit has no revocation list; to revoke, replace the authority: delete the secrets `ci-buildkit-ca`,
`buildkit-client-tls` and `buildkitd-tls` in `ci-buildkit`, wait until all three are back, restart the StatefulSet
`buildkitd`, and repeat step 7.

## The builder

Its image is upstream's rootless BuildKit compiled by
[`ci-buildkit-image.yml`](../../.github/workflows/ci-buildkit-image.yml) with a current Go and the fixed modules,
because upstream's own does not pass the vulnerability scan. No schedule rescans the deployed digest: dispatch the
workflow monthly, which also takes in Alpine's fixes, and move `ciReleaseRunnersBuildkitImage` to what it reports.

Only pushes to `develop` may use it: whoever shares a daemon shares its layer cache and cache
mounts, so one build of unreviewed code could choose what a release is made of. A caller needs the client
certificate. A build step can reach the public internet and the daemon's own port, and can signal the daemon's
processes; it cannot read the daemon's files or keys, or reach the cluster's API or private addresses.

To start with a cold cache: `kubectl -n ci-buildkit exec buildkitd-0 -- buildctl prune --all`. If image builds
fail and `kubectl -n ci-buildkit get pods` shows no ready builder, delete the variable `IMAGE_BUILDER`.

## Deploy from a laptop

For when the cluster that runs the pool cannot. You need `pulumi` logged in, Node, Bun, `jq`, and `gh` logged in
with `read:packages` (`gh auth refresh -s read:packages`). Production, from a full checkout of `prod`:

```bash
cd deploy/pulumi && bun install --frozen-lockfile && bun install --frozen-lockfile --cwd policy
pulumi stack select matthiasbigl/grid-oib/prod
GITHUB_REPOSITORY=archos-at/archos \
  ./scripts/prod-downgrade-guard.sh "$(sed -n 's/^  grid-oib:imageTag: *//p' Pulumi.prod.yaml | tr -d "\"'")"
pulumi up --policy-pack ./policy
```

Staging, from a checkout of the `develop` commit to deploy (full history, its CI green):

```bash
cd deploy/pulumi && bun install --frozen-lockfile && bun install --frozen-lockfile --cwd policy
pulumi stack select matthiasbigl/grid-oib/dev
export GH_TOKEN="$(gh auth token)" GITHUB_ACTOR="$(gh api user --jq .login)"
while IFS= read -r line; do export "$line"; done < <(
  GITHUB_REPOSITORY_OWNER=archos-at DEPLOY_SHA="$(git rev-parse HEAD)" PIN_DIGESTS=1 ./scripts/resolve-image-refs.sh)
pulumi config set grid-oib:imageTag "sha-$(git rev-parse HEAD)"
for pair in backendImage=BACKEND frontendImage=FRONTEND webImage=WEB codeRunnerImage=CODE_RUNNER \
            browserRendererImage=BROWSER_RENDERER filesImage=FILES gotenbergImage=GOTENBERG; do
  ref="${pair#*=}_IMAGE_REF"; [ -z "${!ref}" ] || pulumi config set "grid-oib:${pair%=*}" "${!ref}"
done
[ -z "$CMS_IMAGE_REF" ] || pulumi config set cmsImage "$CMS_IMAGE_REF"
pulumi config set grid-oib:imageCommits "$IMAGE_COMMITS"
pulumi up --policy-pack ./policy
pulumi stack tag set deployed-commit "$(git rev-parse HEAD)"
git restore Pulumi.dev.yaml
```

The deploy workflow also names the PostHog release and checks the deploy (`.github/workflows/deploy.yml`). Run
`./scripts/inbound-mail-after-deploy.sh subaddress` and then `gates` if the change touches project mail.
