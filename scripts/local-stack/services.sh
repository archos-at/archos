# shellcheck shell=bash
# Sourced by local-stack.sh: the test doubles, the file service and the backend.

# ── WorkOS and the model provider, as test doubles ───────────────────────────

# The environment of fake-workos.mjs, for `start`, `session` and `flags`.
WORKOS_ENV=(env LOCAL_STACK_DIR="$LOCAL_STACK_DIR" LOCAL_STACK_UI_DIR="$LOCAL_STACK_UI_DIR"
  LOCAL_STACK_WORKOS_PORT="$LOCAL_STACK_WORKOS_PORT" LOCAL_STACK_UI_ORIGIN="$UI_URL"
  LOCAL_STACK_AUTHKIT_DOMAIN="$LOCAL_STACK_AUTHKIT_DOMAIN"
  WORKOS_CLIENT_ID="$LOCAL_STACK_CLIENT_ID" WORKOS_COOKIE_PASSWORD="$LOCAL_STACK_COOKIE_PASSWORD")

workos_up() {
  start workos "$STACK_SCRIPTS" "$(checkout_hash "$STACK_SCRIPTS" fake-workos.mjs workos-office.mjs sign-in-page.mjs)" \
    "${WORKOS_ENV[@]}" node fake-workos.mjs serve
  wait_http workos "$WORKOS_URL/sso/jwks/$LOCAL_STACK_CLIENT_ID" 30
}

llm_up() {
  case "$LOCAL_STACK_LLM" in
    provider) stop llm; return 0 ;;
    fake) ;;
    *) die "LOCAL_STACK_LLM is '$LOCAL_STACK_LLM'; it takes provider or fake" ;;
  esac
  start llm "$STACK_SCRIPTS" "$(checkout_hash "$STACK_SCRIPTS" fake-llm.mjs)" \
    env LOCAL_STACK_LLM_PORT="$LOCAL_STACK_LLM_PORT" node fake-llm.mjs
  wait_http llm "http://127.0.0.1:$LOCAL_STACK_LLM_PORT/health" 30
}

# ── the file service ─────────────────────────────────────────────────────────

# The real service is built once per state of its code and kept, stripped to
# 77 MB, beside this machine's caches: every checkout with that code runs it.
FILES_PROGRAMS_KEPT=5

files_binary() {
  echo "${FILES_BINARY:-${XDG_CACHE_HOME:-$HOME/.cache}/local-stack-files/$(checkout_hash "$REPO_ROOT/apps/files" .)}"
}

# Which file service this stack uses: `elsewhere` (FILES_URL), `real` or `fake`.
# `auto` stays with the one the stack used last, which has its documents.
files_kind() {
  local last
  last="$(cat "$LOCAL_STACK_DIR/files-kind" 2>/dev/null || true)"
  if [ -n "${FILES_URL:-}" ]; then echo elsewhere; return; fi
  case "$LOCAL_STACK_FILES" in
    real | fake) echo "$LOCAL_STACK_FILES" ;;
    auto) if [ -n "$last" ]; then echo "$last"; elif [ -n "$(ls "$(dirname "$1")" 2>/dev/null)" ]; then echo real; else echo fake; fi ;;
    *) die "LOCAL_STACK_FILES is '$LOCAL_STACK_FILES'; it takes auto, real or fake" ;;
  esac
}

# What the UI and the backend need to reach it.
files_env() {
  FILES_RUNS="$(files_binary)"
  FILES_KIND="$(files_kind "$FILES_RUNS")" || exit 1
  FILES_ENV=(FILES_URL="${FILES_URL:-http://localhost:$LOCAL_STACK_FILES_PORT}" FILES_GRANT_TOKEN="$FILES_GRANT_TOKEN"
    FILES_CALLBACK_TOKEN="$FILES_CALLBACK_TOKEN" FILES_SIGNING_KEY="$FILES_SIGNING_KEY")
  [ "$FILES_KIND" = elsewhere ] || FILES_ENV+=(QDRANT_URL="http://127.0.0.1:$LOCAL_STACK_QDRANT_PORT")
}

