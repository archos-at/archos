# shellcheck shell=bash
# Migration 0424: a run belongs to a project of its own office and goes with it; its down takes the table and leaves the projects.
echo "==> verifying the 0424 table and its down migration on fm_0424"
migrate_before fm_0424 0424_file_server_keep_runs
apply_in fm_0424 0424_file_server_keep_runs.sql
apply_in fm_0424 0424_file_server_keep_runs.sql   # up twice: idempotent
sql_in fm_0424 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES ('00000000-0000-4000-8000-000000000424', 'org_0424', 'P', 'user', 'c_0424'), ('00000000-0000-4000-8000-000000004240', 'org_0424', 'Q', 'user', 'c_4240');
INSERT INTO file_server_keep_runs (organization_id, project_id, requested_by, status, matches_folders, same_name, items) VALUES ('org_0424', '00000000-0000-4000-8000-000000000424', 'user', 'copying', true, 'ask', '[{"path":"/server/P/a.pdf"}]');
DELETE FROM projects WHERE id = '00000000-0000-4000-8000-000000000424';
SQL
check_in fm_0424 "SELECT count(*) FROM file_server_keep_runs" "0" "0424 keeps a run of a project that is gone"
apply_in fm_0424 0424_file_server_keep_runs.down.sql
check_in fm_0424 "SELECT to_regclass('file_server_keep_runs') IS NULL" "t" "0424 down left the table"
check_in fm_0424 "SELECT name FROM projects WHERE organization_id = 'org_0424'" "Q" "0424 down lost a project"
