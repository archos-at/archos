# shellcheck shell=bash
# Migration 0197: the sender rule (ADR-0137, amendment of 2026-11-03), and the
# DOWN.
#
# A mail whose From is a project writer and whose domain signed it is filed
# directly, as that writer (`via = 'sender'`); every other mail waits, a mail
# that only claims a writer for that writer alone. On a database of its own,
# migrated to just before 0197 and seeded with mail 0196 held, so the backfill
# runs over real rows. Every refusal 0197 promises is a violating statement
# here, named by its rule: the class needs its evidence, it is written by the
# hold and frozen after, a direct filing is the verified sender's own on a
# clean, unflagged part, a spoofed or replayed writer's mail is released only
# by that writer, an outsider's expired mail is never restored, the triggers
# bind the runtime and the platform role alike and never see another tenant.
# Then the down: refused while a direct filing exists, clean once none does.
echo "==> verifying the 0197 sender rule and its down migration on sender_0197"
migrate_before sender_0197 0197_sender_class
# W and X may write in the project, O is an office member who may not; the
# database knows none of that, only the class the receive job wrote.
W194="user_01J0MA1LUSERW00000000000W1"
X194="user_01J0MA1LUSERX00000000000X1"
O194="user_01J0MA1LUSERO00000000000O1"
P194="a0000000-0000-4000-8000-000000000194"
PB194="b0000000-0000-4000-8000-000000000194"
sql_in sender_0197 <<SQL
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES
  ('$P194', 'org_0197_a', 'Sender A', '$W194', 'proj_0197_a'),
  ('$PB194', 'org_0197_b', 'Sender B', '$W194', 'proj_0197_b');
INSERT INTO inbound_mail_addresses (id, organization_id, project_id, token, slug, created_by) VALUES
  ('aa000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', 'aaaaaaaaaaab', 'sender-a', '$W194'),
  ('ab000000-0000-4000-8000-000000000194', 'org_0197_b', '$PB194', 'bbbbbbbbbbbc', 'sender-b', '$W194');
-- Held by 0196: a member's unsigned mail and an outsider's signed one.
INSERT INTO inbound_mails (id, organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket,
                           raw_scan_status, raw_scanned_at, sender_address, sender_trust, sender_reason, sender_user_id, expires_at) VALUES
  ('10000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', 'aa000000-0000-4000-8000-000000000194', 'waiting', repeat('0', 64), 100, 'b',
   'clean', now(), 'w@buero.at', 'member_unverified', 'dkim_none', '$W194', now() + interval '30 days'),
  ('10b00000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', 'aa000000-0000-4000-8000-000000000194', 'waiting', repeat('1', 64), 100, 'b',
   'clean', now(), 'x@statik.at', 'external_verified', 'dkim_pass', NULL, now() + interval '30 days');
SQL
apply_in sender_0197 0197_sender_class.sql
check_in sender_0197 "SELECT string_agg(sender_trust || ':' || sender_class, ',' ORDER BY id) FROM inbound_mails" \
  "member_unverified:office_member,external_verified:external" "0197 classifies what 0196 held, checking nobody's write right"
check_in sender_0197 "SELECT count(*) FROM inbound_mails WHERE sender_class = 'verified_writer'" "0" "0197's backfill makes no mail a verified writer's"
AFTER_0197=$($PSQL -d sender_0197 -tAc "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conname LIKE 'inbound_mail%' OR conname LIKE 'mail_thread_entries%'")
apply_in sender_0197 0197_sender_class.sql
check_in sender_0197 "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conname LIKE 'inbound_mail%' OR conname LIKE 'mail_thread_entries%'" "$AFTER_0197" "0197 re-applied changes nothing"

