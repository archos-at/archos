# shellcheck shell=bash
# Migration 0422: a link made before it knows no id and is not missing; its down takes both columns and leaves every link.
echo "==> verifying the 0422 columns and their down migration on fm_0422"
migrate_before fm_0422 0422_linked_folder_moves
sql_in fm_0422 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES ('00000000-0000-4000-8000-000000000422', 'org_0422', 'P', 'user', 'c_0422');
INSERT INTO file_servers (id, organization_id, machine_id, name, platform, version, folders, connected_by) VALUES ('00000000-0000-4000-8000-000000004220', 'org_0422', gen_random_uuid(), 'SRV', 'windows', '1', '[]', 'user');
INSERT INTO file_server_links (project_id, server_id, folder, name, organization_id, linked_by) VALUES ('00000000-0000-4000-8000-000000000422', '00000000-0000-4000-8000-000000004220', 'Projekte/P', 'P', 'org_0422', 'user');
SQL
COLUMNS_0422="SELECT count(*) FROM information_schema.columns WHERE table_name = 'file_server_links' AND column_name IN ('folder_id', 'missing_since')"
apply_in fm_0422 0422_linked_folder_moves.sql
apply_in fm_0422 0422_linked_folder_moves.sql   # up twice: idempotent
check_in fm_0422 "SELECT folder_id IS NULL AND missing_since IS NULL FROM file_server_links" "t" "0422 leaves a link that was there as it is"
apply_in fm_0422 0422_linked_folder_moves.down.sql
check_in fm_0422 "$COLUMNS_0422" "0" "0422 down left a column"
check_in fm_0422 "SELECT folder FROM file_server_links" "Projekte/P" "0422 down lost a link"
