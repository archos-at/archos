#!/usr/bin/env bash
# The workspace, its BFF and the agent backend, running locally with a real
# signed-in session and no Docker and no WorkOS account.
#
#   local-stack.sh up               start what does not run yet on this code, migrate, wait until a page renders
#   local-stack.sh down             stop everything this stack started; the data stays
#   local-stack.sh reset            stop everything and drop this stack's data
#   local-stack.sh status           what runs, on which port
#   local-stack.sh flags [change]   show the office's feature flags, or change them: all, default, none, +flag, -flag
#   local-stack.sh sample           fill the office: a project with plans, a model, a page, a chat, an open point and a task
#   local-stack.sh session <user>   print a `wos-session` cookie value for anna, bert (admins) or clara (a plain member)
#   local-stack.sh token <user>     print a bearer token for /api/mcp, as that person's own client gets one (flag agent-mcp)
#   local-stack.sh zdr on|off       switch the office's zero data retention (through the API)
#   local-stack.sh model <id>       pick one model for every agent group of the office (through the API)
#   local-stack.sh files            build the real file service, which `up` then runs in place of the fake one
#   local-stack.sh psql [args]      psql on the app database, as the superuser
#   local-stack.sh ui-env <cmd>     run a command in the UI's directory with the UI's settings
#   local-stack.sh copy-ui <dir>    a copy of the UI to run a second stack from (see LOCAL_STACK_UI_DIR)
#   local-stack.sh sweep <name>     run one scheduled sweep now, as the worker does on a clock (none runs on one here)
#   local-stack.sh check            a browser signs in, works through the app and opens every main page with every flag on
#   local-stack.sh smoke            the browser check: anna adds a memory note, bert sees none
#   local-stack.sh smoke-ask        the chat path: anna asks in a project as the office MCP does, and it must answer
#   local-stack.sh explore <path>   Bombadil explores from <path> as anna and checks bombadil/spec.ts (explore.sh)
#   local-stack.sh measure [path…]  layout shift, LCP, axe and overflow of the main pages, desktop and phone, against a budget
#   local-stack.sh previews         only `next dev`, for the /dev/* previews and screenshots (no database, no backend)
#
# Sign in at the address `up` and `status` print: fake-workos.mjs shows the
# office's people. Settings and ports: defaults.sh.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=defaults.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/defaults.sh"

RUN_DIR="$LOCAL_STACK_DIR/run"
LOG_DIR="$LOCAL_STACK_DIR/logs"
PG_DIR="$LOCAL_STACK_DIR/postgres"   # the cluster and its unix socket
PG_DATA="$PG_DIR/data"
UI_URL="http://localhost:$LOCAL_STACK_UI_PORT"
WORKOS_URL="http://127.0.0.1:$LOCAL_STACK_WORKOS_PORT"
DB_URL_RUNTIME="postgres://app_rw:$LOCAL_STACK_DB_PASSWORD@127.0.0.1:$LOCAL_STACK_PG_PORT/app"
DB_URL_OWNER="postgres://agent@127.0.0.1:$LOCAL_STACK_PG_PORT/app"
REDIS_URL_LOCAL="redis://127.0.0.1:$LOCAL_STACK_REDIS_PORT/0"

# shellcheck source-path=SCRIPTDIR source=processes.sh
. "$STACK_SCRIPTS/processes.sh"
# shellcheck source-path=SCRIPTDIR source=stores.sh
. "$STACK_SCRIPTS/stores.sh"
# shellcheck source-path=SCRIPTDIR source=services.sh
. "$STACK_SCRIPTS/services.sh"
# shellcheck source-path=SCRIPTDIR source=ui.sh
. "$STACK_SCRIPTS/ui.sh"
files_env
runner_env
ui_env

# Every process a port belongs to, in the order `down` stops them.
COMPONENTS="previews gateway next jobs chat api runner files objects qdrant llm workos redis"