V194=$'\\set VERBOSITY verbose\n'
# A mail as the webhook leaves it (`received`, its raw message staged and
# scanned), so the hold is the UPDATE that judges it, as `holdMail` does.
received194() {  # <mail id> [org] [project] [address]
  local org="${2:-org_0197_a}" project="${3:-$P194}" address="${4:-aa000000-0000-4000-8000-000000000194}"
  sql_in sender_0197 <<<"INSERT INTO inbound_mails (id, organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket, raw_storage_key, raw_scan_status, raw_scanned_at, expires_at) VALUES ('$1', '$org', '$project', '$address', 'received', md5('$1') || md5('$1'), 100, 'b', 'org/$org/project/$project/_inbound-mail/$1/raw.eml', 'clean', now(), now() + interval '30 days');"
}
# The hold of <mail>, with the verdict's columns as `<trust>, <reason>, <user>, <flags>, <automatic>, <class>`.
HOLD194="UPDATE inbound_mails SET status = 'waiting', sender_address = 'w@buero.at', (sender_trust, sender_reason, sender_user_id, sender_flags, automatic, sender_class) = "
held194() { sql_in sender_0197 <<<"$HOLD194($2) WHERE id = '$1';"; }
# A mail inserted held, as only an older build or a script would (never a verified writer's).
waiting194() {  # <mail id> <trust> <reason> <user or NULL> <class>
  sql_in sender_0197 <<<"INSERT INTO inbound_mails (id, organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket, raw_scan_status, raw_scanned_at, sender_address, sender_trust, sender_reason, sender_user_id, sender_class, expires_at) VALUES ('$1', 'org_0197_a', '$P194', 'aa000000-0000-4000-8000-000000000194', 'waiting', md5('$1') || md5('$1'), 100, 'b', 'clean', now(), 'w@buero.at', '$2', '$3', $4, '$5', now() + interval '30 days');"
}
M1="11000000-0000-4000-8000-000000000194"   # verified_writer W
M2="12000000-0000-4000-8000-000000000194"   # unverified_writer W, the signature failed
M3="13000000-0000-4000-8000-000000000194"   # unverified_writer W, a spoofed From: no signature at all
M4="14000000-0000-4000-8000-000000000194"   # office_member O
M5="15000000-0000-4000-8000-000000000194"   # external, unsigned
M6="16000000-0000-4000-8000-000000000194"   # external, signed
M7="17000000-0000-4000-8000-000000000194"   # verified_writer W, its raw message did not scan clean
M8="18000000-0000-4000-8000-000000000194"   # unverified_writer W, the member's own Bcc copy (or a recipient's replay of it)
M9="1a000000-0000-4000-8000-000000000194"   # verified_writer W, filed by the runtime role
MR="19000000-0000-4000-8000-000000000194"   # received, for the holds that must be refused
MB="1b000000-0000-4000-8000-000000000194"   # verified_writer W, in org B
received194 "$M1"; held194 "$M1" "'member_verified', 'dkim_pass', '$W194', '{}', false, 'verified_writer'"
waiting194 "$M2" member_unverified dkim_fail "'$W194'" unverified_writer
waiting194 "$M3" member_unverified dkim_none "'$W194'" unverified_writer
waiting194 "$M4" member_verified dkim_pass "'$O194'" office_member
waiting194 "$M5" external_unverified dkim_none NULL external
waiting194 "$M6" external_verified dkim_pass NULL external
received194 "$M7"; sql_in sender_0197 <<<"UPDATE inbound_mails SET raw_scan_status = 'failed' WHERE id = '$M7';"
held194 "$M7" "'member_verified', 'dkim_pass', '$W194', '{}', false, 'verified_writer'"
received194 "$M8"
# A Bcc copy is not told apart from a recipient re-sending the member's signed mail within the window: it waits for its member.
refused_in sender_0197 "${V194}$HOLD194('member_verified', 'dkim_pass', '$W194', '{not_addressed_to_project,bcc_own}', false, 'verified_writer') WHERE id = '$M8'" "inbound_mails_verified_writer_evidence" "a member's Bcc copy (or a recipient's replay of their signed mail within 24 h) as a verified writer's"
held194 "$M8" "'member_verified', 'dkim_pass', '$W194', '{not_addressed_to_project,bcc_own}', false, 'unverified_writer'"
check_in sender_0197 "SELECT sender_class FROM inbound_mails WHERE id = '$M8'" "unverified_writer" "0197: a member's own Bcc copy of their signed mail waits for that member"
received194 "$M9"; held194 "$M9" "'member_verified', 'dkim_pass', '$W194', '{}', false, 'verified_writer'"
# A subdomain's key (a newsletter service's) aligns relaxed: the label stays verified, the mail waits for its member.
MS="1c000000-0000-4000-8000-000000000194"
received194 "$MS"; held194 "$MS" "'member_verified', 'dkim_pass', '$W194', '{relaxed_alignment}', false, 'unverified_writer'"
received194 "$MR"
received194 "$MB" org_0197_b "$PB194" ab000000-0000-4000-8000-000000000194
held194 "$MB" "'member_verified', 'dkim_pass', '$W194', '{}', false, 'verified_writer'"

