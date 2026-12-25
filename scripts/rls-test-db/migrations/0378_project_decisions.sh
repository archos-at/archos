# shellcheck shell=bash
# Migration 0378: the decision log comes, goes with its down and comes again; its history cannot be rewritten.
echo "==> verifying the 0378 decision log and its down migration on sf_0378"
migrate_before sf_0378 0378_project_decisions
TABLES_0378="SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'project_decision%'"
WRITES_0378="SELECT count(*) FROM information_schema.role_table_grants WHERE grantee = 'grid_app_rw' AND table_name IN ('project_decision_events', 'project_decision_sources') AND privilege_type IN ('UPDATE', 'TRUNCATE')"
apply_in sf_0378 0378_project_decisions.sql
apply_in sf_0378 0378_project_decisions.sql   # up twice: idempotent
check_in sf_0378 "$TABLES_0378" "5" "0378 lays down the five tables"
check_in sf_0378 "$WRITES_0378" "0" "0378: nobody at run time rewrites the history or a source"
apply_in sf_0378 0378_project_decisions.down.sql
check_in sf_0378 "$TABLES_0378" "0" "0378 down leaves no table behind"
apply_in sf_0378 0378_project_decisions.sql
check_in sf_0378 "$TABLES_0378" "5" "0378 comes back after its down"
