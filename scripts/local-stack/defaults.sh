# shellcheck shell=bash disable=SC2034  # read by local-stack.sh, which sources this file
# Settings of the local stack, sourced by local-stack.sh. Every one can be set
# in the environment first; the defaults are what `task local:up` uses.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STACK_SCRIPTS="$REPO_ROOT/scripts/local-stack"

# Where everything the stack writes lives: the database cluster, Redis, the
# backend's SQLite stores, the signing key, the logs, the pid files. Outside
# the repository on purpose. As root the database server runs as the
# `postgres` user, which cannot enter /root, so root gets /var/tmp.
if [ "$(id -u)" = 0 ]; then
  _default_dir=/var/tmp/local-stack
else
  _default_dir="${XDG_STATE_HOME:-$HOME/.local/state}/local-stack"
fi
LOCAL_STACK_DIR="${LOCAL_STACK_DIR:-$_default_dir}"
unset _default_dir

# One port per process. Two stacks on one machine need two sets of ports and
# two data directories (and two UI directories, see LOCAL_STACK_UI_DIR).
LOCAL_STACK_PG_PORT="${LOCAL_STACK_PG_PORT:-55432}"
LOCAL_STACK_REDIS_PORT="${LOCAL_STACK_REDIS_PORT:-56379}"
LOCAL_STACK_WORKOS_PORT="${LOCAL_STACK_WORKOS_PORT:-4010}"
LOCAL_STACK_UI_PORT="${LOCAL_STACK_UI_PORT:-3000}"     # the gateway (server.js): what the browser opens
LOCAL_STACK_NEXT_PORT="${LOCAL_STACK_NEXT_PORT:-3001}" # `next dev` behind the gateway
LOCAL_STACK_API_PORT="${LOCAL_STACK_API_PORT:-8000}"   # backend, PROCESS_ROLE=api
LOCAL_STACK_CHAT_PORT="${LOCAL_STACK_CHAT_PORT:-8001}" # backend, PROCESS_ROLE=chat
LOCAL_STACK_LLM_PORT="${LOCAL_STACK_LLM_PORT:-4011}"   # fake-llm.mjs, with LOCAL_STACK_LLM=fake
LOCAL_STACK_FILES_PORT="${LOCAL_STACK_FILES_PORT:-8700}" # fake-files.mjs, unless FILES_URL names a file service
LOCAL_STACK_PREVIEW_PORT="${LOCAL_STACK_PREVIEW_PORT:-3311}" # `previews`: next dev alone, for /dev/* and captures
LOCAL_STACK_JOBS_PORT="${LOCAL_STACK_JOBS_PORT:-3002}"               # the job worker's /api/healthz, with LOCAL_STACK_JOBS=true
LOCAL_STACK_ENGINE_PORT="${LOCAL_STACK_ENGINE_PORT:-57077}"         # the engine's gRPC, which the UI and the worker dial
LOCAL_STACK_ENGINE_API_PORT="${LOCAL_STACK_ENGINE_API_PORT:-58888}" # the engine's REST API and dashboard

# `true`: background jobs run as in production. The engine (Hatchet's
# hatchet-lite and its own Postgres, the pair ci/hatchet_engine.sh and
# deploy/compose's `hatchet` profile run) starts in containers, and the job
# worker of the `bff-jobs` pod (`node workers/jobs/index.js` on the bundle
# `bun run build:jobs` writes) takes the runs the UI triggers: an uploaded IFC
# is read, and the scheduled sweeps run on their schedule. `false`: neither, as
# before; a job then waits in `bff_job_queue`, and `sweep <name>` runs a sweep by
# hand. The engine is thrown away on `down`: a run it held is dispatched again
# from its queued row by the worker's sweep.
LOCAL_STACK_JOBS="${LOCAL_STACK_JOBS:-false}"
# The engine's images: ci/hatchet_engine.sh's pair, hatchet-lite at the tag
# Kubernetes runs (tests/test_ci_workflows.py holds the pins together).
LOCAL_STACK_ENGINE_IMAGE="ghcr.io/hatchet-dev/hatchet/hatchet-lite:v0.114.2"
LOCAL_STACK_ENGINE_DB_IMAGE="docker.io/library/postgres:16-alpine"
# What runs them: podman where it is installed, else docker.
LOCAL_STACK_CONTAINERS="${LOCAL_STACK_CONTAINERS:-$(command -v podman >/dev/null 2>&1 && echo podman || echo docker)}"

