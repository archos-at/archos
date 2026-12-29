# shellcheck shell=bash
# Sourced by local-stack.sh: the UI, as a production build behind server.js or as
# `next dev`, and what either needs before it starts.

UI_NEXT="${LOCAL_STACK_UI_DIR:?}/.next"

# The UI's environment: a real AuthKit session against fake-workos.mjs.
ui_env() {
  local provider=(OPENROUTER_API_KEY="${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-}}")
  [ "$LOCAL_STACK_LLM" != fake ] || read -r -a provider <<<"$(model_provider_env)"
  UI_ENV=(env APP_ENV=development NEXT_TELEMETRY_DISABLED=1 REQUIRE_AUTH=true
    APP_DATABASE_URL="$DB_URL_RUNTIME" REDIS_URL="$REDIS_URL_LOCAL"
    BACKEND_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT" BACKEND_CHAT_URL="http://127.0.0.1:$LOCAL_STACK_CHAT_PORT"
    INTERNAL_API_TOKEN="$LOCAL_STACK_INTERNAL_TOKEN" "${FILES_ENV[@]}"
    WORKOS_CLIENT_ID="$LOCAL_STACK_CLIENT_ID" WORKOS_API_KEY=sk_test_local_stack
    WORKOS_COOKIE_PASSWORD="$LOCAL_STACK_COOKIE_PASSWORD"
    NEXT_PUBLIC_WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback" WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback"
    WORKOS_API_HOSTNAME=127.0.0.1 WORKOS_API_HTTPS=false WORKOS_API_PORT="$LOCAL_STACK_WORKOS_PORT"
    LOCAL_STACK_WORKOS_ORIGIN="$WORKOS_URL" NODE_OPTIONS="${NODE_OPTIONS:-} --require $STACK_SCRIPTS/workos-redirect.cjs" "${provider[@]}"
    LOCAL_STACK_AUTHKIT_DOMAIN="$LOCAL_STACK_AUTHKIT_DOMAIN" WORKOS_AUTHKIT_DOMAIN="${WORKOS_AUTHKIT_DOMAIN:-$LOCAL_STACK_AUTHKIT_DOMAIN}"
    CODE_RUNNER_URL="${RUNNER_URL:-}" CAD_RELEASE_URL="${CAD_RELEASE_URL:-}"
    FILE_SERVER_RELEASE_URL="${FILE_SERVER_RELEASE_URL:-}")
}

# Every page imports the release notes, and git holds only their sources.
release_notes() {
  local notes=bff/release-notes/release-notes.generated.json own="$REPO_ROOT/apps/workspace"
  [ -d "$LOCAL_STACK_UI_DIR/bff/release-notes" ] || return 0
  if [ ! -f "$own/$notes" ] || [ -n "$(find "$REPO_ROOT/releasenotes" -newer "$own/$notes" -type f -print -quit)" ]; then
    say "ui: release notes (task release:artifacts)"
    task -d "$REPO_ROOT" release:artifacts >>"$LOG_DIR/release-notes.log" 2>&1 ||
      die "the release notes could not be built, and every page needs them ($LOG_DIR/release-notes.log)"
    touch "$own/$notes"
  fi
  [ "$LOCAL_STACK_UI_DIR" = "$own" ] || cp "$own/$notes" "$LOCAL_STACK_UI_DIR/$notes"
}

# The `next dev` that runs in the UI's directory, whoever started it.
next_dev_pid() {
  local pid
  pid="$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$UI_NEXT/dev/lock" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then echo "$pid"; fi
}

# Next allows one `next dev` per directory; say whose it is instead of its error.
next_lock_free() {
  local pid
  pid="$(next_dev_pid)"
  if [ -n "$pid" ] && [ "$pid" != "$(pid_of next)" ]; then
    die "a next dev (pid $pid) already runs in $LOCAL_STACK_UI_DIR. Stop it, or run this stack from a copy: $0 copy-ui <dir>, then LOCAL_STACK_UI_DIR=<dir>"
  fi
}

# Turbopack's dev cache written under another commit, or while files vanished,
# keeps signalling changed modules: the page then reloads itself every second.
# The stamp stands beside the build: `next dev` empties the directory itself.
fresh_dev_build() {
  drop_old_dev_build
  mkdir -p "$UI_NEXT/dev"
  checkout_head >"$UI_NEXT/dev-checkout"
}

checkout_head() { git -C "$REPO_ROOT" rev-parse HEAD 2>/dev/null || echo none; }

