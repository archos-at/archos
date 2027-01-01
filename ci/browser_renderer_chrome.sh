#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
dest="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/browser-renderer-image"
image="$(sed -n 's/^FROM \(ghcr\.io\/puppeteer\/puppeteer[^ ]*\) AS renderer$/\1/p' "$root/apps/browser-renderer/Dockerfile")"
[ -n "$image" ] || { echo "error: apps/browser-renderer/Dockerfile has no ghcr.io/puppeteer/puppeteer stage named renderer" >&2; exit 1; }

python3 "$root/ci/image_files.py" "$image" "$dest" home/pptruser/.cache/puppeteer/chrome-headless-shell
chrome="$(find "$dest" -path '*/chrome-headless-shell-linux64/chrome-headless-shell' -type f)"
"$chrome" --version
echo "BROWSER_RENDERER_CHROME=$chrome" >>"${GITHUB_ENV:-/dev/stdout}"
