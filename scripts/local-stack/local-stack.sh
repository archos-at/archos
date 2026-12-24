#!/usr/bin/env bash
# The workspace, its BFF and the agent backend, running locally with a real
# signed-in session and no WorkOS account; containers only for LOCAL_STACK_JOBS.
#
#   local-stack.sh up               start everything, migrate the database, wait until healthy
#   local-stack.sh down             stop everything this stack started
#   local-stack.sh status           what runs, on which port
#   local-stack.sh session <user>   print a `wos-session` cookie value for anna, bert (admins) or clara (a plain member)
#   local-stack.sh zdr on|off       switch the office's zero data retention (through the API)
#   local-stack.sh model <id>       pick one model for every agent group of the office (through the API)
#   local-stack.sh psql [args]      psql on the app database, as the superuser
#   local-stack.sh ui-env <cmd>     run a command in the UI's directory with the UI's settings
#   local-stack.sh copy-ui <dir>    a copy of the UI to run a second stack from (see LOCAL_STACK_UI_DIR)
#   local-stack.sh sweep <name>     run one scheduled sweep now, as the worker would (which runs only with LOCAL_STACK_JOBS)
#   local-stack.sh smoke            the browser check: anna adds a memory note, bert sees none
#   local-stack.sh smoke-ask        the chat path: anna asks in a project as the office MCP does, and it must answer
#   local-stack.sh explore <path>   Bombadil explores from <path> as anna and checks bombadil/spec.ts (explore.sh)
#   local-stack.sh measure [path…]  layout shift, LCP, axe and overflow of the main pages, desktop and phone, against a budget
#   local-stack.sh previews         only `next dev`, for the /dev/* previews and screenshots (no database, no backend)
#
# Postgres 16 (server binaries), Redis, the UI (`next dev` behind server.js) and
# the backend in its two roles (`api`, `chat`), plus fake-workos.mjs and
# fake-files.mjs, test doubles of the WorkOS API and of the file service
# (apps/files; FILES_URL names a real one). LOCAL_STACK_JOBS=true adds the job
# engine (two containers) and the BFF's job worker. Settings and ports: defaults.sh.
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
CHECKPOINT_URL="postgres://agent@127.0.0.1:$LOCAL_STACK_PG_PORT/checkpoints"
REDIS_URL_LOCAL="redis://127.0.0.1:$LOCAL_STACK_REDIS_PORT/0"
FILES_ENV=(FILES_URL="${FILES_URL:-http://localhost:$LOCAL_STACK_FILES_PORT}" FILES_TOKEN="$LOCAL_STACK_FILES_TOKEN")

say() { printf '==> %s\n' "$*" >&2; }
die() { printf 'local-stack: %s\n' "$*" >&2; exit 1; }

# ── processes ─────────────────────────────────────────────────────────────────

port_taken() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

pid_of() { cat "$RUN_DIR/$1.pid" 2>/dev/null || true; }

