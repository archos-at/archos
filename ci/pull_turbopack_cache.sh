#!/usr/bin/env bash
# What Turbopack compiled for the last push's web app image, as the start of a `next build` in this checkout.
# Straight from the registry, because Docker would write its gigabyte twice.
# Expects REGISTRY and GHCR_TOKEN (the job's GITHUB_TOKEN, which may read packages).
set -euo pipefail
into=apps/workspace/.next/cache
host="${REGISTRY%%/*}"
repository="${REGISTRY#*/}/$(python3 ci/image_inputs.py repository frontend)"
token="$(curl -fsS --retry 3 --max-time 20 -K - "https://$host/token?service=$host&scope=repository:$repository:pull" \
  <<<"user = \"${GITHUB_ACTOR:-ci}:${GHCR_TOKEN:?}\"" | jq -er .token)"

fetch() {
  curl -fsSL --retry 3 --max-time 120 -K - -H 'Accept: application/vnd.oci.image.manifest.v1+json' "https://$host/v2/$repository/$1" \
    <<<"header = \"Authorization: Bearer $token\""
}

mkdir -p "$into.part"
layers="$(fetch manifests/next-cache | jq -er '.layers[].digest')"
for layer in $layers; do
  fetch "blobs/$layer" | tar --zstd -x -C "$into.part"
done
rm -rf "$into"
mv "$into.part" "$into"
du -sh "$into"/turbopack/*
