# shellcheck shell=bash
# Migration 0199: a dependency that does not answer leaves no frozen guess
# (ADR-0137; B3 of the 2026-11 ship review).
#
# On a database of its own, migrated through 0199: the `sender_unchecked` flag
# is known, never a verified writer's and never shorter than 30 days, and
# `reader_fault_at` is a held mail's only; the down refuses while a mail
# carries the flag (0197 freezes it), and 0199 applies again after it.
echo "==> verifying the 0199 receive faults and its down migration on faults_0199"
migrate_until faults_0199 0199_receive_faults
U196="user_01J0MA1LUSERA00000000000A1"
sql_in faults_0199 <<SQL
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES
  ('a0000000-0000-4000-8000-000000000196', 'org_0199_a', 'Faults A', '$U196', 'proj_0199_a');
INSERT INTO inbound_mail_addresses (id, organization_id, project_id, token, slug, created_by) VALUES
  ('aa000000-0000-4000-8000-000000000196', 'org_0199_a', 'a0000000-0000-4000-8000-000000000196', 'aaaaaaaaaaad', '', '$U196');
SQL
M196="INSERT INTO inbound_mails (id, organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket, raw_scan_status, raw_scanned_at, received_at, expires_at, sender_address, sender_trust, sender_reason, sender_flags, sender_class, reader_fault_at, raw_storage_key)"
A196="'org_0199_a', 'a0000000-0000-4000-8000-000000000196', 'aa000000-0000-4000-8000-000000000196'"
# A mail the directory could not place: an outsider's label, a member's 30 days, said so.
sql_in faults_0199 <<<"$M196 VALUES (gen_random_uuid(), $A196, 'waiting', repeat('1', 64), 1, 'b', 'clean', now(), now(), now() + interval '30 days', 'anna@buero.at', 'external_verified', 'dkim_pass', '{sender_unchecked}', 'external', NULL, NULL);"
check_in faults_0199 "SELECT sender_class || ',' || array_to_string(sender_flags, ',') FROM inbound_mails WHERE delivery_key = repeat('1', 64)" "external,sender_unchecked" "0199: a held mail whose sender could not be checked"
refused_in faults_0199 "$M196 VALUES (gen_random_uuid(), $A196, 'waiting', repeat('2', 64), 1, 'b', 'clean', now(), now(), now() + interval '14 days', 'anna@buero.at', 'external_verified', 'dkim_pass', '{sender_unchecked}', 'external', NULL, NULL)" "inbound_mails_sender_unchecked_full_window" "an unchecked sender's mail given an outsider's 14 days"
refused_in faults_0199 "$M196 VALUES (gen_random_uuid(), $A196, 'waiting', repeat('2', 64), 1, 'b', 'clean', now(), now(), now() + interval '30 days', 'anna@buero.at', 'external_verified', 'dkim_pass', '{sender_known_somehow}', 'external', NULL, NULL)" "inbound_mails_sender_flags_known" "an unknown sender flag"
refused_in faults_0199 "$M196 VALUES ('c2000000-0000-4000-8000-000000000196', $A196, 'received', repeat('2', 64), 1, 'b', 'clean', now(), now(), now() + interval '30 days', NULL, NULL, NULL, '{}', NULL, now(), 'org/org_0199_a/project/a0000000-0000-4000-8000-000000000196/_inbound-mail/c2000000-0000-4000-8000-000000000196/raw.eml')" "inbound_mails_reader_fault_held" "a reader fault on a mail not yet held"
# The hold's compare-and-set may not make an unchecked sender a verified writer.
sql_in faults_0199 <<<"$M196 VALUES ('c3000000-0000-4000-8000-000000000196', $A196, 'received', repeat('3', 64), 1, 'b', 'clean', now(), now(), now() + interval '30 days', NULL, NULL, NULL, '{}', NULL, NULL, 'org/org_0199_a/project/a0000000-0000-4000-8000-000000000196/_inbound-mail/c3000000-0000-4000-8000-000000000196/raw.eml');"
refused_in faults_0199 "UPDATE inbound_mails SET status = 'waiting', sender_address = 'anna@buero.at', sender_trust = 'member_verified', sender_user_id = '$U196', sender_reason = 'dkim_pass', sender_flags = '{sender_unchecked}', sender_class = 'verified_writer' WHERE delivery_key = repeat('3', 64)" "inbound_mails_sender_unchecked_not_direct" "a verified writer's mail no directory confirmed"
sql_in faults_0199 <<<"UPDATE inbound_mails SET status = 'waiting', sender_address = 'anna@buero.at', sender_trust = 'member_verified', sender_user_id = '$U196', sender_reason = 'dkim_pass', sender_flags = '{sender_unchecked}', sender_class = 'office_member', reader_fault_at = now() WHERE delivery_key = repeat('3', 64);"
check_in faults_0199 "SELECT sender_class || ',' || (reader_fault_at IS NOT NULL)::text FROM inbound_mails WHERE delivery_key = repeat('3', 64)" "office_member,true" "0199: held unchecked for the writers, its text waiting for the reader"
check_in faults_0199 "SELECT count(*) FROM pg_indexes WHERE indexname = 'inbound_mails_reader_fault_idx'" "1" "0199: the re-read sweep's index"
# receive_progress (R10): a received mail keeps what a run learned; a held one may not, and the hold clears it.
sql_in faults_0199 <<<"$M196 VALUES ('c4000000-0000-4000-8000-000000000196', $A196, 'received', repeat('4', 64), 1, 'b', 'clean', now(), now(), now() + interval '30 days', NULL, NULL, NULL, '{}', NULL, NULL, 'org/org_0199_a/project/a0000000-0000-4000-8000-000000000196/_inbound-mail/c4000000-0000-4000-8000-000000000196/raw.eml');"
sql_in faults_0199 <<<"UPDATE inbound_mails SET receive_progress = '{\"scans\": {}}' WHERE delivery_key = repeat('4', 64);"
check_in faults_0199 "SELECT jsonb_typeof(receive_progress) FROM inbound_mails WHERE delivery_key = repeat('4', 64)" "object" "0199: a received mail keeps what a run learned"
refused_in faults_0199 "UPDATE inbound_mails SET receive_progress = '[]' WHERE delivery_key = repeat('4', 64)" "inbound_mails_receive_progress_received" "progress that is not an object"
refused_in faults_0199 "UPDATE inbound_mails SET status = 'waiting', sender_address = 'x@stranger.example', sender_trust = 'external_unverified', sender_reason = 'dkim_none', sender_class = 'external', expires_at = received_at + interval '14 days' WHERE delivery_key = repeat('4', 64)" "inbound_mails_receive_progress_received" "a held mail that still carries a run's progress (it names the sender)"
sql_in faults_0199 <<<"UPDATE inbound_mails SET status = 'waiting', sender_address = 'x@stranger.example', sender_trust = 'external_unverified', sender_reason = 'dkim_none', sender_class = 'external', expires_at = received_at + interval '14 days', receive_progress = NULL WHERE delivery_key = repeat('4', 64);"
check_in faults_0199 "SELECT status FROM inbound_mails WHERE delivery_key = repeat('4', 64)" "waiting" "0199: the hold clears the progress"
# An unchecked sender's mail is classed `external` for want of a member, but may be a member's:
# its expired part keeps a member's restore (0197's `inbound_mail_decisions_external_expiry_final` exempts it).
sql_in faults_0199 <<SQL || { echo "MIGRATION ASSERTION FAILED on faults_0199: an unchecked sender's expired mail could not be restored" >&2; exit 1; }
BEGIN;
INSERT INTO inbound_mail_parts (id, organization_id, project_id, mail_id, position, kind, filename, content_type, size_bytes, sha256, storage_key, scan_status, scanned_at, risk_flags)
SELECT 'c1100000-0000-4000-8000-000000000196', organization_id, project_id, id, 0, 'message', NULL, 'text/plain', 10, repeat('a', 64), NULL, 'not_applicable', NULL, '{}'::text[]
  FROM inbound_mails WHERE delivery_key = repeat('1', 64);
