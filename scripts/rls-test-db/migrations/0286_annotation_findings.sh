# shellcheck shell=bash
# Migration 0286: an annotation can be a finding. Its state is a known one, on a
# point or a region, an area not read is a region, every finding has a group and
# only a finding a group; the down keeps the marks as annotations.
echo "==> verifying the 0286 finding columns, their CHECKs and their down migration on fa_0286"
migrate_until fa_0286 0286_annotation_findings
sql_in fa_0286 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000286', 'org_0286', 'Findings 0286', 'user_1', 'proj_0286');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
VALUES ('d1d1d1d1-0000-4000-8000-000000000286', 'org_0286', 'user_1', 'grundriss.pdf', 'k/0286/a', 'proj_0286', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000286');
INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, basis, author_kind, status, created_by, finding, finding_group_id)
VALUES ('org_0286', 'd1d1d1d1-0000-4000-8000-000000000286', 1, 1, 'point', 0.5, 0.5, 'defect', 'Balcony narrower', 'measured 1.18 m; required 1.20 m', 'piloti', 'proposed', 'user_1', 'deviation', '7d1b2c3e-0000-4000-8000-000000000286');
SQL
F286="INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, w, h, kind, body, author_kind, status, created_by, finding, finding_group_id) VALUES ('org_0286', 'd1d1d1d1-0000-4000-8000-000000000286', 2, 1"
refused_in fa_0286 "$F286, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'wrong', '7d1b2c3e-0000-4000-8000-000000000286')" "document_annotations_finding_known" "an unknown finding was accepted"
refused_in fa_0286 "$F286, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'not_read', '7d1b2c3e-0000-4000-8000-000000000286')" "document_annotations_not_read_is_an_area" "an area not read was accepted on a point"
refused_in fa_0286 "$F286, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'met', NULL)" "document_annotations_finding_grouped" "a finding without a group was accepted"
refused_in fa_0286 "$F286, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, '7d1b2c3e-0000-4000-8000-000000000286')" "document_annotations_finding_grouped" "a group on an ordinary annotation was accepted"
sql_in fa_0286 <<<"$F286, 'region', 0.1, 0.1, 0.2, 0.2, 'hint', 'Unreadable', 'person', 'open', 'user_1', 'not_read', '7d1b2c3e-0000-4000-8000-000000000286')"
apply_in fa_0286 0286_annotation_findings.down.sql
check_in fa_0286 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'document_annotations' AND column_name IN ('finding', 'finding_group_id')" "0" "0286 down drops the two columns"
check_in fa_0286 "SELECT string_agg(number || ':' || coalesce(basis, '-'), ',' ORDER BY number) FROM document_annotations" "1:measured 1.18 m; required 1.20 m,2:-" "0286 down keeps every finding as an annotation with its evidence"
apply_in fa_0286 0286_annotation_findings.sql
apply_in fa_0286 0286_annotation_findings.sql   # up twice: idempotent
check_in fa_0286 "SELECT count(*) FROM document_annotations WHERE finding IS NULL" "2" "0286 applies again after its down, on annotations with no state"
echo "==> 0286 finding columns, their CHECKs and their down migration verified"
