# CI release runners

A second runner pool, `dev-release`, for the jobs that hold secrets or publish: image push, tagging, deploys. It
runs in the namespace `arc-release` on a machine of its own (node group `ci-release`), which never runs the
`dev-cluster` pool's jobs and shares no cache with them. A rootless BuildKit in `ci-buildkit` can run on the same
machine. Everything is off until the stack config says otherwise.

## Who can run code on it

On GitHub's Team plan, **anyone who can push a branch**: a workflow on any branch may say `runs-on: dev-release`,
a pull request's included. Limiting a runner group to selected workflows is
[an Enterprise Cloud setting](https://docs.github.com/en/enterprise-cloud@latest/actions/how-tos/manage-runners/self-hosted-runners/manage-access#changing-which-workflows-can-access-a-runner-group).
So the machine is as trusted as everybody with push access. What still holds against such a job: secrets of an
environment limited to `develop` and `release/*`, no cluster credentials in the pod, and the network policy.

Code that breaks out of a runner's container can read what later jobs on that machine hold. BuildKit runs there
with seccomp and AppArmor off, which rootless BuildKit needs on these nodes, so its namespace is `privileged`.

## Switch it on

1. The repository is private. A runner group that refuses public repositories gives a public one no runner.
2. In the IPAX console, order the node group `ci-release`: one machine, minimum and maximum 1, at least
   16 vCPU and 64 GB. The builder requests 16 GB and each of the three runners 6 GB.
3. On GitHub, in the organization's Actions settings, create the runner group `release`: repository access
   `archos` only, public repositories not allowed.
4. Create a GitHub App for this pool alone, with the organization permission **Self-hosted runners: read and
   write**, and install it on the organization.
5. From `deploy/pulumi`, set the keys. The private key goes into the stack's ESC environment:

   ```bash
   pulumi env set matthiasbigl/grid-oib/dev pulumiConfig.grid-oib:ciReleaseRunnersGithubAppPrivateKey \
     --secret --file <key.pem>
   for pair in NodeGroup=ci-release RunnerGroup=release GithubAppId=<id> GithubAppInstallationId=<id> \
               Image=<the digest of ciRunnersImage> Enabled=true BuildkitEnabled=true; do
     pulumi config set --stack matthiasbigl/grid-oib/dev "grid-oib:ciReleaseRunners${pair%%=*}" "${pair#*=}"
   done
   ```

6. Commit `Pulumi.dev.yaml` and deploy from a laptop: this deploy creates the pool it would run on.
7. Create the GitHub environment `image-release`, limit its deployment branches to `develop` and `release/*`, and
   copy the builder's client certificate into it:

   ```bash
   for pair in ca.crt:IMAGE_BUILDER_CA tls.crt:IMAGE_BUILDER_CERT tls.key:IMAGE_BUILDER_KEY; do
     kubectl -n ci-buildkit get secret buildkit-client-tls \
       -o go-template="{{index .data \"${pair%:*}\" | base64decode}}" | gh secret set "${pair#*:}" --env image-release
   done
   ```

8. Set the repository variables `IMAGE_BUILDER` to `tcp://buildkitd.ci-buildkit.svc.cluster.local:1234` and
   `DEPLOY_RUNNER` to `dev-release`.

Once the pool is on, a preview or deploy of a commit without this code fails: it would delete protected resources.
Update such a branch from `develop`.

## Switch it off

1. Delete the variables `DEPLOY_RUNNER` and `IMAGE_BUILDER`, and wait until
   `kubectl -n arc-release get ephemeralrunners` shows no running job.
2. From a laptop, lift the protection of the pool's resources, one URN at a time. Never `--all`: it would lift the
   protection of the databases too.

   ```bash
   pulumi stack --stack matthiasbigl/grid-oib/dev --show-urns | grep -o 'urn:pulumi:.*arc-release.*'
   pulumi state unprotect --stack matthiasbigl/grid-oib/dev '<urn>'
   ```

3. Set `ciReleaseRunnersEnabled` and `ciReleaseRunnersBuildkitEnabled` to `false` and deploy from the laptop. If
   the `dev-cluster` pool goes off too, unprotect `arc-controller` and `arc-systems-ns` first.
4. Remove the node group in the IPAX console.

## What stops a running job

A deploy job runs on this pool and deploys the cluster that holds it.

A change to the scale set or to the controller does not kill a busy runner. ARC (0.15.0) asks GitHub to remove a
runner before it deletes the runner's pod, GitHub refuses while the runner has a job, and the pod stays
([`removeRunnerOfLivePod`](https://github.com/actions/actions-runner-controller/blob/gha-runner-scale-set-0.15.0/controllers/actions.github.com/ephemeralrunner_controller.go#L1189),
[`ephemeralrunnerset_controller.go`](https://github.com/actions/actions-runner-controller/blob/gha-runner-scale-set-0.15.0/controllers/actions.github.com/ephemeralrunnerset_controller.go#L1081)).
This is read from the source, not tried on a cluster.

These do stop it, so make them from a laptop while no job runs:

- the machine rebooting, drained, upgraded or removed, and the pod running out of memory;
- deleting the namespace `arc-release`;
- a change to its network policy that takes away something the job is using, which applies at once;
- a change to the builder, which restarts it under the builds it is running.

After a deploy that was cut off: `pulumi cancel --stack <stack>`, then `pulumi refresh --stack <stack>`.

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

Only pushes to `develop` and `release/**` may use it: whoever shares a daemon shares its layer cache and cache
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

The deploy workflow also names the PostHog release and runs the checks after `pulumi up`; see
`.github/workflows/deploy.yml`. Run `./scripts/inbound-mail-after-deploy.sh subaddress` and then `gates` if the
change touches project mail.