UPDATE inbound_mail_parts SET state = 'expired', ended_at = now() WHERE id = 'c1100000-0000-4000-8000-000000000196';
INSERT INTO inbound_mail_decisions (organization_id, project_id, mail_id, part_id, action, decided_by, via, folder_path, file_name, thread_action, message_text, screening_release, acknowledged_sender, acknowledged_risk)
SELECT organization_id, project_id, mail_id, id, 'restore', '$U196', 'app', NULL, NULL, NULL, NULL, false, false, false
  FROM inbound_mail_parts WHERE id = 'c1100000-0000-4000-8000-000000000196';
ROLLBACK;
SQL
# Down: refused while a mail carries the flag; clean once none does; 0199 applies again.
apply_in faults_0199 0199_receive_faults.sql
refused_in faults_0199 "$(cat migrations/0199_receive_faults.down.sql)" "reverse 0199 refused" "the down while a mail carries sender_unchecked"
sql_in faults_0199 <<<"DELETE FROM inbound_mails WHERE 'sender_unchecked' = ANY (sender_flags);"
apply_in faults_0199 0199_receive_faults.down.sql
check_in faults_0199 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'inbound_mails' AND column_name IN ('reader_fault_at', 'receive_progress')" "0" "0199 down drops reader_fault_at and receive_progress"
refused_in faults_0199 "INSERT INTO inbound_mails (organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket, raw_scan_status, raw_scanned_at, expires_at, sender_address, sender_trust, sender_reason, sender_flags, sender_class) VALUES ($A196, 'waiting', repeat('4', 64), 1, 'b', 'clean', now(), now() + interval '30 days', 'anna@buero.at', 'external_verified', 'dkim_pass', '{sender_unchecked}', 'external')" "inbound_mails_sender_flags_known" "the flag once 0199 is reverted"
apply_in faults_0199 0199_receive_faults.sql
check_in faults_0199 "SELECT count(*) FROM pg_constraint WHERE conname IN ('inbound_mails_sender_unchecked_not_direct', 'inbound_mails_sender_unchecked_full_window', 'inbound_mails_reader_fault_held', 'inbound_mails_receive_progress_received')" "4" "0199 applies again after its down"
echo "==> 0199 receive faults and its down migration verified"
