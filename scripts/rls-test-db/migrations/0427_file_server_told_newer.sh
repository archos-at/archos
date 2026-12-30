# shellcheck shell=bash
# Migration 0427: a copy remembers the later state its keeper was told of; its down forgets that and keeps the copy.
echo "==> verifying the 0427 column and its down migration on fm_0427"
migrate_before fm_0427 0427_file_server_told_newer
apply_in fm_0427 0427_file_server_told_newer.sql
apply_in fm_0427 0427_file_server_told_newer.sql   # up twice: idempotent
check_in fm_0427 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'file_server_kept_files' AND column_name = 'told_newer'" "1" "0427 up did not add the column"
apply_in fm_0427 0427_file_server_told_newer.down.sql
check_in fm_0427 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'file_server_kept_files' AND column_name = 'told_newer'" "0" "0427 down left the column"
