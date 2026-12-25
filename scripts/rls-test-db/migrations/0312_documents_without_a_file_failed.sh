# shellcheck shell=bash
# 0312: a document that names neither a file nor an old key fails as
# bytes_missing. A row the copy job has not reached keeps its key and its
# status, a row that names its file is left alone, and a quarantined one stays
# with its reviewer.
echo "==> verifying the 0312 failing of documents without a file, run twice and its down migration on nofile_0312"
migrate_before nofile_0312 0312_documents_without_a_file_failed
sql_in nofile_0312 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000312', 'org_0312', 'Files 0312', 'user_1', 'proj_0312');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, file_id, collection_name, status, error_message, scope, project_id) VALUES
  ('d1d1d1d1-0000-4000-8000-000000000312', 'org_0312', 'user_1', 'gone.pdf',      NULL,       NULL,                                   'proj_0312', 'completed',   NULL,         'project', 'aaaaaaaa-0000-4000-8000-000000000312'),
  ('d2d2d2d2-0000-4000-8000-000000000312', 'org_0312', 'user_1', 'gone-read.pdf', NULL,       NULL,                                   'proj_0312', 'failed',      'gave_up',    'project', 'aaaaaaaa-0000-4000-8000-000000000312'),
  ('d3d3d3d3-0000-4000-8000-000000000312', 'org_0312', 'user_1', 'waiting.pdf',   'k/0312/3', NULL,                                   'proj_0312', 'completed',   NULL,         'project', 'aaaaaaaa-0000-4000-8000-000000000312'),
  ('d4d4d4d4-0000-4000-8000-000000000312', 'org_0312', 'user_1', 'moved.pdf',     NULL,       'f4f4f4f4-0000-4000-8000-000000000312', 'proj_0312', 'completed',   NULL,         'project', 'aaaaaaaa-0000-4000-8000-000000000312'),
  ('d5d5d5d5-0000-4000-8000-000000000312', 'org_0312', 'user_1', 'held.pdf',      NULL,       NULL,                                   'proj_0312', 'quarantined', NULL,         'project', 'aaaaaaaa-0000-4000-8000-000000000312');
SQL
apply_in nofile_0312 0312_documents_without_a_file_failed.sql
check_in nofile_0312 "SELECT string_agg(filename || ':' || status || ':' || coalesce(error_message, '-'), ',' ORDER BY id) FROM documents WHERE organization_id = 'org_0312'" \
  "gone.pdf:failed:bytes_missing,gone-read.pdf:failed:bytes_missing,waiting.pdf:completed:-,moved.pdf:completed:-,held.pdf:quarantined:-" \
  "0312 fails only the documents without a file or a key, and leaves a quarantined one"
sql_in nofile_0312 <<<"UPDATE documents SET updated_at = '2026-01-01T00:00:00Z' WHERE organization_id = 'org_0312'"
apply_in nofile_0312 0312_documents_without_a_file_failed.sql   # up twice: idempotent
check_in nofile_0312 "SELECT count(*) FROM documents WHERE organization_id = 'org_0312' AND updated_at > '2026-01-01T00:00:00Z'" "0" "0312 applied twice writes no row again"
apply_in nofile_0312 0312_documents_without_a_file_failed.down.sql
check_in nofile_0312 "SELECT count(*) FROM documents WHERE organization_id = 'org_0312' AND error_message = 'bytes_missing'" "2" "0312 down leaves the documents failed"
echo "==> 0312 failing of documents without a file verified"
