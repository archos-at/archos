# shellcheck shell=bash
# Migration 0374: every Anmerkung of before gets its issue from backfills/annotations-into-issues and reads afterwards
# as it did before; its down leaves the annotations as they stand and takes the issues of documents away.
echo "==> verifying the 0374 issues of annotations, their copy and the way back on sf_0374"
migrate_before sf_0374 0374_annotations_are_issues
sql_in sf_0374 <<'SQL'
INSERT INTO documents (id, organization_id, created_by, filename, collection_name)
  SELECT ('00000000-0000-4000-8000-0000000d000' || n)::uuid, 'org', 'anna', 'Index ' || n || '.pdf', 'c' FROM generate_series(1, 5) n;
UPDATE documents SET scope = 'personal', owner_user_id = 'anna' WHERE id = '00000000-0000-4000-8000-0000000d0004';
INSERT INTO document_annotations (id, organization_id, document_id, number, page, shape, x, y, points, kind, change, body, author_kind, status,
                                  created_by, assignee_user_id, due_on, closed_by, closed_at, carried_from_id, carry_undone, shared_with, created_at, updated_at)
SELECT ('00000000-0000-4000-8000-0000000a00' || id)::uuid, 'org', ('00000000-0000-4000-8000-0000000d000' || doc)::uuid, id::int, 1, shape, .1, .1,
       points::jsonb, kind, change::jsonb, body, author, status, 'anna', 'ben', '2027-01-15',
       CASE WHEN status IN ('resolved', 'dismissed') THEN 'anna' END, CASE WHEN status IN ('resolved', 'dismissed') THEN now() END,
       ('00000000-0000-4000-8000-0000000a00' || came_from)::uuid, undone, '{guest_1}', timestamptz '2026-10-01' + id::int * interval '1 day', now()
  FROM (VALUES
    ('10', 1, 'point', NULL, 'defect', NULL, 'alone', 'person', 'open', NULL, false),
    ('11', 1, 'point', NULL, 'defect', NULL, 'on the first plan', 'person', 'resolved', NULL, false),
    ('12', 2, 'point', NULL, 'defect', NULL, 'on the second plan', 'person', 'dismissed', '11', false),
    ('13', 3, 'point', NULL, 'defect', NULL, 'on the third plan', 'person', 'open', '12', false),
    ('14', 1, 'point', NULL, 'defect', NULL, 'carry taken back', 'person', 'open', NULL, false),
    ('15', 2, 'point', NULL, 'defect', NULL, 'the copy of it', 'person', 'dismissed', '14', true),
    ('16', 1, 'point', NULL, 'defect', NULL, 'opened again by hand', 'person', 'open', NULL, false),
    ('17', 2, 'point', NULL, 'defect', NULL, 'and carried on', 'person', 'open', '16', false),
    ('18', 1, 'line', '[[0.1,0.1],[0.2,0.2]]', 'hint', NULL, 'a measurement', 'person', 'open', NULL, false),
    ('19', 1, 'point', NULL, 'change', '{"a": 1}', 'a found change', 'agent', 'open', NULL, false),
    ('20', 4, 'point', NULL, 'question', NULL, 'proposed', 'agent', 'proposed', NULL, false),
    ('21', 5, 'point', NULL, 'defect', NULL, 'on a plan deleted meanwhile', 'person', 'open', NULL, false)
  ) AS seeded (id, doc, shape, points, kind, change, body, author, status, came_from, undone);
INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by)
  SELECT organization_id, id, CASE WHEN number = 10 THEN 'agent' ELSE 'person' END, 'reply to ' || body, 'ben' FROM document_annotations;
