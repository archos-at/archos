#!/usr/bin/env bash
# Sign an image CI publishes, or verify that develop signed it, with the key pair whose public half is
# cosign.pub beside the Pulumi program. No transparency log: it would publish the repository's names.
#
# Usage:
#   image-signature.sh install
#   image-signature.sh sign   <repository@sha256:…> <image> <inputs|commit>:<40 hex>
#   image-signature.sh verify <repository@sha256:…> <image> <inputs|commit>:<40 hex>
#
# The claim is signed into the signature and stored under a tag of its own, so two claims on one digest
# never overwrite each other. `sign` and `verify` need GITHUB_ACTOR and GH_TOKEN (packages: read, write
# to sign); `sign` also COSIGN_PRIVATE_KEY and COSIGN_PASSWORD. Run them only where cosign.pub exists:
# without one, nothing is signed and nothing is asked for a signature.
set -euo pipefail

version=v2.6.6
sha256=5fa3aa8eb78b8bdb29f129ee080a7581b411fa2240e270174f8b0ce18ef78905
key="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/cosign.pub"

refuse() { echo "::error::$*" >&2; exit 2; }

dir="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/cosign-$version"
cosign="$dir/cosign"
install_cosign() {
  if [ ! -x "$cosign" ]; then
    mkdir -p "$dir"
    local part
    part="$(mktemp "$dir/download.XXXXXX")"
    curl -fsSL -o "$part" "https://github.com/sigstore/cosign/releases/download/$version/cosign-linux-amd64"
    chmod +x "$part"
    mv "$part" "$cosign"
  fi
  echo "$sha256  $cosign" | sha256sum -c - >/dev/null 2>&1 || {
    rm -f "$cosign"
    refuse "cosign $version does not have the pinned checksum"
  }
}

mode="${1:?install, sign or verify}"
if [ "$mode" = install ]; then
  install_cosign
  exit 0
fi

ref="${2:?repository@digest}"
image="${3:?image name}"
claim="${4:?inputs:<40 hex> or commit:<40 hex>}"
[[ "$mode" == sign || "$mode" == verify ]] || refuse "not install, sign or verify: '$mode'"
[[ "$ref" =~ @sha256:[0-9a-f]{64}$ ]] || refuse "'$ref' names no digest"
[[ "$claim" =~ ^(inputs|commit):[0-9a-f]{40}$ ]] || refuse "not a claim: '$claim'"
[ -f "$key" ] || refuse "no public key at $key"
install_cosign

DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
printf '%s' "${GH_TOKEN:?}" | "$cosign" login "${ref%%/*}" -u "${GITHUB_ACTOR:?}" --password-stdin >/dev/null 2>&1

kind="${claim%%:*}"
value="${claim#*:}"
claimed=(--attachment-tag-prefix "${kind:0:1}-$value-" -a "image=$image" -a "$kind=$value")
if [ "$mode" = sign ]; then
  "$cosign" sign --yes --key env://COSIGN_PRIVATE_KEY --tlog-upload=false "${claimed[@]}" "$ref" >&2
else
  "$cosign" verify --key "$key" --insecure-ignore-tlog=true "${claimed[@]}" "$ref" >/dev/null
fi
