# shellcheck shell=bash
# Migration 0231: a personal note knows the answer it was saved under
# (ADR-0180: every save is visible on the answer that caused it). A note that
# existed belongs to no answer, and the column takes an answer's id (a uuid)
# or nothing. The policy still names the person. The down drops the column
# and leaves the notes; which answer each was saved under is forgotten.
echo "==> verifying the 0231 source message column and its down migration on pm_0231"
migrate_before pm_0231 0231_personal_memory_source_message
sql_in pm_0231 <<<"INSERT INTO personal_memory (organization_id, user_id, kind, content) VALUES ('org_0231', 'user_a', 'preference', 'Answers in short paragraphs.')"
apply_in pm_0231 0231_personal_memory_source_message.sql
apply_in pm_0231 0231_personal_memory_source_message.sql   # up twice: idempotent
check_in pm_0231 "SELECT coalesce(source_message_id::text, 'none') FROM personal_memory WHERE organization_id = 'org_0231'" "none" "0231: a note that existed belongs to no answer"
sql_in pm_0231 <<<"INSERT INTO personal_memory (organization_id, user_id, kind, content, source_message_id) VALUES ('org_0231', 'user_a', 'profile', 'Leads the fire safety reviews.', '4f9c1d2e-3b4a-5c5d-8e6f-7a8b9c0d1e2f')"
refused_in pm_0231 "INSERT INTO personal_memory (organization_id, user_id, kind, content, source_message_id) VALUES ('org_0231', 'user_a', 'profile', 'Signs the submissions.', 'not-an-answer-id')" "invalid input syntax for type uuid" "an answer id that is no uuid was accepted"
check_in pm_0231 "SELECT (pg_get_expr(polqual, polrelid) LIKE '%current_user_id()%')::text FROM pg_policy WHERE polrelid = 'personal_memory'::regclass AND polname = 'tenant_isolation'" "true" "0231: the policy still names the person"
apply_in pm_0231 0231_personal_memory_source_message.down.sql
check_in pm_0231 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'personal_memory' AND column_name = 'source_message_id'" "0" "0231 down drops the column"
check_in pm_0231 "SELECT count(*) FROM personal_memory WHERE organization_id = 'org_0231'" "2" "0231 down leaves the notes"
apply_in pm_0231 0231_personal_memory_source_message.sql
check_in pm_0231 "SELECT count(*) FROM personal_memory WHERE organization_id = 'org_0231' AND source_message_id IS NULL" "2" "0231 applies again after its down, and no note belongs to an answer"
echo "==> 0231 source message column and its down migration verified"