running() {
  local pid
  pid="$(pid_of "$1")"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

# Refuse a port someone else holds. Ours (a pid file whose process lives) is fine.
claim_port() {
  local name=$1 port=$2
  if running "$name"; then return 0; fi
  if port_taken "$port"; then
    die "port $port ($name) is taken by another process. Set LOCAL_STACK_*_PORT (defaults.sh) or stop it."
  fi
}

# start NAME DIR CMD...: in its own session, so `down` can stop the whole tree.
start() {
  local name=$1 dir=$2
  shift 2
  if running "$name"; then
    say "$name already running (pid $(pid_of "$name"))"
    return 0
  fi
  local launcher=()
  if command -v setsid >/dev/null 2>&1; then launcher=(setsid); fi
  (cd "$dir" && exec "${launcher[@]}" "$@") >>"$LOG_DIR/$name.log" 2>&1 </dev/null &
  echo $! >"$RUN_DIR/$name.pid"
  say "$name started (pid $!, log $LOG_DIR/$name.log)"
}

stop() {
  local name=$1 pid _
  pid="$(pid_of "$name")"
  rm -f "$RUN_DIR/$name.pid"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null || return 0
  kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
  for _ in $(seq 1 40); do
    kill -0 "$pid" 2>/dev/null || { say "$name stopped"; return 0; }
    sleep 0.25
  done
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
  say "$name killed after 10 s"
}

# wait_until NAME SECONDS WHAT CMD...: until CMD succeeds, or the process died.
wait_until() {
  local name=$1 limit=$2 what=$3 _
  shift 3
  for _ in $(seq 1 "$limit"); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    if [ -n "$(pid_of "$name")" ] && ! running "$name"; then
      tail -n 30 "$LOG_DIR/$name.log" >&2 || true
      die "$name exited while starting; its log is above ($LOG_DIR/$name.log)"
    fi
    sleep 1
  done
  tail -n 30 "$LOG_DIR/$name.log" >&2 || true
  die "$name did not $what within $limit s ($LOG_DIR/$name.log)"
}

# wait_http NAME URL SECONDS: until the URL answers 2xx, or the process died.
wait_http() { wait_until "$1" "$3" "answer $2" curl -fsS -o /dev/null --max-time 5 "$2"; }

# ── postgres ─────────────────────────────────────────────────────────────────

# initdb and pg_ctl refuse to run as root; a root shell runs them as `postgres`.
as_pg() {
  if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else sh -c "$1"; fi
}

psql_super() {
  "$PGBIN/psql" -X -v ON_ERROR_STOP=1 -qtA -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U postgres "$@"
}

pg_running() { [ -f "$PG_DATA/PG_VERSION" ] && as_pg "'$PGBIN/pg_ctl' -D '$PG_DATA' status" >/dev/null 2>&1; }

postgres_up() {
  [ -x "$PGBIN/initdb" ] || die "no PostgreSQL server binaries; install postgresql-16 or set PGBIN"
  mkdir -p "$PG_DIR"
  if [ "$(id -u)" = 0 ]; then
    id postgres >/dev/null 2>&1 || die "running as root and there is no 'postgres' user to run the server as"
    chown postgres "$PG_DIR"
    as_pg "test -x '$PG_DIR'" || die "the postgres user cannot reach $PG_DIR; set LOCAL_STACK_DIR outside /root"
  fi
  if [ ! -f "$PG_DATA/PG_VERSION" ]; then
    say "initialising a cluster in $PG_DATA"
    as_pg "'$PGBIN/initdb' -D '$PG_DATA' -U postgres --auth=trust" >/dev/null
  fi
  if pg_running; then
    say "postgres already running"
  else
    if port_taken "$LOCAL_STACK_PG_PORT"; then die "port $LOCAL_STACK_PG_PORT (postgres) is taken by another process"; fi
    as_pg "'$PGBIN/pg_ctl' -D '$PG_DATA' -l '$PG_DIR/server.log' -w \
      -o \"-p $LOCAL_STACK_PG_PORT -k '$PG_DIR' -c listen_addresses=127.0.0.1\" start" >/dev/null
    say "postgres started on 127.0.0.1:$LOCAL_STACK_PG_PORT (log $PG_DIR/server.log)"
  fi
}

# The deploy's own steps, in the deploy's order (deploy/compose: postgres-rename,
# migrate, postgres-rename-roles), on every `up`: each is idempotent, and a
# migration added since the last `up` is applied by drizzle-kit like on a deploy.
database_migrate() {
  export PGOPTIONS="-c client_min_messages=warning"
  if [ "$(psql_super -d postgres -c "SELECT 1 FROM pg_roles WHERE rolname = 'agent'")" != 1 ]; then
    psql_super -d postgres -c "CREATE ROLE agent LOGIN SUPERUSER"
  fi
  if [ "$(psql_super -d postgres -c "SELECT 1 FROM pg_database WHERE datname = 'app'")" != 1 ]; then
    psql_super -d postgres -c "CREATE DATABASE app OWNER agent"
  fi
  if [ "$(psql_super -d postgres -c "SELECT 1 FROM pg_database WHERE datname = 'checkpoints'")" != 1 ]; then
    psql_super -d postgres -c "CREATE DATABASE checkpoints OWNER agent"
  fi
  local rename=(env PATH="$PGBIN:$PATH" PGHOST="$PG_DIR" PGPORT="$LOCAL_STACK_PG_PORT" PGUSER=postgres
    RUNTIME_PASSWORD="$LOCAL_STACK_DB_PASSWORD" sh "$REPO_ROOT/deploy/postgres/rename-legacy-names.sh")
  say "database: roles (deploy/postgres/rename-legacy-names.sh)"
  ENSURE_RLS_ROLES=1 "${rename[@]}" >>"$LOG_DIR/migrate.log" 2>&1
  say "database: migrations (drizzle-kit migrate, as the deploy runs it)"
  (cd "$LOCAL_STACK_UI_DIR" && APP_MIGRATION_DATABASE_URL="$DB_URL_OWNER" \
    node node_modules/drizzle-kit/bin.cjs migrate) >>"$LOG_DIR/migrate.log" 2>&1 ||
    { tail -n 20 "$LOG_DIR/migrate.log" >&2; die "migration failed ($LOG_DIR/migrate.log)"; }
  "${rename[@]}" after-migrate >>"$LOG_DIR/migrate.log" 2>&1
}

# ── the other processes ──────────────────────────────────────────────────────

redis_up() {
  command -v redis-server >/dev/null 2>&1 || die "redis-server is not installed (it stands in for Dragonfly)"
  claim_port redis "$LOCAL_STACK_REDIS_PORT"
  mkdir -p "$LOCAL_STACK_DIR/redis"
  start redis "$LOCAL_STACK_DIR/redis" redis-server --port "$LOCAL_STACK_REDIS_PORT" --bind 127.0.0.1 \
    --dir "$LOCAL_STACK_DIR/redis" --save "" --appendonly no
}

# The environment of fake-workos.mjs, for `start` and for `session`.
WORKOS_ENV=(env LOCAL_STACK_DIR="$LOCAL_STACK_DIR" LOCAL_STACK_UI_DIR="$LOCAL_STACK_UI_DIR"
  LOCAL_STACK_WORKOS_PORT="$LOCAL_STACK_WORKOS_PORT" WORKOS_CLIENT_ID="$LOCAL_STACK_CLIENT_ID"
  WORKOS_COOKIE_PASSWORD="$LOCAL_STACK_COOKIE_PASSWORD")

workos_up() {
  claim_port workos "$LOCAL_STACK_WORKOS_PORT"
  start workos "$STACK_SCRIPTS" "${WORKOS_ENV[@]}" node fake-workos.mjs serve
}

llm_up() {
  case "$LOCAL_STACK_LLM" in
    provider) return 0 ;;
    fake) ;;
    *) die "LOCAL_STACK_LLM is '$LOCAL_STACK_LLM'; it takes provider or fake" ;;
  esac
  claim_port llm "$LOCAL_STACK_LLM_PORT"
  start llm "$STACK_SCRIPTS" env LOCAL_STACK_LLM_PORT="$LOCAL_STACK_LLM_PORT" node fake-llm.mjs
  wait_http llm "http://127.0.0.1:$LOCAL_STACK_LLM_PORT/health" 30
}

