#!/usr/bin/env bash
# The seeded test office of the door benchmark: the local stack, plus what the
# door needs beyond it (vector store, object store, file service, code runner,
# public-source fetcher, the key set of a client's token).
#
#   office.sh up                start everything
#   office.sh law               once, after the first up: carry the released Austrian law in and index its texts
#   office.sh seed              once, after law: fill the office (office.yaml)
#   office.sh jobs              work the jobs the app queued, as its worker does on a cluster
#   office.sh bench <args>      run.py with the office's settings: run, report or rescore <label>, compare <a> <b>
#   office.sh down              stop everything; the data stays
#   office.sh wipe              stop everything and drop the data
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
STACK="$ROOT/scripts/local-stack/local-stack.sh"
PYTHON="$ROOT/.venv/bin/python"

export DOOR_HOME="${DOOR_HOME:-$HOME/.local/share/door-benchmark}"
export LOCAL_STACK_DIR="$DOOR_HOME/office"
export LOCAL_STACK_PG_PORT=55462 LOCAL_STACK_REDIS_PORT=56399 LOCAL_STACK_WORKOS_PORT=4030
export LOCAL_STACK_UI_PORT=3400 LOCAL_STACK_NEXT_PORT=3401 LOCAL_STACK_API_PORT=8400 LOCAL_STACK_CHAT_PORT=8401
export LOCAL_STACK_UI_MODE="${LOCAL_STACK_UI_MODE:-production}" LOCAL_STACK_BACKEND_AUTH=true
export LOCAL_STACK_FLAGS=agent-mcp,task-automation,collaboration LOCAL_STACK_PLATFORM_OFFICE=true LOCAL_STACK_LLM=provider LOCAL_STACK_JOBS=false
export DOOR_QDRANT_PORT=6433 DOOR_QDRANT_GRPC_PORT=6434 DOOR_S3_PORT=8433
OFFICE=org_01LOCALOFFICE0000000000000
FILES_PORT=8470 KEYS_PORT=4455 FETCHER_PORT=8480 RUNNER_PORT=8490
FILES_BINARY="${FILES_BINARY:-$DOOR_HOME/target/debug/files}"

export QDRANT_URL="http://127.0.0.1:$DOOR_QDRANT_PORT"
export SEAWEED_ENDPOINT="http://127.0.0.1:$DOOR_S3_PORT"
export PUBLIC_SOURCE_FETCHER_URL="http://127.0.0.1:$FETCHER_PORT"
export CODE_RUNNER_URL="http://127.0.0.1:$RUNNER_PORT"
export WORKOS_AUTHKIT_DOMAIN="localhost:$KEYS_PORT"
export MCP_RESOURCE_URL="http://localhost:$LOCAL_STACK_UI_PORT/api/mcp"
export NODE_EXTRA_CA_CERTS="$LOCAL_STACK_DIR/door-identity.pem"
export KNOWLEDGE_SINGLE_OPERATOR=true
export FILES_URL="http://127.0.0.1:$FILES_PORT"
export FILES_GRANT_TOKEN=door-benchmark-grant FILES_CALLBACK_TOKEN=door-benchmark-callback # pragma: allowlist secret
export FILES_SIGNING_KEY=MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr # pragma: allowlist secret
export LOCAL_STACK_BACKEND_ENV="FILES_TOKEN=door-benchmark-agent"
export LOCAL_STACK_UI_ENV="FILES_TOKEN=door-benchmark-web"

say() { printf '==> %s\n' "$*" >&2; }
compose() { docker compose -f "$HERE/stores.yaml" "$@"; }

provider_key() {
  local key="${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-}}"
  [ -n "$key" ] || { echo "no OPENROUTER_API_KEY or OPENROUTER_KEY in the environment" >&2; exit 1; }
  printf '%s' "$key"
}

start() {
  local name=$1 directory=$2 pid
  shift 2
  pid="$(cat "$LOCAL_STACK_DIR/run/door-$name.pid" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then return 0; fi
  (cd "$directory" && exec setsid "$@") >>"$LOCAL_STACK_DIR/logs/door-$name.log" 2>&1 </dev/null &
  echo $! >"$LOCAL_STACK_DIR/run/door-$name.pid"
  say "$name started"
}

stop() {
  local file="$LOCAL_STACK_DIR/run/door-$1.pid" pid
  pid="$(cat "$file" 2>/dev/null || true)"
  rm -f "$file"
  [ -z "$pid" ] || kill -TERM -- "-$pid" 2>/dev/null || true
}

answers() {
  local name=$1 url=$2 _
  for _ in $(seq 1 120); do
    if curl -fsS -k -o /dev/null --max-time 3 "$url" 2>/dev/null; then return 0; fi
    sleep 0.5
  done
  tail -n 20 "$LOCAL_STACK_DIR/logs/door-$name.log" >&2
  echo "$name did not answer $url" >&2
  exit 1
}

files_database() {
  [ -z "$("$STACK" psql -qtA -c "SELECT 1 FROM pg_database WHERE datname = 'files'")" ] || return 0
  "$STACK" psql -q -c "CREATE ROLE files LOGIN PASSWORD 'files_dev'" -c "CREATE DATABASE files OWNER files" # pragma: allowlist secret
}

