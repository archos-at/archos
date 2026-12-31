#!/usr/bin/env bash
# What Turbopack compiled for the last push's web app image, as the start of a `next build` in this checkout.
# Straight from the registry, because Docker would write its gigabyte twice.
# Expects REGISTRY and GHCR_TOKEN (the job's GITHUB_TOKEN, which may read packages).
# FETCH_PARTS above 1 downloads each layer in that many ranges at once.
set -euo pipefail
parts="${FETCH_PARTS:-1}"
into=apps/workspace/.next/cache
host="${REGISTRY%%/*}"
repository="${REGISTRY#*/}/$(python3 ci/image_inputs.py repository frontend)"
token="$(curl -fsS --retry 3 --max-time 20 -K - "https://$host/token?service=$host&scope=repository:$repository:pull" \
  <<<"user = \"${GITHUB_ACTOR:-ci}:${GHCR_TOKEN:?}\"" | jq -er .token)"

fetch() {
  curl -fsSL --retry 3 --max-time 120 -K - -H 'Accept: application/vnd.oci.image.manifest.v1+json' "https://$host/v2/$repository/$1" \
    <<<"header = \"Authorization: Bearer $token\""
}

# fetch_in_ranges DIGEST SIZE FILE: the registry redirects a blob to a signed URL that serves ranges.
fetch_in_ranges() {
  local url step pids=() i
  url="$(curl -fsS --retry 3 --max-time 30 -o /dev/null -w '%{redirect_url}' -K - "https://$host/v2/$repository/blobs/$1" \
    <<<"header = \"Authorization: Bearer $token\"")"
  [ -n "$url" ] || { fetch "blobs/$1" >"$3"; return; }
  step=$((($2 + parts - 1) / parts))
  for ((i = 0; i < parts && i * step < $2; i++)); do
    curl -fsS --retry 3 --max-time 120 -r "$((i * step))-$(((i + 1) * step - 1))" -o "$3.$i" -K - <<<"url = \"$url\"" &
    pids+=($!)
  done
  for i in "${!pids[@]}"; do wait "${pids[$i]}"; done
  for i in "${!pids[@]}"; do cat "$3.$i"; rm "$3.$i"; done >"$3"
  echo "${1#sha256:}  $3" | sha256sum -c --quiet -
}

mkdir -p "$into.part"
layers="$(fetch manifests/next-cache | jq -er '.layers[] | "\(.digest):\(.size)"')"
for layer in $layers; do
  digest="${layer%:*}"
  if [ "$parts" -gt 1 ]; then
    fetch_in_ranges "$digest" "${layer##*:}" "$into.blob"
    tar --zstd -x -C "$into.part" -f "$into.blob"
    rm "$into.blob"
  else
    fetch "blobs/$digest" | tar --zstd -x -C "$into.part"
  fi
done
rm -rf "$into"
mv "$into.part" "$into"
du -sh "$into"/turbopack/*
