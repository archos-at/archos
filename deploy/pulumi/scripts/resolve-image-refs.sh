#!/usr/bin/env bash
# Resolve the image each service deploys to staging, and refuse a downgrade.
#
# Usage: resolve-image-refs.sh   (run inside the checkout, stack selected)
# Prints BACKEND_IMAGE_REF=, FRONTEND_IMAGE_REF=, WEB_IMAGE_REF=, CMS_IMAGE_REF=, CODE_RUNNER_IMAGE_REF=, BROWSER_RENDERER_IMAGE_REF=, FILES_IMAGE_REF= and GOTENBERG_IMAGE_REF=
# lines on stdout, for $GITHUB_ENV. With PIN_DIGESTS=1 each ref is the image's
# digest (<repository>@sha256:…), each service adds <SERVICE>_IMAGE_COMMIT=, the
# commit its image was built at, and a last IMAGE_COMMITS= line holds them as JSON. Everything else, including one
# `<service>: <deployed ref> -> <resolved ref>` line per service, goes to stderr.
#
# Environment:
#   GITHUB_REPOSITORY_OWNER  registry owner; folded to lowercase
#   DEPLOY_SHA               the develop commit being deployed (40 hex)
#   RUN_ID                   the green CI run that triggered this deploy; empty on dispatch
#   EXPLICIT_TAG             the operator's rollback tag; empty otherwise
#   RESOLVE_DEPTH            first-parent commits to search (default 200)
#   FIND_PUBLISHED_TAG       registry lookup; default find-published-tag.sh here
# With ../cosign.pub, every ref needs PIN_DIGESTS=1 and develop's signature for
# its digest and commit (image-signature.sh); anything else is refused.
# Needs `git` with history back to the deployed commit (checkout
# `fetch-depth: 0`), `pulumi` with the stack selected, and `jq`.
#
# Where each service's tag comes from:
#   1. a green CI run triggered the deploy: sha-<DEPLOY_SHA>, for every service.
#      CI tags every image for a commit only once all its checks passed
#      (ci.yml, `publish`), so a green run means all four tags exist;
#   2. operator rollback (dispatch with EXPLICIT_TAG): that tag, for every service,
#      except a CMS that tag has no image for, which keeps what it runs;
#   3. otherwise the newest commit on develop's first-parent history, at or
#      before DEPLOY_SHA, whose sha-<commit> tag GHCR actually has.
#
# Case 3 used to read the Actions run index
# (`/actions/workflows/publish-images.yml/runs?branch=develop&status=success`).
# GitHub serves those filters from a search index with limits, and on 09-28 it
# twice returned a list without the newest backend build: a docs-only commit's
# deploy pinned the backend to a 09-11 image, the new UI spoke wire v2 to it,
# and every chat hung on "Denkt nach…". Git history and the registry are the
# two facts that decide what can be deployed, so the walk reads only those. A
# commit whose publish failed has no tag and is stepped over.
#
# The guard: the resolved commit must descend from (or equal) the one the stack
# last deployed, read from the stack output `deployedImages`. Nothing else ever
# compared the two, which is why that downgrade was silent. Only an explicit
# rollback may go backwards, and it says so.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
find_published_tag="${FIND_PUBLISHED_TAG:-$here/find-published-tag.sh}"
depth="${RESOLVE_DEPTH:-200}"
owner="$(printf '%s' "${GITHUB_REPOSITORY_OWNER:?}" | tr '[:upper:]' '[:lower:]')"
registry="ghcr.io/${owner}"
: "${DEPLOY_SHA:?}"
RUN_ID="${RUN_ID:-}"
EXPLICIT_TAG="${EXPLICIT_TAG:-}"

rollback=""
[ -z "$RUN_ID" ] && [ -n "$EXPLICIT_TAG" ] && rollback=1

log() { printf '%s\n' "$*" >&2; }

signing=""
[ ! -f "$here/../cosign.pub" ] || signing=1
if [ -n "$signing" ] && [ -z "${PIN_DIGESTS:-}" ]; then
  log "::error::a tag can move after it is verified: with cosign.pub, set PIN_DIGESTS=1."
  exit 1
fi

# Fail unless develop signed this digest for this commit.
require_signature() {
  local service="$1" ref="$2" commit="$3"
  [ -n "$signing" ] || return 0
  if [ -n "$commit" ] && "$here/image-signature.sh" verify "$ref" "$service" "commit:${commit}" >&2; then
    return 0
  fi
  log "::error::${service}: ${ref} carries no develop signature for commit ${commit:-<unknown>}; not deployed (docs/deployment/image-signing.md)."
  return 1
}

# The registry repository of a service. The CMS's image is named for its job
# alone (`cms`, ci/image_inputs.py); the older three keep their prefixed names.
repository_of() {
  case "$1" in
    cms|code-runner|browser-renderer|files|gotenberg) printf '%s' "$1" ;;
    *) printf 'grid-oib-%s' "$1" ;;
  esac
}