# The class needs its evidence.
refused_in sender_0197 "$HOLD194('member_unverified', 'dkim_fail', '$W194', '{}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer whose signature failed"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{not_addressed_to_project}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's signed mail replayed to the project (addressed to someone else)"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{stale_date}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's mail with a stale date"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{message_id_reused}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's mail whose Message-ID was used before"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{already_filed}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's mail already filed"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{}', true, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's automatic mail"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{relaxed_alignment}', false, 'verified_writer') WHERE id = '$MR'" "inbound_mails_verified_writer_evidence" "a verified writer's mail signed by a subdomain's key only (relaxed alignment)"
refused_in sender_0197 "$HOLD194('member_unverified', 'dkim_fail', '$W194', '{relaxed_alignment}', false, 'unverified_writer') WHERE id = '$MR'" "inbound_mails_relaxed_alignment_verified" "relaxed alignment on a mail no signature verified"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{trusted}', false, 'unverified_writer') WHERE id = '$MR'" "inbound_mails_sender_flags_known" "an unknown sender flag, after 0197 widened the list"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{}', false, 'external') WHERE id = '$MR'" "inbound_mails_sender_class_member" "a member's mail classed as an outsider's"
refused_in sender_0197 "$HOLD194('external_verified', 'dkim_pass', NULL, '{}', false, 'office_member') WHERE id = '$MR'" "inbound_mails_sender_class_member" "an outsider's mail classed as a member's"
refused_in sender_0197 "$HOLD194('external_verified', 'dkim_pass', NULL, '{}', false, NULL) WHERE id = '$MR'" "inbound_mails_sender_class_with_trust" "a judged mail with no class"
refused_in sender_0197 "$HOLD194('member_verified', 'dkim_pass', '$W194', '{}', false, 'nobody') WHERE id = '$MR'" "inbound_mails_sender_class_known" "an unknown class"
# Written by the hold, frozen after it.
refused_in sender_0197 "${V194}INSERT INTO inbound_mails (organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, staging_bucket, raw_scan_status, raw_scanned_at, sender_address, sender_trust, sender_reason, sender_user_id, sender_class, expires_at) VALUES ('org_0197_a', '$P194', 'aa000000-0000-4000-8000-000000000194', 'waiting', repeat('f', 64), 100, 'b', 'clean', now(), 'w@buero.at', 'member_verified', 'dkim_pass', '$W194', 'verified_writer', now() + interval '30 days')" "inbound_mails_sender_verdict_held_once" "a verified writer's mail inserted held, past the hold"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET sender_trust = 'member_verified', sender_reason = 'dkim_pass', sender_user_id = '$W194', sender_class = 'verified_writer' WHERE id = '$M5'" "inbound_mails_sender_verdict_frozen" "an outsider's held mail rewritten into a writer's"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET sender_reason = 'dkim_pass', sender_trust = 'member_verified' WHERE id = '$M3'" "inbound_mails_sender_verdict_frozen" "a spoofed From upgraded to a signed one after the hold"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET sender_user_id = '$X194' WHERE id = '$M2'" "inbound_mails_sender_verdict_frozen" "a held mail's member swapped for another"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET sender_class = 'verified_writer' WHERE id = '$M4'" "inbound_mails_sender_verdict_frozen" "a class rewritten after the hold"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET sender_flags = '{}' WHERE id = '$M8'" "inbound_mails_sender_verdict_frozen" "a held mail's flags rewritten"
refused_in sender_0197 "${V194}UPDATE inbound_mails SET status = 'received', raw_storage_key = 'org/org_0197_a/project/$P194/_inbound-mail/$M5/raw.eml' WHERE id = '$M5'" "inbound_mails_sender_verdict_held_once" "a held mail sent back to be judged again"

