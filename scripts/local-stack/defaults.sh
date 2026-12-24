# shellcheck shell=bash disable=SC2034  # read by local-stack.sh, which sources this file
# Settings of the local stack, sourced by local-stack.sh. Every one can be set
# in the environment first; the defaults are what `task local:up` uses.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
STACK_SCRIPTS="$REPO_ROOT/scripts/local-stack"

# Where everything the stack writes lives: the databases, the stores, the
# signing key, the logs, the pid files. Outside the repository on purpose. As
# root the database server runs as the `postgres` user, which cannot enter
# /root, so root gets /var/tmp.
#
# Each checkout has a place of its own: the first gets local-stack, the next
# local-stack-1 and so on, each with its own ports, so two worktrees run side
# by side and neither tests the other's code. `<place>/checkout` names whose it
# is; a place whose checkout is gone is free again. LOCAL_STACK_DIR set by hand
# is taken as it is, on the first place's ports.
_places="${LOCAL_STACK_PLACES:-}"
if [ -z "$_places" ]; then
  _places=/var/tmp/local-stack
  [ "$(id -u)" = 0 ] || _places="${XDG_STATE_HOME:-$HOME/.local/state}/local-stack"
fi
place_dir() { if [ "$1" = 0 ]; then echo "$_places"; else echo "$_places-$1"; fi; }

# The place this checkout holds, else the first free one. Claims nothing.
find_place() {
  local place owner free=""
  for place in 0 1 2 3 4 5 6 7 8 9; do
    owner="$(cat "$(place_dir "$place")/checkout" 2>/dev/null || true)"
    if [ "$owner" = "$REPO_ROOT" ]; then echo "$place"; return; fi
    if [ -z "$free" ] && { [ -z "$owner" ] || [ ! -d "$owner" ]; }; then free=$place; fi
  done
  [ -n "$free" ] || { echo "local-stack: ten checkouts have a stack already ($_places*); task local:reset in one you no longer need" >&2; return 1; }
  echo "$free"
}

LOCAL_STACK_PLACE=0
if [ -z "${LOCAL_STACK_DIR:-}" ]; then
  LOCAL_STACK_PLACE="$(find_place)" || exit 1
  LOCAL_STACK_DIR="$(place_dir "$LOCAL_STACK_PLACE")"
fi
_step=$((LOCAL_STACK_PLACE * 10))

# One port per process, each overridable.
LOCAL_STACK_PG_PORT="${LOCAL_STACK_PG_PORT:-$((55432 + _step))}"
LOCAL_STACK_REDIS_PORT="${LOCAL_STACK_REDIS_PORT:-$((56379 + _step))}"
LOCAL_STACK_WORKOS_PORT="${LOCAL_STACK_WORKOS_PORT:-$((4010 + _step))}"
LOCAL_STACK_UI_PORT="${LOCAL_STACK_UI_PORT:-$((3000 + _step))}"     # the gateway (server.js): what the browser opens
LOCAL_STACK_NEXT_PORT="${LOCAL_STACK_NEXT_PORT:-$((3001 + _step))}" # `next dev` behind the gateway
LOCAL_STACK_API_PORT="${LOCAL_STACK_API_PORT:-$((8000 + _step))}"   # backend, PROCESS_ROLE=api
LOCAL_STACK_CHAT_PORT="${LOCAL_STACK_CHAT_PORT:-$((8001 + _step))}" # backend, PROCESS_ROLE=chat
LOCAL_STACK_LLM_PORT="${LOCAL_STACK_LLM_PORT:-$((4011 + _step))}"   # fake-llm.mjs, with LOCAL_STACK_LLM=fake
LOCAL_STACK_FILES_PORT="${LOCAL_STACK_FILES_PORT:-$((8700 + _step))}" # the file service, real or fake, unless FILES_URL names one
LOCAL_STACK_QDRANT_PORT="${LOCAL_STACK_QDRANT_PORT:-$((56333 + _step))}" # the vector store beside the real file service
LOCAL_STACK_QDRANT_GRPC_PORT="${LOCAL_STACK_QDRANT_GRPC_PORT:-$((56334 + _step))}"
LOCAL_STACK_S3_PORT="${LOCAL_STACK_S3_PORT:-$((18330 + _step))}" # its object store: this port to the third after it, and each plus 10000
LOCAL_STACK_PREVIEW_PORT="${LOCAL_STACK_PREVIEW_PORT:-$((3311 + _step))}" # `previews`: next dev alone, for /dev/* and captures

# Free disk `previews` and `up` insist on before starting next dev. Turbopack's
# dev cache under .next/ grows by hundreds of MB; on a full disk it panics with
# ENOSPC and every page answers 500.
LOCAL_STACK_MIN_FREE_MB="${LOCAL_STACK_MIN_FREE_MB:-2048}"

