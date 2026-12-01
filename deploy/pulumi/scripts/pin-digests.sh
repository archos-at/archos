#!/usr/bin/env bash
# Turn the tag refs resolve-image-refs.sh printed into digest refs, so a service
# whose image did not change keeps the exact ref it runs and does not roll.
#
# Usage: resolve-image-refs.sh | pin-digests.sh   (stack selected)
# Reads `<SERVICE>_IMAGE_REF=<ref>` lines on stdin. Prints, for $GITHUB_ENV:
#   <SERVICE>_IMAGE_REF=<registry>/<repository>@sha256:<64 hex>
#   <SERVICE>_IMAGE_COMMIT=<40 hex>   the commit the image was built at
#   IMAGE_COMMITS=<json>              every known commit, for grid-oib:imageCommits
#
# CI builds an image only when its inputs change and `publish` retags it
# sha-<commit> for every commit (ci.yml), so the tag moves on every commit while
# the digest stays. When the digest equals the deployed one, the deployed commit
# is kept too: it names the build, and it keys the backend's PostHog release.
#
# Environment: GITHUB_REPOSITORY_OWNER, GITHUB_ACTOR, GH_TOKEN as for
# find-published-tag.sh; FIND_PUBLISHED_TAG overrides the lookup.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
find_published_tag="${FIND_PUBLISHED_TAG:-$here/find-published-tag.sh}"
owner="$(printf '%s' "${GITHUB_REPOSITORY_OWNER:?}" | tr '[:upper:]' '[:lower:]')"

log() { printf '%s\n' "$*" >&2; }

outputs="$(pulumi stack output --json)" || { log "::error::could not read the stack outputs."; exit 1; }
deployed_ref() { jq -r --arg s "$1" '.deployedImages[$s] // empty' <<<"$outputs"; }
deployed_commit() { jq -r --arg s "$1" '.deployedCommits[$s] // empty' <<<"$outputs"; }

# backend <- BACKEND, browser-renderer <- BROWSER_RENDERER
service_of() { printf '%s' "$1" | tr '[:upper:]_' '[:lower:]-'; }

commits='{}'
out=""
while IFS='=' read -r key ref; do
  [ -n "$key" ] || continue
  case "$key" in *_IMAGE_REF) ;; *) log "::error::unexpected line ${key}"; exit 1 ;; esac
  var="${key%_IMAGE_REF}"
  service="$(service_of "$var")"
  commit=""
  if [[ "$ref" =~ ^(.+):sha-([0-9a-f]{40})$ ]]; then
    repo="${BASH_REMATCH[1]}"
    commit="${BASH_REMATCH[2]}"
    found="$(WITH_DIGEST=1 REPOSITORY="${repo##*/}" "$find_published_tag" "$owner" "$service" "sha-${commit}")" || {
      log "::error::${service}: could not read the digest of ${ref}."
      exit 1
    }
    pinned="${repo}@${found#* }"
    if [ "$pinned" = "$(deployed_ref "$service")" ] && [ -n "$(deployed_commit "$service")" ]; then
      commit="$(deployed_commit "$service")"
      log "${service}: unchanged, keeps ${pinned} (built at ${commit})"
    else
      log "${service}: ${ref} -> ${pinned}"
    fi
    ref="$pinned"
  elif [ -n "$ref" ] && [ "$ref" = "$(deployed_ref "$service")" ]; then
    commit="$(deployed_commit "$service")"
  fi
  out+="${key}=${ref}"$'\n'"${var}_IMAGE_COMMIT=${commit}"$'\n'
  [ -z "$commit" ] || commits="$(jq -c --arg s "$service" --arg c "$commit" '. + {($s): $c}' <<<"$commits")"
done

printf '%sIMAGE_COMMITS=%s\n' "$out" "$commits"
