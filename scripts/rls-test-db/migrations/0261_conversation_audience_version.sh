# shellcheck shell=bash
# 0261: the database bumps a conversation's audience_version on every change of
# who may read it, and a bump that would be lost raises (ADR-0194). 0262: the
# per-answer record keeps to its kinds.
echo "==> verifying the audience version, its triggers and the per-answer record on aud_0261"
migrate_before aud_0261 0261_conversation_audience_version
sql_in aud_0261 <<SQL
INSERT INTO conversations (id, organization_id, created_by) VALUES ('s_0261', 'org_0261', 'user_owner');
INSERT INTO conversations (id, organization_id, created_by) VALUES ('s_0261_b', 'org_0261_b', 'user_b');
SQL
apply_in aud_0261 0261_conversation_audience_version.sql
apply_in aud_0261 0261_conversation_audience_version.sql
V260="SELECT audience_version FROM conversations WHERE id = 's_0261'"
check_in aud_0261 "$V260" "0" "0261: an existing chat starts at 0"
sql_in aud_0261 <<<"UPDATE conversations SET title = 'Fassade', updated_at = now() WHERE id = 's_0261';"
check_in aud_0261 "$V260" "0" "0261: a title keeps the version"
sql_in aud_0261 <<<"UPDATE conversations SET visibility = 'project' WHERE id = 's_0261';"
check_in aud_0261 "$V260" "1" "0261: a visibility change bumps"
sql_in aud_0261 <<<"UPDATE conversations SET audience_version = 99 WHERE id = 's_0261';"
check_in aud_0261 "$V260" "1" "0261: a hand-set version is ignored"
sql_in aud_0261 <<<"INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261', 'user_ina', 'viewer', 'user_owner');"
check_in aud_0261 "$V260" "2" "0261: a grant bumps"
sql_in aud_0261 <<<"INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261', 'user_ina', 'collaborator', 'user_owner') ON CONFLICT (resource_type, resource_id, subject_user_id) DO UPDATE SET role = EXCLUDED.role;"
check_in aud_0261 "$V260" "3" "0261: an upserted grant bumps"
sql_in aud_0261 <<<"DELETE FROM resource_shares WHERE resource_id = 's_0261';"
check_in aud_0261 "$V260" "4" "0261: a revoked grant bumps"
refused_in aud_0261 "INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261_gone', 'user_ina', 'viewer', 'user_owner')" "could not take its audience bump" "0261: a grant naming no chat"
check_in aud_0261 "SELECT count(*) FROM resource_shares WHERE resource_id = 's_0261_gone'" "0" "0261: a grant naming no chat is refused"
sql_in aud_0261 <<SQL
ALTER TABLE resource_shares DISABLE TRIGGER resource_shares_conversation_audience;
INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261_orphan', 'user_ina', 'viewer', 'user_owner');
ALTER TABLE resource_shares ENABLE TRIGGER resource_shares_conversation_audience;
DELETE FROM resource_shares WHERE resource_id = 's_0261_orphan';
SQL
check_in aud_0261 "SELECT count(*) FROM resource_shares WHERE resource_id = 's_0261_orphan'" "0" "0261: an orphaned grant can still be swept"
rename_rls_roles
RW258=$(runtime_in aud_0261 -qtA -v ON_ERROR_STOP=1 \
  -c "SET app.organization_id = 'org_0261'" \
  -c "INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261_b', 'user_ina', 'viewer', 'user_owner')" 2>&1 || true)
if ! grep -q "could not take its audience bump" <<<"$RW258"; then
  echo "MIGRATION ASSERTION FAILED on aud_0261: the runtime role granted another organization's chat without its bump ($RW258)" >&2
  exit 1
fi
RWOK258=$(runtime_in aud_0261 -qtA -v ON_ERROR_STOP=1 \
  -c "SET app.organization_id = 'org_0261'" \
  -c "INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261', 'user_jo', 'viewer', 'user_owner')" \
  -c "SELECT audience_version FROM conversations WHERE id = 's_0261'" 2>&1 | tail -1)
restore_rls_role_names
if [ "$RWOK258" != "5" ]; then
  echo "MIGRATION ASSERTION FAILED on aud_0261: the runtime role's grant in its own organization did not bump (got: $RWOK258)" >&2
  exit 1
fi

apply_in aud_0261 0262_answer_contexts.sql
apply_in aud_0261 0262_answer_contexts.sql
sql_in aud_0261 <<<"INSERT INTO answer_contexts (organization_id, message_id, conversation_id, user_id, kind, audience_version, solo, other_projects, workspace_read, personal_memory, personal_shelf) VALUES ('org_0261', 'm1', 's_0261', 'user_owner', 'chat', NULL, true, 'chat-projects', 'all', true, true);"
V259=$'\\set VERBOSITY verbose\n'
refused_in aud_0261 "${V259}INSERT INTO answer_contexts (organization_id, message_id, conversation_id, user_id, kind, solo, other_projects, workspace_read, personal_memory, personal_shelf) VALUES ('org_0261', 'm2', 's_0261', 'u', 'socket', true, 'none', 'all', false, false)" "answer_contexts_kind" "0262: an unknown kind"
refused_in aud_0261 "${V259}INSERT INTO answer_contexts (organization_id, message_id, conversation_id, user_id, kind, solo, other_projects, workspace_read, personal_memory, personal_shelf) VALUES ('org_0261', 'm3', 's_0261', 'u', 'chat', true, 'none', 'some', false, false)" "answer_contexts_workspace_read" "0262: an unknown workspace read"
refused_in aud_0261 "${V259}INSERT INTO answer_contexts (organization_id, message_id, conversation_id, user_id, kind, audience_version, solo, other_projects, workspace_read, personal_memory, personal_shelf) VALUES ('org_0261', 'm4', 's_0261', 'u', 'chat', -1, true, 'none', 'all', false, false)" "answer_contexts_version" "0262: a negative version"
apply_in aud_0261 0262_answer_contexts.down.sql
check_in aud_0261 "SELECT count(*) FROM pg_class WHERE relname = 'answer_contexts'" "0" "0262 down drops the record"
apply_in aud_0261 0261_conversation_audience_version.down.sql
check_in aud_0261 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'conversations' AND column_name = 'audience_version'" "0" "0261 down drops the version"
sql_in aud_0261 <<<"INSERT INTO resource_shares (organization_id, resource_type, resource_id, subject_user_id, role, granted_by) VALUES ('org_0261', 'conversation', 's_0261', 'user_kim', 'viewer', 'user_owner');"
apply_in aud_0261 0261_conversation_audience_version.sql
apply_in aud_0261 0262_answer_contexts.sql
check_in aud_0261 "$V260" "0" "0261 applies again after its down"
echo "==> migrations 0261 and 0262 verified"
