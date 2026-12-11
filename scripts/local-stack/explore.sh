#!/usr/bin/env bash
# Bombadil explores a running local stack as a signed-in user: it clicks, types,
# scrolls and navigates at random and checks the properties in
# bombadil/spec.ts after every step. Run it through `local-stack.sh explore`,
# which supplies the origin and the session cookie.
#
#   explore.sh <path> [bombadil browser test options…]
#
# Needs LOCAL_STACK_UI_ORIGIN, LOCAL_STACK_COOKIE and LOCAL_STACK_EXPLORE_DIR.
# EXPLORE_MINUTES (default 5) bounds the run. The binary is $BOMBADIL_BIN, else
# ~/.cache/bombadil/<version>/bombadil, downloaded there once and checked
# against the sha256 pinned below. Chrome is $CHROME, else Playwright's
# Chromium, else whatever Bombadil finds on PATH.
set -euo pipefail

BOMBADIL_VERSION="0.8.0"
# Upstream publishes no checksums; these are the digests of the v0.8.0 assets
# as first downloaded (2026-12-02).
bombadil_asset() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) echo "x86_64-linux d9d1d2832cb23c874744a4f20526d2064ce8571c31f8ecd01ddf8e1c44da4814" ;;
    Linux-aarch64) echo "aarch64-linux 8ac5e26b609296ec7017480220baf310617b9a799352c6fd5e723b2a30d246d3" ;;
    Darwin-arm64) echo "aarch64-darwin 2ea26a68ac9b5296a8828ff138fb17a3343f7e8cf50647e9d1a81074505f995c" ;;
    *) return 1 ;;
  esac
}

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SPEC="$HERE/bombadil/spec.ts"

die() { printf 'explore: %s\n' "$*" >&2; exit 1; }

sha256_of() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

resolve_bombadil() {
  if [ -n "${BOMBADIL_BIN:-}" ]; then echo "$BOMBADIL_BIN"; return; fi
  local dir="${XDG_CACHE_HOME:-$HOME/.cache}/bombadil/$BOMBADIL_VERSION"
  if [ -x "$dir/bombadil" ]; then echo "$dir/bombadil"; return; fi
  local asset name digest
  asset=$(bombadil_asset) || die "no Bombadil $BOMBADIL_VERSION build for $(uname -s)-$(uname -m); set BOMBADIL_BIN"
  name="${asset% *}"
  digest="${asset#* }"
  mkdir -p "$dir"
  printf '==> downloading Bombadil %s (%s)\n' "$BOMBADIL_VERSION" "$name" >&2
  curl -fsSL --retry 3 -o "$dir/bombadil.download" \
    "https://github.com/antithesishq/bombadil/releases/download/v$BOMBADIL_VERSION/bombadil-$name"
  if [ "$(sha256_of "$dir/bombadil.download")" != "$digest" ]; then
    rm -f "$dir/bombadil.download"
    die "the Bombadil $BOMBADIL_VERSION download does not match its pinned sha256"
  fi
  chmod +x "$dir/bombadil.download"
  mv "$dir/bombadil.download" "$dir/bombadil"
  echo "$dir/bombadil"
}

resolve_chrome() {
  if [ -n "${CHROME:-}" ]; then echo "$CHROME"; return; fi
  local candidate
  for candidate in \
    /opt/pw-browsers/chromium-*/chrome-linux64/chrome \
    /opt/pw-browsers/chromium-*/chrome-linux-arm64/chrome \
    "${HOME}"/.cache/ms-playwright/chromium-*/chrome-linux64/chrome \
    "${HOME}"/.cache/ms-playwright/chromium-*/chrome-linux-arm64/chrome \
    "${HOME}"/Library/Caches/ms-playwright/chromium-*/chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium; do
    if [ -x "$candidate" ]; then echo "$candidate"; return; fi
  done
}

path=${1:-}
[ -n "$path" ] || die "usage: local-stack.sh explore <path, e.g. /app/projects> [bombadil options…]"
shift
[ -n "${LOCAL_STACK_UI_ORIGIN:-}" ] && [ -n "${LOCAL_STACK_COOKIE:-}" ] && [ -n "${LOCAL_STACK_EXPLORE_DIR:-}" ] \
  || die "run through \`local-stack.sh explore\`: the origin, the cookie or the trace directory is missing"

bin=$(resolve_bombadil)
chrome=$(resolve_chrome)
mkdir -p "$LOCAL_STACK_EXPLORE_DIR"
slug=$(printf '%s' "$path" | tr -c 'A-Za-z0-9' '-' | sed 's/^-*//; s/-*$//')
trace="$LOCAL_STACK_EXPLORE_DIR/$(date -u +%Y%m%dT%H%M%SZ)-${slug:-root}.bin"

# No JavaScript instrumentation: its coverage only feeds Antithesis, and the
# default also rewrites the inline <script>s that carry each page's server
# payload, so React reports a hydration mismatch on every load.
args=(
  browser test
  --headless
  --time-limit "${EXPLORE_MINUTES:-5}m"
  --instrument-javascript ""
  --width 1280 --height 844
  --cookie "wos-session=$LOCAL_STACK_COOKIE; Path=/; HttpOnly"
  --output-path "$trace"
)
if [ "$(id -u)" = 0 ]; then args+=(--no-sandbox); fi

printf '==> exploring %s%s for %s min; trace %s\n' "$LOCAL_STACK_UI_ORIGIN" "$path" "${EXPLORE_MINUTES:-5}" "$trace" >&2
status=0
CHROME="$chrome" "$bin" "${args[@]}" "$@" "$LOCAL_STACK_UI_ORIGIN$path" "$SPEC" || status=$?
printf '==> exit %s. Read it: %s trace %s | grep -B2 -A12 violated\n' "$status" "$bin" "$trace" >&2
printf '==> step through it: %s browser inspect %s\n' "$bin" "$trace" >&2
exit "$status"
