# shellcheck shell=bash
# 0191: the policies lose `grid_`, and nothing the database runs names a role by
# its old name. On a database migrated to just before it, with a document access
# log row: the up renames every `grid_` policy (one `tenant_isolation` per secured
# table, the write guards), a second run changes nothing, and the down puts the
# old names back. Then the deploy's rename of the roles, after which
# `secure_table` grants to `app_rw` and the access log's guard still lets the
# platform role delete, now under its new name. The old names come back at the
# end, for nothing after this, as for the suites above.
echo "==> verifying the 0191 policy names and their down migration on policies_0191"
migrate_before policies_0191 0191_brand_free_policies
OLD_POLICIES_0191="SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND left(policyname, 5) = 'grid_'"
SHAPE_0191="SELECT string_agg(tablename || ':' || policyname, ',' ORDER BY tablename, policyname) FROM pg_policies WHERE schemaname = 'public'"
BEFORE_0191=$($PSQL -d policies_0191 -tAc "SELECT count(*) FROM pg_policies WHERE schemaname = 'public'")
apply_in policies_0191 0191_brand_free_policies.sql
check_in policies_0191 "$OLD_POLICIES_0191" "0" "0191 leaves no policy under a grid_ name"
check_in policies_0191 "SELECT count(*) FROM pg_policies WHERE schemaname = 'public'" "$BEFORE_0191" "0191 renames policies and adds none"
check_in policies_0191 "SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relrowsecurity AND (SELECT count(*) FROM pg_policies p WHERE p.tablename = c.relname AND p.policyname = 'tenant_isolation') <> 1" "0" "0191: every table under row-level security has exactly one tenant_isolation policy"
check_in policies_0191 "SELECT count(*) FROM pg_policies WHERE tablename = 'skill_categories' AND policyname LIKE 'tenant_write_guard%'" "3" "0191 renames the restrictive write guards"
check_in policies_0191 "SELECT count(*) FROM pg_proc WHERE proname IN ('document_access_log_guard', 'document_quarantine_decisions_guard') AND prosrc LIKE '%rls_role(''platform'')%'" "2" "0191 has the delete guards ask rls_role()"
AFTER_0191=$($PSQL -d policies_0191 -tAc "$SHAPE_0191")
apply_in policies_0191 0191_brand_free_policies.sql
check_in policies_0191 "$SHAPE_0191" "$AFTER_0191" "0191 re-applied changes nothing"
apply_in policies_0191 0191_brand_free_policies.down.sql
check_in policies_0191 "SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND policyname = 'tenant_isolation'" "0" "0191 down puts the grid_ policy names back"
check_in policies_0191 "SELECT count(*) FROM pg_proc WHERE proname = 'rls_role'" "0" "0191 down drops rls_role"
apply_in policies_0191 0191_brand_free_policies.sql
check_in policies_0191 "$SHAPE_0191" "$AFTER_0191" "0191 re-applies after its down"

echo "==> renaming the roles as the deploy does, then securing a table and deleting a log row as the platform role"
sql_in policies_0191 <<<"INSERT INTO document_access_log (organization_id, user_id, kind, scope, document_id, document_name) VALUES ('org_0191', 'user_1', 'download', 'session', gen_random_uuid(), 'a.pdf');"
rename_rls_roles
check_in policies_0191 "SELECT rls_role('rw') || ',' || rls_role('platform')" "app_rw,app_platform" "after the rename rls_role() answers the new names"
sql_in policies_0191 <<<"CREATE TABLE t_0191 (organization_id text); SELECT secure_table('t_0191', 'organization_id = current_org()');"
check_in policies_0191 "SELECT has_table_privilege('app_rw', 't_0191', 'INSERT')::text || ',' || (SELECT count(*) FROM pg_policies WHERE tablename = 't_0191' AND policyname = 'tenant_isolation')" "true,1" "secure_table grants to app_rw and installs one tenant_isolation after the rename"
RW191=$(runtime_in policies_0191 -qtA -v ON_ERROR_STOP=1 \
  -c "BEGIN" -c "SET LOCAL ROLE app_platform" -c "DELETE FROM document_access_log" -c "SELECT current_user" -c "COMMIT")
check_in policies_0191 "SELECT count(*) FROM document_access_log" "0" "the platform role deleted the log row under its new name"
if [ "$RW191" != "app_platform" ]; then
  echo "MIGRATION ASSERTION FAILED on policies_0191: the platform role under its new name was refused by the access log's guard (got: $RW191)" >&2
  exit 1
fi
restore_rls_role_names
echo "==> 0191 policy names, the role rename and down migration verified"