files_up() {
  [ -z "${FILES_URL:-}" ] || return 0
  claim_port files "$LOCAL_STACK_FILES_PORT"
  start files "$STACK_SCRIPTS" env LOCAL_STACK_DIR="$LOCAL_STACK_DIR" LOCAL_STACK_FILES_PORT="$LOCAL_STACK_FILES_PORT" \
    "${FILES_ENV[@]}" node fake-files.mjs
  wait_http files "http://127.0.0.1:$LOCAL_STACK_FILES_PORT/livez" 30
}

# ── background jobs (LOCAL_STACK_JOBS=true) ──────────────────────────────────

ENGINE_TENANT_ID="707d0855-80ab-4e1f-a156-f1c4546cbf52" # the tenant `hatchet-admin quickstart` seeds
# Named by the stack's directory: two stacks on one machine keep two engines.
STACK_ID="local-stack-$(printf %s "$LOCAL_STACK_DIR" | cksum | cut -d ' ' -f 1)"
ENGINE_CONTAINER="$STACK_ID-engine"
ENGINE_DB_CONTAINER="$STACK_ID-engine-db"
ENGINE_URL="http://127.0.0.1:$LOCAL_STACK_ENGINE_API_PORT"
ENGINE_TOKEN="$RUN_DIR/engine.token"
CONTAINERS=$LOCAL_STACK_CONTAINERS
ENGINE_FRESH=false

case "$LOCAL_STACK_JOBS" in
  true | false) ;;
  *) die "LOCAL_STACK_JOBS is '$LOCAL_STACK_JOBS'; it takes true or false" ;;
esac
jobs_on() { [ "$LOCAL_STACK_JOBS" = true ]; }

image_present() {
  "$CONTAINERS" image inspect "$1" >/dev/null 2>&1 && return 0
  say "engine: pulling $1"
  "$CONTAINERS" pull "$1" >>"$LOG_DIR/engine.log" 2>&1 || die "pulling $1 failed ($LOG_DIR/engine.log)"
}

engine_containers_rm() {
  local container
  for container in "$ENGINE_CONTAINER" "$ENGINE_DB_CONTAINER"; do
    "$CONTAINERS" kill "$container" >/dev/null 2>&1 || true
    "$CONTAINERS" rm -f "$container" >/dev/null 2>&1 || true
  done
  "$CONTAINERS" network rm "$STACK_ID" >/dev/null 2>&1 || true
}

# Each container runs in the foreground under `start`: its log, pid file and
# `stop` work as for every other process. Every engine starts on an empty database.
engine_up() {
  command -v "$CONTAINERS" >/dev/null 2>&1 ||
    die "LOCAL_STACK_JOBS=true runs the engine in containers, and there is no $CONTAINERS. Fix: install it, or name another in LOCAL_STACK_CONTAINERS"
  if running engine; then
    say "engine already running (pid $(pid_of engine))"
    return 0
  fi
  ENGINE_FRESH=true
  rm -f "$ENGINE_TOKEN"
  stop engine-db
  engine_containers_rm
  image_present "$LOCAL_STACK_ENGINE_DB_IMAGE"
  image_present "$LOCAL_STACK_ENGINE_IMAGE"
  "$CONTAINERS" network create "$STACK_ID" >/dev/null
  start engine-db "$LOCAL_STACK_DIR" "$CONTAINERS" run --rm --name "$ENGINE_DB_CONTAINER" --network "$STACK_ID" \
    -e POSTGRES_USER=hatchet -e POSTGRES_PASSWORD=hatchet -e POSTGRES_DB=hatchet \
    "$LOCAL_STACK_ENGINE_DB_IMAGE" postgres -c max_connections=200
  # Over TCP: the image's first-boot server takes only socket connections, and then restarts.
  wait_until engine-db 60 "accept connections" \
    "$CONTAINERS" exec "$ENGINE_DB_CONTAINER" pg_isready -q -h 127.0.0.1 -d hatchet -U hatchet
  # ci/hatchet_engine.sh's environment, with the stack's two published ports in
  # the addresses the token names. Inside the container the engine keeps 8888 and 7077.
  start engine "$LOCAL_STACK_DIR" "$CONTAINERS" run --rm --name "$ENGINE_CONTAINER" --network "$STACK_ID" \
    -p "127.0.0.1:$LOCAL_STACK_ENGINE_API_PORT:8888" -p "127.0.0.1:$LOCAL_STACK_ENGINE_PORT:7077" \
    -e DATABASE_URL="postgresql://hatchet:hatchet@$ENGINE_DB_CONTAINER:5432/hatchet?sslmode=disable" \
    -e SERVER_AUTH_COOKIE_DOMAIN=localhost -e SERVER_AUTH_COOKIE_INSECURE=t -e SERVER_AUTH_SET_EMAIL_VERIFIED=t \
    -e SERVER_GRPC_BIND_ADDRESS=0.0.0.0 -e SERVER_GRPC_INSECURE=t -e SERVER_GRPC_PORT=7077 \
    -e SERVER_GRPC_BROADCAST_ADDRESS="127.0.0.1:$LOCAL_STACK_ENGINE_PORT" -e SERVER_URL="$ENGINE_URL" \
    -e SERVER_INTERNAL_CLIENT_INTERNAL_GRPC_BROADCAST_ADDRESS=127.0.0.1:7077 \
    "$LOCAL_STACK_ENGINE_IMAGE"
}