# Parts: each mail's text, and on M1 a clean attachment and one with a macro.
sql_in sender_0197 <<SQL
INSERT INTO inbound_mail_parts (id, organization_id, project_id, mail_id, position, kind, filename, content_type, size_bytes, sha256, storage_key, scan_status, scanned_at, risk_flags)
SELECT ('2' || substr(m.id::text, 2))::uuid, m.organization_id, m.project_id, m.id, 0, 'message', NULL, 'text/plain', 10, repeat('a', 64), NULL, 'not_applicable', NULL, '{}'::text[]
  FROM inbound_mails m WHERE m.status = 'waiting' AND m.id::text LIKE '1%000000-0000-4000-8000-000000000194';
INSERT INTO inbound_mail_parts (id, organization_id, project_id, mail_id, position, kind, filename, content_type, size_bytes, sha256, storage_key, scan_status, scanned_at, risk_flags) VALUES
  ('3a000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', '$M1', 1, 'attachment', 'S-101.pdf', 'application/pdf', 10, repeat('b', 64),
   'org/org_0197_a/project/$P194/_inbound-mail/$M1/1', 'clean', now(), '{}'),
  ('3b000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', '$M1', 2, 'attachment', 'R.docm', 'application/msword', 10, repeat('c', 64),
   'org/org_0197_a/project/$P194/_inbound-mail/$M1/2', 'clean', now(), '{macro}'),
  ('3c000000-0000-4000-8000-000000000194', 'org_0197_b', '$PB194', '$MB', 1, 'attachment', 'B.pdf', 'application/pdf', 10, repeat('d', 64),
   'org/org_0197_b/project/$PB194/_inbound-mail/$MB/1', 'clean', now(), '{}');
INSERT INTO mail_threads (id, organization_id, project_id, document_id, base_subject, locale, created_by) VALUES
  ('e0000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', NULL, 'Statik', 'de', '$W194');
INSERT INTO mail_thread_follows (id, organization_id, project_id, thread_id, user_id, expires_at) VALUES
  ('f0000000-0000-4000-8000-000000000194', 'org_0197_a', '$P194', 'e0000000-0000-4000-8000-000000000194', '$X194', now() + interval '60 days');
SQL
T1="21000000-0000-4000-8000-000000000194"; T2="22000000-0000-4000-8000-000000000194"; T3="23000000-0000-4000-8000-000000000194"
T4="24000000-0000-4000-8000-000000000194"; T5="25000000-0000-4000-8000-000000000194"; T6="26000000-0000-4000-8000-000000000194"
T7="27000000-0000-4000-8000-000000000194"; A1="3a000000-0000-4000-8000-000000000194"; AM="3b000000-0000-4000-8000-000000000194"
check_in sender_0197 "SELECT count(*) FROM inbound_mail_parts" "15" "0197: every held mail has its text (MR is not held, the older outsider's has none), M1 two attachments, MB one"
DEC194="INSERT INTO inbound_mail_decisions (id, organization_id, project_id, mail_id, part_id, action, decided_by, via, folder_path, file_name, thread_action, message_text, screening_release, acknowledged_sender, acknowledged_risk) VALUES"
# A text filed as a new thread, an attachment filed into the root, a dismissal and a restore.
text194() { echo "$DEC194 (${6:-gen_random_uuid()}, 'org_0197_a', '$P194', '$1', '$2', 'file', '$3', '$4', '', 'Verlauf', 'create', 'full', false, $5, false)"; }
file194() { echo "$DEC194 (${7:-gen_random_uuid()}, 'org_0197_a', '$P194', '$1', '$2', 'file', '$3', '$4', '', 'S-101.pdf', NULL, NULL, ${6:-false}, $5, false)"; }
act194() { echo "$DEC194 (gen_random_uuid(), 'org_0197_a', '$P194', '$1', '$2', '$3', '$4', '$5', NULL, NULL, NULL, NULL, false, false, false)"; }
OWN194="inbound_mail_decisions_sender_files_own_verified_mail"
CLAIMED194="inbound_mail_decisions_claimed_sender_releases"