files_build() {
  if [ -x "$FILES_RUNS" ]; then
    [ -n "${FILES_BINARY:-}" ] || touch "$FILES_RUNS" # used now, so no other checkout drops it
    return 0
  fi
  [ -z "${FILES_BINARY:-}" ] || die "FILES_BINARY names no program: $FILES_BINARY"
  command -v cargo >/dev/null 2>&1 || die "no cargo to build the file service with. Fix: install Rust (rustup.rs), or LOCAL_STACK_FILES=fake"
  say "files: building apps/files (seven to nine minutes the first time on this machine, half a minute after a change; log $LOG_DIR/files-build.log)"
  (files_compile) >"$LOG_DIR/files-build.log" 2>&1 ||
    { tail -n 30 "$LOG_DIR/files-build.log" >&2; die "the file service does not build; its log is above ($LOG_DIR/files-build.log)"; }
  drop_old_programs "$(dirname "$FILES_RUNS")"
}

# Every checkout shares the compiled dependencies. Cargo tells the checkouts'
# own crates apart by file times alone and would hand one the other's program,
# so those are compiled for each, one checkout at a time, and not kept.
files_compile() {
  until lock_place "$LOCAL_STACK_FILES_BUILD"; do sleep 1; done
  if [ -x "$FILES_RUNS" ]; then return 0; fi
  export CARGO_TARGET_DIR="$LOCAL_STACK_FILES_BUILD" CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
  cd "$REPO_ROOT/apps/files" && mkdir -p "$(dirname "$FILES_RUNS")" && cargo clean --workspace 9>&- &&
    cargo build --locked -p service --bin files 9>&- && strip -o "$FILES_RUNS.part" "$CARGO_TARGET_DIR/debug/files" &&
    mv "$FILES_RUNS.part" "$FILES_RUNS" && cargo clean --workspace 9>&-
}

# A stack that still runs one keeps it until it stops.
drop_old_programs() {
  local name
  # shellcheck disable=SC2012  # the names are hashes
  ls -t "$1" | tail -n "+$((FILES_PROGRAMS_KEPT + 1))" | while IFS= read -r name; do rm -f "${1:?}/${name:?}"; done
}

# Until the object store takes a signed request; the bucket may exist already.
bucket_ready() {
  local url="http://127.0.0.1:$LOCAL_STACK_S3_PORT/local-stack-files" until=$((SECONDS + 60)) status
  while [ "$SECONDS" -lt "$until" ]; do
    status="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X PUT --aws-sigv4 aws:amz:us-east-1:s3 \
      --user "$LOCAL_STACK_S3_KEY:$LOCAL_STACK_S3_SECRET" "$url" || true)"
    case "$status" in 200 | 409) return 0 ;; esac
    running objects || break
    sleep 0.2
  done
  tail -n 20 "$LOG_DIR/objects.log" >&2 || true
  die "the object store made no bucket (last answer ${status:-none}); its log is above ($LOG_DIR/objects.log)"
}

fake_files_up() {
  stop objects
  start files "$STACK_SCRIPTS" "$(checkout_hash "$STACK_SCRIPTS" fake-files.mjs)" \
    env LOCAL_STACK_DIR="$LOCAL_STACK_DIR" LOCAL_STACK_FILES_PORT="$LOCAL_STACK_FILES_PORT" "${FILES_ENV[@]}" \
    FILES_CALLER_KEY="$FILES_CALLER_KEY" node fake-files.mjs
}