# Ready once its API answers /api/ready (ci/hatchet_engine.sh says why that is
# enough), then a token for the UI and the worker, kept in the run directory.
engine_ready() {
  wait_until engine 180 "report ready on $ENGINE_URL/api/ready" curl -fsS -o /dev/null --max-time 5 "$ENGINE_URL/api/ready"
  [ -s "$ENGINE_TOKEN" ] && return 0
  local output token
  output="$("$CONTAINERS" exec "$ENGINE_CONTAINER" ./hatchet-admin token create \
    --config ./config --tenant-id "$ENGINE_TENANT_ID" --name local-stack 2>&1 || true)"
  token="$(grep -oE 'eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+' <<<"$output" | tail -1 || true)"
  if [ -z "$token" ]; then
    printf '%s\n' "$output" >&2
    die "hatchet-admin token create printed no token; its output is above"
  fi
  (umask 077 && printf '%s\n' "$token" >"$ENGINE_TOKEN")
  say "engine ready on 127.0.0.1:$LOCAL_STACK_ENGINE_PORT (dashboard $ENGINE_URL, log $LOG_DIR/engine.log)"
}

# The engine's address and token, as hatchetEnv() gives the frontend and bff-jobs pods.
jobs_env() {
  jobs_on && [ -s "$ENGINE_TOKEN" ] || return 0
  echo "HATCHET_CLIENT_TOKEN=$(cat "$ENGINE_TOKEN")" "HATCHET_CLIENT_HOST_PORT=127.0.0.1:$LOCAL_STACK_ENGINE_PORT" \
    "HATCHET_CLIENT_SERVER_URL=$ENGINE_URL" "HATCHET_CLIENT_API_URL=$ENGINE_URL" HATCHET_CLIENT_TLS_STRATEGY=none
}

# What the UI held when it started, for `ui_jobs_match_running`.
engine_held() {
  if jobs_on && running engine; then echo "engine $(pid_of engine)"; elif jobs_on; then echo "a new engine"; else echo none; fi
}

# The `bff-jobs` pod: `node workers/jobs/index.js` on the bundle its image is
# built with, built again on each start. A short drain, inside `stop`'s 10 s.
worker_up() {
  local engine_env
  read -r -a engine_env <<<"$(jobs_env)"
  claim_port jobs "$LOCAL_STACK_JOBS_PORT"
  if [ "$ENGINE_FRESH" = true ]; then stop jobs; fi
  if ! running jobs; then
    say "jobs: bun run build:jobs (the worker's bundle, log $LOG_DIR/jobs.log)"
    (cd "$LOCAL_STACK_UI_DIR" && bun run build:jobs) >>"$LOG_DIR/jobs.log" 2>&1 </dev/null ||
      die "building the worker's bundle failed; its log is $LOG_DIR/jobs.log"
  fi
  start jobs "$LOCAL_STACK_UI_DIR" "${UI_ENV[@]}" "${engine_env[@]}" PORT="$LOCAL_STACK_JOBS_PORT" BFF_JOBS_DRAIN_SECONDS=5 \
    node workers/jobs/index.js
}

engine_down() {
  local started
  started="$(pid_of engine)$(pid_of engine-db)"
  stop engine
  stop engine-db
  rm -f "$ENGINE_TOKEN"
  if { [ -n "$started" ] || jobs_on; } && command -v "$CONTAINERS" >/dev/null 2>&1; then engine_containers_rm; fi
}

# The provider the backend's model clients call: OpenRouter, or fake-llm.mjs.
backend_llm_env() {
  if [ "$LOCAL_STACK_LLM" = fake ]; then
    echo "OPENROUTER_BASE_URL=http://127.0.0.1:$LOCAL_STACK_LLM_PORT/api/v1" "OPENROUTER_API_KEY=local-stack-fake-llm"
  else
    echo "OPENROUTER_API_KEY=$LOCAL_STACK_BACKEND_LLM_KEY"
  fi
}

# REQUIRE_AUTH and, when on, the validator's keys: fake-workos.mjs signs the sessions.
backend_auth_env() {
  case "$LOCAL_STACK_BACKEND_AUTH" in
    false) echo "REQUIRE_AUTH=false" ;;
    true) echo "REQUIRE_AUTH=true" "WORKOS_CLIENT_ID=$LOCAL_STACK_CLIENT_ID" \
      "WORKOS_JWKS_URL=$WORKOS_URL/sso/jwks/$LOCAL_STACK_CLIENT_ID" ;;
    *) die "LOCAL_STACK_BACKEND_AUTH is '$LOCAL_STACK_BACKEND_AUTH'; it takes true or false" ;;
  esac
}

