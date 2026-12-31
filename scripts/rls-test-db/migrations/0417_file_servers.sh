# shellcheck shell=bash
# Migration 0417: a lock another session holds fails it after five seconds instead of queueing everybody behind it. The tables of an office's file server come twice without harm, each guarded by the office's own row policy, and its down takes them and their functions away and leaves the documents. The access log then takes a file of a server and still takes a document.
echo "==> verifying the 0417 file server tables and their down migration on fs_0417"
migrate_before fs_0417 0417_file_servers
TABLES_0417="FROM pg_class WHERE relkind = 'r' AND relname LIKE 'file\_server%'"
FUNCTIONS_0417="SELECT count(*) FROM pg_proc WHERE proname IN ('file_server_organization', 'file_server_code_organization')"
check_in fs_0417 "SELECT count(*) $TABLES_0417" "0" "a file server table existed before 0417"
for LOCKED_0417 in projects document_access_log; do
  $PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d fs_0417 -q -c "BEGIN; LOCK TABLE $LOCKED_0417 IN ROW EXCLUSIVE MODE; SELECT pg_sleep(60);" >/dev/null 2>&1 &
  HOLDER_0417=$!
  until [ "$($PSQL -d fs_0417 -tAc "SELECT count(*) FROM pg_locks WHERE relation = '$LOCKED_0417'::regclass AND mode = 'RowExclusiveLock' AND granted")" = 1 ]; do sleep 0.1; done
  refused_in fs_0417 "BEGIN; $(cat migrations/0417_file_servers.sql) COMMIT;" "lock timeout" "0417 waited for $LOCKED_0417"
  $PSQL -d fs_0417 -q -c "SELECT pg_terminate_backend(pid) FROM pg_locks WHERE relation = '$LOCKED_0417'::regclass AND mode = 'RowExclusiveLock'" >/dev/null
  wait "$HOLDER_0417" || true
done
check_in fs_0417 "SELECT count(*) $TABLES_0417" "0" "0417 left a table behind when it gave up"
apply_in fs_0417 0417_file_servers.sql
apply_in fs_0417 0417_file_servers.sql   # up twice: idempotent
WITHOUT_OFFICE_0417="SELECT coalesce(string_agg(conname, ', '), '') FROM pg_constraint WHERE contype = 'f' AND conrelid IN (SELECT oid $TABLES_0417) AND cardinality(conkey) < 2"
check_in fs_0417 "$WITHOUT_OFFICE_0417" "" "0417: a foreign key lets a row name another office's"
check_in fs_0417 "SELECT count(*) $TABLES_0417" "7" "0417 creates its seven tables"
check_in fs_0417 "SELECT count(*) $TABLES_0417 AND NOT (relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = pg_class.oid))" "0" "a file server table has no row policy"
check_in fs_0417 "$FUNCTIONS_0417" "2" "0417 creates the two lookups that read past the policy"
LOG_0417="INSERT INTO document_access_log (organization_id, user_id, kind, scope, project_id, document_name, document_id, server_name, server_path) VALUES ('org_0417', 'user', 'text', 'project', gen_random_uuid(), 'Plan.pdf'"
sql_in fs_0417 <<<"$LOG_0417, NULL, 'SERVER', 'Projects/Plan.pdf');"
check_in fs_0417 "SELECT server_path FROM document_access_log" "Projects/Plan.pdf" "the access log takes a file of a server"
refused_in fs_0417 "$LOG_0417, NULL, NULL, NULL);" "document_access_log_document_or_server" "a row that names neither a document nor a file of a server"
refused_in fs_0417 "$LOG_0417, gen_random_uuid(), NULL, NULL);" "document_access_log_open_needs_own_list" "the open of an ordinary document"
DOCUMENT_COLUMNS_0417="SELECT count(*) FROM information_schema.columns WHERE table_name = 'documents'"
COLUMNS_BEFORE_0417=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d fs_0417 -tAc "$DOCUMENT_COLUMNS_0417")
apply_in fs_0417 0417_file_servers.down.sql
check_in fs_0417 "SELECT count(*) $TABLES_0417" "0" "0417 down left a table"
check_in fs_0417 "$FUNCTIONS_0417" "0" "0417 down left a function"
check_in fs_0417 "$DOCUMENT_COLUMNS_0417" "$COLUMNS_BEFORE_0417" "0417 down changed the documents"
apply_in fs_0417 0417_file_servers.sql
check_in fs_0417 "SELECT count(*) $TABLES_0417" "7" "0417 applies again after its down"