port_of() {
  case $1 in
    previews) echo "$LOCAL_STACK_PREVIEW_PORT" ;; gateway) echo "$LOCAL_STACK_UI_PORT" ;; next) echo "$LOCAL_STACK_NEXT_PORT" ;;
    chat) echo "$LOCAL_STACK_CHAT_PORT" ;; api) echo "$LOCAL_STACK_API_PORT" ;; files) echo "$LOCAL_STACK_FILES_PORT" ;;
    runner) echo "$LOCAL_STACK_RUNNER_PORT" ;; objects) echo "$LOCAL_STACK_S3_PORT" ;; qdrant) echo "$LOCAL_STACK_QDRANT_PORT" ;; llm) echo "$LOCAL_STACK_LLM_PORT" ;;
    workos) echo "$LOCAL_STACK_WORKOS_PORT" ;; redis) echo "$LOCAL_STACK_REDIS_PORT" ;;
  esac
}

# What this `up` starts, given its settings.
components_needed() {
  echo redis workos api chat gateway
  [ "$LOCAL_STACK_UI_MODE" = production ] || echo next
  [ "$LOCAL_STACK_LLM" != fake ] || echo llm
  [ "$RUNNER_KIND" != ours ] || echo runner
  case "$FILES_KIND" in real) echo files qdrant objects ;; fake) echo files qdrant ;; esac
}

# This checkout's place from its first start on, or the next free one when another checkout just took it.
take_place() {
  if [ -z "$LOCAL_STACK_PLACE" ]; then
    wait_for_place "$LOCAL_STACK_DIR" || die "$(place_owner "$LOCAL_STACK_DIR") works on $LOCAL_STACK_DIR right now"
  elif ! claim_place "$LOCAL_STACK_DIR"; then
    say "$(place_owner "$LOCAL_STACK_DIR") took $LOCAL_STACK_DIR first; taking the next place"
    exec bash "$0" "$command" 9>&-
  fi
  mkdir -p "$RUN_DIR" "$LOG_DIR"
  files_env # again: the command this one waited for may have changed the file service
  ui_env
}

# A checkout without a stack of its own must not stop or drop the one it was offered.
place_is_not_anothers() {
  local owner
  owner="$(place_owner "$LOCAL_STACK_DIR")"
  [ -z "$LOCAL_STACK_PLACE" ] || [ -z "$owner" ] || [ "$owner" = "$REPO_ROOT" ] ||
    die "this checkout has no stack; $LOCAL_STACK_DIR is the one of $owner. Fix: task local:up"
}

app_db() { "$PGBIN/psql" -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U postgres -d app -qAtX -v ON_ERROR_STOP=1 "$@"; }

# ── commands ─────────────────────────────────────────────────────────────────

# Every reason not to start, before anything has started.
preflight() {
  local name
  [ -x "$REPO_ROOT/.venv/bin/python" ] || die "no backend venv; run \`task setup\` first"
  [ -x "$PGBIN/initdb" ] || die "no PostgreSQL server binaries; install postgresql-16 or set PGBIN"
  command -v redis-server >/dev/null 2>&1 || die "redis-server is not installed (it stands in for Dragonfly)"
  ui_preflight
  pg_running || ! port_taken "$LOCAL_STACK_PG_PORT" || die "port $LOCAL_STACK_PG_PORT (postgres) is taken by another process"
  for name in $(components_needed); do claim_port "$name" "$(port_of "$name")"; done
  [ "$LOCAL_STACK_UI_MODE" = production ] || running next || next_lock_free
}

