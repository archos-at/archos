#!/usr/bin/env bash
# Stand up a throwaway Postgres, apply the full drizzle migration chain, and run
# the row-level-security isolation suite against it as `grid_app_rw` (ADR-0041).
#
# The suite has to run as the RESTRICTED role. Connecting as the owner would
# pass every assertion while proving nothing, because row-level security does
# not apply to a table's owner — so this script is the difference between the
# tests meaning something and merely appearing to.
#
# Everything lives under a temporary directory and is torn down on exit; no
# existing cluster is touched.
set -euo pipefail

UI_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../apps/workspace" && pwd)"
REPO_ROOT="$(cd "$UI_DIR/../.." && pwd)"
PARTS="$REPO_ROOT/scripts/rls-test-db"
# A port nobody holds, unless the caller names one. Parallel runs in one
# container (two agents, two worktrees) each get their own: a fixed default made
# the second die at `pg_ctl: could not start server` before any migration ran.
# TCP on 127.0.0.1 rather than the unix socket alone, because the integration suites
# below connect to 127.0.0.1:$PORT. The OS picks an ephemeral port and the
# probe releases it; the window before `pg_ctl` binds it again is milliseconds.
free_port() {
  node -e '
    const server = require("net").createServer();
    server.listen(0, "127.0.0.1", () => { console.log(server.address().port); server.close(); });
  '
}
PORT="${RLS_TEST_PORT:-$(free_port)}"
# `|| true` matters: under `set -e` a glob that matches nothing makes the
# substitution non-zero and kills the script here, so the friendly "install
# postgresql, or set PGBIN" message below would never be the thing an operator
# without server binaries actually sees.
PRODUCTION_MAJOR=17  # deploy/pulumi/src/data/postgres.ts
if [ -z "${PGBIN:-}" ] && [ -x "/usr/lib/postgresql/$PRODUCTION_MAJOR/bin/initdb" ]; then
  PGBIN="/usr/lib/postgresql/$PRODUCTION_MAJOR/bin"
fi
PGBIN="${PGBIN:-$(find /usr/lib/postgresql -mindepth 2 -maxdepth 2 -type d -name bin 2>/dev/null | sort -V | tail -1 || true)}"
WORKDIR="$(mktemp -d)"
CHECKS_PID=""  # the per-migration checks, while they run beside the suites
RUNTIME_PASSWORD="rls_test_pw"  # pragma: allowlist secret (throwaway cluster, destroyed on exit)

if [ "${1:-}" = "--can-run" ]; then
  rmdir "$WORKDIR"
  [ -n "${PGBIN:-}" ] && [ -x "$PGBIN/initdb" ]
  exit
fi

if [ -z "${PGBIN:-}" ] || [ ! -x "$PGBIN/initdb" ]; then
  echo "error: no PostgreSQL server binaries found. Install postgresql, or set PGBIN." >&2
  exit 1
fi

cleanup() {
  # Through run_pg, not directly: pg_ctl refuses to run as root, and on a root
  # host the direct call failed under `|| true` while the rm -rf below deleted
  # the data directory out from under a server that kept running. (CI is
  # unprivileged, which is why it never showed there.) run_pg is defined after
  # this trap is armed, so the early exits above it fall back to the direct call.
  local data stop
  # The checks first, or they could start a server after the loop below.
  if [ -n "$CHECKS_PID" ]; then
    kill -- "-$CHECKS_PID" 2>/dev/null || true
    wait "$CHECKS_PID" 2>/dev/null || true
  fi
  for data in "$WORKDIR"/pgdata*/; do
    stop="'$PGBIN/pg_ctl' -D '$data' -m immediate stop"
    if declare -F run_pg >/dev/null; then run_pg "$stop"; else sh -c "$stop"; fi >/dev/null 2>&1 || true
  done
  rm -rf "$WORKDIR"
}
trap cleanup EXIT

# initdb refuses to run as root, which is normal in CI containers; fall back to
# the `postgres` system user when there is one.
RUNAS=""
if [ "$(id -u)" = "0" ]; then
  if id postgres >/dev/null 2>&1; then
    RUNAS="postgres"
    # The unix socket is created in WORKDIR (-k), so that directory has to be
    # writable by the dropped-to user too, not just the data directory.
    chown "$RUNAS" "$WORKDIR"
    chmod 755 "$WORKDIR"
  else
    echo "error: running as root and no 'postgres' user exists to drop to." >&2
    exit 1
  fi
fi
run_pg() { if [ -n "$RUNAS" ]; then su "$RUNAS" -c "$1"; else sh -c "$1"; fi; }

echo "==> $("$PGBIN/postgres" --version)"
# NOTICEs from the idempotent DROP ... IF EXISTS guards are expected noise.
export PGOPTIONS="-c client_min_messages=warning"

