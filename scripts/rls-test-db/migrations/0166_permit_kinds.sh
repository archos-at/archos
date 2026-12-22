# shellcheck shell=bash
# Migration 0166: English kinds on permit records and their requirements, and
# the DOWN.
#
# On a database of its own, migrated to whatever precedes 0166. Every German kind
# is rewritten and the new CHECK refuses the old spelling; `nachforderung` is
# the one word both tables share and becomes `information_request` in both.
echo "==> verifying the 0166 permit kinds and their down migration on grid_permit_kinds"
migrate_before grid_permit_kinds 0166_permit_kinds
sql_in grid_permit_kinds <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000165', 'org_0166', 'Bescheide 0166', 'user_1', 'proj_0166');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id) VALUES
  ('d1d1d1d1-0000-4000-8000-000000000165', 'org_0166', 'user_1', 'a.pdf', 'k/0166/a', 'proj_0166', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000165'),
  ('d2d2d2d2-0000-4000-8000-000000000165', 'org_0166', 'user_1', 'b.pdf', 'k/0166/b', 'proj_0166', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000165'),
  ('d3d3d3d3-0000-4000-8000-000000000165', 'org_0166', 'user_1', 'c.pdf', 'k/0166/c', 'proj_0166', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000165'),
  ('d4d4d4d4-0000-4000-8000-000000000165', 'org_0166', 'user_1', 'd.pdf', 'k/0166/d', 'proj_0166', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000165');
INSERT INTO permit_records (id, organization_id, project_id, document_id, collection_name, file_name, kind, model) VALUES
  ('e1e1e1e1-0000-4000-8000-000000000165', 'org_0166', 'aaaaaaaa-0000-4000-8000-000000000165', 'd1d1d1d1-0000-4000-8000-000000000165', 'proj_0166', 'a.pdf', 'bewilligung', 'm'),
  ('e2e2e2e2-0000-4000-8000-000000000165', 'org_0166', 'aaaaaaaa-0000-4000-8000-000000000165', 'd2d2d2d2-0000-4000-8000-000000000165', 'proj_0166', 'b.pdf', 'nachforderung', 'm'),
  ('e3e3e3e3-0000-4000-8000-000000000165', 'org_0166', 'aaaaaaaa-0000-4000-8000-000000000165', 'd3d3d3d3-0000-4000-8000-000000000165', 'proj_0166', 'c.pdf', 'ablehnung', 'm'),
  ('e4e4e4e4-0000-4000-8000-000000000165', 'org_0166', 'aaaaaaaa-0000-4000-8000-000000000165', 'd4d4d4d4-0000-4000-8000-000000000165', 'proj_0166', 'd.pdf', 'sonstiges', 'm');
INSERT INTO permit_requirements (organization_id, record_id, project_id, position, kind, content) VALUES
  ('org_0166', 'e1e1e1e1-0000-4000-8000-000000000165', 'aaaaaaaa-0000-4000-8000-000000000165', 1, 'auflage', 'Brandschutzkonzept vorlegen.'),
  ('org_0166', 'e2e2e2e2-0000-4000-8000-000000000165', 'aaaaaaaa-0000-4000-8000-000000000165', 1, 'nachforderung', 'Statischen Nachweis ergänzen.'),
  ('org_0166', 'e2e2e2e2-0000-4000-8000-000000000165', 'aaaaaaaa-0000-4000-8000-000000000165', 2, 'hinweis', 'Frist beachten.');
SQL
apply_in grid_permit_kinds 0166_permit_kinds.sql
check_in grid_permit_kinds "SELECT string_agg(kind, ',' ORDER BY file_name) FROM permit_records" "approval,information_request,refusal,other" "0166 rewrites every record kind"
check_in grid_permit_kinds "SELECT string_agg(kind, ',' ORDER BY position, kind) FROM permit_requirements" "condition,information_request,note" "0166 rewrites every requirement kind"
refused_in grid_permit_kinds "UPDATE permit_records SET kind = 'bewilligung' WHERE file_name = 'a.pdf'" "permit_records_kind_check" "the old record kind was accepted"
refused_in grid_permit_kinds "UPDATE permit_requirements SET kind = 'auflage' WHERE position = 1 AND kind = 'condition'" "permit_requirements_kind_check" "the old requirement kind was accepted"
check_in grid_permit_kinds "SELECT count(*) FROM pg_constraint WHERE conname IN ('permit_records_kind_check', 'permit_requirements_kind_check') AND convalidated" "2" "both CHECKs are validated"
apply_in grid_permit_kinds 0166_permit_kinds.down.sql
check_in grid_permit_kinds "SELECT string_agg(kind, ',' ORDER BY file_name) FROM permit_records" "bewilligung,nachforderung,ablehnung,sonstiges" "down restores the record kinds"
check_in grid_permit_kinds "SELECT string_agg(kind, ',' ORDER BY position, kind) FROM permit_requirements" "auflage,nachforderung,hinweis" "down restores the requirement kinds"
refused_in grid_permit_kinds "UPDATE permit_records SET kind = 'approval' WHERE file_name = 'a.pdf'" "permit_records_kind_check" "down left the English record kind accepted"
apply_in grid_permit_kinds 0166_permit_kinds.sql
apply_in grid_permit_kinds 0166_permit_kinds.sql
check_in grid_permit_kinds "SELECT string_agg(kind, ',' ORDER BY file_name) FROM permit_records" "approval,information_request,refusal,other" "0166 re-applies, twice"
echo "==> 0166 permit kinds and down migration verified"
