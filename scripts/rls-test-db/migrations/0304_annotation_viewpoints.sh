# shellcheck shell=bash
# Migration 0304: a mark on a model is a pin on its view's snapshot, a view is a
# bounded BCF viewpoint, and what a BCF file brought keeps its Guid once per
# document. The down removes marks on views with their views.
echo "==> verifying the 0304 viewpoints, BCF import columns, their CHECKs and their down migration on vp_0304"
migrate_until vp_0304 0304_annotation_viewpoints
sql_in vp_0304 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000304', 'org_0304', 'Views 0304', 'user_1', 'proj_0304');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
VALUES ('d1d1d1d1-0000-4000-8000-000000000304', 'org_0304', 'user_1', 'tragwerk.ifc', 'k/0304/a', 'proj_0304', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000304');
INSERT INTO bcf_imports (id, organization_id, document_id, imported_by, filename, bcf_version)
VALUES ('b1b1b1b1-0000-4000-8000-000000000304', 'org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 'user_1', 'round-3.bcfzip', '2.1');
INSERT INTO document_annotations (id, organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by, anchor, source_topic_guid, import_id)
VALUES ('a1a1a1a1-0000-4000-8000-000000000304', 'org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 1, 1, 'point', 0.5, 0.4, 'defect', 'Bearing missing', 'person', 'open', 'user_1', 'view', 'c1c1c1c1-0000-4000-8000-000000000304', 'b1b1b1b1-0000-4000-8000-000000000304');
INSERT INTO annotation_viewpoints (organization_id, document_id, annotation_id, origin, camera, selection_ids, created_by, source_guid)
VALUES ('org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 'a1a1a1a1-0000-4000-8000-000000000304', 'imported',
  '{"type":"perspective","position":{"x":0,"y":0,"z":10},"direction":{"x":0,"y":1,"z":0},"up":{"x":0,"y":0,"z":1},"aspectRatio":1.5,"fieldOfView":60}',
  ARRAY['0K7w7JN4z0Q8WcI1PqG6tH'], 'user_1', 'e1e1e1e1-0000-4000-8000-000000000304');
INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by, source_comment_guid, import_id, imported_by, source_author, source_date)
VALUES ('org_0304', 'a1a1a1a1-0000-4000-8000-000000000304', 'person', 'Will check', 'user_1', 'f1f1f1f1-0000-4000-8000-000000000304', 'b1b1b1b1-0000-4000-8000-000000000304', 'user_1', 'eng@example.com', now());
SQL
M304="INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, w, h, kind, body, author_kind, status, created_by, anchor, source_topic_guid, import_id) VALUES ('org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 2"
refused_in vp_0304 "$M304, 2, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'view', NULL, NULL)" "document_annotations_view_is_a_pin" "a mark on a view was accepted on page 2"
refused_in vp_0304 "$M304, 1, 'region', 0.1, 0.1, 0.2, 0.2, 'hint', 'x', 'person', 'open', 'user_1', 'view', NULL, NULL)" "document_annotations_view_is_a_pin" "a region was accepted on a view"
refused_in vp_0304 "$M304, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'model', NULL, NULL)" "document_annotations_anchor_known" "an unknown anchor was accepted"
refused_in vp_0304 "$M304, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'view', 'c2c2c2c2-0000-4000-8000-000000000304', NULL)" "document_annotations_import_complete" "a topic Guid was accepted without its import"
refused_in vp_0304 "$M304, 1, 'point', 0.5, 0.5, NULL, NULL, 'hint', 'x', 'person', 'open', 'user_1', 'view', 'c1c1c1c1-0000-4000-8000-000000000304', 'b1b1b1b1-0000-4000-8000-000000000304')" "uniq_document_annotations_source_topic" "the same topic was imported twice onto one document"
R304="INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by, source_comment_guid, import_id, imported_by, source_date) VALUES ('org_0304', 'a1a1a1a1-0000-4000-8000-000000000304', 'person', 'x', 'user_1'"
refused_in vp_0304 "$R304, 'f2f2f2f2-0000-4000-8000-000000000304', NULL, NULL, NULL)" "document_annotation_replies_import_complete" "a comment Guid was accepted without who imported it"
refused_in vp_0304 "$R304, NULL, NULL, NULL, now())" "document_annotation_replies_import_complete" "an original date was accepted on a reply written here"
refused_in vp_0304 "$R304, 'f1f1f1f1-0000-4000-8000-000000000304', NULL, 'user_1', NULL)" "uniq_document_annotation_replies_source_comment" "the same comment was imported twice into one thread"
V304="INSERT INTO annotation_viewpoints (organization_id, document_id, annotation_id, origin, camera, clipping_planes, selection_ids, created_by, snapshot_key, snapshot_type, snapshot_bytes, bucket) VALUES ('org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 'a1a1a1a1-0000-4000-8000-000000000304'"
CAM304="'{\"type\":\"orthographic\",\"position\":{\"x\":0,\"y\":0,\"z\":10},\"direction\":{\"x\":0,\"y\":0,\"z\":-1},\"up\":{\"x\":0,\"y\":1,\"z\":0},\"aspectRatio\":1,\"viewToWorldScale\":20}'"
refused_in vp_0304 "$V304, 'drawn', $CAM304, '[]', '{}', 'user_1', NULL, NULL, NULL, NULL)" "annotation_viewpoints_origin_known" "an unknown origin was accepted"
refused_in vp_0304 "$V304, 'captured', '{\"type\":\"fisheye\"}', '[]', '{}', 'user_1', NULL, NULL, NULL, NULL)" "annotation_viewpoints_camera_known" "an unknown camera was accepted"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[1,2,3,4,5,6,7]', '{}', 'user_1', NULL, NULL, NULL, NULL)" "annotation_viewpoints_planes_bounded" "a seventh section plane was accepted"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[]', ARRAY[NULL]::text[], 'user_1', NULL, NULL, NULL, NULL)" "annotation_viewpoints_selection_bounded" "a null element was accepted in a selection"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[]', '{}', 'user_1', 'k/s.jpg', NULL, 10, 'b')" "annotation_viewpoints_snapshot_complete" "a snapshot without its type was accepted"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[]', '{}', 'user_1', 'k/s.jpg', 'image/jpeg', 10, NULL)" "annotation_viewpoints_snapshot_complete" "a snapshot without its bucket was accepted"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[]', '{}', 'user_1', 'k/s.gif', 'image/gif', 10, 'b')" "annotation_viewpoints_snapshot_type_known" "a GIF snapshot was accepted"
refused_in vp_0304 "$V304, 'captured', $CAM304, '[]', '{}', 'user_1', 'k/s.jpg', 'image/jpeg', 1500001, 'b')" "annotation_viewpoints_snapshot_bounded" "a snapshot past 1.5 MB was accepted"
refused_in vp_0304 "INSERT INTO annotation_viewpoints (organization_id, document_id, annotation_id, origin, camera, created_by, source_guid) VALUES ('org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 'a1a1a1a1-0000-4000-8000-000000000304', 'captured', $CAM304, 'user_1', 'e2e2e2e2-0000-4000-8000-000000000304')" "annotation_viewpoints_imported_has_guid" "a captured view was accepted with a file's Guid"
refused_in vp_0304 "INSERT INTO annotation_viewpoints (organization_id, document_id, annotation_id, origin, camera, created_by, source_guid) VALUES ('org_0304', 'd1d1d1d1-0000-4000-8000-000000000304', 'a1a1a1a1-0000-4000-8000-000000000304', 'imported', $CAM304, 'user_1', 'e1e1e1e1-0000-4000-8000-000000000304')" "uniq_annotation_viewpoints_source" "the same viewpoint was imported twice onto one mark"
refused_in vp_0304 "DELETE FROM bcf_imports" "document_annotations_import_fk" "an import was deleted from under the marks it brought"
sql_in vp_0304 <<<"DELETE FROM documents WHERE id = 'd1d1d1d1-0000-4000-8000-000000000304'"
check_in vp_0304 "SELECT (SELECT count(*) FROM bcf_imports) + (SELECT count(*) FROM annotation_viewpoints) + (SELECT count(*) FROM document_annotations)" "0" "0304: a document takes its imports, marks and views with it"
sql_in vp_0304 <<'SQL'
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id)
VALUES ('d2d2d2d2-0000-4000-8000-000000000304', 'org_0304', 'user_1', 'grundriss.pdf', 'k/0304/b', 'proj_0304', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000304');
INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
VALUES ('org_0304', 'd2d2d2d2-0000-4000-8000-000000000304', 1, 3, 'point', 0.5, 0.5, 'hint', 'On a page', 'person', 'open', 'user_1');
INSERT INTO document_annotations (organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by, anchor)
VALUES ('org_0304', 'd2d2d2d2-0000-4000-8000-000000000304', 2, 1, 'point', 0.5, 0.5, 'hint', 'On a view', 'person', 'open', 'user_1', 'view');
SQL
apply_in vp_0304 0304_annotation_viewpoints.down.sql
check_in vp_0304 "SELECT string_agg(body, ',') FROM document_annotations" "On a page" "0304 down keeps marks on pages and removes marks on views"
check_in vp_0304 "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('annotation_viewpoints', 'bcf_imports')" "0" "0304 down drops both tables"
apply_in vp_0304 0304_annotation_viewpoints.sql
apply_in vp_0304 0304_annotation_viewpoints.sql   # up twice: idempotent
check_in vp_0304 "SELECT string_agg(anchor, ',') FROM document_annotations" "page" "0304 applies again after its down, every old mark on a page"
echo "==> 0304 viewpoints, BCF import columns, their CHECKs and their down migration verified"
