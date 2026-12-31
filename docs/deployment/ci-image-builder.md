# CI image builder

One rootless BuildKit in the namespace `ci-buildkit`, on the CI runners' node group, so that the image builds of a
push start from a warm cache on its disk. It is off until both halves are set: `grid-oib:ciBuildkitEnabled` on the
stack and the repository variable `IMAGE_BUILDER`.

## Who may use it

Only a push to `develop` or `release/**`. Pull-request builds stay on GitHub-hosted runners: whoever shares a daemon
shares its layer cache and cache mounts, so one build of unreviewed code could choose what a release is made of.

A caller proves itself with a client certificate that lives as secrets of the GitHub environment `image-release`,
which only those branches may use. The network policy admits runner pods only, and the certificate is what tells one
job on them from another.

## What it does not protect against

- The release job runs on a runner pod beside pull-request jobs on a shared node. Code that breaks out of its
  container there could read the certificate and use it from any runner pod until it is replaced.
- BuildKit needs seccomp and AppArmor off to run without root on these nodes, so its namespace is `privileged`.
- A build step can reach the public internet and the daemon's own port, and can signal the daemon's processes. It
  cannot read the daemon's files, keys or socket, and it cannot reach the cluster's API or private addresses.

## Turn it on

1. In the stack's config set `grid-oib:ciBuildkitEnabled: "true"` and deploy. It needs `ciRunnersEnabled` and
   `ciRunnersNodeGroup`. The builder keeps the runners off its node.
2. On GitHub, under Settings, Environments, create `image-release` and limit its deployment branches to `develop`
   and `release/*`.
3. Copy the client certificate into it:

   ```bash
   for pair in ca.crt:IMAGE_BUILDER_CA tls.crt:IMAGE_BUILDER_CERT tls.key:IMAGE_BUILDER_KEY; do
     kubectl -n ci-buildkit get secret buildkit-client-tls \
       -o go-template="{{index .data \"${pair%:*}\" | base64decode}}" | gh secret set "${pair#*:}" --env image-release
   done
   ```

4. Set the repository variable `IMAGE_BUILDER` to `tcp://buildkitd.ci-buildkit.svc.cluster.local:1234`.

## Turn it off

Delete the variable `IMAGE_BUILDER`. The next push builds on GitHub again, from the registry cache as it was when the
builder took over, so its first build of each image is slow. Do this first when `Image build + push` fails and
`kubectl -n ci-buildkit get pods` shows no ready builder.

## Replace the certificate

The client certificate is valid for two years and nothing copies a renewal to GitHub, so repeat step 3 each year. To
revoke it, replace the authority: delete the secrets `ci-buildkit-ca`, `buildkit-client-tls` and `buildkitd-tls`,
wait until all three are back, restart the StatefulSet `buildkitd`, and repeat step 3. BuildKit has no revocation
list.

## The cache

The daemon keeps it under its size limit by itself. To start cold, for example after a doubtful build:

```bash
kubectl -n ci-buildkit exec buildkitd-0 -- buildctl prune --all
```
