# shellcheck shell=bash
# Migration 0417: the tables of an office's file server come twice without harm, each guarded by the office's own row policy, and its down takes them and their functions away and leaves the documents.
echo "==> verifying the 0417 file server tables and their down migration on fs_0417"
migrate_before fs_0417 0417_file_servers
TABLES_0417="FROM pg_class WHERE relkind = 'r' AND relname LIKE 'file\_server%'"
FUNCTIONS_0417="SELECT count(*) FROM pg_proc WHERE proname IN ('file_server_organization', 'file_server_code_organization')"
check_in fs_0417 "SELECT count(*) $TABLES_0417" "0" "a file server table existed before 0417"
apply_in fs_0417 0417_file_servers.sql
apply_in fs_0417 0417_file_servers.sql   # up twice: idempotent
check_in fs_0417 "SELECT count(*) $TABLES_0417" "8" "0417 creates its eight tables"
check_in fs_0417 "SELECT count(*) $TABLES_0417 AND NOT (relrowsecurity AND EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = pg_class.oid))" "0" "a file server table has no row policy"
check_in fs_0417 "$FUNCTIONS_0417" "2" "0417 creates the two lookups that read past the policy"
DOCUMENT_COLUMNS_0417="SELECT count(*) FROM information_schema.columns WHERE table_name = 'documents'"
COLUMNS_BEFORE_0417=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d fs_0417 -tAc "$DOCUMENT_COLUMNS_0417")
apply_in fs_0417 0417_file_servers.down.sql
check_in fs_0417 "SELECT count(*) $TABLES_0417" "0" "0417 down left a table"
check_in fs_0417 "$FUNCTIONS_0417" "0" "0417 down left a function"
check_in fs_0417 "$DOCUMENT_COLUMNS_0417" "$COLUMNS_BEFORE_0417" "0417 down changed the documents"
apply_in fs_0417 0417_file_servers.sql
check_in fs_0417 "SELECT count(*) $TABLES_0417" "8" "0417 applies again after its down"
