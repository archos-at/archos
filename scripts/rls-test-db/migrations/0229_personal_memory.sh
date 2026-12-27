# shellcheck shell=bash
# Migration 0229: personal memory (ADR-0180). The table comes up under
# row-level security with a policy that names the person, for reads and for
# writes; a kind or provenance outside the vocabulary, a blank note and a second
# note of one person with the same normalized text are refused, while a
# colleague may hold the same sentence. Who reads whose row is proven as the
# runtime role in personal-memory.integration.spec.ts above. The down drops the
# table with every note in it, and 0229 applies again, twice, empty.
echo "==> verifying the 0229 personal memory table and its down migration on pm_0229"
migrate_until pm_0229 0229_personal_memory
check_in pm_0229 "SELECT relrowsecurity::text FROM pg_class WHERE relname = 'personal_memory'" "true" "0229 brings the table up under row-level security"
check_in pm_0229 "SELECT (pg_get_expr(polqual, polrelid) LIKE '%current_user_id()%' AND pg_get_expr(polwithcheck, polrelid) LIKE '%current_user_id()%')::text FROM pg_policy WHERE polrelid = 'personal_memory'::regclass AND polname = 'tenant_isolation'" "true" "0229: the policy names the person, for reads and for writes"
sql_in pm_0229 <<<"INSERT INTO personal_memory (organization_id, user_id, kind, content) VALUES ('org_0229', 'user_a', 'preference', 'Answers in short paragraphs.')"
PM225="INSERT INTO personal_memory (organization_id, user_id, kind, content, provenance_type) VALUES ('org_0229', 'user_a'"
refused_in pm_0229 "$PM225, 'decision', 'A project kind', 'agent')" "personal_memory_kind_known" "a project kind was accepted"
refused_in pm_0229 "$PM225, 'profile', 'Leads the reviews', 'profile_graduation')" "personal_memory_provenance_known" "an unknown provenance was accepted"
refused_in pm_0229 "$PM225, 'profile', '   ', 'agent')" "personal_memory_content_bounded" "a blank note was accepted"
refused_in pm_0229 "$PM225, 'preference', 'answers in SHORT paragraphs', 'agent')" "uniq_personal_memory_owner_content" "the same sentence was kept twice for one person"
sql_in pm_0229 <<<"INSERT INTO personal_memory (organization_id, user_id, kind, content) VALUES ('org_0229', 'user_b', 'preference', 'Answers in short paragraphs.')"
check_in pm_0229 "SELECT count(*) FROM personal_memory" "2" "0229: a colleague holds the same sentence in a row of their own"
apply_in pm_0229 0229_personal_memory.down.sql
check_in pm_0229 "SELECT count(*) FROM information_schema.tables WHERE table_name = 'personal_memory'" "0" "0229 down drops the table"
apply_in pm_0229 0229_personal_memory.sql
apply_in pm_0229 0229_personal_memory.sql   # up twice: idempotent
check_in pm_0229 "SELECT relrowsecurity::text || ':' || (SELECT count(*) FROM personal_memory) FROM pg_class WHERE relname = 'personal_memory'" "true:0" "0229 applies again after its down, twice, secured and empty"
echo "==> 0229 personal memory table and its down migration verified"