# Class 1: the verified writer's own clean parts are filed without a click, as them.
sql_in sender_0197 <<<"$(text194 "$M1" "$T1" "$W194" sender false "'d1000000-0000-4000-8000-000000000194'");"
sql_in sender_0197 <<<"$(file194 "$M1" "$A1" "$W194" sender false false "'d2000000-0000-4000-8000-000000000194'");"
sql_in sender_0197 <<<"UPDATE inbound_mail_parts SET state = 'filing', decision_id = 'd2000000-0000-4000-8000-000000000194', claim_expires_at = now() + interval '5 minutes' WHERE id = '$A1';"
check_in sender_0197 "SELECT d.via || ':' || d.decided_by FROM inbound_mail_parts p JOIN inbound_mail_decisions d ON d.id = p.decision_id WHERE p.id = '$A1'" "sender:$W194" "0197: a verified writer's attachment is claimed on their own direct decision"
refused_in sender_0197 "${V194}$(file194 "$M1" "$A1" "$X194" sender false)" "$OWN194" "a direct filing of a verified writer's mail by another writer"
refused_in sender_0197 "${V194}$(text194 "$M2" "$T2" "$W194" sender false)" "$OWN194" "a direct filing of a mail whose signature failed"
refused_in sender_0197 "${V194}$(text194 "$M3" "$T3" "$W194" sender false)" "$OWN194" "a direct filing of a spoofed From of a real member, by that member's id"
refused_in sender_0197 "${V194}$(text194 "$M4" "$T4" "$O194" sender false)" "$OWN194" "a direct filing by an office member without write rights"
refused_in sender_0197 "${V194}$(text194 "$M5" "$T5" "$W194" sender false)" "$OWN194" "a direct filing of an outsider's unsigned mail"
refused_in sender_0197 "${V194}$(text194 "$M6" "$T6" "$W194" sender false)" "$OWN194" "a direct filing of an outsider's signed mail"
refused_in sender_0197 "${V194}$(file194 "$M1" "$AM" "$W194" sender false)" "$OWN194" "a direct filing of a part with a macro"
refused_in sender_0197 "${V194}$(text194 "$M7" "$T7" "$W194" sender false)" "$OWN194" "a direct filing of a mail whose raw message did not scan clean"
refused_in sender_0197 "${V194}$(text194 "$M8" "28000000-0000-4000-8000-000000000194" "$W194" sender false)" "$OWN194" "a direct filing of a member's Bcc copy, which a recipient's replay looks like"
refused_in sender_0197 "${V194}$(text194 "$MS" "2c000000-0000-4000-8000-000000000194" "$W194" sender false)" "$OWN194" "a direct filing of a mail a subdomain's key signed"
refused_in sender_0197 "${V194}$(text194 "$M1" "$T1" "system:inbound_mail" sender false)" "$OWN194" "a direct filing by a system actor"
refused_in sender_0197 "$(act194 "$M1" "$A1" dismiss "$W194" sender)" "inbound_mail_decisions_sender_files_clean" "a direct dismissal"
refused_in sender_0197 "$(file194 "$M1" "$A1" "$W194" sender false true)" "inbound_mail_decisions_sender_files_clean" "a direct filing that releases the name check"
refused_in sender_0197 "$DEC194 (gen_random_uuid(), 'org_0197_a', '$P194', '$M1', '$A1', 'file', '$W194', 'sender', '', 'S-101.pdf', NULL, NULL, false, false, true)" "inbound_mail_decisions_sender_files_clean" "a direct filing that accepts a risk"
# A part flagged after its sender's decision is not claimed on it.
sql_in sender_0197 <<<"UPDATE inbound_mail_parts SET content_findings = '{iban}' WHERE id = '$T1';"
refused_in sender_0197 "${V194}UPDATE inbound_mail_parts SET state = 'filing', decision_id = 'd1000000-0000-4000-8000-000000000194', claim_expires_at = now() + interval '5 minutes' WHERE id = '$T1'" "inbound_mail_parts_sender_files_clean" "a text claimed on its sender's decision after the content check found something"

