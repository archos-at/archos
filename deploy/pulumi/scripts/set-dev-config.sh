#!/usr/bin/env bash
# Set what one dev deploy pins on the selected stack, from the env deploy.yml's
# resolve step wrote (resolve-image-refs.sh | pin-digests.sh, job-revisions.sh).
# The plan step and `pulumi up` both run it, so they apply the same config.
set -euo pipefail

set_if() { [ -z "$2" ] || pulumi config set "$1" "$2"; }

pulumi config set grid-oib:imageTag "$IMAGE_TAG"
pulumi config set grid-oib:backendImage "$BACKEND_IMAGE_REF"
pulumi config set grid-oib:frontendImage "$FRONTEND_IMAGE_REF"
pulumi config set grid-oib:webImage "$WEB_IMAGE_REF"
set_if cmsImage "${CMS_IMAGE_REF:-}"
set_if grid-oib:codeRunnerImage "${CODE_RUNNER_IMAGE_REF:-}"
set_if grid-oib:browserRendererImage "${BROWSER_RENDERER_IMAGE_REF:-}"
set_if grid-oib:posthogReleaseId "${POSTHOG_RELEASE_ID:-}"
commits="${IMAGE_COMMITS:-}"
pulumi config set grid-oib:imageCommits "${commits:-"{}"}"
if [ -n "${MIGRATIONS_REVISION:-}" ]; then
  pulumi config set grid-oib:migrationsRevision "$MIGRATIONS_REVISION"
else
  pulumi config rm grid-oib:migrationsRevision 2>/dev/null || true
fi
set_if grid-oib:backfillsRevision "${BACKFILLS_REVISION:-}"
pulumi config set grid-oib:rolloutAwait "${ROLLOUT_AWAIT:-pulumi}"
