#!/usr/bin/env bash
# What Turbopack compiled for the last push's web app image, as the start of a `next build` in this checkout.
# Expects REGISTRY and GHCR_TOKEN (the job's GITHUB_TOKEN, which may read packages).
set -euo pipefail
into=apps/workspace/.next/cache
ref="${REGISTRY:?}/$(python3 ci/image_inputs.py repository frontend):next-cache"
DOCKER_CONFIG="$(mktemp -d)"
export DOCKER_CONFIG
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
printf %s "${GHCR_TOKEN:?}" | docker login "${REGISTRY%%/*}" --username "${GITHUB_ACTOR:-ci}" --password-stdin
docker pull --quiet "$ref"
container="$(docker create "$ref" none)"
mkdir -p "$into.part"
docker cp "$container:/turbopack" "$into.part/"
docker rm "$container"
rm -rf "$into"
mv "$into.part" "$into"
du -sh "$into"/turbopack/*