backend_up() {
  local role=$1 port=$2 llm_env auth_env more_env
  read -r -a more_env <<<"$LOCAL_STACK_BACKEND_ENV"
  read -r -a llm_env <<<"$(backend_llm_env)"
  read -r -a auth_env <<<"$(backend_auth_env)"
  claim_port "$role" "$port"
  mkdir -p "$LOCAL_STACK_DIR/backend"
  local data="$LOCAL_STACK_DIR/backend"
  # The SQLite stores default to the working directory, the repository root.
  start "$role" "$REPO_ROOT" env PROCESS_ROLE="$role" APP_ENV=development LOG_LEVEL=INFO PYTHONWARNINGS=ignore \
    DEV_ENV=cli PYTHONPATH="$REPO_ROOT/packages/agent/src" "${auth_env[@]}" \
    FRONTEND_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT" INTERNAL_API_TOKEN="$LOCAL_STACK_INTERNAL_TOKEN" \
    REDIS_URL="$REDIS_URL_LOCAL" "${FILES_ENV[@]}" "${llm_env[@]}" \
    JOB_PAYLOAD_KEK="$LOCAL_STACK_JOB_PAYLOAD_KEK" \
    CHECKPOINT_DB="$CHECKPOINT_URL" NAT_JOB_STORE_DB_URL="sqlite+aiosqlite:///$data/jobs.db" \
    SUMMARY_DB="sqlite+aiosqlite:///$data/summaries.db" "${more_env[@]}" \
    "$REPO_ROOT/.venv/bin/nat" serve --config_file "$LOCAL_STACK_BACKEND_CONFIG" --host 127.0.0.1 --port "$port"
}

# Next allows one `next dev` per directory; say whose it is instead of its error.
next_lock_free() {
  local lock="$LOCAL_STACK_UI_DIR/.next/dev/lock" pid
  [ -f "$lock" ] || return 0
  pid="$(sed -n 's/.*"pid":\([0-9]*\).*/\1/p' "$lock")"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && [ "$pid" != "$(pid_of next)" ]; then
    die "a next dev (pid $pid) already runs in $LOCAL_STACK_UI_DIR. Stop it, or run this stack from a copy: $0 copy-ui <dir>, then LOCAL_STACK_UI_DIR=<dir>"
  fi
}

# The UI's environment: a real AuthKit session against fake-workos.mjs.
UI_ENV=(env APP_ENV=development NEXT_TELEMETRY_DISABLED=1 REQUIRE_AUTH=true
  APP_DATABASE_URL="$DB_URL_RUNTIME" REDIS_URL="$REDIS_URL_LOCAL"
  BACKEND_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT" BACKEND_CHAT_URL="http://127.0.0.1:$LOCAL_STACK_CHAT_PORT"
  INTERNAL_API_TOKEN="$LOCAL_STACK_INTERNAL_TOKEN" "${FILES_ENV[@]}"
  WORKOS_CLIENT_ID="$LOCAL_STACK_CLIENT_ID" WORKOS_API_KEY=sk_test_local_stack
  WORKOS_COOKIE_PASSWORD="$LOCAL_STACK_COOKIE_PASSWORD"
  NEXT_PUBLIC_WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback" WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback"
  WORKOS_API_HOSTNAME=127.0.0.1 WORKOS_API_HTTPS=false WORKOS_API_PORT="$LOCAL_STACK_WORKOS_PORT"
  LOCAL_STACK_WORKOS_ORIGIN="$WORKOS_URL" NODE_OPTIONS="${NODE_OPTIONS:-} --require $STACK_SCRIPTS/workos-redirect.cjs"
  OPENROUTER_API_KEY="${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-}}")
read -r -a _more_ui_env <<<"$LOCAL_STACK_UI_ENV"
UI_ENV+=("${_more_ui_env[@]}")

# What `bun run dev:next` does before it starts, without its fixed port. In the
# background, because it needs nothing of the stack: `ui_up` waits for it.
ASSETS_PID=""
stage_ui_assets() {
  say "ui: staging pdf.js, Excalidraw, view libraries and MCP app assets"
  (cd "$LOCAL_STACK_UI_DIR" && node scripts/copy-pdfjs-assets.mjs && node scripts/copy-excalidraw-assets.mjs && node scripts/copy-view-libs.mjs &&
    bun run build:mcp-apps) >>"$LOG_DIR/next.log" 2>&1 &
  ASSETS_PID=$!
}

ui_up() {
  claim_port next "$LOCAL_STACK_NEXT_PORT"
  claim_port gateway "$LOCAL_STACK_UI_PORT"
  case "$LOCAL_STACK_UI_MODE" in
    dev) ;;
    production) ui_up_production; return ;;
    *) die "LOCAL_STACK_UI_MODE is '$LOCAL_STACK_UI_MODE'; it takes dev or production" ;;
  esac
  echo dev >"$RUN_DIR/ui-mode"
  local engine_env
  read -r -a engine_env <<<"$(jobs_env)"
  if ! running next; then
    next_lock_free
    fresh_dev_build
    if [ -z "$ASSETS_PID" ]; then stage_ui_assets; fi
    wait "$ASSETS_PID" || die "staging the UI's assets failed; its log is $LOG_DIR/next.log"
  fi
  start next "$LOCAL_STACK_UI_DIR" "${UI_ENV[@]}" "${engine_env[@]}" node node_modules/next/dist/bin/next dev --turbopack \
    -H 127.0.0.1 -p "$LOCAL_STACK_NEXT_PORT"
  running gateway || engine_held >"$RUN_DIR/ui-jobs"
  start gateway "$LOCAL_STACK_UI_DIR" "${UI_ENV[@]}" "${engine_env[@]}" PORT="$LOCAL_STACK_UI_PORT" HOSTNAME=127.0.0.1 \
    NEXT_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_NEXT_PORT" node server.js
}

