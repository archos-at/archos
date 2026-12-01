#!/usr/bin/env bash
# Print the manifest digest (sha256:...) GHCR serves for <owner>/<repository>:<tag>.
#
# Usage: image-digest.sh <owner> <repository> <tag>
# Needs GITHUB_ACTOR and GH_TOKEN (a token with `packages: read`).
# Exits non-zero with nothing on stdout when the registry gives no digest.
set -euo pipefail

owner="$(printf '%s' "${1:?owner}" | tr '[:upper:]' '[:lower:]')"
image_path="${owner}/${2:?repository}"
tag="${3:?tag}"

pull_token="$(curl -sSL --connect-timeout 10 --max-time 30 -u "${GITHUB_ACTOR}:${GH_TOKEN}" \
  "https://ghcr.io/token?service=ghcr.io&scope=repository:${image_path}:pull" \
  | jq -r '.token // empty' || true)"
[ -n "$pull_token" ] || exit 2

digest="$(curl -sSL --connect-timeout 10 --max-time 30 --head \
  -H "Authorization: Bearer ${pull_token}" \
  -H 'Accept: application/vnd.oci.image.index.v1+json' \
  -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.list.v2+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
  "https://ghcr.io/v2/${image_path}/manifests/${tag}" \
  | tr -d '\r' | awk 'tolower($1) == "docker-content-digest:" { print $2 }' || true)"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
printf '%s\n' "$digest"
