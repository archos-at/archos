# shellcheck shell=bash
# Migration 0417: a handed-over approval is known, always one given alone; the down takes the word and the switch back and keeps what was decided.
echo "==> verifying the 0417 handed-over approvals and their down migration on sf_0417"
migrate_before sf_0417 0417_knowledge_handed_over_approvals
TABLE_0417="SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('knowledge_source_comparisons', 'knowledge_source_readings')"
SWITCHES_0417="SELECT string_agg(act, ',' ORDER BY act) FROM platform_handovers"
GIVE_0417="INSERT INTO platform_handovers (user_id, act) VALUES ('user_a', 'knowledge_approve')"
refused_in sf_0417 "$GIVE_0417" platform_handovers_act_known "before 0417 nobody hands approvals over"
apply_in sf_0417 0417_knowledge_handed_over_approvals.sql
apply_in sf_0417 0417_knowledge_handed_over_approvals.sql   # up twice: idempotent
check_in sf_0417 "$TABLE_0417" "2" "0417 lays down the comparisons and the readings"
echo "$GIVE_0417; INSERT INTO platform_handovers (user_id, act) VALUES ('user_a', 'knowledge_publish')" | sql_in sf_0417
refused_in sf_0417 "
  INSERT INTO knowledge_change_requests (id, title, country_id, created_by) VALUES ('00000000-0000-4000-8000-000000000417', 'x', 'XA', 'user_a');
  UPDATE knowledge_change_requests SET status = 'submitted' WHERE id = '00000000-0000-4000-8000-000000000417';
  INSERT INTO knowledge_approvals (id, change_request_id, approver, role, decision_source, override_reason)
  VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000417', 'user_a', 'domain_expert', 'handed_over', 'handed over to the agent')
" "compared with its official source" "0417 refuses a handed-over approval that compared nothing"
apply_in sf_0417 0417_knowledge_handed_over_approvals.down.sql
check_in sf_0417 "$TABLE_0417" "0" "0417 down leaves neither behind"
check_in sf_0417 "$SWITCHES_0417" "knowledge_publish" "0417 down takes back that switch alone"
refused_in sf_0417 "$GIVE_0417" platform_handovers_act_known "after the down nobody hands approvals over"
apply_in sf_0417 0417_knowledge_handed_over_approvals.sql
check_in sf_0417 "$TABLE_0417" "2" "0417 comes back after its down"
