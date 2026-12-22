# shellcheck shell=bash
# Migration 0236: the records policy reads the entitlement and the reach as one
# set each (`knowledge_entitled_countries()`, `knowledge_reached_ids()`), not
# 0211's per-row `knowledge_country_entitled` and walk. The down restores 0228's
# policy and drops both functions (lossless; the per-row functions stay defined
# throughout), and 0236 applies again. That the sets answer what the per-row
# functions answer is `visibility.integration.spec.ts`'s.
echo "==> verifying the 0236 sets read once and its down migration on rr_0236"
migrate_until rr_0236 0236_reached_records_once
apply_in rr_0236 0236_reached_records_once.sql   # up twice: idempotent
RR_SETS="SELECT count(*) FROM pg_policies WHERE tablename = 'knowledge_records' AND qual LIKE '%knowledge_reached_ids()%' AND qual LIKE '%knowledge_entitled_countries()%'"
RR_ROWS="SELECT count(*) FROM pg_policies WHERE tablename = 'knowledge_records' AND (qual LIKE '%knowledge_reached_by_relation(id)%' OR qual LIKE '%knowledge_country_entitled(country_id)%')"
check_in rr_0236 "$RR_SETS" "1" "0236 reads the entitlement and the reach as sets in the records policy"
check_in rr_0236 "$RR_ROWS" "0" "0236 leaves no per-row function in the records policy"
check_in rr_0236 "SELECT (pg_get_functiondef('knowledge_reached_ids()'::regprocedure) LIKE '%knowledge_entitled_countries()%')::text" "true" "0236 seeds the reach from the entitled set"
check_in rr_0236 "SELECT count(*) FROM pg_proc WHERE proname IN ('knowledge_reached_by_relation', 'knowledge_country_entitled')" "2" "0236 keeps the per-row functions defined for the previous build"
apply_in rr_0236 0236_reached_records_once.down.sql
check_in rr_0236 "$RR_SETS" "0" "0236 down takes the sets out of the records policy"
check_in rr_0236 "$RR_ROWS" "1" "0236 down restores 0228's per-row policy"
check_in rr_0236 "SELECT count(*) FROM pg_proc WHERE proname IN ('knowledge_reached_ids', 'knowledge_entitled_countries')" "0" "0236 down drops both set functions"
apply_in rr_0236 0236_reached_records_once.sql
check_in rr_0236 "$RR_SETS" "1" "0236 applies again after its down"
echo "==> 0236 sets read once and its down migration verified"
