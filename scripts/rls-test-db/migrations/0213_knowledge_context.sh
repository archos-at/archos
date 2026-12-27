# shellcheck shell=bash
# 0213: the knowledge context (ADR-0173): coverage on a territory revision and
# a work's connecting factor are closed vocabularies; an edition use and a
# confirmed Steckbrief are tenant tables under row-level security; the down
# drops both tables and both columns, and 0213 applies again.
echo "==> verifying 0213 knowledge context and its down migration on kc_0213"
migrate_until kc_0213 0213_knowledge_context
refused_in kc_0213 "INSERT INTO knowledge_territory_revisions (revision_id, record_id, organization_id, kind, name, coverage_level) VALUES (gen_random_uuid(), 'DE', NULL, 'country', 'Deutschland', 'partial')" "knowledge_territory_revisions_coverage_known" "a coverage level nobody defined"
refused_in kc_0213 "INSERT INTO knowledge_work_revisions (revision_id, record_id, organization_id, kind, title, connects_by) VALUES (gen_random_uuid(), 'work:hoai', NULL, 'ordinance', 'HOAI', '{nationality}')" "knowledge_work_revisions_connects_by_known" "a connecting factor nobody defined"
refused_in kc_0213 "INSERT INTO knowledge_work_revisions (revision_id, record_id, organization_id, kind, title, connects_by) VALUES (gen_random_uuid(), 'work:hoai', NULL, 'ordinance', 'HOAI', '{}')" "knowledge_work_revisions_connects_by_known" "a work that attaches to nothing"
refused_in kc_0213 "INSERT INTO message_edition_uses (message_id, organization_id, work_id, role) VALUES (gen_random_uuid(), 'org_0213', 'work:x', 'binding')" "message_edition_uses_message_id_fkey" "an edition use of a message that does not exist"
refused_in kc_0213 "INSERT INTO message_edition_uses (message_id, organization_id, work_id, role) VALUES (gen_random_uuid(), 'org_0213', 'work:x', 'decisive')" "message_edition_uses_role_known" "a role nobody defined"
check_in kc_0213 "SELECT string_agg(relname || ':' || relrowsecurity, ',' ORDER BY relname) FROM pg_class WHERE relname IN ('message_edition_uses', 'project_base_confirmations')" "message_edition_uses:true,project_base_confirmations:true" "0213: both tables are under row-level security"
apply_in kc_0213 0213_knowledge_context.down.sql
check_in kc_0213 "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('message_edition_uses', 'project_base_confirmations')" "0" "0213 down drops both tables"
check_in kc_0213 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'knowledge_territory_revisions' AND column_name = 'coverage_level'" "0" "0213 down drops the coverage column"
apply_in kc_0213 0213_knowledge_context.sql
check_in kc_0213 "SELECT count(*) FROM information_schema.tables WHERE table_name IN ('message_edition_uses', 'project_base_confirmations')" "2" "0213 applies again after its down"
echo "==> 0213 knowledge context and its down migration verified"
