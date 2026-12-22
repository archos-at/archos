# shellcheck shell=bash
# 0310: a usage event is booked once per generation id of its organization. A
# generation a row of before already holds twice keeps every row and its cost:
# each booking but the first carries its own row id after the generation id. The
# down drops the index and leaves those ids.
echo "==> verifying the 0310 once-per-generation index, its rows of before and its down migration on usage_0310"
migrate_before usage_0310 0310_usage_events_once_per_generation
sql_in usage_0310 <<'SQL'
INSERT INTO llm_usage_events (id, organization_id, generation_id, cost_usd, created_at) VALUES
  ('a1a1a1a1-0000-4000-8000-000000000310', 'org_0310', 'gen-twice', 0.10, '2026-12-01T10:00:00Z'),
  ('a2a2a2a2-0000-4000-8000-000000000310', 'org_0310', 'gen-twice', 0.10, '2026-12-01T10:00:01Z'),
  ('a3a3a3a3-0000-4000-8000-000000000310', 'org_0310', 'gen-twice', 0.10, '2026-12-01T10:00:02Z'),
  ('a4a4a4a4-0000-4000-8000-000000000310', 'org_0310', 'gen-once',  0.20, '2026-12-01T10:00:03Z'),
  ('a5a5a5a5-0000-4000-8000-000000000310', 'org_0310', NULL,        0.30, '2026-12-01T10:00:04Z'),
  ('a6a6a6a6-0000-4000-8000-000000000310', 'org_0310', NULL,        0.30, '2026-12-01T10:00:05Z'),
  ('a7a7a7a7-0000-4000-8000-000000000310', 'org_0310_other', 'gen-twice', 0.40, '2026-12-01T10:00:06Z');
SQL
apply_in usage_0310 0310_usage_events_once_per_generation.sql
check_in usage_0310 "SELECT count(*) || ' rows, ' || sum(cost_usd)::numeric(10,2) FROM llm_usage_events" "7 rows, 1.50" "0310 keeps every row of before and its cost"
check_in usage_0310 "SELECT string_agg(generation_id, ',' ORDER BY created_at) FROM llm_usage_events WHERE organization_id = 'org_0310' AND generation_id IS NOT NULL" \
  "gen-twice,gen-twice#a2a2a2a2-0000-4000-8000-000000000310,gen-twice#a3a3a3a3-0000-4000-8000-000000000310,gen-once" \
  "0310: the first booking keeps its generation id, each later one carries its row id"
check_in usage_0310 "SELECT generation_id FROM llm_usage_events WHERE organization_id = 'org_0310_other'" "gen-twice" "0310: another organization's booking of the same generation is not a second one"
U310="INSERT INTO llm_usage_events (organization_id, generation_id) VALUES"
refused_in usage_0310 "$U310 ('org_0310', 'gen-twice')" "uniq_llm_usage_events_generation" "a generation was booked a second time"
refused_in usage_0310 "$U310 ('org_0310', 'gen-new'), ('org_0310', 'gen-new')" "uniq_llm_usage_events_generation" "one statement booked a generation twice"
sql_in usage_0310 <<<"$U310 ('org_0310', NULL), ('org_0310', NULL), ('org_0310_third', 'gen-twice')"
apply_in usage_0310 0310_usage_events_once_per_generation.sql   # up twice: idempotent
check_in usage_0310 "SELECT count(*) FROM llm_usage_events WHERE generation_id LIKE '%#%'" "2" "0310 applied twice appends nothing more"
apply_in usage_0310 0310_usage_events_once_per_generation.down.sql
check_in usage_0310 "SELECT count(*) FROM pg_indexes WHERE indexname = 'uniq_llm_usage_events_generation'" "0" "0310 down drops the index"
sql_in usage_0310 <<<"$U310 ('org_0310', 'gen-once')"
apply_in usage_0310 0310_usage_events_once_per_generation.sql
check_in usage_0310 "SELECT count(*) FROM llm_usage_events WHERE organization_id = 'org_0310' AND generation_id LIKE 'gen-once%'" "2" "0310 applies again after its down, over a generation booked twice meanwhile"
echo "==> 0310 once-per-generation index, its rows of before and its down migration verified"
