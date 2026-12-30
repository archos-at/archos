# shellcheck shell=bash
# Migration 0426: a used code stays as used; its down deletes the used ones, which the older build would take again, and leaves the open ones.
echo "==> verifying the 0426 column and its down migration on fm_0426"
migrate_before fm_0426 0426_file_server_used_codes
apply_in fm_0426 0426_file_server_used_codes.sql
apply_in fm_0426 0426_file_server_used_codes.sql   # up twice: idempotent
sql_in fm_0426 <<'SQL'
INSERT INTO file_server_codes (code_hash, organization_id, created_by, expires_at, used_at) VALUES (repeat('a', 64), 'org_0426', 'user', now() + interval '1 day', now()), (repeat('b', 64), 'org_0426', 'user', now() + interval '1 day', NULL);
SQL
apply_in fm_0426 0426_file_server_used_codes.down.sql
check_in fm_0426 "SELECT left(code_hash, 1) FROM file_server_codes" "b" "0426 down left a used code open or lost an open one"
