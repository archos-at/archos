# shellcheck shell=bash
# Migration 0355: a chat a task, an ask or a wake opened is marked as started
# by the agent; a person's chat and a document thread they opened are not.
echo "==> verifying the 0355 mark of chats the agent started, run twice and its down migration on sb_0355"
migrate_before sb_0355 0355_conversation_started_by_agent
sql_in sb_0355 <<'SQL'
INSERT INTO projects (id, organization_id, name, created_by, collection_name)
VALUES ('dddddddd-0000-4000-8000-000000000355', 'org_0355', 'Chats 0355', 'user_1', 'proj_0355');
INSERT INTO task_definitions (project_id, id, organization_id, title, requester_user_id, kind, plan, trigger)
VALUES ('dddddddd-0000-4000-8000-000000000355', 'aaaaaaaa-0000-4000-8000-000000000355', 'org_0355', 'Wochencheck', 'user_1', 'agent', '{}', 'manual');
INSERT INTO conversations (id, organization_id, created_by, job_id, subject_resource_type, subject_resource_id) VALUES
  ('own', 'org_0355', 'user_1', NULL, NULL, NULL),
  ('task', 'org_0355', 'user_1', 'aaaaaaaa-0000-4000-8000-000000000355', NULL, NULL),
  ('ask', 'org_0355', 'user_1', NULL, NULL, NULL),
  ('wake', 'org_0355', 'user_1', NULL, 'document', 'd1'),
  ('canvas', 'org_0355', 'user_1', NULL, 'document', 'd2'),
  ('empty', 'org_0355', 'user_1', NULL, 'document', 'd3');
INSERT INTO agent_asks (id, organization_id, conversation_id, requested_by)
VALUES ('bbbbbbbb-0000-4000-8000-000000000355', 'org_0355', 'ask', 'user_1');
INSERT INTO messages (id, conversation_id, organization_id, role, content, metadata, created_at) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'wake', 'org_0355', 'user', 'Antwort', '{"trigger": {"kind": "reply"}}', '2026-12-01'),
  ('cccccccc-0000-4000-8000-000000000002', 'wake', 'org_0355', 'user', 'Und?', NULL, '2026-12-02'),
  ('cccccccc-0000-4000-8000-000000000003', 'canvas', 'org_0355', 'user', 'Was steht hier?', NULL, '2026-12-01'),
  ('cccccccc-0000-4000-8000-000000000004', 'canvas', 'org_0355', 'user', 'Antwort', '{"trigger": {"kind": "reply"}}', '2026-12-02');
CREATE TABLE activity_0355 AS SELECT id, updated_at FROM conversations;
SQL
apply_in sb_0355 0355_conversation_started_by_agent.sql
apply_in sb_0355 0355_conversation_started_by_agent.sql   # up twice: idempotent
check_in sb_0355 "SELECT string_agg(id, ',' ORDER BY id) FROM conversations WHERE started_by_agent" "ask,task,wake" "0355 marks the chats a task, an ask or a wake opened and no other"
check_in sb_0355 "SELECT count(*) FROM conversations c JOIN activity_0355 a USING (id) WHERE c.updated_at <> a.updated_at" "0" "0355 moves no chat up the list"
apply_in sb_0355 0355_conversation_started_by_agent.down.sql
check_in sb_0355 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'conversations' AND column_name = 'started_by_agent'" "0" "0355 down drops the mark"
echo "==> 0355 mark of chats the agent started verified"
