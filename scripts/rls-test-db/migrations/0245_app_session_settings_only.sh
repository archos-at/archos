# shellcheck shell=bash
# Migration 0245 (ADR-0182 phase 4): current_org() and current_user_id() read
# app.* only; its down restores 0241.
echo "==> verifying migration 0245 on sn_0245"
migrate_before sn_0245 0245_app_session_settings_only
apply_in sn_0245 0245_app_session_settings_only.sql
apply_in sn_0245 0245_app_session_settings_only.sql   # up twice: idempotent
check_in sn_0245 "SELECT current_org() FROM (SELECT set_config('app.organization_id', 'org_new', false)) AS s" "org_new" "0245: current_org() reads app.organization_id"
check_in sn_0245 "SELECT coalesce(current_org(), 'none') FROM (SELECT set_config('grid.organization_id', 'org_old', false)) AS s" "none" "0245: current_org() no longer reads grid.organization_id"
check_in sn_0245 "SELECT coalesce(current_user_id(), 'none') FROM (SELECT set_config('grid.user_id', 'user_old', false)) AS s" "none" "0245: current_user_id() no longer reads grid.user_id"
check_in sn_0245 "SELECT count(*) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum WHERE a.attname = 'organization_id' AND pg_get_expr(d.adbin, d.adrelid) LIKE '%app.organization_id%' AND pg_get_expr(d.adbin, d.adrelid) NOT LIKE '%grid.%'" "4" "0245: the four organization defaults read only the new setting"
apply_in sn_0245 0245_app_session_settings_only.down.sql
check_in sn_0245 "SELECT current_org() FROM (SELECT set_config('grid.organization_id', 'org_old', false)) AS s" "org_old" "0245 down: current_org() falls back to grid.organization_id again"
apply_in sn_0245 0245_app_session_settings_only.sql
echo "==> migration 0245 verified"