# Class 2: only the member a mail claims releases it, saying they sent it.
refused_in sender_0197 "${V194}$(text194 "$M3" "$T3" "$X194" app true)" "$CLAIMED194" "another writer filing a spoofed From of a member, even acknowledging the sender"
refused_in sender_0197 "${V194}$(text194 "$M2" "$T2" "$W194" app false)" "$CLAIMED194" "the member filing their unverified mail without saying they sent it"
refused_in sender_0197 "${V194}$DEC194 (gen_random_uuid(), 'org_0197_a', '$P194', '$M2', '$T2', 'file', '$X194', 'follow', NULL, NULL, 'append', 'full', false, false, false)" "$CLAIMED194" "a follower appending a mail that claims another member"
refused_in sender_0197 "${V194}$(text194 "$M2" "$T2" "$W194" agent_proposal false)" "$CLAIMED194" "an agent's card filing a member's unverified mail"
sql_in sender_0197 <<<"$(text194 "$M2" "$T2" "$W194" app true);"
sql_in sender_0197 <<<"$(act194 "$M3" "$T3" dismiss "$X194" app); UPDATE inbound_mail_parts SET state = 'dismissed', ended_at = now() WHERE id = '$T3';"
refused_in sender_0197 "${V194}$(act194 "$M3" "$T3" restore "$X194" app)" "$CLAIMED194" "another writer restoring a dismissed spoof of a member"
sql_in sender_0197 <<<"$(act194 "$M3" "$T3" restore "$W194" app);"
check_in sender_0197 "SELECT string_agg(action || ':' || CASE decided_by WHEN '$W194' THEN 'W' ELSE 'X' END || ':' || acknowledged_sender, ',' ORDER BY action) FROM inbound_mail_decisions WHERE mail_id IN ('$M2', '$M3')" \
  "dismiss:X:false,file:W:true,restore:W:false" "0197: the member releases their own mail, any writer dismisses a spoof, and the member restores it"

# Classes 3 and 4: any writer, as before; an outsider's expired mail is not restored.
sql_in sender_0197 <<<"$(text194 "$M4" "$T4" "$X194" app false); $(text194 "$M5" "$T5" "$X194" app false);"
sql_in sender_0197 <<<"$(act194 "$M5" "$T5" dismiss "$X194" app); UPDATE inbound_mail_parts SET state = 'dismissed', ended_at = now() WHERE id = '$T5';"
sql_in sender_0197 <<<"$(act194 "$M5" "$T5" restore "$X194" app);"
sql_in sender_0197 <<<"UPDATE inbound_mail_parts SET state = 'expired', ended_at = now() WHERE id = '$T6';"
refused_in sender_0197 "${V194}$(act194 "$M6" "$T6" restore "$X194" app)" "inbound_mail_decisions_external_expiry_final" "an outsider's expired mail restored"
refused_in sender_0197 "UPDATE inbound_mail_parts SET state = 'filed', filed_at = now() WHERE id = '$T4'" "inbound_mail_parts_decision_iff_filing" "an office member's mail filed without a decision"

# A filed message says who filed it and how; a sender's filing names a signed sender.
ENTRY194="INSERT INTO mail_thread_entries (organization_id, project_id, thread_id, source, inbound_mail_id, sent_at, received_at, heading, sender_trust, filed_by, filed_via) VALUES ('org_0197_a', '$P194', 'e0000000-0000-4000-8000-000000000194', 'inbound'"
refused_in sender_0197 "$ENTRY194, '$M2', now(), now(), 'h1', 'member_unverified', '$W194', 'sender')" "mail_thread_entries_sender_filing_verified" "an entry filed by its sender whose signature failed"
sql_in sender_0197 <<<"$ENTRY194, '$M1', now(), now(), 'h2', 'member_verified', '$W194', 'sender');"

# Tenancy: the composite key, the runtime role's row-level security, and the platform role.
refused_in sender_0197 "$DEC194 (gen_random_uuid(), 'org_0197_a', '$P194', '$MB', '3c000000-0000-4000-8000-000000000194', 'file', '$W194', 'sender', '', 'B.pdf', NULL, NULL, false, false, false)" "inbound_mail_decisions_part_fkey" "a direct filing in one organization naming another's part"
rename_rls_roles
RW194=$(runtime_in sender_0197 -qtA \
  -c "SET grid.organization_id = 'org_0197_a'" \
  -c "INSERT INTO inbound_mail_decisions (organization_id, project_id, mail_id, part_id, action, decided_by, via, folder_path, file_name) VALUES ('org_0197_b', '$PB194', '$MB', '3c000000-0000-4000-8000-000000000194', 'file', '$W194', 'sender', '', 'B.pdf')" 2>&1 || true)