real_files_up() {
  local llm_env
  read -r -a llm_env <<<"$(model_provider_env)"
  wait_http qdrant "http://127.0.0.1:$LOCAL_STACK_QDRANT_PORT/readyz" 60
  bucket_ready
  mkdir -p "$LOCAL_STACK_DIR/files-service"
  start files "$LOCAL_STACK_DIR/files-service" "$(hash_of <"$FILES_RUNS")" env "${llm_env[@]}" \
    FILES_DATABASE_URL="postgres://files:files_dev@127.0.0.1:$LOCAL_STACK_PG_PORT/files" \
    FILES_CALLBACK_TOKEN="$FILES_CALLBACK_TOKEN" FILES_CALLER_KEY="$FILES_CALLER_KEY" FILES_LISTEN="127.0.0.1:$LOCAL_STACK_FILES_PORT" \
    FILES_S3_ENDPOINT="http://127.0.0.1:$LOCAL_STACK_S3_PORT" FILES_S3_BUCKET=local-stack-files FILES_TENANT_BUCKET_PREFIX=local-org- \
    FILES_S3_ACCESS_KEY="$LOCAL_STACK_S3_KEY" FILES_S3_SECRET_KEY="$LOCAL_STACK_S3_SECRET" \
    FILES_CHANGES_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT/api/internal/files/changed" \
    FILES_AGENT_CHANGES_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT/v1/documents/learned" \
    FRONTEND_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT" BACKEND_URL="http://127.0.0.1:$LOCAL_STACK_API_PORT" \
    QDRANT_GRPC_URL="http://127.0.0.1:$LOCAL_STACK_QDRANT_GRPC_PORT" REDIS_URL="redis://127.0.0.1:$LOCAL_STACK_REDIS_PORT/1" \
    FILES_AT_ONCE=2 FILES_PAGES_AT_ONCE=4 RUST_LOG=warn "$FILES_RUNS"
}

files_up() {
  echo "$FILES_KIND" >"$RUN_DIR/files-kind"
  case "$FILES_KIND" in elsewhere) return 0 ;; fake) fake_files_up ;; real) real_files_up ;; esac
  wait_http files "http://127.0.0.1:$LOCAL_STACK_FILES_PORT/livez" 60
  echo "$FILES_KIND" >"$LOCAL_STACK_DIR/files-kind"
}

# ── the code runner ──────────────────────────────────────────────────────────

RUNNER_DIR="$REPO_ROOT/apps/code-runner"

# RUNNER_KIND is `elsewhere` (CODE_RUNNER_URL), `ours` or `none`; RUNNER_URL what the UI and the backend ask.
runner_env() {
  RUNNER_URL="${CODE_RUNNER_URL:-}"
  if [ -n "$RUNNER_URL" ]; then RUNNER_KIND=elsewhere; return; fi
  case "$LOCAL_STACK_RUNNER" in
    true) RUNNER_KIND=ours ;;
    false) RUNNER_KIND=none ;;
    auto) if [ -d "$RUNNER_DIR/node_modules" ]; then RUNNER_KIND=ours; else RUNNER_KIND=none; fi ;;
    *) die "LOCAL_STACK_RUNNER is '$LOCAL_STACK_RUNNER'; it takes auto, true or false" ;;
  esac
  [ "$RUNNER_KIND" = none ] || RUNNER_URL="http://127.0.0.1:$LOCAL_STACK_RUNNER_PORT"
}

# Four seconds, when its code changed.
runner_build() {
  local stamp="$RUNNER_DIR/dist/local-stack-build"
  [ -d "$RUNNER_DIR/node_modules" ] || die "the code runner is not installed. Fix: task runner:install, or LOCAL_STACK_RUNNER=false"
  if [ "$(cat "$stamp" 2>/dev/null)" = "$1" ]; then return 0; fi
  (cd "$RUNNER_DIR" && bun install --frozen-lockfile && node build/build.mjs) >"$LOG_DIR/runner-build.log" 2>&1 ||
    { tail -n 30 "$LOG_DIR/runner-build.log" >&2; die "the code runner does not build; its log is above ($LOG_DIR/runner-build.log)"; }
  echo "$1" >"$stamp"
}

