# shellcheck shell=bash
# Migration 0179: the asks another agent puts to Piloti (ADR-0124), and the DOWN.
#
# On a database of its own, migrated through 0179, with one conversation per
# organization. The CHECKs refuse an unknown state, a refusal without its
# reason, a reason on a running ask, a terminal ask without its end and a
# running one with an end; the composite key refuses an ask on another
# organization's conversation and cascades with the conversation. The runtime
# role sees its organization's asks and no other's. The down drops the table
# and leaves the conversations.
echo "==> verifying the 0179 asks and their down migration on grid_asks"
migrate_until grid_asks 0179_piloti_asks
sql_in grid_asks <<'SQL'
INSERT INTO conversations (id, organization_id, created_by) VALUES
  ('conv_0178_a', 'org_0178_a', 'user_1'),
  ('conv_0178_b', 'org_0178_b', 'user_2');
INSERT INTO piloti_asks (id, organization_id, conversation_id, requested_by) VALUES
  ('a1a1a1a1-0000-4000-8000-000000000177', 'org_0178_a', 'conv_0178_a', 'user_1'),
  ('b1b1b1b1-0000-4000-8000-000000000177', 'org_0178_b', 'conv_0178_b', 'user_2');
UPDATE piloti_asks SET state = 'completed', ended_at = now() WHERE id = 'a1a1a1a1-0000-4000-8000-000000000177';
SQL
check_in grid_asks "SELECT state FROM piloti_asks WHERE id = 'b1b1b1b1-0000-4000-8000-000000000177'" "submitted" "0179: an ask starts submitted"
PA177="INSERT INTO piloti_asks (id, organization_id, conversation_id, requested_by, state, reason, ended_at) VALUES (gen_random_uuid(), 'org_0178_a', 'conv_0178_a', 'user_1'"
refused_in grid_asks "$PA177, 'input-required', NULL, now())" "piloti_asks_state_known" "an unknown state"
refused_in grid_asks "$PA177, 'rejected', NULL, now())" "piloti_asks_reason_when_refused" "a rejected ask without its reason"
refused_in grid_asks "$PA177, 'working', 'why', NULL)" "piloti_asks_reason_when_refused" "a reason on a running ask"
refused_in grid_asks "$PA177, 'failed', '', now())" "piloti_asks_reason_length" "an empty reason"
refused_in grid_asks "$PA177, 'completed', NULL, NULL)" "piloti_asks_ended_when_terminal" "a completed ask without its end"
refused_in grid_asks "$PA177, 'working', NULL, now())" "piloti_asks_ended_when_terminal" "a running ask with an end"
refused_in grid_asks "INSERT INTO piloti_asks (id, organization_id, conversation_id, requested_by) VALUES (gen_random_uuid(), 'org_0178_a', 'conv_0178_b', 'user_1')" "piloti_asks_conversation_fkey" "an ask on another organization's conversation"
RW177=$(runtime_in grid_asks -qtA \
  -c "SET grid.organization_id = 'org_0178_a'" \
  -c "SELECT string_agg(id::text, ',') FROM piloti_asks")
if [ "$RW177" != "a1a1a1a1-0000-4000-8000-000000000177" ]; then
  echo "MIGRATION ASSERTION FAILED on grid_asks: the runtime role saw asks that are not its organization's (got: $RW177)" >&2
  exit 1
fi
sql_in grid_asks <<<"DELETE FROM conversations WHERE id = 'conv_0178_b';"
check_in grid_asks "SELECT count(*) FROM piloti_asks WHERE organization_id = 'org_0178_b'" "0" "0179: an ask goes with its conversation"
apply_in grid_asks 0179_piloti_asks.sql
check_in grid_asks "SELECT count(*) FROM piloti_asks" "1" "0179 re-applies and keeps the asks"
apply_in grid_asks 0179_piloti_asks.down.sql
check_in grid_asks "SELECT count(*) FROM pg_tables WHERE tablename = 'piloti_asks'" "0" "0179 down drops the table"
check_in grid_asks "SELECT count(*) FROM conversations WHERE id = 'conv_0178_a'" "1" "0179 down leaves the conversations"
apply_in grid_asks 0179_piloti_asks.sql
check_in grid_asks "SELECT count(*) FROM pg_tables WHERE tablename = 'piloti_asks'" "1" "0179 applies again after its down"
echo "==> 0179 asks and down migration verified"