optional() {
  case "$1" in
    cms|code-runner|browser-renderer) return 0 ;;
    *) return 1 ;;
  esac
}

label_of() {
  case "$1" in
    cms) printf 'CMS' ;;
    *) printf '%s' "$1" ;;
  esac
}

config_key() {
  case "$1" in
    cms) printf 'cms%s' "$2" ;;
    code-runner) printf 'codeRunner%s' "$2" ;;
    browser-renderer) printf 'browserRenderer%s' "$2" ;;
  esac
}

enabled() {
  [ "$(pulumi config get "$(config_key "$1" Enabled)" 2>/dev/null || true)" = "true" ]
}

# The commit a ref was built at, when its tag is sha-<40 hex>; empty otherwise.
commit_of() {
  local tag="${1##*:}"
  [[ "$tag" =~ ^sha-([0-9a-f]{40})$ ]] && printf '%s' "${BASH_REMATCH[1]}"
  return 0
}

# What the stack last deployed. The committed stack file cannot say: CI's
# `pulumi config set` never reaches git, so `pulumi config get` on a fresh
# checkout reads `imageTag: latest` whatever is running. The stack output is
# written by the update itself.
deployed_json="$(pulumi stack output --json)" || {
  log "::error::could not read the stack outputs, so the deployed images are unknown."
  exit 1
}

deployed_ref() {
  jq -r --arg s "$1" '.deployedImages[$s] // empty' <<<"$deployed_json"
}

# The commit the deployed image was built at: `deployedCommits` once the stack
# pins digests (pin-digests.sh), else the commit in its sha-<40 hex> tag.
deployed_commit() {
  local commit
  commit="$(jq -r --arg s "$1" '.deployedCommits[$s] // empty' <<<"$deployed_json")"
  [ -n "$commit" ] || commit="$(commit_of "$2")"
  printf '%s' "$commit"
}

# Newest sha-<commit> tag GHCR has for the service on develop's first-parent
# history, at or before DEPLOY_SHA.
newest_published_tag() {
  local service="$1" rc=0 tag
  local -a candidates
  mapfile -t candidates < <(git rev-list --first-parent --max-count="$depth" "$DEPLOY_SHA" | sed 's/^/sha-/')
  [ "${#candidates[@]}" -gt 0 ] || { log "::error::git knows no history for $DEPLOY_SHA."; return 2; }
  tag="$(REPOSITORY="$(repository_of "$service")" "$find_published_tag" "$owner" "$service" "${candidates[@]}")" || rc=$?
  case "$rc" in
    0) printf '%s' "$tag" ;;
    1) return 1 ;;
    *) log "::error::${service}: the registry lookup failed; refusing to guess an older image."; return 2 ;;
  esac
}

resolve_ref() {
  local service="$1" deployed="$2" tag rc=0
  if [ -n "$RUN_ID" ]; then
    tag="sha-${DEPLOY_SHA}"
  elif [ -n "$rollback" ]; then
    tag="$EXPLICIT_TAG"
    # The CMS image exists only from the commit that added it, so a rollback to
    # an older tag keeps the CMS it runs rather than pull a tag GHCR never had.
    # verify-image-tag.sh checks the other three before this runs.
    if optional "$service"; then
      local label repository
      label="$(label_of "$service")"
      repository="$(repository_of "$service")"
      REPOSITORY="$repository" "$find_published_tag" "$owner" "$service" "$tag" >/dev/null || rc=$?
      if [ "$rc" -eq 1 ] && [ -n "$deployed" ]; then
        log "::warning::${service}: ${tag} has no ${label} image; keeping the deployed ${deployed}"
        printf '%s' "$deployed"
        return 0
      fi
      if [ "$rc" -eq 1 ]; then
        # Nothing to keep. With the CMS on, its Deployment would pull a tag GHCR
        # never had and `pulumi up` would wait out its timeout on it: fail now.
        if enabled "$service"; then
          log "::error::${service}: ${tag} has no ${label} image and none is deployed. Set $(config_key "$service" Image) to a published ${label} image (ghcr.io/${owner}/${repository}:sha-<commit>), or $(config_key "$service" Enabled)=false, and dispatch again."
          return 1
        fi
        log "::warning::${service}: ${tag} has no ${label} image and none is deployed; the ${label} is off, so its image ref stays empty"
        return 0
      fi
      [ "$rc" -eq 0 ] || { log "::error::${service}: the registry lookup failed; refusing to guess."; return 1; }
    fi
  else
    tag="$(newest_published_tag "$service")" || rc=$?
    if [ "$rc" -eq 1 ]; then
      if [ -z "$deployed" ] && optional "$service" && ! enabled "$service"; then
        log "::warning::${service}: no image in the last ${depth} develop commits and none is deployed; it is off, so its image ref stays empty"
        return 0
      fi
      [ -n "$deployed" ] || {
        log "::error::${service}: no image in the last ${depth} develop commits and no deployed ref to keep."
        return 1
      }
      log "::warning::${service}: no image in the last ${depth} develop commits; keeping the deployed ${deployed}"
      printf '%s' "$deployed"
      return 0
    fi
    [ "$rc" -eq 0 ] || return 1
  fi
  printf '%s' "${registry}/$(repository_of "$service"):${tag}"
}

