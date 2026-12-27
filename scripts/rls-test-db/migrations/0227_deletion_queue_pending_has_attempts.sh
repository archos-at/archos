# shellcheck shell=bash
# 0227: a `pending` deletion always has an attempt left (ADR-0179). The purger
# claims a row only below its cap of ten, so a `pending` row at the cap waits
# for ever; the purger used to repair one on every tick (`reofferExhausted`).
# The migration repairs the rows from before it once, as that did, and adds the
# CHECK NOT VALID; a row in any other status keeps its attempts. The down
# removes the constraint, and 0227 applies again over a row stranded meanwhile.
# `deletion-queue.spec.ts` holds the definition below to `DELETION_MAX_ATTEMPTS`.
echo "==> verifying 0227 pending deletions keep an attempt and its down migration on dq_0227"
migrate_before dq_0227 0227_deletion_queue_pending_has_attempts
DQ_0227="INSERT INTO deletion_queue (entity_type, entity_id, display_name, organization_id, requested_by, purge_after, status, attempts) VALUES ('folder'"
DQ_0227_REST="'Ordner', 'org_0227', 'user_0227', now()"
STATE_0227="SELECT string_agg(entity_id || '=' || status || '/' || attempts, ',' ORDER BY entity_id) FROM deletion_queue"
sql_in dq_0227 <<SQL
$DQ_0227, 'f-a-stranded', $DQ_0227_REST, 'pending', 11);
$DQ_0227, 'f-b-waiting', $DQ_0227_REST, 'pending', 3);
$DQ_0227, 'f-c-failed', $DQ_0227_REST, 'failed', 10);
$DQ_0227, 'f-d-retried', $DQ_0227_REST, 'purging', 11);
SQL
apply_in dq_0227 0227_deletion_queue_pending_has_attempts.sql
check_in dq_0227 "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'deletion_queue_pending_has_attempts'" "CHECK (((status <> 'pending'::text) OR (attempts < 10))) NOT VALID" "0227: a pending row is below the attempt cap"
check_in dq_0227 "$STATE_0227" "f-a-stranded=pending/9,f-b-waiting=pending/3,f-c-failed=failed/10,f-d-retried=purging/11" "0227 gives a stranded row its last attempt back and touches no other"
refused_in dq_0227 "$DQ_0227, 'f-e-new', $DQ_0227_REST, 'pending', 10)" "deletion_queue_pending_has_attempts" "a pending row inserted at the cap"
refused_in dq_0227 "UPDATE deletion_queue SET attempts = attempts + 1 WHERE entity_id = 'f-a-stranded'" "deletion_queue_pending_has_attempts" "a pending row counted up to the cap"
refused_in dq_0227 "UPDATE deletion_queue SET status = 'pending' WHERE entity_id = 'f-d-retried'" "deletion_queue_pending_has_attempts" "a claim at the cap released as pending"
sql_in dq_0227 <<SQL
UPDATE deletion_queue SET status = 'purging', attempts = attempts + 1 WHERE entity_id = 'f-a-stranded';
UPDATE deletion_queue SET status = 'failed' WHERE entity_id IN ('f-a-stranded', 'f-d-retried');
UPDATE deletion_queue SET status = 'pending', attempts = 0 WHERE entity_id = 'f-d-retried';
SQL
check_in dq_0227 "$STATE_0227" "f-a-stranded=failed/10,f-b-waiting=pending/3,f-c-failed=failed/10,f-d-retried=pending/0" "0227 takes the last claim, its failure, and a hand-over that starts the attempts again"
apply_in dq_0227 0227_deletion_queue_pending_has_attempts.down.sql
check_in dq_0227 "SELECT count(*) FROM pg_constraint WHERE conname = 'deletion_queue_pending_has_attempts'" "0" "0227 down removes the constraint"
sql_in dq_0227 <<SQL
UPDATE deletion_queue SET status = 'pending', attempts = 12 WHERE entity_id = 'f-c-failed';
SQL
apply_in dq_0227 0227_deletion_queue_pending_has_attempts.sql
check_in dq_0227 "SELECT status || '/' || attempts FROM deletion_queue WHERE entity_id = 'f-c-failed'" "pending/9" "0227 applies again after its down, repairing a row stranded meanwhile"
echo "==> 0227 pending deletions keep an attempt and its down migration verified"