if ! grep -q "row-level security" <<<"$RW194"; then
  echo "MIGRATION ASSERTION FAILED on sender_0197: the runtime role in org_0197_a filed directly into org_0197_b ($RW194)" >&2
  exit 1
fi
runtime_in sender_0197 -qtA -v ON_ERROR_STOP=1 \
  -c "SET grid.organization_id = 'org_0197_a'" \
  -c "INSERT INTO inbound_mail_decisions (organization_id, project_id, mail_id, part_id, action, decided_by, via, folder_path, file_name) VALUES ('org_0197_a', '$P194', '$M9', '2a000000-0000-4000-8000-000000000194', 'file', '$W194', 'sender', '', 'Notiz')" >/dev/null 2>&1 && {
  echo "MIGRATION ASSERTION FAILED on sender_0197: a text decision without its thread was accepted" >&2
  exit 1
}
runtime_in sender_0197 -qtA -v ON_ERROR_STOP=1 \
  -c "SET grid.organization_id = 'org_0197_a'" \
  -c "INSERT INTO inbound_mail_decisions (organization_id, project_id, mail_id, part_id, action, decided_by, via, folder_path, file_name, thread_action, message_text) VALUES ('org_0197_a', '$P194', '$M9', '2a000000-0000-4000-8000-000000000194', 'file', '$W194', 'sender', '', 'Notiz', 'create', 'full')" >/dev/null || {
  echo "MIGRATION ASSERTION FAILED on sender_0197: the runtime role could not file a verified writer's own mail as them" >&2
  exit 1
}
PL194=$(runtime_in sender_0197 -qtA -v ON_ERROR_STOP=1 \
  -c "\\set VERBOSITY verbose" -c "BEGIN" -c "SET LOCAL ROLE app_platform" \
  -c "$(text194 "$M2" "$T2" "$W194" sender false)" -c "COMMIT" 2>&1 || true)
if ! grep -q "$OWN194" <<<"$PL194"; then
  echo "MIGRATION ASSERTION FAILED on sender_0197: the platform role (BYPASSRLS) filed a mail whose signature failed directly ($PL194)" >&2
  exit 1
fi
restore_rls_role_names

# Down: refused while a direct filing exists; clean once the project is gone; 0197 applies again.
refused_in sender_0197 "$(cat migrations/0197_sender_class.down.sql)" "reverse 0197 refused" "the down while a direct filing exists"
check_in sender_0197 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'inbound_mails' AND column_name = 'sender_class'" "1" "the refused down dropped nothing"
sql_in sender_0197 <<<"DELETE FROM projects WHERE id IN ('$P194', '$PB194');"
apply_in sender_0197 0197_sender_class.down.sql
check_in sender_0197 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'inbound_mails' AND column_name = 'sender_class'" "0" "0197 down drops the class"
check_in sender_0197 "SELECT count(*) FROM pg_proc WHERE proname = 'inbound_mails_sender_verdict_guard'" "0" "0197 down drops the verdict guard"
check_in sender_0197 "SELECT count(*) FROM pg_proc WHERE proname = 'inbound_mail_decisions_guard' AND prosrc LIKE '%sender%'" "0" "0197 down restores 0196's decision guard"
check_in sender_0197 "SELECT count(*) FROM pg_constraint WHERE conname = 'inbound_mails_sender_flags_known' AND pg_get_constraintdef(oid) LIKE '%relaxed_alignment%'" "0" "0197 down restores 0196's flag list"
apply_in sender_0197 0197_sender_class.sql
check_in sender_0197 "SELECT string_agg(conname, ',' ORDER BY conname) FROM pg_constraint WHERE conname LIKE 'inbound_mail%' OR conname LIKE 'mail_thread_entries%'" "$AFTER_0197" "0197 applies again after its down"
echo "==> 0197 sender rule and its down migration verified"
