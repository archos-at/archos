# shellcheck shell=bash
# Migration 0429: an automation remembers the start it is in; its down forgets that and keeps the automation.
echo "==> verifying the 0429 column and its down migration on fm_0429"
migrate_before fm_0429 0429_task_starts_survive_a_killed_worker
apply_in fm_0429 0429_task_starts_survive_a_killed_worker.sql
apply_in fm_0429 0429_task_starts_survive_a_killed_worker.sql   # up twice: idempotent
check_in fm_0429 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'task_definitions' AND column_name = 'starting_run'" "1" "0429 up did not add the column"
apply_in fm_0429 0429_task_starts_survive_a_killed_worker.down.sql
check_in fm_0429 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'task_definitions' AND column_name = 'starting_run'" "0" "0429 down left the column"