runner_up() {
  local code
  if [ "$RUNNER_KIND" != ours ]; then stop runner; return 0; fi
  code="$(checkout_hash "$RUNNER_DIR" .)"
  runner_build "$code"
  start runner "$RUNNER_DIR" "$code $(checkout_hash "$STACK_SCRIPTS" runner-box.sh)" \
    bash "$STACK_SCRIPTS/runner-box.sh" "$RUNNER_DIR" "$LOCAL_STACK_RUNNER_PORT" "$LOCAL_STACK_DIR/runner"
  wait_http runner "$RUNNER_URL/health" 60
}

# ── the backend ──────────────────────────────────────────────────────────────

# The provider every model call goes to: OpenRouter, or fake-llm.mjs, and then
# at each address a call can take (agent.common.residency names them), so that
# nothing leaves the machine.
model_provider_env() {
  if [ "$LOCAL_STACK_LLM" != fake ]; then echo "OPENROUTER_API_KEY=$LOCAL_STACK_BACKEND_LLM_KEY"; return; fi
  local fake="http://127.0.0.1:$LOCAL_STACK_LLM_PORT/api/v1" name settings=""
  for name in OPENROUTER LLM EMBED VLM RERANKER SUMMARY_LLM CONSISTENCY_LLM SKILL_REVIEW_LLM; do
    settings="$settings ${name}_BASE_URL=$fake ${name}_API_KEY=local-stack-fake-llm"
  done
  echo "$settings DECISIONS_URL=$fake/decisions DECISIONS_API_KEY=local-stack-fake-llm"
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

backend_hash() { checkout_hash "$REPO_ROOT" packages apps/agent-host configs uv.lock; }

# backend_up ROLE PORT HASH: one role on the entry point its image runs, one
# process of 540 MB. `nat serve` starts a Dask cluster beside it: 13 processes, 1.4 GB.
backend_up() {
  local role=$1 port=$2 code=$3 llm_env auth_env
  read -r -a llm_env <<<"$(model_provider_env)"
  read -r -a auth_env <<<"$(backend_auth_env)"
  local db="agent@127.0.0.1:$LOCAL_STACK_PG_PORT" config="$LOCAL_STACK_BACKEND_CONFIG"
  case "$config" in /*) ;; *) config="$REPO_ROOT/$config" ;; esac
  start "$role" "$REPO_ROOT" "$code" env PROCESS_ROLE="$role" CONFIG_FILE="$config" HOST=127.0.0.1 PORT="$port" \
    APP_ENV=development LOG_LEVEL=INFO PYTHONWARNINGS=ignore PYTHONUNBUFFERED=1 PYTHONPATH="$REPO_ROOT/packages/agent/src" \
    "${auth_env[@]}" FRONTEND_INTERNAL_URL="http://127.0.0.1:$LOCAL_STACK_UI_PORT" INTERNAL_API_TOKEN="$LOCAL_STACK_INTERNAL_TOKEN" \
    REDIS_URL="$REDIS_URL_LOCAL" CODE_RUNNER_URL="${RUNNER_URL:-}" "${FILES_ENV[@]}" "${llm_env[@]}" \
    JOB_PAYLOAD_KEK="$LOCAL_STACK_JOB_PAYLOAD_KEK" NAT_JOB_STORE_DB_URL="postgresql+asyncpg://$db/jobs" \
    CHECKPOINT_DB="postgresql://$db/checkpoints" SUMMARY_DB="postgresql+psycopg://$db/jobs" \
    LOCK_DB_URL="postgresql://$db/jobs" \
    "$REPO_ROOT/.venv/bin/python" "$REPO_ROOT/apps/agent-host/start_web.py"
}

# ── the jobs the app queues ──────────────────────────────────────────────────

# On a cluster a worker of its own runs them. Without one a document is stored
# and read, and its passages and details never arrive.
jobs_up() {
  if [ "$LOCAL_STACK_JOBS" != true ]; then stop jobs; return; fi
  start jobs "$LOCAL_STACK_UI_DIR" "$1 $(checkout_hash "$STACK_SCRIPTS" run-jobs.mjs)" "${UI_ENV[@]}" bun run "$STACK_SCRIPTS/run-jobs.mjs"
}