# `next dev` compiles a route when it is first asked for, /api/mcp for 12 s. Asked here, while the
# chat role still boots, the first chat turn does not wait for it. Each answers a refusal, unread.
compile_first_turn() {
  local route
  for route in mcp agent-asks internal/turn-context; do
    curl -s -o /dev/null --max-time 60 "http://127.0.0.1:$LOCAL_STACK_NEXT_PORT/api/$route" >/dev/null 2>&1 </dev/null &
  done
}

# The UI reads the engine's token as it starts: a running one keeps the engine it started with, or none.
ui_jobs_match_running() {
  running gateway || return 0
  [ "$(cat "$RUN_DIR/ui-jobs" 2>/dev/null || echo none)" = "$(engine_held)" ] ||
    die "the running UI was started with another engine than this up has, or with none. Fix: task local:down, then LOCAL_STACK_JOBS=$LOCAL_STACK_JOBS task local:up"
}

ui_mode_matches_running() {
  local running_mode
  running gateway || return 0
  running_mode="$(cat "$RUN_DIR/ui-mode" 2>/dev/null || echo dev)"
  [ "$running_mode" = "$LOCAL_STACK_UI_MODE" ] ||
    die "the running UI is in $running_mode mode, not $LOCAL_STACK_UI_MODE. Fix: task local:down, then LOCAL_STACK_UI_MODE=$LOCAL_STACK_UI_MODE task local:up"
}

ui_up_production() {
  if ! running gateway; then
    say "ui: bun run build (production mode; log $LOG_DIR/build.log)"
    # Under UI_ENV `next build` sat idle at "Creating an optimized production
    # build" for 15 min (2026-12-02), probably because its NODE_OPTIONS loads
    # workos-redirect.cjs into the build's production workers, which refuse it.
    # With only what the build inlines it takes 2.5 min.
    (cd "$LOCAL_STACK_UI_DIR" && env NEXT_TELEMETRY_DISABLED=1 \
      NEXT_PUBLIC_WORKOS_REDIRECT_URI="$UI_URL/api/auth/callback" bun run build) >>"$LOG_DIR/build.log" 2>&1 </dev/null ||
      die "the production build failed; its log is $LOG_DIR/build.log"
  fi
  echo production >"$RUN_DIR/ui-mode"
  running gateway || echo "${LOCAL_STACK_FLAGS:-}" >"$RUN_DIR/flags"
  running gateway || engine_held >"$RUN_DIR/ui-jobs"
  local engine_env
  read -r -a engine_env <<<"$(jobs_env)"
  start gateway "$LOCAL_STACK_UI_DIR" "${UI_ENV[@]}" "${engine_env[@]}" NODE_ENV=production LOCAL_STACK_UI_MODE=production \
    PORT="$LOCAL_STACK_UI_PORT" HOSTNAME=127.0.0.1 \
    node server.js
}

# Turbopack's dev cache written under another commit, or while files vanished,
# keeps signalling changed modules: the page then reloads itself every second.
fresh_dev_build() {
  local build="$LOCAL_STACK_UI_DIR/.next/dev" stamp head
  stamp="$build/checkout"
  head="$(git -C "$REPO_ROOT" rev-parse HEAD 2>/dev/null || echo none)"
  if [ -d "$build" ] && [ "$(cat "$stamp" 2>/dev/null)" != "$head" ]; then
    say "next dev: dropping $build, built at another commit"
    rm -rf "$build"
  fi
  mkdir -p "$build"
  echo "$head" >"$stamp"
}

# Every prerequisite of `next dev`, each refused with its fix before anything starts.
ui_preflight() {
  node "$LOCAL_STACK_UI_DIR/scripts/check-install.mjs" || exit 1
  local free_mb
  free_mb=$(df -Pm "$LOCAL_STACK_UI_DIR" | awk 'NR==2 {print $4}')
  if [ -n "$free_mb" ] && [ "$free_mb" -lt "$LOCAL_STACK_MIN_FREE_MB" ]; then
    die "only ${free_mb} MB free under $LOCAL_STACK_UI_DIR, ${LOCAL_STACK_MIN_FREE_MB} MB needed: Turbopack's dev cache fails with ENOSPC and every page answers 500. Fix: free disk (rm -rf $LOCAL_STACK_UI_DIR/.next is yours to drop; other checkouts' .next and node_modules are the usual weight)"
  fi
  if ! grep -q "agentUpgrade: false" "$LOCAL_STACK_UI_DIR/next.config.ts"; then
    die "next.config.ts lacks experimental.agentUpgrade: false. Under a coding agent next dev then exits 1 after printing an upgrade notice. Fix: restore it"
  fi
}

PREVIEW_ENV=(env APP_ENV=development NEXT_TELEMETRY_DISABLED=1)

cmd_previews() {
  ui_preflight
  mkdir -p "$RUN_DIR" "$LOG_DIR"
  claim_port previews "$LOCAL_STACK_PREVIEW_PORT"
  if ! running previews; then
    next_lock_free
    fresh_dev_build
    say "previews: staging pdf.js, Excalidraw, view libraries and MCP app assets"
    (cd "$LOCAL_STACK_UI_DIR" && node scripts/copy-pdfjs-assets.mjs && node scripts/copy-excalidraw-assets.mjs && node scripts/copy-view-libs.mjs &&
      bun run build:mcp-apps) >>"$LOG_DIR/previews.log" 2>&1
  fi
  start previews "$LOCAL_STACK_UI_DIR" "${PREVIEW_ENV[@]}" node node_modules/next/dist/bin/next dev --turbopack \
    -p "$LOCAL_STACK_PREVIEW_PORT"
  local probe="http://localhost:$LOCAL_STACK_PREVIEW_PORT/dev/atoms"
  if ! (wait_http previews "$probe" 300); then
    if grep -q "ENOSPC" "$LOG_DIR/previews.log"; then
      die "next dev ran out of disk (ENOSPC). Fix: free disk, rm -rf $LOCAL_STACK_UI_DIR/.next, then again"
    fi
    if grep -q "You must provide a redirect URI" "$LOG_DIR/previews.log"; then
      die "AuthKit found no redirect URI. An .env.local in $LOCAL_STACK_UI_DIR that blanks NEXT_PUBLIC_WORKOS_REDIRECT_URI wins over this script's; fix or remove it"
    fi
    exit 1
  fi
  say "previews up: http://localhost:$LOCAL_STACK_PREVIEW_PORT/dev/<name> (log $LOG_DIR/previews.log). Stop: task local:down"
}

