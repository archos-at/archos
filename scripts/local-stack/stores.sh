# shellcheck shell=bash
# Sourced by local-stack.sh: the database, the cache, and the two stores the real
# file service needs, each a native process at production's version.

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
    # synchronous_commit=off: a crash may lose the last writes, never break the cluster.
    as_pg "'$PGBIN/pg_ctl' -D '$PG_DATA' -l '$PG_DIR/server.log' -w \
      -o \"-p $LOCAL_STACK_PG_PORT -k '$PG_DIR' -c listen_addresses=127.0.0.1 -c max_connections=200 -c synchronous_commit=off\" start" >/dev/null
    say "postgres started on 127.0.0.1:$LOCAL_STACK_PG_PORT (log $PG_DIR/server.log)"
  fi
}

# Whether init-db.sql ran to its end: its last table is there. It is not run
# again after that, since it would create the roles anew that a deploy renames.
databases_are_there() {
  local script=$1 database table
  database="$(sed -n 's/^\\connect //p' "$script" | tail -n 1)"
  table="$(sed -n 's/^CREATE TABLE IF NOT EXISTS \([a-z_]*\).*/\1/p' "$script" | tail -n 1)"
  [ "$(psql_super -d "$database" -c "SELECT to_regclass('$table') IS NOT NULL" 2>/dev/null)" = t ]
}

# The deploy's own steps, in the deploy's order (deploy/compose: init-db.sql,
# postgres-rename, migrate, postgres-rename-roles), on every `up`: each is
# idempotent, and a migration added since the last `up` is applied by
# drizzle-kit like on a deploy.
database_migrate() {
  export PGOPTIONS="-c client_min_messages=warning"
  local init="$REPO_ROOT/deploy/compose/init-db.sql"
  if [ "$(psql_super -d postgres -c "SELECT 1 FROM pg_roles WHERE rolname = 'agent'")" != 1 ]; then
    psql_super -d postgres -c "CREATE ROLE agent LOGIN SUPERUSER"
  fi
  if ! databases_are_there "$init"; then
    say "database: jobs, checkpoints, app and files (deploy/compose/init-db.sql)"
    [ "$(psql_super -d postgres -c "SELECT 1 FROM pg_database WHERE datname = 'jobs'")" = 1 ] ||
      psql_super -d postgres -c "CREATE DATABASE jobs OWNER agent"
    "$PGBIN/psql" -X -v ON_ERROR_STOP=1 -q -h "$PG_DIR" -p "$LOCAL_STACK_PG_PORT" -U agent -d jobs \
      -f "$init" >>"$LOG_DIR/migrate.log" 2>&1 ||
      { tail -n 20 "$LOG_DIR/migrate.log" >&2; die "init-db.sql failed ($LOG_DIR/migrate.log)"; }
  fi
  local rename=(env PATH="$PGBIN:$PATH" PGHOST="$PG_DIR" PGPORT="$LOCAL_STACK_PG_PORT" PGUSER=postgres
    RUNTIME_PASSWORD="$LOCAL_STACK_DB_PASSWORD" sh "$REPO_ROOT/deploy/postgres/rename-legacy-names.sh")
  ENSURE_RLS_ROLES=1 "${rename[@]}" >>"$LOG_DIR/migrate.log" 2>&1
  schema_is_of_this_checkout
  say "database: migrations (drizzle-kit migrate, as the deploy runs it)"
  (cd "$LOCAL_STACK_UI_DIR" && APP_MIGRATION_DATABASE_URL="$DB_URL_OWNER" \
    node node_modules/drizzle-kit/bin.cjs migrate) >>"$LOG_DIR/migrate.log" 2>&1 ||
    { tail -n 20 "$LOG_DIR/migrate.log" >&2; die "migration failed ($LOG_DIR/migrate.log)"; }
  "${rename[@]}" after-migrate >>"$LOG_DIR/migrate.log" 2>&1
}

# drizzle-kit applies what is newer than the last applied migration and looks at
# nothing else, so a database another branch migrated passes, with its schema.
schema_is_of_this_checkout() {
  local applied foreign
  [ -n "$(psql_super -d app -c "SELECT to_regclass('drizzle.__drizzle_migrations')")" ] || return 0
  applied="$(psql_super -d app -F ' ' -c "SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY created_at")"
  foreign="$(printf '%s\n' "$applied" | node "$STACK_SCRIPTS/foreign-migrations.mjs" "$LOCAL_STACK_UI_DIR/migrations")"
  [ -z "$foreign" ] || die "this database was migrated by other code than this checkout's: $foreign. Its schema is not the one you are testing. Fix: task local:reset (drops this stack's data), then task local:up"
}

# ── redis, and the stores of the file service ────────────────────────────────

redis_up() {
  command -v redis-server >/dev/null 2>&1 || die "redis-server is not installed (it stands in for Dragonfly)"
  mkdir -p "$LOCAL_STACK_DIR/redis"
  start redis "$LOCAL_STACK_DIR/redis" - redis-server --port "$LOCAL_STACK_REDIS_PORT" --bind 127.0.0.1 \
    --dir "$LOCAL_STACK_DIR/redis" --save "" --appendonly no
}

DRAGONFLY_VERSION="2.1.0"
DRAGONFLY_RELEASE="v2.1"
DRAGONFLY_SHA256="99c4abdfb0f08de9b228e6bea943ba549e7432ac58386279d6ae08b845f31ae5" # pragma: allowlist secret

