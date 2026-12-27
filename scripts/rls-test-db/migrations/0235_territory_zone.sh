# shellcheck shell=bash
# Migration 0235: a territory states its time zone (`zone`). The down drops the
# column (lossy: every stated zone goes), and 0235 applies again.
echo "==> verifying the 0235 territory zone and its down migration on tz_0235"
migrate_until tz_0235 0235_territory_zone
apply_in tz_0235 0235_territory_zone.sql   # up twice: idempotent
check_in tz_0235 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_territory_revisions' AND column_name = 'zone'" "1" "0235 adds the zone column"
apply_in tz_0235 0235_territory_zone.down.sql
check_in tz_0235 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_territory_revisions' AND column_name = 'zone'" "0" "0235 down drops the zone column"
apply_in tz_0235 0235_territory_zone.sql
check_in tz_0235 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_territory_revisions' AND column_name = 'zone'" "1" "0235 applies again after its down"
echo "==> 0235 territory zone and its down migration verified"
