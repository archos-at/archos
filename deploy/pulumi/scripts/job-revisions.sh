#!/usr/bin/env bash
# Key the deploy Jobs on what they run, and pick how `pulumi up` waits.
#
# Usage: job-revisions.sh   (stack selected; env from pin-digests.sh)
# Prints, for $GITHUB_ENV:
#   MIGRATIONS_REVISION  the migrations the frontend image carries: one hash of
#                        the git trees of apps/workspace/migrations and
#                        drizzle.config.ts at FRONTEND_IMAGE_COMMIT
#   BACKFILLS_REVISION   the git tree of apps/workspace/backfills at DEPLOY_SHA,
#                        the files the program mounts
#   ROLLOUT_AWAIT        `after` when both equal what the stack last ran, so no
#                        migrate or backfill Job runs and the apps may roll at
#                        once; `pulumi` otherwise, today's ordered rollout
#
# The migrate key comes from the image's commit, not the checkout: a deploy that
# keeps an older frontend image must not mark newer migrations as run.
set -euo pipefail

log() { printf '%s\n' "$*" >&2; }
: "${DEPLOY_SHA:?}"
frontend_commit="${FRONTEND_IMAGE_COMMIT:-}"

tree() { git rev-parse --verify --quiet "$1:$2" || { log "::error::no $2 at $1"; exit 1; }; }

# Unknown commit (a frontend ref kept from before digests): leave the key empty,
# and the migrate Job runs per frontend image as before.
migrations=""
if [ -n "$frontend_commit" ] && git cat-file -e "${frontend_commit}^{commit}" 2>/dev/null; then
  migrations_tree="$(tree "$frontend_commit" apps/workspace/migrations)"
  drizzle_config="$(tree "$frontend_commit" apps/workspace/drizzle.config.ts)"
  migrations="$(printf '%s %s' "$migrations_tree" "$drizzle_config" | git hash-object --stdin)"
else
  log "::warning::the frontend image's commit is unknown; the migrate Job runs as before."
fi
backfills="$(tree "$DEPLOY_SHA" apps/workspace/backfills)"

outputs="$(pulumi stack output --json)" || { log "::error::could not read the stack outputs."; exit 1; }
ran_migrations="$(jq -r '.jobRevisions.migrations // empty' <<<"$outputs")"
ran_backfills="$(jq -r '.jobRevisions.backfills // empty' <<<"$outputs")"

await=pulumi
if [ -n "$migrations" ] && [ "$migrations" = "$ran_migrations" ] && [ "$backfills" = "$ran_backfills" ] && [ -z "${EXPLICIT_TAG:-}" ]; then
  await=after
fi
log "migrations ${ran_migrations:-none} -> ${migrations}; backfills ${ran_backfills:-none} -> ${backfills}; rollout await: ${await}"

printf 'MIGRATIONS_REVISION=%s\nBACKFILLS_REVISION=%s\nROLLOUT_AWAIT=%s\n' "$migrations" "$backfills" "$await"
