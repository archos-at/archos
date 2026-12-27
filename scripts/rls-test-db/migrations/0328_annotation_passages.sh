# shellcheck shell=bash
# Migration 0328: a mark on a text file quotes the words it is about and, like a
# mark on a view, is a point on page 1. The down removes marks on passages.
echo "==> verifying the 0328 passage anchor, its CHECKs and its down migration on tp_0328"
migrate_until tp_0328 0328_annotation_passages
sql_in tp_0328 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000328', 'org_0328', 'Texts 0328', 'user_1', 'proj_0328');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
VALUES ('d1d1d1d1-0000-4000-8000-000000000328', 'org_0328', 'user_1', 'baubeschreibung.md', 'k/0328/a', 'proj_0328', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000328');
INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by, anchor, passage_exact, passage_prefix, passage_suffix)
VALUES ('org_0328', 'd1d1d1d1-0000-4000-8000-000000000328', 1, 1, 'point', 0.5, 0.5, 'question', 'Stimmt die Höhe?', 'person', 'open', 'user_1', 'passage', 'Raumhöhe 2,50 m', 'die ', ' im');
INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
VALUES ('org_0328', 'd1d1d1d1-0000-4000-8000-000000000328', 2, 1, 'point', 0.5, 0.5, 'hint', 'On a page', 'person', 'open', 'user_1');
SQL
M328="INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, w, h, kind, body, author_kind, status, created_by, finding, anchor, passage_exact, passage_prefix, passage_suffix) VALUES ('org_0328', 'd1d1d1d1-0000-4000-8000-000000000328', 3"
refused_in tp_0328 "$M328, 2, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', 'Raumhöhe', NULL, NULL)" "document_annotations_passage_is_a_pin" "a mark on a passage was accepted on page 2"
refused_in tp_0328 "$M328, 1, 'region', 0.1, 0.1, 0.2, 0.2, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', 'Raumhöhe', NULL, NULL)" "document_annotations_passage_is_a_pin" "a region was accepted on a passage"
refused_in tp_0328 "INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by, finding, finding_group_id, anchor, passage_exact) VALUES ('org_0328', 'd1d1d1d1-0000-4000-8000-000000000328', 3, 1, 'point', 0.5, 0.5, 'defect', 'x', 'person', 'open', 'user_1', 'deviation', 'f1f1f1f1-0000-4000-8000-000000000328', 'passage', 'Raumhöhe')" "document_annotations_passage_is_a_pin" "a finding was accepted on a passage"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', NULL, NULL, NULL)" "document_annotations_passage_quoted" "a mark on a passage was accepted without its words"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'page', 'Raumhöhe', NULL, NULL)" "document_annotations_passage_quoted" "a mark on a page was accepted with words"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'page', NULL, 'die ', NULL)" "document_annotations_passage_quoted" "the words before a passage were accepted without the passage"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', '', NULL, NULL)" "document_annotations_passage_length" "an empty passage was accepted"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', repeat('a', 2001), NULL, NULL)" "document_annotations_passage_length" "a passage past 2000 characters was accepted"
refused_in tp_0328 "$M328, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', NULL, 'passage', 'Raumhöhe', repeat('a', 65), NULL)" "document_annotations_passage_length" "65 characters before a passage were accepted"
apply_in tp_0328 0328_annotation_passages.down.sql
check_in tp_0328 "SELECT string_agg(body, ',') FROM document_annotations" "On a page" "0328 down keeps marks on pages and removes marks on passages"
check_in tp_0328 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'document_annotations' AND column_name LIKE 'passage_%'" "0" "0328 down drops the passage columns"
apply_in tp_0328 0328_annotation_passages.sql
apply_in tp_0328 0328_annotation_passages.sql   # up twice: idempotent
check_in tp_0328 "SELECT string_agg(anchor, ',') FROM document_annotations" "page" "0328 applies again after its down, every old mark on a page"
echo "==> 0328 passage anchor, its CHECKs and its down migration verified"
