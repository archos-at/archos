# shellcheck shell=bash
echo "==> verifying migration 0246 and the step-3 rename on ns_0246"
migrate_before ns_0246 0246_documents_live_name_by_producer
sql_in ns_0246 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('aaaaaaaa-0000-4000-8000-000000000246', 'org_n1', 'Namespace 0246', 'user_n1', 'proj_0246');
INSERT INTO documents (id, organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id,
                       authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind)
VALUES ('d2d2d2d2-0000-4000-8000-000000000001', 'org_n1', 'user_n1', 'piloti/d2d2d2d2-0000-4000-8000-000000000001/vermerk.md',
        'k/0246/1', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246', 'agent', 'agent_document', 'conv_1-a', 'answer_artifact'),
       ('d2d2d2d2-0000-4000-8000-000000000002', 'org_n1', 'user_n1', 'Bericht.pdf',
        'k/0246/2', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246', 'agent', 'deep_research', 'run_1', 'agent_run'),
       ('d2d2d2d2-0000-4000-8000-000000000003', 'org_n1', 'user_n1', 'plan.pdf',
        'k/0246/3', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246', 'user', NULL, NULL, NULL),
       ('d2d2d2d2-0000-4000-8000-000000000004', 'org_n1', 'user_n1', 'piloti/d2d2d2d2-0000-4000-8000-000000000004/flaechen.csv',
        'k/0246/6', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246', 'agent', 'agent_file', 'conv_1-b', 'answer_artifact');
SQL
apply_in ns_0246 0246_documents_live_name_by_producer.sql
apply_in ns_0246 0246_documents_live_name_by_producer.sql   # up twice: idempotent
check_in ns_0246 "SELECT count(*) FROM pg_indexes WHERE indexname = 'uniq_documents_live_name_per_collection' AND indexdef LIKE '%authored_by_producer%' AND indexdef NOT LIKE '%piloti/%' AND indexdef NOT LIKE '%generated/%'" "1" "0246: the live-name rule names the producer, not a prefix"
refused_in ns_0246 "INSERT INTO documents (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id, authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind) VALUES ('org_n1', 'user_n1', 'piloti/d2d2d2d2-0000-4000-8000-000000000001/vermerk.md', 'k/0246/4', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246', 'agent', 'agent_document', 'conv_2-a', 'answer_artifact')" "uniq_documents_live_name_per_collection" "0246: a second live agent document under one name is refused"
sql_in ns_0246 <<'SQL'
INSERT INTO documents (organization_id, created_by, filename, storage_key, collection_name, status, scope, project_id,
                       authored_by, authored_by_producer, authored_by_ref, authored_by_ref_kind)
VALUES ('org_n1', 'user_n1', 'Bericht.pdf', 'k/0246/5', 'proj_0246', 'completed', 'project', 'aaaaaaaa-0000-4000-8000-000000000246',
        'agent', 'deep_research', 'run_2', 'agent_run');
SQL
check_in ns_0246 "SELECT count(*) FROM documents WHERE filename = 'Bericht.pdf'" "2" "0246: a producer that is never indexed stays outside the rule, as before"
apply_in ns_0246 0246_documents_live_name_by_producer.down.sql
check_in ns_0246 "SELECT count(*) FROM pg_indexes WHERE indexname = 'uniq_documents_live_name_per_collection' AND indexdef LIKE '%generated/%'" "1" "0246 down: the prefix arms of 0243 are back"
apply_in ns_0246 0246_documents_live_name_by_producer.sql
run_backfill_twice ns_0246 agent-document-namespace
check_in ns_0246 "SELECT string_agg(filename, ',' ORDER BY filename) FROM documents WHERE project_id = 'aaaaaaaa-0000-4000-8000-000000000246'" "Bericht.pdf,Bericht.pdf,generated/d2d2d2d2-0000-4000-8000-000000000001/vermerk.md,generated/d2d2d2d2-0000-4000-8000-000000000004/flaechen.csv,plan.pdf" "backfill: the agent document and the agent file move to generated/, every other name stays"

echo "==> running the step-3 metadata rename against the backend's tables on bf_jobs"
$PSQL -q -v ON_ERROR_STOP=1 -c "CREATE DATABASE bf_jobs OWNER $OWNER;"
sql_in bf_jobs <<'SQL'
CREATE TABLE document_metadata (collection VARCHAR(256) NOT NULL, filename VARCHAR(512) NOT NULL, summary TEXT NOT NULL,
                                superseded_by TEXT, revision_suggestion TEXT, PRIMARY KEY (collection, filename));
CREATE TABLE document_revision_retained (collection VARCHAR(256) NOT NULL, filename VARCHAR(512) NOT NULL, superseded_by TEXT,
                                         revision_suggestion TEXT, change_summary TEXT, change_basis TEXT, PRIMARY KEY (collection, filename));
INSERT INTO document_metadata VALUES
  ('c', 'piloti/d1/a.md', 's', 'piloti/d2/b.md', '[{"file_name": "piloti/d0/z.md", "basis": "name"}]'),
  ('c', 'plan.pdf', 's', NULL, '[{"file_name": "plan-piloti/x.pdf"}]');
INSERT INTO document_revision_retained VALUES ('c', 'piloti/d1/a.md', 'piloti/d2/b.md', NULL, NULL, NULL);
SQL
run_backfill_twice bf_jobs agent-document-namespace-metadata
check_in bf_jobs "SELECT string_agg(filename || '>' || coalesce(superseded_by, '-') || '>' || coalesce(revision_suggestion, '-'), ' ' ORDER BY filename) FROM document_metadata" 'generated/d1/a.md>generated/d2/b.md>[{"file_name": "generated/d0/z.md", "basis": "name"}] plan.pdf>->[{"file_name": "plan-piloti/x.pdf"}]' "backfill: a metadata row's key, successor and suggested names move, a name that only contains the old prefix stays"
check_in bf_jobs "SELECT filename || '>' || superseded_by FROM document_revision_retained" "generated/d1/a.md>generated/d2/b.md" "backfill: a retained revision row moves with it"
echo "==> migration 0246 and the step-3 renames verified"