# The slow starts overlap: the build runs beside everything it does not read,
# which is all but the release notes. The UI starts after the api role answers,
# since it writes the platform's model defaults on its first boot and reads them
# from the backend.
cmd_up() {
  local started=$SECONDS ui backend build=""
  preflight
  [ "$FILES_KIND" != real ] || files_build # before the build: cargo and Next.js would fight over a first one
  release_notes
  ui="$(ui_hash)"
  if [ "$LOCAL_STACK_UI_MODE" = production ]; then
    set -m # a process group of its own, so a start that fails takes the build with it
    ui_build "$ui" &
    build=$!
    set +m
    trap 'kill -TERM -- "-$build" 2>/dev/null || true' EXIT
  fi
  postgres_up
  database_migrate
  redis_up
  workos_up
  llm_up
  runner_up
  [ "$FILES_KIND" = elsewhere ] || vector_store_up
  [ "$FILES_KIND" != real ] || object_store_up
  [ -z "${LOCAL_STACK_FLAGS:-}" ] || cmd_flags "default,+${LOCAL_STACK_FLAGS//,/,+}" >/dev/null
  backend="$(backend_hash)"
  backend_up api "$LOCAL_STACK_API_PORT" "$backend"
  backend_up chat "$LOCAL_STACK_CHAT_PORT" "$backend"
  files_up
  if [ -n "$build" ]; then
    wait "$build"
    trap - EXIT
  fi
  wait_http api "http://127.0.0.1:$LOCAL_STACK_API_PORT/health" 240
  ui_up "$ui"
  jobs_up "$ui"
  wait_http gateway "http://127.0.0.1:$LOCAL_STACK_UI_PORT/api/health" 300
  wait_http chat "http://127.0.0.1:$LOCAL_STACK_CHAT_PORT/health" 240
  page_renders
  say "up in $((SECONDS - started)) s. Open $UI_URL and pick a person; for a script: $0 session anna"
  [ "$(app_db -c "SELECT count(*) FROM projects")" != 0 ] || say "office: empty. A project somebody has worked in: task local:sample"
  [ "$FILES_KIND" != fake ] || say "files: fake-files.mjs, which reads no PDF. The real service: task local:files (seven to nine minutes, once per machine)"
  [ "$RUNNER_KIND" != none ] || say "scripts: script-run and the agent's execute are not offered. Fix: task runner:install, then task local:up"
  [ "$LOCAL_STACK_LLM" != fake ] || say "model: fake-llm.mjs, which answers every turn with one fixed text. A real one: LOCAL_STACK_LLM=provider with OPENROUTER_API_KEY"
}

cmd_down() {
  local name
  for name in $COMPONENTS; do stop "$name"; done
  rm -f "${RUN_DIR:?}/ui-mode"
  if [ -x "$PGBIN/pg_ctl" ] && pg_running; then
    as_pg "'$PGBIN/pg_ctl' -D '$PG_DATA' -m fast -w stop" >/dev/null
    say "postgres stopped"
  fi
}

# Only what `up` makes again. Evidence, explorations and measurements stay.
cmd_reset() {
  local name take=claim_place
  [ -n "$LOCAL_STACK_PLACE" ] || take=wait_for_place
  "$take" "$LOCAL_STACK_DIR" || die "$LOCAL_STACK_DIR is the stack of $(place_owner "$LOCAL_STACK_DIR") by now; nothing dropped"
  cmd_down
  for name in postgres redis files files-service qdrant-fake qdrant-provider objects runner logs run workos-signing-key.json flags.json files-kind checkout; do
    rm -rf "${LOCAL_STACK_DIR:?}/${name:?}"
  done
  say "dropped this stack's data in $LOCAL_STACK_DIR"
}

cmd_status() {
  local name port state
  printf '%-9s %-6s %-8s %s\n' component port state pid
  if pg_running; then state=up; else state=down; fi
  printf '%-9s %-6s %-8s %s\n' postgres "$LOCAL_STACK_PG_PORT" "$state" "$(head -1 "$PG_DATA/postmaster.pid" 2>/dev/null || true)"
  for name in redis workos llm qdrant objects files runner api chat jobs next gateway previews; do
    port="$(port_of "$name")"
    if running "$name"; then state=up; elif [ -n "$port" ] && port_taken "$port"; then state=foreign; else state=down; fi
    printf '%-9s %-6s %-8s %s\n' "$name" "${port:--}" "$state" "$(pid_of "$name")"
  done
  printf '\ndata %s\nlogs %s\nopen %s\nfiles %s\n' "$LOCAL_STACK_DIR" "$LOG_DIR" "$UI_URL" "$FILES_KIND"
}