# A cluster of its own on $PORT, which $PSQL then reaches.
# max_connections: the batch's parallel files each pool up to DB_POOL_MAX (10);
# past the default 100 a late file dies with 53300 "remaining connection slots".
start_cluster() {
  local data="$WORKDIR/pgdata-$PORT"
  echo "==> initialising a throwaway cluster on port $PORT"
  run_pg "'$PGBIN/initdb' --no-sync -D '$data' -U postgres --auth=trust --encoding=UTF8 --locale=C" >/dev/null
  run_pg "'$PGBIN/pg_ctl' -D '$data' -o '-p $PORT -k $WORKDIR -c max_connections=400 -c fsync=off -c synchronous_commit=off -c full_page_writes=off' -l '$data/server.log' -w start" >/dev/null
  PSQL="$PGBIN/psql -h $WORKDIR -p $PORT -U postgres"
}
start_cluster

# `--exec <command…>`: the same throwaway cluster, without the migration chain or
# the suites below, for the Python suites whose Postgres branch would otherwise
# skip (`task be:test:postgres`). They create and drop their own tables, so they
# get an empty scratch database as the superuser, in TEST_POSTGRES_URL.
if [ "${1:-}" = "--exec" ]; then
  shift
  $PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE aiq_queues;"
  echo "==> running: $*"
  TEST_POSTGRES_URL="postgresql://postgres@127.0.0.1:$PORT/aiq_queues" "$@"
  exit 0
fi

# Reproduce the DEPLOYMENT topology, not a convenient one. Migrations run as a
# plain non-superuser database owner with no CREATEROLE and no BYPASSRLS —
# exactly what CloudNativePG hands the app. Running this chain as `postgres`
# instead is why an earlier version of the migration shipped a CREATE ROLE that
# could never have executed on Kubernetes.
provision_roles() {
  echo "==> provisioning roles (a deployment concern, not a migration one)"
  $PSQL -q -v ON_ERROR_STOP=1 \
    -c "CREATE ROLE grid_app_owner LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB;" \
    -c "CREATE ROLE grid_app_platform NOLOGIN BYPASSRLS;" \
    -c "CREATE ROLE grid_app_rw LOGIN NOINHERIT PASSWORD '$RUNTIME_PASSWORD';" \
    -c "GRANT grid_app_platform TO grid_app_rw;"
}
provision_roles

cd "$UI_DIR"
mapfile -t JOURNAL < <(node -e 'process.stdout.write(require("./migrations/meta/_journal.json").entries.map((e) => e.tag).join("\n"))')
# One psql session for all of them: a process per migration was most of the
# chain's time. DISCARD ALL gives each file the fresh session it had then.
migrate_with() {
  local db="$1" tag files=()
  shift
  for tag in "$@"; do files+=(-c "DISCARD ALL" -f "migrations/$tag.sql"); done
  [ "$#" -eq 0 ] ||
    "$PGBIN/psql" -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d "$db" -v ON_ERROR_STOP=1 -q "${files[@]}" >/dev/null || {
    echo "MIGRATION FAILED on $db; psql names the file and line above" >&2
    exit 1
  }
}
migrate_app_database() {
  $PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE grid_app OWNER grid_app_owner;"
  echo "==> applying the migration chain as grid_app_owner (no CREATEROLE, no BYPASSRLS)"
  migrate_with grid_app "${JOURNAL[@]}"
}

# The deploy renames the row-level-security roles once the migrations have run
# (ADR-0145 row 10d): the migrations written before the rename grant to their
# old names, which is why the chain above ran under those. The app steps up to
# the NEW platform name, so the suites run after the same rename the deploy
# does, with the deploy's own script. The per-migration checks replay old
# migrations into fresh databases, so their cluster keeps the old names.
RLS_RENAMES="grid_app_owner:app_owner grid_app_platform:app_platform grid_app_rw:app_rw"
OWNER=grid_app_owner  # the schema owner's and the runtime role's current names, for the helpers below
RUNTIME=grid_app_rw
rename_rls_roles() {
  PATH="$PGBIN:$PATH" PGHOST="$WORKDIR" PGPORT="$PORT" PGUSER=postgres RUNTIME_PASSWORD="$RUNTIME_PASSWORD" \
    sh "$REPO_ROOT/deploy/postgres/rename-legacy-names.sh" after-migrate >/dev/null
  OWNER=app_owner
  RUNTIME=app_rw
}
restore_rls_role_names() {
  local pair
  for pair in $RLS_RENAMES; do
    $PSQL -q -v ON_ERROR_STOP=1 -c "ALTER ROLE ${pair#*:} RENAME TO ${pair%%:*};"
  done
  $PSQL -q -v ON_ERROR_STOP=1 -c "ALTER ROLE grid_app_rw PASSWORD '$RUNTIME_PASSWORD';"
  OWNER=grid_app_owner
  RUNTIME=grid_app_rw
}

# Every spec file runs in its own copy of the migrated database
# (apps/workspace/tests/test-utils/spec-database.ts), so nothing one file writes is
# in what another reads or counts. The release suites move a country's release
# between deployments and get a copy per deployment.
run_specs() {
  local app="postgres://app_rw:$RUNTIME_PASSWORD@127.0.0.1:$PORT/grid_app"
  TEST_DATABASE_ADMIN_URL="postgres://postgres@127.0.0.1:$PORT/postgres" \
  TEST_DATABASE_TEMPLATE=grid_app \
  TEST_DATABASE_URL="$app" \
  TEST_OWNER_DATABASE_URL="postgres://app_owner@127.0.0.1:$PORT/grid_app" \
  TEST_RELEASE_SOURCE_DATABASE_URL="$app" \
  TEST_RELEASE_TARGET_DATABASE_URL="$app" \
  TEST_CARRY_DATABASE_URL="$app" \
    bun_test "$@"
}