# ── commands ─────────────────────────────────────────────────────────────────

cmd_up() {
  ui_mode_matches_running
  ui_jobs_match_running
  [ -x "$REPO_ROOT/.venv/bin/nat" ] || die "no backend venv; run \`task setup\` first"
  ui_preflight
  mkdir -p "$RUN_DIR" "$LOG_DIR"
  # Every port first, so a clash stops `up` before anything has started.
  pg_running || ! port_taken "$LOCAL_STACK_PG_PORT" || die "port $LOCAL_STACK_PG_PORT (postgres) is taken by another process"
  claim_port redis "$LOCAL_STACK_REDIS_PORT"
  claim_port workos "$LOCAL_STACK_WORKOS_PORT"
  [ "$LOCAL_STACK_LLM" != fake ] || claim_port llm "$LOCAL_STACK_LLM_PORT"
  [ -n "${FILES_URL:-}" ] || claim_port files "$LOCAL_STACK_FILES_PORT"
  claim_port api "$LOCAL_STACK_API_PORT"
  claim_port chat "$LOCAL_STACK_CHAT_PORT"
  claim_port next "$LOCAL_STACK_NEXT_PORT"
  claim_port gateway "$LOCAL_STACK_UI_PORT"
  if jobs_on; then
    claim_port engine "$LOCAL_STACK_ENGINE_PORT"
    claim_port engine "$LOCAL_STACK_ENGINE_API_PORT"
    claim_port jobs "$LOCAL_STACK_JOBS_PORT"
  fi
  running next || next_lock_free
  local started=$SECONDS
  postgres_up
  database_migrate
  redis_up
  workos_up
  wait_http workos "$WORKOS_URL/sso/jwks/$LOCAL_STACK_CLIENT_ID" 30
  llm_up
  files_up
  if jobs_on; then engine_up; fi
  # The UI writes the platform model defaults on its first boot, and only when
  # it can read the backend's config then: the backend comes first. Started
  # together on a fresh directory, both roles create the checkpoint tables in the
  # one SQLite file and one dies with `database is locked` (2026-12-14). Once the
  # api role answers, the chat role and the UI need nothing of each other to start.
  if [ "$LOCAL_STACK_UI_MODE" = dev ] && ! running next; then stage_ui_assets; fi
  backend_up api "$LOCAL_STACK_API_PORT"
  wait_http api "http://127.0.0.1:$LOCAL_STACK_API_PORT/health" 240
  backend_up chat "$LOCAL_STACK_CHAT_PORT"
  # The UI and the worker read the engine's token as they start.
  if jobs_on; then
    engine_ready
    worker_up
  fi
  ui_up
  wait_http gateway "http://127.0.0.1:$LOCAL_STACK_UI_PORT/api/health" 300
  if [ "$LOCAL_STACK_UI_MODE" = dev ]; then compile_first_turn; fi
  wait_http chat "http://127.0.0.1:$LOCAL_STACK_CHAT_PORT/health" 240
  if jobs_on; then wait_http jobs "http://127.0.0.1:$LOCAL_STACK_JOBS_PORT/api/healthz" 120; fi
  say "up in $((SECONDS - started)) s. Open $UI_URL with a session cookie: $0 session anna"
  if jobs_on; then
    say "jobs: the worker takes the engine's runs (log $LOG_DIR/jobs.log, the engine's dashboard $ENGINE_URL)"
  else
    say "no job worker: jobs wait in bff_job_queue, and an uploaded IFC stays at reading (LOCAL_STACK_JOBS=true starts the engine and the worker)"
  fi
  if [ "$LOCAL_STACK_LLM" = fake ]; then
    say "the backend calls fake-llm.mjs: every chat turn answers one fixed text"
  elif [ -z "${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-}}" ]; then
    say "no OPENROUTER_API_KEY: pages work, chat turns will not (LOCAL_STACK_LLM=fake answers them offline)"
  fi
}

cmd_down() {
  local name
  for name in previews gateway next jobs chat api files llm workos redis; do stop "$name"; done
  engine_down
  rm -f "$RUN_DIR/ui-mode" "$RUN_DIR/ui-jobs"
  if [ -x "$PGBIN/pg_ctl" ] && pg_running; then
    as_pg "'$PGBIN/pg_ctl' -D '$PG_DATA' -m fast -w stop" >/dev/null
    say "postgres stopped"
  fi
}

