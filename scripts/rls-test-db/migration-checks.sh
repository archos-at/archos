# shellcheck shell=bash
# Each file in migrations/ checks the migration it is named after, on a database
# of its own, migrated to exactly the point that migration follows. A worker
# applies the chain once, into a template that only moves forward, and each
# check clones it. A check that asks for an earlier point than the template
# holds gets a template rebuilt from scratch.
#
# `migrate_until <db> <tag>` gives <db> the journal up to and including <tag>,
# `migrate_before <db> <tag>` up to the migration before it.
CHAIN=grid_chain  # this worker's template
CHAIN_AT=-1  # index in JOURNAL of the last migration $CHAIN holds; -1 = no $CHAIN

journal_index() {
  local i
  for i in "${!JOURNAL[@]}"; do
    if [ "${JOURNAL[$i]}" = "$1" ]; then echo "$i"; return; fi
  done
  echo "$1 is not in the journal" >&2
  exit 1
}
# Clone $CHAIN, advanced to JOURNAL[<index>], as <db>.
clone_chain_at() {
  local db="$1" target="$2"
  if [ "$target" -lt "$CHAIN_AT" ]; then
    $PSQL -q -v ON_ERROR_STOP=1 -c "DROP DATABASE $CHAIN;"
    CHAIN_AT=-1
  fi
  if [ "$CHAIN_AT" -lt 0 ]; then
    $PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $CHAIN OWNER grid_app_owner;"
  fi
  migrate_with "$CHAIN" "${JOURNAL[@]:CHAIN_AT + 1:target - CHAIN_AT}"
  CHAIN_AT=$target
  $PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE $db TEMPLATE $CHAIN OWNER grid_app_owner;"
}
migrate_until() {
  local at
  at=$(journal_index "$2")
  clone_chain_at "$1" "$at"
}
migrate_before() {
  local at
  at=$(journal_index "$2")
  clone_chain_at "$1" "$((at - 1))"
}

# Migrations up to 0132 have run in production for more than a week, so their
# backfills and down migrations are history: their sections are gone, and the
# git log keeps them. What stays below 0133 is what those migrations put into
# the database that it still refuses today and that no suite above covers: a
# CHECK, a unique index or a guard trigger, each on a clone of the chain taken
# at the migration that created it.
#
# `check_in` and `refused_in` assert against that database as its owner, which
# is what runs a migration.
# Run a migration file (or its down) against <db>, failing loudly.
apply_in() {
  $PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d "$1" -v ON_ERROR_STOP=1 -q -f "migrations/$2" >/dev/null || {
    echo "MIGRATION $2 FAILED on $1 — re-run without -q to see the error" >&2
    exit 1
  }
}
# One registered SQL backfill through the runner the deploy Job uses, twice: the
# first run must write (unless "any" is passed) and the second must find 0.
run_backfill() {
  local manifest="backfills/$2/backfill.json"
  PATH="$PGBIN:$PATH" APP_MIGRATION_DATABASE_URL="postgresql://$OWNER@127.0.0.1:$PORT/$1" sh backfills/run-sql.sh "$2" test \
    "backfills/$2/$(node -p "require('./$manifest').dryRun")" "backfills/$2/$(node -p "require('./$manifest').apply")"
}
run_backfill_twice() {
  local first second
  first="$(run_backfill "$1" "$2")" || { echo "$first" >&2; echo "FAIL: backfill $2 left rows on $1" >&2; exit 1; }
  second="$(run_backfill "$1" "$2")" || { echo "$second" >&2; echo "FAIL: backfill $2 left rows on its second run on $1" >&2; exit 1; }
  echo "$first" | grep '"event":"backfill.done"'
  if [ "${3:-}" != any ] && echo "$first" | grep -q '"event":"backfill.done".*"written":0,'; then
    echo "FAIL: backfill $2 wrote nothing on its seeded rows on $1" >&2; exit 1
  fi
  echo "$second" | grep -q '"event":"backfill.done".*"before":0,"written":0,"after":0' || {
    echo "$second" >&2; echo "FAIL: backfill $2 is not idempotent on $1" >&2; exit 1
  }
}
runtime_in() { PGPASSWORD="$RUNTIME_PASSWORD" $PGBIN/psql -h 127.0.0.1 -p "$PORT" -U "$RUNTIME" -d "$1" "${@:2}"; }
sql_in() { $PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d "$1" -v ON_ERROR_STOP=1 -q >/dev/null; }
check_in() {
  local got
  got=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d "$1" -tAc "$2")
  if [ "$got" != "$3" ]; then
    echo "MIGRATION ASSERTION FAILED on $1: $4" >&2
    echo "  query: $2" >&2
    echo "  got:   $got" >&2
    echo "  want:  $3" >&2
    echo "  on $("$PGBIN/postgres" --version), production runs $PRODUCTION_MAJOR; PostgreSQL 18 also lists every NOT NULL in pg_constraint (contype 'n')" >&2
    exit 1
  fi
}
# Run SQL that must be REFUSED on <db>, and check the refusal names the rule ($3).
refused_in() {
  local out
  if out=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d "$1" -v ON_ERROR_STOP=1 -q 2>&1 <<<"$2"); then
    echo "MIGRATION ASSERTION FAILED on $1: $4 (the statement was accepted)" >&2
    exit 1
  fi
  if ! grep -q -- "$3" <<<"$out"; then
    echo "MIGRATION ASSERTION FAILED on $1: $4 (refused for another reason)" >&2
    echo "  output: $out" >&2
    exit 1
  fi
}

run_checks() {
  local check
  CHAIN="$1"
  shift
  for check in "$@"; do . "$check"; done
}
run_checks_in_own_cluster() {
  PORT="$(free_port)"
  start_cluster
  provision_roles
  run_checks "$@"
}
# Consecutive files share a worker, because its chain only moves forward. A
# check that renames the roles renames them for its whole cluster, so those get
# one of their own.
run_migration_checks() {
  local check together=() renaming=() pids=() worker workers size failed=0
  for check in "$@"; do
    if grep -q '^rename_rls_roles$' "$check"; then renaming+=("$check"); else together+=("$check"); fi
  done
  (run_checks_in_own_cluster grid_chain_renaming "${renaming[@]}") >"$WORKDIR/checks-0.log" 2>&1 &
  pids+=($!)
  workers="${RLS_CHECK_WORKERS:-$(nproc)}"
  size=$(((${#together[@]} + workers - 1) / workers))
  for ((worker = 0; worker * size < ${#together[@]}; worker++)); do
    (run_checks "grid_chain_$worker" "${together[@]:worker * size:size}") >"$WORKDIR/checks-${#pids[@]}.log" 2>&1 &
    pids+=($!)
  done
  for worker in "${!pids[@]}"; do
    wait "${pids[$worker]}" || failed=1
    cat "$WORKDIR/checks-$worker.log"
  done
  [ "$failed" -eq 0 ] || exit 1
}