cmd_session() { "${WORKOS_ENV[@]}" node "$STACK_SCRIPTS/fake-workos.mjs" mint "${1:-anna}"; }

cmd_token() { "${WORKOS_ENV[@]}" node "$STACK_SCRIPTS/fake-workos.mjs" token "${1:-anna}"; }

cmd_flags() { mkdir -p "$LOCAL_STACK_DIR" && "${WORKOS_ENV[@]}" node "$STACK_SCRIPTS/fake-workos.mjs" flags "$@"; }

cmd_files() {
  mkdir -p "$LOG_DIR"
  files_build
  take_place
  [ "$(cat "$LOCAL_STACK_DIR/files-kind" 2>/dev/null)" != fake ] ||
    say "files: what was uploaded so far stays with fake-files.mjs; LOCAL_STACK_FILES=fake task local:up shows it again"
  echo real >"$LOCAL_STACK_DIR/files-kind"
  say "files: built. The next task local:up runs it"
}

# api_put PATH JSON: as anna, the office's admin.
api_put() {
  local cookie
  cookie="$(cmd_session anna)"
  curl -sS -X PUT "http://127.0.0.1:$LOCAL_STACK_UI_PORT$1" -H 'content-type: application/json' \
    -H "cookie: wos-session=$cookie" --data "$2" -w '\nHTTP %{http_code}\n'
}

cmd_zdr() {
  case "${1:-}" in
    on) api_put /api/organization/model-config/zdr '{"enabled":true}' ;;
    off) api_put /api/organization/model-config/zdr '{"enabled":false}' ;;
    *) die "usage: $0 zdr on|off" ;;
  esac
}

cmd_model() {
  local model=${1:-} groups group body=''
  [ -n "$model" ] || die "usage: $0 model <openrouter model id>"
  groups="agent small vision"
  for group in $groups; do body="$body${body:+,}\"$group\":{\"model\":\"$model\"}"; done
  api_put /api/organization/model-config "{\"overrides\":{$body},\"comment\":\"local stack\"}"
}

cmd_sweep() {
  cd "$LOCAL_STACK_UI_DIR" && exec "${UI_ENV[@]}" bun run "$STACK_SCRIPTS/run-sweep.mjs" "$@"
}

# Prints the id of the project somebody has worked in.
cmd_sample() {
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE="$(cmd_session anna)" \
    "$REPO_ROOT/.venv/bin/python" "$STACK_SCRIPTS/sample-office.py"
}

flags_to_check() {
  case "${1:-}" in "" | usual | all) ;; *) die "check takes usual or all, not '$1'" ;; esac
}

# cmd_check [usual|all]: only the half of these flags.
cmd_check() {
  local flags=${1:-}
  [ "$(cat "$RUN_DIR/ui-mode" 2>/dev/null)" = production ] || die "check needs the production UI: next dev compiles each page on its first visit. Fix: task local:up"
  local model=provider sample
  sample="$(bash "$STACK_SCRIPTS/local-stack.sh" sample)"
  ! running llm || model=fake
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_UI_DIR="$LOCAL_STACK_UI_DIR" LOCAL_STACK_LLM="$model" LOCAL_STACK_CHECK_DIR="$LOCAL_STACK_DIR/check" LOCAL_STACK_SAMPLE_PROJECT="$sample" \
    LOCAL_STACK_FILES_KIND="$(cat "$RUN_DIR/files-kind")" node "$STACK_SCRIPTS/check.cjs" "$flags"
  [ "$flags" = usual ] || cmd_smoke_ask # another agent may ask only with a flag few offices have
}

cmd_smoke() {
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE_ANNA="$(cmd_session anna)" \
    LOCAL_STACK_COOKIE_BERT="$(cmd_session bert)" node "$STACK_SCRIPTS/smoke-memory.cjs"
}

