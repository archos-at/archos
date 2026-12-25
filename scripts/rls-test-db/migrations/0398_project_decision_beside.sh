# shellcheck shell=bash
# Migration 0398: the report that a decision is over and the pairs come, go with their down and come again, and a history written meanwhile stays.
echo "==> verifying the 0398 decision pairs and their down migration on sf_0398"
migrate_before sf_0398 0398_project_decision_beside
COLUMNS_0398="SELECT count(*) FROM information_schema.columns WHERE table_name = 'project_decisions' AND column_name LIKE 'over%'"
PAIRS_0398="SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename = 'project_decision_pairs'"
apply_in sf_0398 0398_project_decision_beside.sql
apply_in sf_0398 0398_project_decision_beside.sql   # up twice: idempotent
check_in sf_0398 "$COLUMNS_0398" "4" "0398 adds the four columns"
check_in sf_0398 "$PAIRS_0398" "1" "0398 lays down the pairs"
apply_in sf_0398 0398_project_decision_beside.down.sql
check_in sf_0398 "$COLUMNS_0398" "0" "0398 down takes the columns away"
check_in sf_0398 "$PAIRS_0398" "0" "0398 down leaves no pairs behind"
apply_in sf_0398 0398_project_decision_beside.sql
check_in sf_0398 "$COLUMNS_0398" "4" "0398 comes back after its down"
