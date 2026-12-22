# shellcheck shell=bash
# Migration 0272: a golden case can be a conversation (ADR-0165 amendment).
# A case and a run's case that existed read as one question with no settled
# turn; follow-ups are a list of at most eleven, a run's turns a list of at
# most twelve. The down drops both columns while no case holds follow-ups,
# and refuses while one does: it would turn a conversation into its first
# question under the same record.
echo "==> verifying the 0272 golden follow-ups and turns and its down migration on gf_0272"
migrate_before gf_0272 0272_golden_case_follow_ups
CR272="c0000000-0000-4000-8000-000000000272"
RV272="e0000000-0000-4000-8000-000000000272"
RV272B="e1000000-0000-4000-8000-000000000272"
RUN272="a0000000-0000-4000-8000-000000000272"
GOLDEN272="INSERT INTO knowledge_golden_case_revisions (revision_id, record_id, organization_id, question, language, context, expected, must_not, tags)"
sql_in gf_0272 <<SQL
INSERT INTO knowledge_change_requests (id, title, country_id, created_by) VALUES ('$CR272', 'XA', 'XA', 'user_author');
INSERT INTO knowledge_records (id, organization_id, type, country_id, created_by) VALUES ('golden_case:xa-0272', NULL, 'golden_case', 'XA', 'user_author'), ('golden_case:xa-0272-talk', NULL, 'golden_case', 'XA', 'user_author');
INSERT INTO knowledge_revisions (revision_id, record_id, record_type, organization_id, created_by, change_request_id) VALUES
  ('$RV272', 'golden_case:xa-0272', 'golden_case', NULL, 'user_author', '$CR272'),
  ('$RV272B', 'golden_case:xa-0272-talk', 'golden_case', NULL, 'user_author', '$CR272');
$GOLDEN272 VALUES ('$RV272', 'golden_case:xa-0272', NULL, 'How long may the escape route be?', 'en', '{}', '{"values": []}', '[]', '{fixture}');
INSERT INTO knowledge_golden_runs (id, country_id, asked_in, started_by) VALUES ('$RUN272', 'XA', 'org_platform', 'user_author');
INSERT INTO knowledge_golden_run_cases (run_id, record_id, revision_id, position) VALUES ('$RUN272', 'golden_case:xa-0272', '$RV272', 0);
SQL
apply_in gf_0272 0272_golden_case_follow_ups.sql
apply_in gf_0272 0272_golden_case_follow_ups.sql   # up twice: idempotent
check_in gf_0272 "SELECT follow_ups::text FROM knowledge_golden_case_revisions WHERE revision_id = '$RV272'" "[]" "0272: a case that existed is one question"
check_in gf_0272 "SELECT turns::text FROM knowledge_golden_run_cases WHERE run_id = '$RUN272'" "[]" "0272: a run's case that existed has no settled turn"
refused_in gf_0272 "UPDATE knowledge_golden_run_cases SET turns = '{}' WHERE run_id = '$RUN272'" "knowledge_golden_run_cases_turns_array" "0272: turns that are no list"
refused_in gf_0272 "UPDATE knowledge_golden_run_cases SET turns = (SELECT jsonb_agg(n) FROM generate_series(1, 13) n) WHERE run_id = '$RUN272'" "knowledge_golden_run_cases_turns_array" "0272: thirteen turns"
refused_in gf_0272 "INSERT INTO knowledge_golden_case_revisions (revision_id, record_id, organization_id, question, language, context, expected, must_not, tags, follow_ups) VALUES ('$RV272B', 'golden_case:xa-0272-talk', NULL, 'How long?', 'en', '{}', '{}', '[]', '{}', '{}')" "knowledge_golden_case_revisions_follow_ups_array" "0272: follow-ups that are no list"
apply_in gf_0272 0272_golden_case_follow_ups.down.sql
check_in gf_0272 "SELECT count(*) FROM information_schema.columns WHERE column_name IN ('follow_ups', 'turns') AND table_name LIKE 'knowledge_golden_%'" "0" "0272 down drops both columns while no case holds follow-ups"
apply_in gf_0272 0272_golden_case_follow_ups.sql
sql_in gf_0272 <<<"INSERT INTO knowledge_golden_case_revisions (revision_id, record_id, organization_id, question, language, context, expected, must_not, tags, follow_ups) VALUES ('$RV272B', 'golden_case:xa-0272-talk', NULL, 'How long?', 'en', '{}', '{\"values\": []}', '[]', '{fixture}', '[{\"question\": \"And at the top?\"}]')"
DOWN272="$(<migrations/0272_golden_case_follow_ups.down.sql)"
refused_in gf_0272 "$DOWN272" "golden cases with follow-ups exist" "0272 down: a case with follow-ups stops the rollback"
check_in gf_0272 "SELECT count(*) FROM information_schema.columns WHERE column_name IN ('follow_ups', 'turns') AND table_name LIKE 'knowledge_golden_%'" "2" "0272 down: a refused rollback leaves both columns"
echo "==> 0272 golden follow-ups and turns and its down migration verified"