# `bun test` takes a file only as `./path` and fails on one that does not exist,
# so a suite named before its file lands (below) is left out here.
bun_test() {
  local args=() arg
  for arg in "$@"; do
    case "$arg" in
      -*) args+=("$arg") ;;
      *) if [ -e "$arg" ]; then args+=("./${arg#./}"); fi ;;
    esac
  done
  bun run test:specs "${args[@]}"
}

# `--only <spec…>`: the migrated cluster and the restricted role, for the specs
# named and nothing else. For one suite while you work on it, and for the
# measurements that are not part of the gate (`task workspace:search:latency`). The
# owner's URL is passed too, for a measurement that has to ANALYZE its seed:
# the runtime role may not, and production's statistics are autovacuum's.
if [ "${1:-}" = "--only" ]; then
  shift
  migrate_app_database
  rename_rls_roles
  echo "==> running $* as app_rw"
  run_specs "$@"
  exit 0
fi

# The per-migration checks re-prove one migration of the chain at a time: a database
# migrated to just before it, seeded with the old shapes, checked row by row,
# then taken down. Those claims read nothing but apps/workspace/migrations/ and this
# script, and nothing the suites write, so they run beside the suites in a
# cluster of their own. CI's Plan sets RLS_MIGRATION_CHECKS=0 when neither changed
# (the `migrations` tier in .github/filters.yml); unset, as locally, they run.
migration_checks() {
  PORT="$(free_port)"
  start_cluster
  provision_roles
  migrate_app_database
  . "$PARTS/migration-checks.sh"
  run_migration_checks "$PARTS"/migrations/*.sh
  . "$PARTS/registered-backfills.sh"
}
if [ "${RLS_MIGRATION_CHECKS:-1}" != "0" ]; then
  set -m # a process group of their own, which cleanup can end as a whole
  (migration_checks) >"$WORKDIR/migration-checks.log" 2>&1 </dev/null &
  CHECKS_PID=$!
  set +m
fi

# Every suite here needs the same cluster and the same restricted role. The BIM
# and memory ones are here rather than in the unit shards because every claim
# they make is a claim about SQL — jsonb property filters, grouped aggregates,
# the element-to-model tenancy join, "one fact, one live row" through a raw
# cosine query — and a mocked drizzle handle cannot disagree with the fixture
# that mocked it. (The memory suite is the one that found the semantic gate
# reading `.rows` off a postgres-js array, which every mock had agreed with.)
# `integration-suite-coverage.spec.ts` fails a spec the list does not name.
migrate_app_database
echo "==> renaming the row-level-security roles as the deploy does, after the migrations"
rename_rls_roles
mapfile -t specs < <(awk '$1 == "run" { print $2 }' "$PARTS/suites.txt")
# Without recorded times Bun hands each worker a contiguous stretch of the list and the
# slow suites wait for one another: 60 s instead of 35. `task db:test:rls:durations` records them.
ordered=(--parallel --timings=tests/rls-test-timings.json)
[ -z "${RLS_UPDATE_TIMINGS:-}" ] || ordered+=(--update-timings)
# RLS_SINCE: the commit ci/pr_selection.py diffs from, for the suites whose imports reach a file changed
# since (`bun test --changed`). The suites of bff/db/ prove the isolation itself and always run.
if [ -n "${RLS_SINCE:-}" ]; then
  mapfile -t always < <(printf '%s\n' "${specs[@]}" | grep '^bff/db/')
  mapfile -t reachable < <(printf '%s\n' "${specs[@]}" | grep -v '^bff/db/')
  echo "==> running the ${#always[@]} suites of bff/db/ and those of ${#reachable[@]} more that the change since $RLS_SINCE reaches, as app_rw, each in its own copy of the database; every push to develop runs them all"
  [ ${#always[@]} -eq 0 ] || run_specs "${ordered[@]}" "${always[@]}"
  [ ${#reachable[@]} -eq 0 ] || run_specs "${ordered[@]}" --changed="$RLS_SINCE" --pass-with-no-tests "${reachable[@]}"
else
  echo "==> running ${#specs[@]} suites as app_rw, each in its own copy of the database"
  run_specs "${ordered[@]}" "${specs[@]}"
fi

. "$PARTS/ownership-check.sh"

if [ -z "$CHECKS_PID" ]; then
  echo "==> per-migration backfill and down checks skipped: no migration and not this script changed"
  exit 0
fi
echo "==> the per-migration checks, which ran beside the suites"
checks_status=0
wait "$CHECKS_PID" || checks_status=$?
CHECKS_PID=""
cat "$WORKDIR/migration-checks.log"
exit "$checks_status"
