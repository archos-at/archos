# shellcheck shell=bash
# Migration 0112: the per-folder chat record. `last_at` never before
# `first_at`, and no foreign keys: a row may precede its conversation. The
# admission and read paths are proved against the real chain by
# restricted-use.integration.spec.ts above.
echo "==> verifying the 0112 chat record on grid_chat_folders"
migrate_until grid_chat_folders 0112_conversation_restricted_folders
refused_in grid_chat_folders "INSERT INTO conversation_restricted_folders (organization_id, conversation_id, folder_id, first_at, last_at) VALUES ('org_0107', 's_1', gen_random_uuid(), now(), now() - interval '1 minute');" "conversation_restricted_folders_order" "last_at never comes before first_at"
sql_in grid_chat_folders <<'SQL'
INSERT INTO conversation_restricted_folders (organization_id, conversation_id, folder_id)
VALUES ('org_0107', 's_never_created', 'a1a1a1a1-a1a1-4000-8000-000000000107');
SQL
check_in grid_chat_folders "SELECT count(*) FROM conversation_restricted_folders" "1" "a row needs no conversation row yet and no folder row (no foreign keys)"
echo "==> 0112 chat record verified"