# Free disk `previews` and `up` insist on before starting next dev. Turbopack's
# dev cache under .next/ grows by hundreds of MB; on a full disk it panics with
# ENOSPC and every page answers 500.
LOCAL_STACK_MIN_FREE_MB="${LOCAL_STACK_MIN_FREE_MB:-2048}"

# The UI checkout `next dev` runs in. Next allows one `next dev` per directory
# (`.next/dev/lock`), so a second stack beside a running one needs a copy:
# `local-stack.sh copy-ui <dir>`.
LOCAL_STACK_UI_DIR="${LOCAL_STACK_UI_DIR:-$REPO_ROOT/apps/workspace}"

# `dev`: `next dev` behind the gateway, compiling each page on its first visit.
# `production`: `bun run build` (about 2.5 min on four cores), then the gateway
# serves the build itself, with no HMR to reload a page under a test.
# `explore` refuses `dev`.
LOCAL_STACK_UI_MODE="${LOCAL_STACK_UI_MODE:-dev}"
LOCAL_STACK_BACKEND_CONFIG="${LOCAL_STACK_BACKEND_CONFIG:-configs/config_oib_openrouter.yml}"

# The entitlements the pages of `measure` stand behind: without them those pages
# answer „not found“, which never shifts and reads as perfect.
LOCAL_STACK_MEASURE_FLAGS="collaboration,inbound-mail,office-standards,skills,task-automation"

# PostgreSQL server binaries: the newest under /usr/lib/postgresql, as
# scripts/rls-test-db.sh finds them, or PGBIN.
PGBIN="${PGBIN:-$(find /usr/lib/postgresql -mindepth 2 -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -1 || true)}"

# Fixed local secrets. They protect nothing: everything binds to 127.0.0.1.
LOCAL_STACK_DB_PASSWORD="local-stack-runtime" # pragma: allowlist secret
LOCAL_STACK_COOKIE_PASSWORD="local-stack-cookie-password-0123456789" # pragma: allowlist secret
LOCAL_STACK_INTERNAL_TOKEN="local-stack-internal-token" # pragma: allowlist secret
LOCAL_STACK_JOB_PAYLOAD_KEK="bG9jYWwtc3RhY2stam9iLXBheWxvYWQta2VrLTAwMDA=" # pragma: allowlist secret
LOCAL_STACK_FILES_TOKEN="${FILES_TOKEN:-local-stack-files-token}" # pragma: allowlist secret
LOCAL_STACK_CLIENT_ID="client_local_stack"

# The backend builds its model clients as it boots, and an empty key stops it
# there (`Missing credentials. Please pass an api_key`). Without a key of your
# own it starts on a placeholder that is never accepted: pages work, and a chat
# turn is refused by the provider (`Error code: 401` in logs/chat.log).
LOCAL_STACK_BACKEND_LLM_KEY="${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-local-stack-no-llm-key}}" # pragma: allowlist secret

# `provider`: the backend calls OpenRouter with the key above. `fake`: it calls
# fake-llm.mjs, which answers every completion with one fixed text and needs no
# key, so a chat turn runs end to end offline (`smoke-ask`, CI's chat-path job).
LOCAL_STACK_LLM="${LOCAL_STACK_LLM:-provider}"

# `false`: the backend trusts every caller (REQUIRE_AUTH=false), as most local
# work wants. `true`: it verifies the session's token against fake-workos.mjs
# and refuses an authenticated call without a validly signed request context,
# as staging does; `smoke-ask` needs it to catch a broken handshake.
LOCAL_STACK_BACKEND_AUTH="${LOCAL_STACK_BACKEND_AUTH:-false}"

# More settings for one side only, as `NAME=value NAME=value`: the backend's two
# roles, and the UI. For a service this stack does not start, beside which the
# two need different values (FILES_TOKEN: evals/turn_census/door_benchmark).
LOCAL_STACK_BACKEND_ENV="${LOCAL_STACK_BACKEND_ENV:-}"
LOCAL_STACK_UI_ENV="${LOCAL_STACK_UI_ENV:-}"

# `true`: fake-workos.mjs also knows the platform organization, with no members,
# which the knowledge carry records its index runs under.
export LOCAL_STACK_PLATFORM_OFFICE="${LOCAL_STACK_PLATFORM_OFFICE:-false}"
