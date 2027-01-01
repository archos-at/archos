#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
STACK_SCRIPTS="$ROOT/scripts/local-stack"
# shellcheck source-path=SCRIPTDIR source=processes.sh
. "$STACK_SCRIPTS/processes.sh"
# shellcheck source-path=SCRIPTDIR source=stores.sh
. "$STACK_SCRIPTS/stores.sh"

POSTGRES_MAJOR=17
DIR="${FILES_PROOF_STORES_DIR:-${RUNNER_TEMP:-${TMPDIR:-/tmp}}/files-proof-stores}"
RUN_DIR="$DIR/run"
LOG_DIR="$DIR/logs"
PGBIN="${PGBIN:-/usr/lib/postgresql/$POSTGRES_MAJOR/bin}"
# 2027-01-01: the index takes 4 GB; on a disk that syncs, its collections outlast the proof's deadlines.
SHM_GB="$(df -Pk /dev/shm 2>/dev/null | awk 'NR == 2 { print int($4 / 1048576) }' || true)"
DATA="$DIR"
[ "${SHM_GB:-0}" -lt 8 ] || DATA=/dev/shm/files-proof-binaries

# 2027-01-01: on an ephemeral port a client retrying a killed store connected to itself and held it.
files-proof-s3() {
  local weed
  weed="$(seaweed_binary)"
  mkdir -p "$DATA/files-proof-s3"
  start files-proof-s3 "$DATA/files-proof-s3" - "$weed" -logtostderr=true server -ip=127.0.0.1 -ip.bind=127.0.0.1 \
    -dir="$DATA/files-proof-s3" -volume.max=64 -master.volumeSizeLimitMB=1024 -master.telemetry=false \
    -master.port=18344 -volume.port=18345 -filer.port=18346 -s3 -s3.port=18343 -s3.port.grpc=28343 \
    -s3.port.iceberg=0 -s3.port.lance=0
}

files-proof-qdrant() {
  local qdrant
  qdrant="$("$ROOT/scripts/qdrant-test-server.sh" --binary)" || die "no Qdrant; the reason is above"
  mkdir -p "$DATA/files-proof-qdrant"
  start files-proof-qdrant "$DATA/files-proof-qdrant" - env QDRANT__STORAGE__STORAGE_PATH="$DATA/files-proof-qdrant/storage" \
    QDRANT__STORAGE__SNAPSHOTS_PATH="$DATA/files-proof-qdrant/snapshots" QDRANT__SERVICE__HOST=127.0.0.1 \
    QDRANT__SERVICE__HTTP_PORT=18333 QDRANT__SERVICE__GRPC_PORT=18334 QDRANT__LOG_LEVEL=WARN \
    QDRANT__TELEMETRY_DISABLED=true "$qdrant"
}

files-proof-cache() {
  local dragonfly
  dragonfly="$(dragonfly_binary)"
  start files-proof-cache "$DIR" - "$dragonfly" --logtostderr --force_epoll --proactor_threads=1 --maxmemory=256mb \
    --cache_mode=true --dbfilename= --bind=127.0.0.1 --port=18379
}

database() {
  "$PGBIN/initdb" -D "$DIR/postgres" -U files --auth=trust --encoding=UTF8 --locale=C.UTF-8 >"$LOG_DIR/database.log"
  "$PGBIN/pg_ctl" -D "$DIR/postgres" -l "$LOG_DIR/database.log" -w start \
    -o "-p 15442 -k '$DIR' -c listen_addresses=127.0.0.1 -c fsync=off -c max_connections=100" >/dev/null
  "$PGBIN/createdb" -h 127.0.0.1 -p 15442 -U files files
}

cache_answers() (
  exec 3<>/dev/tcp/127.0.0.1/18379 && printf 'PING\r\n' >&3 && grep -q PONG <<<"$(head -n1 <&3)"
) 2>/dev/null

up() {
  mkdir -p "$RUN_DIR" "$LOG_DIR"
  local port
  for port in 18343 18333 18334 18379 15442; do
    ! port_taken "$port" || die "port $port is taken by another process; an earlier proof's stores may still run"
  done
  files-proof-s3
  files-proof-qdrant
  files-proof-cache
  database
  wait_http files-proof-qdrant http://127.0.0.1:18333/readyz 60
  local until=$((SECONDS + 60))
  until port_taken 18334 && cache_answers; do
    [ "$SECONDS" -lt "$until" ] || die "Qdrant's gRPC port or files-proof-cache did not answer (logs in $LOG_DIR)"
    sleep 0.2
  done
}

hard_kill() {
  local pid
  running "$1" || die "$1 is not running"
  pid="$(pid_of "$1")"
  kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid"
  while alive "$pid"; do sleep 0.05; done
  forget "$1"
}

down() {
  local name
  for name in files-proof-s3 files-proof-qdrant files-proof-cache; do
    ! running "$name" || hard_kill "$name"
  done
  [ ! -f "$DIR/postgres/PG_VERSION" ] || "$PGBIN/pg_ctl" -D "$DIR/postgres" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "${DIR:?}" "${DATA:?}"
}

case "${1:-} ${2:-}" in
  "up ") up ;;
  "down ") down ;;
  "kill files-proof-s3" | "kill files-proof-qdrant") hard_kill "$2" ;;
  "start files-proof-s3" | "start files-proof-qdrant")
    mkdir -p "$RUN_DIR" "$LOG_DIR"
    "$2"
    ;;
  *) die "usage: $0 up | down | kill|start files-proof-s3|files-proof-qdrant" ;;
esac
