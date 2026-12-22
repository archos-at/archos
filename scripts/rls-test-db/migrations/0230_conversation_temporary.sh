# shellcheck shell=bash
# Migration 0230: a conversation can be temporary (ADR-0180 rule 2). Every
# conversation that existed keeps memory as before, and the flag is never
# null. The down drops the column and leaves the conversations; which ones
# were temporary is forgotten, so after 0230 applies again none is.
echo "==> verifying the 0230 temporary flag and its down migration on tc_0230"
migrate_before tc_0230 0230_conversation_temporary
sql_in tc_0230 <<<"INSERT INTO conversations (id, organization_id, created_by) VALUES ('s_0230', 'org_0230', 'user_1')"
apply_in tc_0230 0230_conversation_temporary.sql
apply_in tc_0230 0230_conversation_temporary.sql   # up twice: idempotent
check_in tc_0230 "SELECT temporary::text FROM conversations WHERE id = 's_0230'" "false" "0230: a conversation that existed keeps memory as before"
refused_in tc_0230 "UPDATE conversations SET temporary = NULL WHERE id = 's_0230'" "not-null constraint" "a flag that is neither on nor off"
sql_in tc_0230 <<<"UPDATE conversations SET temporary = true WHERE id = 's_0230'"
apply_in tc_0230 0230_conversation_temporary.down.sql
check_in tc_0230 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'conversations' AND column_name = 'temporary'" "0" "0230 down drops the column"
check_in tc_0230 "SELECT count(*) FROM conversations WHERE id = 's_0230'" "1" "0230 down leaves the conversation"
apply_in tc_0230 0230_conversation_temporary.sql
check_in tc_0230 "SELECT temporary::text FROM conversations WHERE id = 's_0230'" "false" "0230 applies again after its down, and no conversation is temporary"
echo "==> 0230 temporary flag and its down migration verified"