files_up() {
  files_database
  curl -fsS -o /dev/null -X PUT "$SEAWEED_ENDPOINT/door-benchmark" || true
  start files "$DOOR_HOME" env OPENROUTER_API_KEY="$(provider_key)" \
    FILES_DATABASE_URL="postgres://files:files_dev@127.0.0.1:$LOCAL_STACK_PG_PORT/files" \
    FILES_WEB_TOKEN=door-benchmark-web FILES_AGENT_TOKEN=door-benchmark-agent \
    FILES_CALLER_KEY=IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE \
    FILES_S3_ENDPOINT="$SEAWEED_ENDPOINT" FILES_S3_BUCKET=door-benchmark FILES_S3_ACCESS_KEY=any FILES_S3_SECRET_KEY=any \
    FILES_LISTEN="127.0.0.1:$FILES_PORT" FILES_TENANT_BUCKET_PREFIX=door-org- \
    FILES_CHANGES_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT/api/internal/files/changed" \
    FILES_AGENT_CHANGES_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT/v1/documents/learned" \
    FRONTEND_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT" BACKEND_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT" \
    QDRANT_GRPC_URL="http://127.0.0.1:$DOOR_QDRANT_GRPC_PORT" REDIS_URL="redis://127.0.0.1:$LOCAL_STACK_REDIS_PORT/1" \
    FILES_AT_ONCE=2 FILES_PAGES_AT_ONCE=8 RUST_LOG=warn "$FILES_BINARY"
  answers files "$FILES_URL/livez"
}

cmd_up() {
  [ -x "$FILES_BINARY" ] || { echo "no file service at $FILES_BINARY: CARGO_TARGET_DIR=$DOOR_HOME/target cargo build --locked -p service, in apps/files" >&2; exit 1; }
  [ -d "$ROOT/apps/code-runner/dist" ] || { echo "no code runner build: task runner:install runner:build" >&2; exit 1; }
  provider_key >/dev/null
  mkdir -p "$LOCAL_STACK_DIR/run" "$LOCAL_STACK_DIR/logs"
  compose up -d --wait
  "$PYTHON" "$HERE/identity.py" "$LOCAL_STACK_DIR"
  start identity "$ROOT" "$PYTHON" "$HERE/identity.py" "$LOCAL_STACK_DIR" --serve "$KEYS_PORT"
  start fetcher "$ROOT" env PORT="$FETCHER_PORT" PUBLIC_SOURCES_DIR="$ROOT/configs/sources" "$PYTHON" -m public_sources.fetcher
  mkdir -p "$LOCAL_STACK_DIR/code-runner"
  start runner "$ROOT/apps/code-runner" env PORT="$RUNNER_PORT" CODE_RUNNER_SLOTS=2 CODE_RUNNER_STORAGE_DIR="$LOCAL_STACK_DIR/code-runner" node bin/server.mjs
  answers fetcher "$PUBLIC_SOURCE_FETCHER_URL/healthz"
  "$STACK" up
  files_up
}

cmd_down() {
  local name
  for name in files runner fetcher identity; do stop "$name"; done
  "$STACK" down
  compose down
}

place_office() {
  "$STACK" psql -q \
    -c "INSERT INTO organizations (workos_organization_id, home_country, time_zone) VALUES ('$OFFICE', 'AT', 'Europe/Vienna')
        ON CONFLICT (workos_organization_id) DO UPDATE SET home_country = 'AT', time_zone = 'Europe/Vienna'" \
    -c "INSERT INTO organization_countries (organization_id, country_id, entitled_by, decision_source)
        VALUES ('$OFFICE', 'AT', 'door-benchmark', 'app') ON CONFLICT DO NOTHING"
}

cmd_law() {
  place_office
  local bundle="$DOOR_HOME/jobs"
  (cd "$ROOT/apps/workspace" && bun run scripts/build-jobs-bundle.ts --outdir "$bundle")
  ln -sfn "$ROOT/apps/workspace/node_modules" "$bundle/node_modules"
  "$PYTHON" "$HERE/law.py" &
  local marks=$!
  KNOWLEDGE_CARRY_DEPLOYMENT=door-benchmark KNOWLEDGE_CARRY_PROMOTION=door-benchmark \
    "$STACK" ui-env node "$bundle/knowledge-carry.mjs"
  wait "$marks"
}

work_jobs() {
  "$STACK" psql -qtA -c "SELECT json_build_object('job_id', job_id, 'kind', kind, 'organization_id', lane, 'priority', 'bulk', 'generation', 0)
    FROM bff_job_queue WHERE status = 'queued' AND kind <> 'platform_text_index' ORDER BY created_at" |
    "$STACK" ui-env bun run "$HERE/jobs.ts"
}

cmd_seed() {
  "$PYTHON" "$HERE/seed.py"
  work_jobs
}

case "${1:-}" in
  up) cmd_up ;;
  law) cmd_law ;;
  down) cmd_down ;;
  wipe) cmd_down; compose down -v; rm -rf "${LOCAL_STACK_DIR:?}" ;;
  seed) cmd_seed ;;
  jobs) work_jobs ;;
  bench) shift; exec "$PYTHON" "$HERE/run.py" "$@" ;;
  *) sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 2 ;;
esac