CREATE TABLE annotations_before AS SELECT to_jsonb(a) AS said FROM document_annotations a;
CREATE TABLE replies_before AS SELECT to_jsonb(r) AS said FROM document_annotation_replies r;
SQL
apply_in sf_0374 0374_annotations_are_issues.sql
apply_in sf_0374 0374_annotations_are_issues.sql   # up twice: idempotent
READS_AS_BEFORE_0374="SELECT count(*) FROM annotations_before b LEFT JOIN annotation_items i ON i.id = (b.said ->> 'id')::uuid WHERE b.said IS DISTINCT FROM to_jsonb(i) - 'issue_id' - 'carried_on'"
REPLIES_AS_BEFORE_0374="SELECT count(*) FROM replies_before b LEFT JOIN annotation_item_replies r ON r.id = (b.said ->> 'id')::uuid WHERE b.said IS DISTINCT FROM to_jsonb(r)"
check_in sf_0374 "$READS_AS_BEFORE_0374" "0" "0374: an annotation without an issue reads as before"
check_in sf_0374 "$REPLIES_AS_BEFORE_0374" "0" "0374: its replies read as before"
copy_0374() {
  PATH="$PGBIN:$PATH" APP_MIGRATION_DATABASE_URL="postgresql://$OWNER@127.0.0.1:$PORT/sf_0374" sh backfills/run-sql.sh annotations-into-issues test \
    backfills/annotations-into-issues/dry-run.sql backfills/annotations-into-issues/apply.sql
}
sql_in sf_0374 <<'SQL' &
BEGIN;
INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by)
  VALUES ('org', '00000000-0000-4000-8000-0000000a0010', 'person', 'written during the copy', 'ben');
SELECT pg_sleep(1);
COMMIT;
SQL
sql_in sf_0374 <<'SQL' &
BEGIN;
DELETE FROM document_annotation_replies WHERE body = 'reply to proposed';
DELETE FROM replies_before WHERE said ->> 'body' = 'reply to proposed';
SELECT pg_sleep(2);
COMMIT;
SQL
sql_in sf_0374 <<'SQL' &
BEGIN;
INSERT INTO document_annotations (id, organization_id, document_id, number, page, shape, x, y, kind, body, author_kind, status, created_by)
  VALUES ('00000000-0000-4000-8000-0000000a0099', 'org', '00000000-0000-4000-8000-0000000d0004', 99, 1, 'point', .1, .1, 'defect', 'imported meanwhile', 'person', 'open', 'anna');
SELECT pg_sleep(3);
INSERT INTO document_annotation_replies (organization_id, annotation_id, author_kind, body, created_by)
  VALUES ('org', '00000000-0000-4000-8000-0000000a0099', 'person', 'imported with it', 'anna');
COMMIT;
SQL
importing_0374=$!
sql_in sf_0374 <<'SQL' &
BEGIN;
DELETE FROM annotations_before WHERE said ->> 'number' = '21';
DELETE FROM replies_before WHERE said ->> 'body' = 'reply to on a plan deleted meanwhile';
SELECT 1 FROM documents WHERE id = '00000000-0000-4000-8000-0000000d0005' FOR UPDATE;
SELECT pg_sleep(4);
DELETE FROM documents WHERE id = '00000000-0000-4000-8000-0000000d0005';
COMMIT;
SQL
deleting_0374=$!
for _ in $(seq 50); do
  [ "$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U "$OWNER" -d sf_0374 -tAc "SELECT count(*) FROM pg_stat_activity WHERE datname = 'sf_0374' AND query LIKE 'SELECT pg_sleep%'")" = 4 ] && break
  sleep 0.1