# The UI checkout `next dev` runs in. Next allows one `next dev` per directory
# (`.next/dev/lock`), so a second stack beside a running one needs a copy:
# `local-stack.sh copy-ui <dir>`.
LOCAL_STACK_UI_DIR="${LOCAL_STACK_UI_DIR:-$REPO_ROOT/apps/workspace}"

# `production`: the gateway serves a build, as a deploy does. Measured on four
# cores (2026-12): the first build 108 s, one after a changed line 17 s, none
# when nothing changed; then a page in 0.1 s from 380 MB.
# `dev`: `next dev` behind the gateway, for watching an edit land. A page takes
# 2 to 5 s on its first visit, and after four of them it held 4.2 GB.
# `explore` and `measure` refuse `dev`.
LOCAL_STACK_UI_MODE="${LOCAL_STACK_UI_MODE:-production}"
LOCAL_STACK_BACKEND_CONFIG="${LOCAL_STACK_BACKEND_CONFIG:-configs/config_oib_openrouter.yml}"

# The entitlements the pages of `measure` stand behind, on for its run: without
# them those pages answer „not found“, which never shifts and reads as perfect.
LOCAL_STACK_MEASURE_FLAGS="collaboration,inbound-mail,office-standards,skills,task-automation"

# PostgreSQL server binaries: the newest of Debian's or Homebrew's, or PGBIN.
_pg_binaries() {
  find /usr/lib/postgresql -mindepth 2 -maxdepth 2 -type d -name bin 2>/dev/null
  for _keg in /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin; do if [ -x "$_keg/initdb" ]; then echo "$_keg"; fi; done
}
PGBIN="${PGBIN:-$(_pg_binaries | sort -V | tail -1 || true)}"

# Fixed local secrets. They protect nothing: everything binds to 127.0.0.1.
LOCAL_STACK_DB_PASSWORD="local-stack-runtime" # pragma: allowlist secret
LOCAL_STACK_COOKIE_PASSWORD="local-stack-cookie-password-0123456789" # pragma: allowlist secret
LOCAL_STACK_INTERNAL_TOKEN="local-stack-internal-token" # pragma: allowlist secret
LOCAL_STACK_JOB_PAYLOAD_KEK="bG9jYWwtc3RhY2stam9iLXBheWxvYWQta2VrLTAwMDA=" # pragma: allowlist secret
LOCAL_STACK_S3_KEY=local-stack
LOCAL_STACK_S3_SECRET=local-stack-objects # pragma: allowlist secret
FILES_GRANT_TOKEN="${FILES_GRANT_TOKEN:-local-stack-files-grant}" # pragma: allowlist secret
FILES_CALLBACK_TOKEN="${FILES_CALLBACK_TOKEN:-local-stack-files-callback}" # pragma: allowlist secret
# The pair deploy/compose ships for development: the UI signs, the service verifies.
FILES_SIGNING_KEY="${FILES_SIGNING_KEY:-MC4CAQAwBQYDK2VwBCIEIEhvwr5ggytrutlZNh+va/OOlMaooDinOXzjRjPNw2Xr}" # pragma: allowlist secret
FILES_CALLER_KEY="${FILES_CALLER_KEY:-IUiFeuMQrCW3VIXOnxOMoqHo6sksi-0F04kCNLhAnwE}"
# Feature flags to switch on at `up`, comma-separated, beside the ones every
# office has. `task local:flags` and the sign-in page change them while it runs.
LOCAL_STACK_FLAGS="${LOCAL_STACK_FLAGS:-}"
LOCAL_STACK_CLIENT_ID="client_local_stack"

# The backend builds its model clients as it boots, and an empty key stops it
# there (`Missing credentials. Please pass an api_key`). Without a key of your
# own it starts on a placeholder that is never accepted: pages work, and a chat
# turn is refused by the provider (`Error code: 401` in logs/chat.log).
LOCAL_STACK_BACKEND_LLM_KEY="${OPENROUTER_API_KEY:-${OPENROUTER_KEY:-local-stack-no-llm-key}}" # pragma: allowlist secret

# `fake`: every model call goes to fake-llm.mjs, which answers a turn with one
# fixed text, structured output with the smallest value of its schema and
# embeddings by the words of a text. A turn runs and a passage is found, the same
# way every time, and nothing leaves the machine. `provider`: OpenRouter with the
# key above. A key in the shell alone changes nothing and spends nothing.
LOCAL_STACK_LLM="${LOCAL_STACK_LLM:-fake}"

# The file service behind the pages. `real`: apps/files, with a Qdrant and a
# SeaweedFS of its own; it reads a PDF's pages, finds passages, packs folders.
# `fake`: fake-files.mjs, which keeps and serves files and reads text only.
# `auto`: the real one once `task local:files` has built it, else the fake
# one: the first build takes nine minutes on four cores and 6 GB of disk.
LOCAL_STACK_FILES="${LOCAL_STACK_FILES:-auto}"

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