dragonfly_binary() {
  local installed dir="${XDG_CACHE_HOME:-$HOME/.cache}/dragonfly/$DRAGONFLY_VERSION"
  if installed="$(command -v dragonfly)" && grep -qE "v${DRAGONFLY_VERSION%.0}(\.0)?-" <<<"$("$installed" --version)"; then
    echo "$installed"
    return
  fi
  if [ -x "$dir/dragonfly" ]; then echo "$dir/dragonfly"; return; fi
  [ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || die "no Dragonfly build for $(uname -s)-$(uname -m). Fix: run it with Docker (task files:stores:up)"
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

SEAWEED_VERSION="4.54"
seaweed_asset() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) echo "linux_amd64 e7424a82eee327809bfa449fda4924c9a0f42f6669a01288eebb1b79674c8196" ;;
    Linux-aarch64) echo "linux_arm64 e4eeae433dc6f5111034b8b1cc0c1a08b9b094b4eea101a36650ddc3a7c0ce58" ;;
    Darwin-arm64) echo "darwin_arm64 cba792274d5881fb3453291c3af53380c513e80e37aea29a2a25d20333eff325" ;;
    Darwin-x86_64) echo "darwin_amd64 c6a5129a2eb4d2c4e441c6e61dec7e1f2b822dcca9fd20dbe271c395a7b47d06" ;;
    *) die "no SeaweedFS $SEAWEED_VERSION build for $(uname -s)-$(uname -m). Fix: LOCAL_STACK_FILES=fake" ;;
  esac
}

# The binary at production's version, downloaded once and held to its checksum.
seaweed_binary() {
  local dir="${XDG_CACHE_HOME:-$HOME/.cache}/seaweedfs/$SEAWEED_VERSION" asset digest archive
  if [ -x "$dir/weed" ]; then echo "$dir/weed"; return; fi
  read -r asset digest <<<"$(seaweed_asset)"
  mkdir -p "$dir"
  archive="$dir/weed.tar.gz"
  say "downloading SeaweedFS $SEAWEED_VERSION ($asset, 50 MB, once)"
  curl -fsSL --retry 3 -o "$archive" "https://github.com/seaweedfs/seaweedfs/releases/download/$SEAWEED_VERSION/$asset.tar.gz" ||
    die "SeaweedFS could not be downloaded. Fix: LOCAL_STACK_FILES=fake, which needs no object store"
  [ "$(hash_of <"$archive")" = "$digest" ] || die "the SeaweedFS download does not match its pinned sha256"
  tar -xzf "$archive" -C "$dir" weed
  echo "$dir/weed"
}

# An index belongs to the embeddings it was written with, so each model mode has its own.
vector_store_up() {
  local qdrant index="$LOCAL_STACK_DIR/qdrant-$LOCAL_STACK_LLM"
  qdrant="$("$REPO_ROOT/scripts/qdrant-test-server.sh" --binary)" || die "no Qdrant, which holds the knowledge base and what files say; the reason is above"
  mkdir -p "$index"
  start qdrant "$index" - env QDRANT__STORAGE__LOW_MEMORY_MODE=no_populate QDRANT__STORAGE__STORAGE_PATH="$index/storage" \
    QDRANT__STORAGE__SNAPSHOTS_PATH="$index/snapshots" QDRANT__SERVICE__HOST=127.0.0.1 \
    QDRANT__SERVICE__HTTP_PORT="$LOCAL_STACK_QDRANT_PORT" QDRANT__SERVICE__GRPC_PORT="$LOCAL_STACK_QDRANT_GRPC_PORT" \
    QDRANT__LOG_LEVEL=WARN QDRANT__TELEMETRY_DISABLED=true "$qdrant"
}

# Qdrant answers over HTTP also when its gRPC server, which the file service speaks to, could not take its port.
vector_store_answers() {
  wait_http qdrant "http://127.0.0.1:$LOCAL_STACK_QDRANT_PORT/readyz" 60
  local until=$((SECONDS + 5))
  while ! port_taken "$LOCAL_STACK_QDRANT_GRPC_PORT"; do
    if [ "$SECONDS" -ge "$until" ]; then
      stop qdrant
      die "qdrant serves no gRPC on port $LOCAL_STACK_QDRANT_GRPC_PORT ($LOG_DIR/qdrant.log)"
    fi
    sleep 0.2
  done
}

object_store_up() {
  local weed s3="$LOCAL_STACK_S3_PORT"
  weed="$(seaweed_binary)"
  mkdir -p "$LOCAL_STACK_DIR/objects"
  start objects "$LOCAL_STACK_DIR/objects" - env GOGC=25 AWS_ACCESS_KEY_ID="$LOCAL_STACK_S3_KEY" AWS_SECRET_ACCESS_KEY="$LOCAL_STACK_S3_SECRET" \
    "$weed" -logtostderr=true server -ip=127.0.0.1 -ip.bind=127.0.0.1 -dir="$LOCAL_STACK_DIR/objects" -volume.max=64 \
    -master.volumeSizeLimitMB=1024 -master.telemetry=false -master.electionTimeout=1s -master.heartbeatInterval=100ms \
    -master.port=$((s3 + 1)) -volume.port=$((s3 + 2)) -volume.preStopSeconds=0 -filer.port=$((s3 + 3)) \
    -s3 -s3.port="$s3" -s3.port.iceberg=0 -s3.port.lance=0
}
