# shellcheck shell=bash
# Every registered SQL backfill of the app and jobs databases, run twice through
# the deploy Job's runner against the full schema with the rows the checks above
# left in it: each ends at 0, and the second run finds nothing to write.
echo "==> running every registered SQL backfill twice on bf_registry"
$PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE bf_registry TEMPLATE grid_app OWNER $OWNER;"
for name in $(node -e '
  const fs = require("fs");
  for (const d of fs.readdirSync("backfills", { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const { kind, database } = JSON.parse(fs.readFileSync(`backfills/${d}/backfill.json`, "utf8"));
    if (kind === "sql" && database !== "files") console.log(d);
  }
'); do
  run_backfill_twice bf_registry "$name" any
done
echo "==> every registered SQL backfill verified"
echo "==> running every registered count of the app database on bf_registry"
for query in backfills/*/count.sql; do
  [ -f "$query" ] || continue
  name="$(basename "$(dirname "$query")")"
  [ "$(node -p "require('./backfills/$name/backfill.json').database")" = app ] || continue
  counted="$(PATH="$PGBIN:$PATH" APP_MIGRATION_DATABASE_URL="postgresql://$OWNER@127.0.0.1:$PORT/bf_registry" sh backfills/run-count.sh "$name" test "$query")"
  echo "$counted" | grep '"event":"backfill.count"' || { echo "$counted" >&2; echo "FAIL: count $name did not run" >&2; exit 1; }
done