# It takes a gigabyte, and the next `next dev` would not use it.
drop_old_dev_build() {
  if [ -d "$UI_NEXT/dev" ] && [ "$(cat "$UI_NEXT/dev-checkout" 2>/dev/null)" != "$(checkout_head)" ] && [ -z "$(next_dev_pid)" ]; then
    say "next dev: dropping $UI_NEXT/dev, built at another commit"
    rm -rf "${LOCAL_STACK_UI_DIR:?}/.next/dev"
  fi
}

# What `bun run dev:next` does before it starts, without its fixed port.
stage_ui_assets() {
  say "ui: staging pdf.js, Excalidraw, view libraries and MCP app assets"
  (cd "$LOCAL_STACK_UI_DIR" && node scripts/copy-pdfjs-assets.mjs && node scripts/copy-excalidraw-assets.mjs && node scripts/copy-view-libs.mjs &&
    bun run build:mcp-apps) >>"$1" 2>&1 || die "staging the UI's assets failed; its log is $1"
}

# Every prerequisite of the UI, each refused with its fix before anything starts.
ui_preflight() {
  case "$LOCAL_STACK_UI_MODE" in dev | production) ;; *) die "LOCAL_STACK_UI_MODE is '$LOCAL_STACK_UI_MODE'; it takes dev or production" ;; esac
  node "$LOCAL_STACK_UI_DIR/scripts/check-install.mjs" || exit 1
  local free_mb
  free_mb=$(df -Pm "$LOCAL_STACK_UI_DIR" | awk 'NR==2 {print $4}')
  if [ -n "$free_mb" ] && [ "$free_mb" -lt "$LOCAL_STACK_MIN_FREE_MB" ]; then
    die "only ${free_mb} MB free under $LOCAL_STACK_UI_DIR, ${LOCAL_STACK_MIN_FREE_MB} MB needed: Turbopack's cache fails with ENOSPC and every page answers 500. Fix: free disk ($UI_NEXT is yours to drop; other checkouts' .next and node_modules are the usual weight)"
  fi
  if ! grep -q "agentUpgrade: false" "$LOCAL_STACK_UI_DIR/next.config.ts"; then
    die "next.config.ts lacks experimental.agentUpgrade: false. Under a coding agent next dev then exits 1 after printing an upgrade notice. Fix: restore it"
  fi
}

# One gigabyte after the first build and 25 MB more with each: without it the next build takes two minutes once.
drop_big_ui_cache() {
  [ -d "$UI_NEXT/cache" ] || return 0
  if [ "$(du -sk "$UI_NEXT/cache" | cut -f1)" -gt $((LOCAL_STACK_UI_CACHE_MB * 1024)) ]; then
    say "ui: starting its build cache anew, it passed $LOCAL_STACK_UI_CACHE_MB MB"
    rm -rf "${LOCAL_STACK_UI_DIR:?}/.next/cache"
  fi
}

ui_hash() { checkout_hash "$LOCAL_STACK_UI_DIR" .; }

