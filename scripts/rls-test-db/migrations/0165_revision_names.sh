# shellcheck shell=bash
# Migration 0165: the Fassung table, a constraint and an inbox type take English
# names, and the DOWN.
#
# On a database of its own, migrated to whatever precedes 0165. The announcement
# table is renamed with its key and its policy (still one, still tenant-scoped);
# the Büroablage CHECK keeps refusing what it refused under its new name; an
# inbox row of the old type moves to the new one together with its group key,
# and a row of another type is left alone. The down puts every name back, and
# the up re-applies twice.
echo "==> verifying the 0165 revision names and their down migration on grid_revnames"
migrate_before grid_revnames 0165_revision_names
sql_in grid_revnames <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000164', 'org_0165', 'Namen 0165', 'user_1', 'proj_0165');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
VALUES ('d1d1d1d1-0000-4000-8000-000000000164', 'org_0165', 'user_1', 'neu.pdf', 'k/0165/neu', 'proj_0165', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000164');
INSERT INTO document_fassung_announcements (organization_id, document_id, anchor_id) VALUES
  ('org_0165', 'd1d1d1d1-0000-4000-8000-000000000164', 'd2d2d2d2-0000-4000-8000-000000000164'),
  ('org_other', 'd1d1d1d1-0000-4000-8000-000000000164', 'd3d3d3d3-0000-4000-8000-000000000164');
INSERT INTO inbox_items (organization_id, recipient_user_id, type, resource_type, resource_id, anchor_id, group_key, actionable) VALUES
  ('org_0165', 'user_1', 'document.new_fassung', 'document', 'd1d1d1d1-0000-4000-8000-000000000164', 'd2d2d2d2-0000-4000-8000-000000000164',
   'document.new_fassung:document:d1d1d1d1-0000-4000-8000-000000000164:d2d2d2d2-0000-4000-8000-000000000164', false),
  ('org_0165', 'user_1', 'job.completed', 'document', 'd1d1d1d1-0000-4000-8000-000000000164', NULL,
   'job.completed:document:d1d1d1d1-0000-4000-8000-000000000164', false);
INSERT INTO proposed_changes (id, organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of)
VALUES ('c1c1c1c1-0000-4000-8000-000000000164', 'org_0165', NULL, 'archiv', 'file_operation',
        '{"operation":"move","operations":[{"document":"Norm.pdf","source":"office","target_folder":"Normen"}]}', 'piloti', 'user_1');
SQL
apply_in grid_revnames 0165_revision_names.sql
check_in grid_revnames "SELECT (to_regclass('document_revision_announcements') IS NOT NULL AND to_regclass('document_fassung_announcements') IS NULL)::text" "true" "0165 renames the announcement table"
check_in grid_revnames "SELECT count(*) FROM document_revision_announcements" "2" "0165 keeps the announcements"
check_in grid_revnames "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'document_revision_announcements'::regclass AND contype <> 'n'" "document_revision_announcements_document_fkey,document_revision_announcements_pk" "0165 renames the key and the foreign key"
check_in grid_revnames "SELECT relrowsecurity::text || ':' || (SELECT count(*) FROM pg_policy WHERE polrelid = 'document_revision_announcements'::regclass)::text FROM pg_class WHERE relname = 'document_revision_announcements'" "true:1" "the renamed table is secured by exactly one policy"
RW164=$(runtime_in grid_revnames -qtA \
  -c "SET grid.organization_id = 'org_0165'" \
  -c "SELECT count(*) FROM document_revision_announcements")
if [ "$RW164" != "1" ]; then
  echo "MIGRATION ASSERTION FAILED on grid_revnames: the runtime role saw another organization's announcements, or not its own (got: $RW164)" >&2
  exit 1
fi
check_in grid_revnames "SELECT string_agg(type, ',' ORDER BY type) FROM inbox_items" "document.new_revision,job.completed" "0165 gives the inbox row the new type and leaves the others"
check_in grid_revnames "SELECT group_key FROM inbox_items WHERE type = 'document.new_revision'" "document.new_revision:document:d1d1d1d1-0000-4000-8000-000000000164:d2d2d2d2-0000-4000-8000-000000000164" "0165 moves the group key with the type"
check_in grid_revnames "SELECT (count(*) FILTER (WHERE conname = 'proposed_changes_office_shelf_move') - count(*) FILTER (WHERE conname = 'proposed_changes_archiv_move'))::text FROM pg_constraint WHERE conrelid = 'proposed_changes'::regclass" "1" "0165 renames the Büroablage constraint"
refused_in grid_revnames "INSERT INTO proposed_changes (organization_id, project_id, scope, kind, payload, proposed_by_kind, on_behalf_of) VALUES ('org_0165', NULL, 'archiv', 'memory', '{}', 'piloti', 'user_1')" "proposed_changes_office_shelf_move" "the renamed constraint still refuses a Büroablage proposal that is not a move"
apply_in grid_revnames 0165_revision_names.down.sql
check_in grid_revnames "SELECT (to_regclass('document_fassung_announcements') IS NOT NULL AND to_regclass('document_revision_announcements') IS NULL)::text" "true" "down gives the announcement table its name back"
check_in grid_revnames "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conrelid = 'document_fassung_announcements'::regclass AND contype <> 'n'" "document_fassung_announcements_document_fkey,document_fassung_announcements_pk" "down restores the key names"
check_in grid_revnames "SELECT string_agg(type, ',' ORDER BY type) FROM inbox_items" "document.new_fassung,job.completed" "down restores the inbox type"
check_in grid_revnames "SELECT group_key FROM inbox_items WHERE type = 'document.new_fassung'" "document.new_fassung:document:d1d1d1d1-0000-4000-8000-000000000164:d2d2d2d2-0000-4000-8000-000000000164" "down restores the group key"
check_in grid_revnames "SELECT count(*) FROM pg_constraint WHERE conname = 'proposed_changes_archiv_move' AND conrelid = 'proposed_changes'::regclass" "1" "down restores the Büroablage constraint name"
apply_in grid_revnames 0165_revision_names.sql
apply_in grid_revnames 0165_revision_names.sql
check_in grid_revnames "SELECT count(*) FROM document_revision_announcements" "2" "0165 re-applies, twice"
echo "==> 0165 revision names and down migration verified"