cmd_smoke_ask() {
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE_ANNA="$(cmd_session anna)" \
    node "$STACK_SCRIPTS/smoke-ask.mjs" "$@"
}

cmd_explore() {
  [ "$(cat "$RUN_DIR/ui-mode" 2>/dev/null)" = production ] ||
    die "explore needs the production UI: under next dev a page reloads in a loop once Bombadil loads it before it compiled. Fix: LOCAL_STACK_UI_MODE=production task local:up"
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE="$(cmd_session "${EXPLORE_USER:-anna}")" \
    LOCAL_STACK_EXPLORE_DIR="$LOCAL_STACK_DIR/explore" bash "$STACK_SCRIPTS/explore.sh" "$@"
}

# with_flags CHANGE CMD...: the office's flags changed for one command.
with_flags() {
  local held="$LOCAL_STACK_DIR/flags.json"
  FLAGS_BEFORE="$(cat "$held" 2>/dev/null || true)"
  trap 'if [ -n "$FLAGS_BEFORE" ]; then printf %s "$FLAGS_BEFORE" >"${LOCAL_STACK_DIR:?}/flags.json"; else rm -f "${LOCAL_STACK_DIR:?}/flags.json"; fi' EXIT
  cmd_flags "$1" >/dev/null
  "${@:2}"
}

cmd_measure() {
  [ "$(cat "$RUN_DIR/ui-mode" 2>/dev/null)" = production ] ||
    die "measure needs the production UI: next dev compiles while it is measured. Fix: LOCAL_STACK_UI_MODE=production task local:up"
  app_db -f "$STACK_SCRIPTS/seed-office.sql"
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE="$(cmd_session anna)" \
    LOCAL_STACK_MEASURE_PROJECT="$(app_db -c "SELECT id FROM projects WHERE name = 'Messprojekt Lindengasse'")" \
    LOCAL_STACK_MEASURE_EMPTY_PROJECT="$(app_db -c "SELECT id FROM projects WHERE name = 'Sanierung Amtshaus'")" \
    LOCAL_STACK_MEASURE_DIR="$LOCAL_STACK_DIR/measure" node "$STACK_SCRIPTS/measure.cjs" "$@"
}

command=${1:-}
shift || true
case "$command" in up | previews | files) ;; *) place_is_not_anothers ;; esac
case "$command" in
  # What these two start must not inherit the lock, or it outlives them.
  up) take_place; cmd_up 9>&- ;;
  down)
    wait_for_place "$LOCAL_STACK_DIR" || die "$LOCAL_STACK_DIR is the stack of $(place_owner "$LOCAL_STACK_DIR") by now; nothing stopped"
    place_is_not_anothers
    cmd_down
    ;;
  reset) cmd_reset ;;
  status) cmd_status ;;
  flags) cmd_flags "$@" ;;
  sample) with_flags "+agent-requests,+skills,+task-automation" cmd_sample ;;
  session) cmd_session "$@" ;;
  token) cmd_token "$@" ;;
  zdr) cmd_zdr "$@" ;;
  model) cmd_model "$@" ;;
  files) cmd_files ;;
  psql) exec "$PGBIN/psql" -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U postgres -d app "$@" ;;
  ui-env) cd "$LOCAL_STACK_UI_DIR" && exec "${UI_ENV[@]}" "$@" ;;
  copy-ui) cmd_copy_ui "$@" ;;
  sweep) cmd_sweep "$@" ;;
  check) flags_to_check "$@"; with_flags default cmd_check "$@" ;;
  smoke) cmd_smoke ;;
  smoke-ask) cmd_smoke_ask "$@" ;;
  explore) cmd_explore "$@" ;;
  measure) with_flags "+${LOCAL_STACK_MEASURE_FLAGS//,/,+}" cmd_measure "$@" ;;
  previews) take_place; cmd_previews 9>&- ;;
  *) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
