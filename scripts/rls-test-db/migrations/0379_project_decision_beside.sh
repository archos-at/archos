# shellcheck shell=bash
# Migration 0379: the report that a decision is over and the pairs come, go with their down and come again, and a history written meanwhile stays.
echo "==> verifying the 0379 decision pairs and their down migration on sf_0379"
migrate_before sf_0379 0379_project_decision_beside
COLUMNS_0379="SELECT count(*) FROM information_schema.columns WHERE table_name = 'project_decisions' AND column_name LIKE 'over%'"
PAIRS_0379="SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'project_decision_pairs'"
apply_in sf_0379 0379_project_decision_beside.sql
apply_in sf_0379 0379_project_decision_beside.sql   # up twice: idempotent
check_in sf_0379 "$COLUMNS_0379" "4" "0379 adds the four columns"
check_in sf_0379 "$PAIRS_0379" "1" "0379 lays down the pairs"
apply_in sf_0379 0379_project_decision_beside.down.sql
check_in sf_0379 "$COLUMNS_0379" "0" "0379 down takes the columns away"
check_in sf_0379 "$PAIRS_0379" "0" "0379 down leaves no pairs behind"
apply_in sf_0379 0379_project_decision_beside.sql
check_in sf_0379 "$COLUMNS_0379" "4" "0379 comes back after its down"
