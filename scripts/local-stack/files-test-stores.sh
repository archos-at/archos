#!/usr/bin/env bash
# apps/files/test-stores.yaml as plain processes, for a machine with no Docker daemon: up|down.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STACK_SCRIPTS="$ROOT/scripts/local-stack"
# shellcheck source-path=SCRIPTDIR source=processes.sh
. "$STACK_SCRIPTS/processes.sh"
# shellcheck source-path=SCRIPTDIR source=stores.sh
. "$STACK_SCRIPTS/stores.sh"

DRAGONFLY_VERSION="2.1.0"
DRAGONFLY_RELEASE="v2.1"
DRAGONFLY_SHA256="99c4abdfb0f08de9b228e6bea943ba549e7432ac58386279d6ae08b845f31ae5" # pragma: allowlist secret
POSTGRES_MAJOR=17

DIR="${FILES_STORES_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/files-test-stores}"
RUN_DIR="$DIR/run"
LOG_DIR="$DIR/logs"
PGBIN="${PGBIN:-/usr/lib/postgresql/$POSTGRES_MAJOR/bin}"

dragonfly_binary() {
  local installed dir="${XDG_CACHE_HOME:-$HOME/.cache}/dragonfly/$DRAGONFLY_VERSION"
  if installed="$(command -v dragonfly)" && grep -qE "v${DRAGONFLY_VERSION%.0}(\.0)?-" <<<"$("$installed" --version)"; then
    echo "$installed"
    return
  fi
  if [ -x "$dir/dragonfly" ]; then echo "$dir/dragonfly"; return; fi
  [ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || die "no Dragonfly build for $(uname -s)-$(uname -m). Fix: task files:stores:up, which needs Docker"
  mkdir -p "$dir"
  curl -fsSL --retry 3 -o "$dir/dragonfly.tar.gz" \
    "https://github.com/dragonflydb/dragonfly/releases/download/$DRAGONFLY_RELEASE/dragonfly-x86_64.tar.gz" ||
    die "Dragonfly $DRAGONFLY_VERSION could not be downloaded"
  [ "$(hash_of <"$dir/dragonfly.tar.gz")" = "$DRAGONFLY_SHA256" ] || die "the Dragonfly download does not match its pinned sha256"
  tar -xzf "$dir/dragonfly.tar.gz" -C "$dir" dragonfly-x86_64
  mv "$dir/dragonfly-x86_64" "$dir/dragonfly"
  rm "$dir/dragonfly.tar.gz"
  echo "$dir/dragonfly"
}

# The vector stores of apps/files/test-stores.yaml: the name and the HTTP port, gRPC one above it.
VECTOR_STORES=(qdrant:27333 qdrant-delivery:27343 qdrant-index:27353 qdrant-contract:27363)

vector_stores() {
  local qdrant store name port
  qdrant="$("$ROOT/scripts/qdrant-test-server.sh" --binary)" || die "no Qdrant; the reason is above"
  for store in "${VECTOR_STORES[@]}"; do
    name="${store%:*}" port="${store#*:}"
    mkdir -p "$DIR/$name"
    start "$name" "$DIR/$name" - env QDRANT__STORAGE__STORAGE_PATH="$DIR/$name/storage" QDRANT__STORAGE__SNAPSHOTS_PATH="$DIR/$name/snapshots" \
      QDRANT__SERVICE__HOST=127.0.0.1 QDRANT__SERVICE__HTTP_PORT="$port" QDRANT__SERVICE__GRPC_PORT=$((port + 1)) \
      QDRANT__LOG_LEVEL=WARN QDRANT__TELEMETRY_DISABLED=true "$qdrant"
  done
}

cache() {
  local dragonfly
  dragonfly="$(dragonfly_binary)"
  start cache "$DIR" - "$dragonfly" --logtostderr --force_epoll --proactor_threads=1 --maxmemory=256mb \
    --cache_mode=true --dbfilename= --bind=127.0.0.1 --port=27379
}

database() {
  grep -q " $POSTGRES_MAJOR\." <<<"$("$PGBIN/postgres" --version 2>/dev/null)" ||
    die "PostgreSQL $POSTGRES_MAJOR server binaries are needed in $PGBIN (set PGBIN)"
  "$PGBIN/initdb" -D "$DIR/postgres" -U files --auth=trust --encoding=UTF8 --locale=C.UTF-8 >"$LOG_DIR/database.log"
  "$PGBIN/pg_ctl" -D "$DIR/postgres" -l "$LOG_DIR/database.log" -w start \
    -o "-p 27432 -k '$DIR' -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=300" >/dev/null
  "$PGBIN/createdb" -h 127.0.0.1 -p 27432 -U files files
}

object_store() {
  local weed
  weed="$(seaweed_binary)"
  mkdir -p "$DIR/objects"
  start objects "$DIR/objects" - "$weed" -logtostderr=true server -ip=127.0.0.1 -ip.bind=127.0.0.1 -dir="$DIR/objects" \
    -volume.max=64 -master.volumeSizeLimitMB=1024 -master.telemetry=false -master.port=27834 -volume.port=27835 \
    -filer.port=27836 -s3 -s3.port=27833 -s3.port.iceberg=0 -s3.port.lance=0
}

answers() {
  local name=$1 until=$((SECONDS + 60))
  shift
  while ! "$@" >/dev/null 2>&1; do
    if [ "$SECONDS" -ge "$until" ] || { [ -f "$RUN_DIR/$name.pid" ] && ! running "$name"; }; then
      tail -n 30 "$LOG_DIR/$name.log" >&2 || true
      die "$name did not start ($LOG_DIR/$name.log)"
    fi
    sleep 0.2
  done
}

pings() (
  exec 3<>/dev/tcp/127.0.0.1/27379 && printf 'PING\r\n' >&3 && grep -q PONG <<<"$(head -n1 <&3)"
)

up() {
  mkdir -p "$RUN_DIR" "$LOG_DIR"
  vector_stores
  cache
  object_store
  database
  local store
  for store in "${VECTOR_STORES[@]}"; do
    answers "${store%:*}" curl -fs "http://127.0.0.1:${store#*:}/readyz"
  done
  answers cache pings
  answers objects curl -fs -o /dev/null http://127.0.0.1:27833/
  say "the file service's test stores are up (logs in $LOG_DIR)"
}

down() {
  local name
  for name in "${VECTOR_STORES[@]%:*}" cache objects; do stop "$name"; done
  [ ! -f "$DIR/postgres/PG_VERSION" ] || "$PGBIN/pg_ctl" -D "$DIR/postgres" -m immediate stop >/dev/null || true
  rm -rf "${DIR:?}/postgres" "${DIR:?}"/qdrant* "${DIR:?}/objects"
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  *) die "usage: $0 up | down" ;;
esac
