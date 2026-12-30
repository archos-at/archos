# shellcheck shell=bash
# Migration 0425: a run belongs to a project of its own office and goes with it; its down takes the table and leaves the projects.
echo "==> verifying the 0425 table and its down migration on fm_0425"
migrate_before fm_0425 0425_file_server_keep_runs
apply_in fm_0425 0425_file_server_keep_runs.sql
apply_in fm_0425 0425_file_server_keep_runs.sql   # up twice: idempotent
sql_in fm_0425 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES ('00000000-0000-4000-8000-000000000425', 'org_0425', 'P', 'user', 'c_0425'), ('00000000-0000-4000-8000-000000004250', 'org_0425', 'Q', 'user', 'c_4240');
INSERT INTO file_server_keep_runs (organization_id, project_id, requested_by, status, matches_folders, same_name, items) VALUES ('org_0425', '00000000-0000-4000-8000-000000000425', 'user', 'copying', true, 'ask', '[{"path":"/server/P/a.pdf"}]');
DELETE FROM projects WHERE id = '00000000-0000-4000-8000-000000000425';
SQL
check_in fm_0425 "SELECT count(*) FROM file_server_keep_runs" "0" "0425 keeps a run of a project that is gone"
apply_in fm_0425 0425_file_server_keep_runs.down.sql
check_in fm_0425 "SELECT to_regclass('file_server_keep_runs') IS NULL" "t" "0425 down left the table"
check_in fm_0425 "SELECT name FROM projects WHERE organization_id = 'org_0425'" "Q" "0425 down lost a project"