# ui_build HASH: the build of exactly this code, or a new one. The build gets
# only what it inlines: under UI_ENV its NODE_OPTIONS loads workos-redirect.cjs
# into the build's production workers, which refuse it, and it sits idle.
ui_build() {
  local stamp="$UI_NEXT/local-stack-build" is="$1 $UI_URL"
  [ ! -f "$UI_NEXT/dev-checkout" ] || drop_old_dev_build
  if [ -f "$UI_NEXT/BUILD_ID" ] && [ "$(cat "$stamp" 2>/dev/null)" = "$is" ]; then
    say "ui: the build is of this code"
    return 0
  fi
  stop gateway
  say "ui: building (about 2 min the first time, 20 s after a change; log $LOG_DIR/build.log)"
  mkdir -p "$UI_NEXT"
  drop_big_ui_cache
  echo unfinished >"$stamp"
  (cd "$LOCAL_STACK_UI_DIR" && env NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback" \
    bun run build) >"$LOG_DIR/build.log" 2>&1 </dev/null ||
    { tail -n 40 "$LOG_DIR/build.log" >&2; die "the production build failed; its log is above ($LOG_DIR/build.log)"; }
  say "ui: $(grep -m 1 -o 'Compiled.*' "$LOG_DIR/build.log" || echo built)"
  echo "$is" >"$stamp"
}

# ui_up HASH: the gateway on the build of that code, or before `next dev`.
ui_up() {
  local heap_mb="${LOCAL_STACK_UI_HEAP_MB:-384}" # one person's use; without it the server keeps 1 GB after a hundred pages
  echo "$LOCAL_STACK_UI_MODE" >"$RUN_DIR/ui-mode"
  if [ "$LOCAL_STACK_UI_MODE" = production ]; then
    stop next
    start gateway "$LOCAL_STACK_UI_DIR" "$1" "${UI_ENV[@]}" NODE_ENV=production LOCAL_STACK_UI_MODE=production \
      PORT="$LOCAL_STACK_UI_PORT" HOSTNAME=127.0.0.1 node --max-old-space-size=$heap_mb server.js
    return
  fi
  if ! running next; then
    next_lock_free
    fresh_dev_build
    stage_ui_assets "$LOG_DIR/next.log"
  fi
  start next "$LOCAL_STACK_UI_DIR" dev "${UI_ENV[@]}" node node_modules/next/dist/bin/next dev --turbopack \
    -H 127.0.0.1 -p "$LOCAL_STACK_NEXT_PORT"
  start gateway "$LOCAL_STACK_UI_DIR" "$(checkout_hash "$LOCAL_STACK_UI_DIR" server.js)" "${UI_ENV[@]}" \
    PORT="$LOCAL_STACK_UI_PORT" HOSTNAME=127.0.0.1 NEXT_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_NEXT_PORT" node server.js
}

# A signed-in page, not only /api/health: that one answers 200 while every page
# is a 500. Under `next dev` this also compiles the shell all pages share.
page_renders() {
  local path=/app/projects status log=gateway
  [ "$LOCAL_STACK_UI_MODE" = production ] || log=next
  status="$(curl -s -o "$LOG_DIR/first-page.html" -w '%{http_code}' --max-time 300 \
    -H "cookie: wos-session=$(cmd_session anna)" "$UI_URL$path" || true)"
  [ "$status" = 200 ] && return 0
  tail -n 40 "$LOG_DIR/$log.log" >&2
  die "every process answers, but $path answers $status to a signed-in person; the log is above ($LOG_DIR/$log.log)"
}

cmd_previews() {
  LOCAL_STACK_UI_MODE=dev
  ui_preflight
  release_notes
  claim_port previews "$LOCAL_STACK_PREVIEW_PORT"
  if ! running previews; then
    next_lock_free
    fresh_dev_build
    stage_ui_assets "$LOG_DIR/previews.log"
  fi
  start previews "$LOCAL_STACK_UI_DIR" dev env APP_ENV=development NEXT_TELEMETRY_DISABLED=1 \
    node node_modules/next/dist/bin/next dev --turbopack -p "$LOCAL_STACK_PREVIEW_PORT"
  local probe="http://localhost:$LOCAL_STACK_PREVIEW_PORT/dev/atoms"
  if ! (wait_http previews "$probe" 300); then
    if grep -q "ENOSPC" "$LOG_DIR/previews.log"; then
      die "next dev ran out of disk (ENOSPC). Fix: free disk, drop $UI_NEXT, then again"
    fi
    if grep -q "You must provide a redirect URI" "$LOG_DIR/previews.log"; then
      die "AuthKit found no redirect URI. An .env.local in $LOCAL_STACK_UI_DIR that blanks NEXT_PUBLIC_WORKOS_REDIRECT_URI wins over this script's; fix or remove it"
    fi
    exit 1
  fi
  say "previews up: http://localhost:$LOCAL_STACK_PREVIEW_PORT/dev/<name> (log $LOG_DIR/previews.log). Stop: task local:down"
}

# Always from this checkout's apps/workspace, whatever LOCAL_STACK_UI_DIR says:
# that variable usually already names the copy about to be made.
cmd_copy_ui() {
  local target=${1:-} source="$REPO_ROOT/apps/workspace"
  [ -n "$target" ] || die "usage: $0 copy-ui <dir>"
  [ ! -e "$target" ] || die "$target exists; pick a new directory"
  [ -d "$source/node_modules" ] || die "no node_modules in $source; run \`task setup\` first"
  mkdir -p "$target"
  say "copying $source to $target (sources copied, node_modules hard-linked)"
  tar -C "$source" --exclude=./node_modules --exclude=./.next -cf - . | tar -C "$target" -xf -
  cp -al "$source/node_modules" "$target/node_modules"
  say "done. Never run an install in either copy while they share node_modules. Use: LOCAL_STACK_UI_DIR=$target"
}
