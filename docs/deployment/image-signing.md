# Image signatures

CI signs what develop builds, and only signed images are tagged and deployed. It is off until
`deploy/pulumi/cosign.pub` is committed.

The private key is a secret of the [`image-release` environment](ci-environments.md), which only `develop`
reads. Nothing is written to a public transparency log: it would publish the repository's names.

## Turn it on

The secrets first, then the public key: with the key committed and no secret, every develop build fails.

```bash
cosign generate-key-pair      # asks for a password; writes cosign.key and cosign.pub
gh secret set COSIGN_PRIVATE_KEY --env image-release < cosign.key
gh secret set COSIGN_PASSWORD --env image-release
cp cosign.pub deploy/pulumi/cosign.pub   # commit this through a pull request; delete cosign.key
```

The first develop run afterwards rebuilds every image, because none is signed yet. Without `IMAGE_BUILDER`
those builds and every later one start cold: a signed build reads no cache from the registry, which any
branch may write.

Deploy runs older than the key still verify nothing: GitHub allows re-running them for 30 days.

## What is then refused

- A deploy of an image with no signature for its commit, including a rollback to a commit published before
  the key was committed.
- A production tag that is not `sha-<commit>` of a commit in develop's or prod's history.
- A per-service image set in `Pulumi.prod.yaml`.
- Images of `release/*`: they are built as a check and never tagged. Fix on `develop`, then promote.

A new key signs nothing old, so replacing it has the same effect as turning signing on.
