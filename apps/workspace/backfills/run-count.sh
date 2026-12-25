#!/bin/sh
# Counts stored rows for a decision a later release takes, and never holds up
# this one: a query that cannot run is a backfill.failed line and exit 0. It
# reads in a read-only transaction.
#
#   run-count.sh <name> <phase> <count.sql>
set -u

name=$1 phase=$2 count=$3
url=${APP_MIGRATION_DATABASE_URL:?APP_MIGRATION_DATABASE_URL is the URL the count reads}

until pg_isready -d "$url" >/dev/null 2>&1; do echo "waiting for postgres"; sleep 2; done

if ! rows=$(psql "$url" -X -q -A -t -F '|' -v ON_ERROR_STOP=1 --single-transaction -c 'SET TRANSACTION READ ONLY' -f "$count"); then
  printf '{"event":"backfill.failed","backfill":"%s","phase":"%s","reason":"the count did not run"}\n' "$name" "$phase"
  exit 0
fi

printf '%s\n' "$rows" | awk -F '|' -v name="$name" -v phase="$phase" '
  NF == 2 { printf "{\"event\":\"backfill.count\",\"backfill\":\"%s\",\"phase\":\"%s\",\"store\":\"%s\",\"before\":%d,\"written\":0,\"after\":%d}\n", name, phase, $1, $2, $2 }
'