# Fail when `new` would move the service back past what is deployed, unless
# an operator asked for exactly that.
guard() {
  local service="$1" deployed="$2" new="$3" old_commit new_commit
  old_commit="$(deployed_commit "$service" "$deployed")"
  new_commit="$(commit_of "$new")"
  if [ -z "$old_commit" ] || [ -z "$new_commit" ]; then
    log "::warning::${service}: deployed ref '${deployed:-none}' or resolved ref '${new}' is not a sha-<40 hex> tag; cannot check it is not a downgrade."
    return 0
  fi
  if ! git cat-file -e "${old_commit}^{commit}" 2>/dev/null; then
    log "::warning::${service}: the deployed commit ${old_commit} is not in this checkout; cannot check it is not a downgrade."
    return 0
  fi
  git merge-base --is-ancestor "$old_commit" "$new_commit" && return 0
  if [ -n "$rollback" ]; then
    log "::warning::${service}: operator rollback from ${deployed} to ${new}, an older commit. Allowed because imageTag was set by hand."
    return 0
  fi
  log "::error::${service}: refusing to downgrade. Deployed ${deployed} is not an ancestor of resolved ${new}. If the registry lookup is right and you want the older image, dispatch Deploy (staging) with imageTag=sha-${new_commit}."
  return 1
}

# CI builds an image only when its inputs change, and `publish` retags it
# sha-<commit> for every commit (ci.yml), so the tag moves while the digest
# stays. Pinning the digest leaves an unchanged service's ref, and so its pods,
# as they are. An unchanged digest keeps the deployed commit, which keys the
# backend's PostHog release.
# Prints "<ref> <commit>".
pin_digest() {
  local service="$1" deployed="$2" new="$3" commit found pinned rc=0
  commit="$(commit_of "$new")"
  if [ -z "$commit" ]; then
    [ "$new" != "$deployed" ] || commit="$(deployed_commit "$service" "$deployed")"
    # Only what the stack already runs may be named other than by sha- tag.
    if [ -n "$signing" ] && [ "$new" != "$deployed" ]; then
      log "::error::${service}: '${new}' is not a sha-<40 hex> tag, so no signature covers it."
      return 1
    fi
    require_signature "$service" "$new" "$commit" || return 1
    printf '%s %s' "$new" "$commit"
    return 0
  fi
  found="$(WITH_DIGEST=1 REPOSITORY="$(repository_of "$service")" "$find_published_tag" "$owner" "$service" "sha-${commit}")" || rc=$?
  [ "$rc" -eq 0 ] || { log "::error::${service}: could not read the digest of ${new}."; return 1; }
  pinned="${new%:*}@${found#* }"
  require_signature "$service" "$pinned" "$commit" || return 1
  if [ "$pinned" = "$deployed" ]; then
    local kept
    kept="$(deployed_commit "$service" "$deployed")"
    [ -z "$kept" ] || commit="$kept"
    log "${service}: unchanged at ${pinned}"
  fi
  printf '%s %s' "$pinned" "$commit"
}

failed=0
out=""
commits='{}'
for service in backend frontend web cms code-runner browser-renderer files gotenberg; do
  var="$(printf '%s' "$service" | tr '[:lower:]-' '[:upper:]_')"
  deployed="$(deployed_ref "$service")"
  new="$(resolve_ref "$service" "$deployed")" || { failed=1; continue; }
  log "${service}: ${deployed:-unknown} -> ${new:-none}"
  [ -z "$new" ] || guard "$service" "$deployed" "$new" || failed=1
  if [ -n "${PIN_DIGESTS:-}" ] && [ -n "$new" ]; then
    pinned="$(pin_digest "$service" "$deployed" "$new")" || { failed=1; continue; }
    new="${pinned% *}"
    commit="${pinned##* }"
    out+="${var}_IMAGE_COMMIT=${commit}"$'\n'
    [ -z "$commit" ] || commits="$(jq -c --arg s "$service" --arg c "$commit" '. + {($s): $c}' <<<"$commits")"
  fi
  out+="${var}_IMAGE_REF=${new}"$'\n'
done

[ "$failed" -eq 0 ] || exit 1
[ -z "${PIN_DIGESTS:-}" ] || out+="IMAGE_COMMITS=${commits}"$'\n'
printf '%s' "$out"