done
first_0374="$(copy_0374)" || { echo "$first_0374" >&2; echo "FAIL: the copy left differences on sf_0374" >&2; exit 1; }
wait "$deleting_0374" || { echo "FAIL: deleting a plan had to give way to the copy on sf_0374" >&2; exit 1; }
wait "$importing_0374" || { echo "FAIL: an import had to give way to the copy on sf_0374" >&2; exit 1; }
wait
check_in sf_0374 "SELECT count(*) FROM project_issue_replies r JOIN document_annotations a ON a.id = r.annotation_id AND a.issue_id = r.issue_id WHERE r.body = 'imported with it'" "1" "0374: points imported during the copy are issues with their replies"
sql_in sf_0374 <<<"DELETE FROM document_annotations WHERE number = 99"
check_in sf_0374 "SELECT count(*) FROM project_issue_replies r JOIN document_annotations a ON a.id = r.annotation_id AND a.issue_id = r.issue_id WHERE r.body = 'written during the copy'" "1" "0374: a reply written during the copy is on the issue"
second_0374="$(copy_0374)" || { echo "$second_0374" >&2; echo "FAIL: the second copy left differences on sf_0374" >&2; exit 1; }
grep '"event":"backfill.done"' <<<"$first_0374"
grep -q '"event":"backfill.done".*"before":0,"written":0,"after":0' <<<"$second_0374" || { echo "$second_0374" >&2; echo "FAIL: the copy is not idempotent on sf_0374" >&2; exit 1; }
check_in sf_0374 "$READS_AS_BEFORE_0374" "0" "0374: an annotation reads the same once its issue holds it"
check_in sf_0374 "$REPLIES_AS_BEFORE_0374" "0" "0374: its replies read the same from the issue"
check_in sf_0374 "SELECT count(*) FROM annotations_before b JOIN document_annotations a ON a.id = (b.said ->> 'id')::uuid WHERE b.said IS DISTINCT FROM to_jsonb(a) - 'issue_id' - 'carried_on'" "0" "0374: the copy changes nothing on an annotation"
check_in sf_0374 "SELECT string_agg(i.body, ', ' ORDER BY i.body) FROM project_issues i" \
  "alone, and carried on, carry taken back, on the third plan, opened again by hand, proposed, the copy of it" "0374: one issue per matter, none for a measurement or a found change"
check_in sf_0374 "SELECT string_agg(a.number || CASE WHEN a.carried_on THEN ' was' ELSE ' is' END, ', ' ORDER BY a.number) FROM document_annotations a JOIN project_issues i ON i.id = a.issue_id WHERE i.body = 'on the third plan'" \
  "11 was, 12 was, 13 is" "0374: a matter carried twice is one issue with its three places"
check_in sf_0374 "SELECT created_at::date FROM project_issues WHERE body = 'on the third plan'" "2026-10-12" "0374: it was raised on the day of its first place"
sql_in sf_0374 <<<"UPDATE project_issue_replies SET issue_id = (SELECT id FROM project_issues WHERE body = 'proposed') WHERE body = 'reply to alone'"
copy_0374 >/dev/null || { echo "FAIL: the copy does not bring a reply back to the issue of its place on sf_0374" >&2; exit 1; }
check_in sf_0374 "SELECT count(*) FROM project_issue_replies WHERE issue_id IS NULL" "2" "0374: a reply where nobody settles anything has a place alone"
refused_in sf_0374 "UPDATE document_annotations SET issue_id = (SELECT id FROM project_issues LIMIT 1) WHERE number = 18" "document_annotations_nobody_settles" "0374: a measurement has no issue"
refused_in sf_0374 "UPDATE project_issues SET home_document_id = NULL WHERE body = 'alone'" "project_issues_one_home" "0374: an issue has a home"
trial_0374="$(run_pg "PATH='$PGBIN':\$PATH TRIAL_SOURCE_URL='postgresql://postgres@127.0.0.1:$PORT/sf_0374' TRIAL_RUNTIME_ROLE='$RUNTIME' bash backfills/annotations-into-issues/trial.sh" 2>&1)" ||
  { echo "$trial_0374" >&2; echo "FAIL: the trial found differences on sf_0374" >&2; exit 1; }
echo "$trial_0374" | tail -2
apply_in sf_0374 0374_annotations_are_issues.down.sql
check_in sf_0374 "SELECT count(*) FROM annotations_before b LEFT JOIN document_annotations a ON a.id = (b.said ->> 'id')::uuid WHERE b.said IS DISTINCT FROM to_jsonb(a)" "0" "0374 down: every annotation as it was"
check_in sf_0374 "SELECT count(*) FROM project_issues" "0" "0374 down: no issue of a document stays behind"
apply_in sf_0374 0374_annotations_are_issues.sql
check_in sf_0374 "SELECT count(*) FROM document_annotations WHERE issue_id IS NOT NULL" "0" "0374 up again starts over"