cmd_status() {
  local name port state
  printf '%-9s %-6s %-8s %s\n' component port state pid
  if pg_running; then state=up; else state=down; fi
  printf '%-9s %-6s %-8s %s\n' postgres "$LOCAL_STACK_PG_PORT" "$state" "$(head -1 "$PG_DATA/postmaster.pid" 2>/dev/null || true)"
  for name in redis workos llm files engine-db engine api chat jobs next gateway previews; do
    case $name in
      previews) port=$LOCAL_STACK_PREVIEW_PORT ;;
      redis) port=$LOCAL_STACK_REDIS_PORT ;; workos) port=$LOCAL_STACK_WORKOS_PORT ;; llm) port=$LOCAL_STACK_LLM_PORT ;;
      files) port=$LOCAL_STACK_FILES_PORT ;;
      engine-db) port=- ;; engine) port=$LOCAL_STACK_ENGINE_PORT ;; jobs) port=$LOCAL_STACK_JOBS_PORT ;;
      api) port=$LOCAL_STACK_API_PORT ;; chat) port=$LOCAL_STACK_CHAT_PORT ;;
      next) port=$LOCAL_STACK_NEXT_PORT ;; gateway) port=$LOCAL_STACK_UI_PORT ;;
    esac
    if running "$name"; then state=up; elif [ "$port" != - ] && port_taken "$port"; then state=foreign; else state=down; fi
    printf '%-9s %-6s %-8s %s\n' "$name" "$port" "$state" "$(pid_of "$name")"
  done
  printf '\ndata %s\nlogs %s\nopen %s\n' "$LOCAL_STACK_DIR" "$LOG_DIR" "$UI_URL"
}

cmd_session() {
  "${WORKOS_ENV[@]}" node "$STACK_SCRIPTS/fake-workos.mjs" mint "${1:-anna}"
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
  groups="shallow_research deep_research_router memory_reflection follow_ups"
  for group in $groups; do body="$body${body:+,}\"$group\":{\"model\":\"$model\"}"; done
  api_put /api/organization/model-config "{\"overrides\":{$body},\"comment\":\"local stack\"}"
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

cmd_sweep() {
  local engine_env
  read -r -a engine_env <<<"$(jobs_env)"
  cd "$LOCAL_STACK_UI_DIR" && exec "${UI_ENV[@]}" "${engine_env[@]}" bun run "$STACK_SCRIPTS/run-sweep.mjs" "$@"
}

cmd_ui_env() {
  local engine_env
  read -r -a engine_env <<<"$(jobs_env)"
  cd "$LOCAL_STACK_UI_DIR" && exec "${UI_ENV[@]}" "${engine_env[@]}" "$@"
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
    die "explore needs the production UI: under next dev a page reloads in a loop once Bombadil loads it before it compiled. Fix: task local:down, then LOCAL_STACK_UI_MODE=production task local:up"
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE="$(cmd_session "${EXPLORE_USER:-anna}")" \
    LOCAL_STACK_EXPLORE_DIR="$LOCAL_STACK_DIR/explore" bash "$STACK_SCRIPTS/explore.sh" "$@"
}

cmd_measure() {
  [ "$(cat "$RUN_DIR/ui-mode" 2>/dev/null)" = production ] ||
    die "measure needs the production UI: next dev compiles while it is measured. Fix: task local:down, then LOCAL_STACK_FLAGS=$LOCAL_STACK_MEASURE_FLAGS LOCAL_STACK_UI_MODE=production task local:up"
  local flag flags
  flags="$(cat "$RUN_DIR/flags" 2>/dev/null || true)"
  for flag in ${LOCAL_STACK_MEASURE_FLAGS//,/ }; do
    case ",$flags," in *",$flag,"*) ;; *)
      die "measure opens pages behind the flag $flag, and the stack runs without it. Fix: task local:down, then LOCAL_STACK_FLAGS=$LOCAL_STACK_MEASURE_FLAGS LOCAL_STACK_UI_MODE=production task local:up" ;;
    esac
  done
  export LOCAL_STACK_FLAGS="$flags"
  local db=("$PGBIN/psql" -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U postgres -d app -qAtX -v ON_ERROR_STOP=1)
  "${db[@]}" -f "$STACK_SCRIPTS/seed-office.sql"
  env LOCAL_STACK_UI_ORIGIN="$UI_URL" LOCAL_STACK_COOKIE="$(cmd_session anna)" \
    LOCAL_STACK_MEASURE_PROJECT="$("${db[@]}" -c "SELECT id FROM projects WHERE name = 'Messprojekt Lindengasse'")" \
    LOCAL_STACK_MEASURE_EMPTY_PROJECT="$("${db[@]}" -c "SELECT id FROM projects WHERE name = 'Sanierung Amtshaus'")" \
    LOCAL_STACK_MEASURE_DIR="$LOCAL_STACK_DIR/measure" node "$STACK_SCRIPTS/measure.cjs" "$@"
}

command=${1:-}
shift || true
case "$command" in
  up) cmd_up ;;
  down) cmd_down ;;
  status) cmd_status ;;
  session) cmd_session "$@" ;;
  zdr) cmd_zdr "$@" ;;
  model) cmd_model "$@" ;;
  psql) exec "$PGBIN/psql" -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U postgres -d app "$@" ;;
  ui-env) cmd_ui_env "$@" ;;
  copy-ui) cmd_copy_ui "$@" ;;
  sweep) cmd_sweep "$@" ;;
  smoke) cmd_smoke ;;
  smoke-ask) cmd_smoke_ask "$@" ;;
  explore) cmd_explore "$@" ;;
  measure) cmd_measure "$@" ;;
  previews) cmd_previews ;;
  *) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
