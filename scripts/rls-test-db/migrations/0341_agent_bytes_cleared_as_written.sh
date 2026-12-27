# shellcheck shell=bash
# Migration 0341: the agent's bytes on its own document are stamped as written;
# a person's upload on it keeps waiting for its verdict, also where a restored
# version or a person's fork carries the upload's bytes under origin 'draft'.
echo "==> verifying the 0341 stamp of the agent's bytes, run twice and its down migration on sc_0341"
migrate_before sc_0341 0341_agent_bytes_cleared_as_written
P341="aaaaaaaa-0000-4000-8000-000000000341"
DOC341="INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind, content_hash, screened_hash) VALUES"
VER341="INSERT INTO document_versions (id, organization_id, document_id, project_id, version_number, state, origin, storage_key, content_hash, screened_hash, created_by, created_by_actor, approved_by, approved_at) VALUES"
sql_in sc_0341 <<SQL
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES ('$P341', 'org_0341', 'Stempel 0341', 'user_1', 'proj_0341');
$DOC341
  -- the agent's filing, its one version the agent's
  ('d1000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'filed.md', 'k/0341/1', 'proj_0341', 'completed', 'project', '$P341', 'agent', 'agent_document', 'r-1', 'answer_artifact', 'sha256:filed', NULL),
  -- a person's upload made the agent's document current
  ('d2000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'uploaded.md', 'k/0341/2', 'proj_0341', 'pending', 'project', '$P341', 'agent', 'agent_document', 'r-2', 'answer_artifact', 'sha256:upload-2', NULL),
  -- a restored version made a person's unscreened upload current again
  ('d3000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'restored.md', 'k/0341/3', 'proj_0341', 'pending', 'project', '$P341', 'agent', 'agent_document', 'r-3', 'answer_artifact', 'sha256:upload-3', NULL),
  -- a person forked a draft from an unscreened upload; the agent's filing is current
  ('d4000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'forked.md', 'k/0341/4', 'proj_0341', 'completed', 'project', '$P341', 'agent', 'agent_document', 'r-4', 'answer_artifact', 'sha256:filed-4', NULL),
  -- a person forked a draft from an upload a verdict passed
  ('d5000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'passed.md', 'k/0341/5', 'proj_0341', 'completed', 'project', '$P341', 'agent', 'agent_document', 'r-5', 'answer_artifact', 'sha256:upload-5', 'sha256:upload-5'),
  -- a person's own document
  ('d6000000-0000-4000-8000-000000000341', 'org_0341', 'user_1', 'persons.md', 'k/0341/6', 'proj_0341', 'pending', 'project', '$P341', 'user', NULL, NULL, NULL, 'sha256:persons', NULL);
$VER341
  ('e1000000-0000-4000-8000-000000000341', 'org_0341', 'd1000000-0000-4000-8000-000000000341', '$P341', 1, 'published', 'filing', 'k/0341/1', 'sha256:filed', NULL, 'user_1', 'agent', NULL, NULL),
  ('e2100000-0000-4000-8000-000000000341', 'org_0341', 'd2000000-0000-4000-8000-000000000341', '$P341', 1, 'superseded', 'filing', 'k/0341/21', 'sha256:filed-2', NULL, 'user_1', 'agent', NULL, NULL),
  ('e2200000-0000-4000-8000-000000000341', 'org_0341', 'd2000000-0000-4000-8000-000000000341', '$P341', 2, 'published', 'upload', 'k/0341/22', 'sha256:upload-2', NULL, 'user_2', 'human', NULL, NULL),
  ('e3100000-0000-4000-8000-000000000341', 'org_0341', 'd3000000-0000-4000-8000-000000000341', '$P341', 1, 'superseded', 'filing', 'k/0341/31', 'sha256:filed-3', NULL, 'user_1', 'agent', NULL, NULL),
  ('e3200000-0000-4000-8000-000000000341', 'org_0341', 'd3000000-0000-4000-8000-000000000341', '$P341', 2, 'superseded', 'upload', 'k/0341/32', 'sha256:upload-3', NULL, 'user_2', 'human', NULL, NULL),
  ('e3300000-0000-4000-8000-000000000341', 'org_0341', 'd3000000-0000-4000-8000-000000000341', '$P341', 3, 'published', 'draft', 'k/0341/32', 'sha256:upload-3', NULL, 'user_2', 'human', 'user_3', now()),
  ('e4100000-0000-4000-8000-000000000341', 'org_0341', 'd4000000-0000-4000-8000-000000000341', '$P341', 1, 'superseded', 'upload', 'k/0341/41', 'sha256:upload-4', NULL, 'user_2', 'human', NULL, NULL),
  ('e4200000-0000-4000-8000-000000000341', 'org_0341', 'd4000000-0000-4000-8000-000000000341', '$P341', 2, 'published', 'filing', 'k/0341/42', 'sha256:filed-4', NULL, 'user_1', 'agent', NULL, NULL),
  ('e4300000-0000-4000-8000-000000000341', 'org_0341', 'd4000000-0000-4000-8000-000000000341', '$P341', 3, 'draft', 'draft', 'k/0341/41', 'sha256:upload-4', NULL, 'user_2', 'human', NULL, NULL),
  ('e5100000-0000-4000-8000-000000000341', 'org_0341', 'd5000000-0000-4000-8000-000000000341', '$P341', 1, 'published', 'upload', 'k/0341/51', 'sha256:upload-5', 'sha256:upload-5', 'user_2', 'human', NULL, NULL),
  ('e5200000-0000-4000-8000-000000000341', 'org_0341', 'd5000000-0000-4000-8000-000000000341', '$P341', 2, 'draft', 'draft', 'k/0341/51', 'sha256:upload-5', NULL, 'user_2', 'human', NULL, NULL),
  ('e6100000-0000-4000-8000-000000000341', 'org_0341', 'd6000000-0000-4000-8000-000000000341', '$P341', 1, 'published', 'filing', 'k/0341/61', 'sha256:persons', NULL, 'user_1', 'human', NULL, NULL);
UPDATE documents d SET published_version_id = v.id
  FROM document_versions v
 WHERE v.document_id = d.id AND v.state = 'published' AND d.organization_id = 'org_0341';
SQL
apply_in sc_0341 0341_agent_bytes_cleared_as_written.sql
apply_in sc_0341 0341_agent_bytes_cleared_as_written.sql   # up twice: idempotent
check_in sc_0341 "SELECT string_agg(filename || ':' || (screened_hash IS NOT DISTINCT FROM content_hash), ',' ORDER BY filename) FROM documents WHERE organization_id = 'org_0341'" \
  "filed.md:true,forked.md:true,passed.md:true,persons.md:false,restored.md:false,uploaded.md:false" \
  "0341 stamps the agent's current bytes, not a person's upload made current by an upload or a restore, nor a person's document"
check_in sc_0341 "SELECT string_agg(left(id::text, 3) || ':' || (screened_hash IS NOT DISTINCT FROM content_hash), ',' ORDER BY id) FROM document_versions WHERE organization_id = 'org_0341'" \
  "e10:true,e21:true,e22:false,e31:true,e32:false,e33:false,e41:false,e42:true,e43:false,e51:true,e52:true,e61:false" \
  "0341 stamps the agent's versions and a fork of a passed upload, not an unscreened upload nor a restore or a fork carrying its bytes"
apply_in sc_0341 0341_agent_bytes_cleared_as_written.down.sql
check_in sc_0341 "SELECT count(*) FROM documents WHERE organization_id = 'org_0341' AND screened_hash IS NOT DISTINCT FROM content_hash" "3" "0341 down leaves the stamps"
echo "==> 0341 stamp of the agent's bytes verified"
