# shellcheck shell=bash
# Every registered SQL backfill (apps/workspace/backfills/), run twice through
# the deploy Job's runner against the full schema with every suite's rows in
# it: each ends at 0, and the second run finds nothing to write.
echo "==> running every registered SQL backfill twice on bf_registry"
$PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE bf_registry TEMPLATE grid_app OWNER $OWNER;"
for name in $(node -e '
  const fs = require("fs");
  for (const d of fs.readdirSync("backfills", { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    if (JSON.parse(fs.readFileSync(`backfills/${d}/backfill.json`, "utf8")).kind === "sql") console.log(d);
  }
'); do
  run_backfill_twice bf_registry "$name" any
done
echo "==> every registered SQL backfill verified"
