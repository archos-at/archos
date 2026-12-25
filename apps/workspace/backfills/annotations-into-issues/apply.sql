-- drop after release 2027-W12: 0374 (app database). Every Anmerkung of before gets its issue, and every reply its row on
-- the issue. The triggers of 0374 write them, as they do for an Anmerkung set today, so this names only which issue.
-- Idempotent. Nothing on an annotation changes but `issue_id` and `carried_on`.
--
-- Not registered yet: backfill.json counts. It becomes `"kind": "sql"` with dry-run.sql and this file once a trial on a
-- copy came out at 0 differences.

BEGIN;

-- A plan carried on while this runs would leave its two places on two issues, a reply deleted meanwhile
-- would stay on its issue. Reading goes on, writing waits. The documents are what an issue is at home on. Whoever holds
-- one of the three and wants another goes first: this lets go of all before Postgres looks for a deadlock
-- (deadlock_timeout, 1 s), and tries again.
DO $$
DECLARE
  limit_of_the_session text := current_setting('lock_timeout');
BEGIN
  LOOP
    BEGIN
      SET LOCAL lock_timeout = '500ms';
      LOCK TABLE document_annotation_replies, document_annotations IN SHARE ROW EXCLUSIVE MODE;
      PERFORM 1 FROM documents d WHERE EXISTS (SELECT 1 FROM document_annotations a WHERE a.document_id = d.id) FOR KEY SHARE;
      PERFORM set_config('lock_timeout', limit_of_the_session, true);
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM pg_sleep(0.5);
    END;
  END LOOP;
END $$;

-- An Anmerkung that is nobody's earlier place is an issue of its own. One that was closed because its plan was carried
-- on is an earlier place; one that was opened again since stands for itself.
UPDATE document_annotations a
   SET issue_id = a.id
 WHERE a.issue_id IS NULL
   AND a.kind <> 'change' AND a.shape NOT IN ('line', 'path', 'polygon')
   AND NOT (
     a.status IN ('resolved', 'dismissed')
     AND EXISTS (
       SELECT 1 FROM document_annotations later
        WHERE later.carried_from_id = a.id AND later.organization_id = a.organization_id AND NOT later.carry_undone));

-- From the newest plan back to the first, one step at a time.
DO $$
BEGIN
  LOOP
    UPDATE document_annotations a
       SET issue_id = later.issue_id, carried_on = true
      FROM document_annotations later
     WHERE later.carried_from_id = a.id AND later.organization_id = a.organization_id AND NOT later.carry_undone
       AND later.issue_id IS NOT NULL
       AND a.issue_id IS NULL
       AND a.kind <> 'change' AND a.shape NOT IN ('line', 'path', 'polygon');
    EXIT WHEN NOT FOUND;
  END LOOP;
END $$;

INSERT INTO project_issue_replies (
  id, organization_id, issue_id, annotation_id, by_agent, body, created_by, created_at, mentions, addresses_agent,
  edited_at, source_comment_guid, import_id, imported_by, source_author, source_date)
SELECT
  r.id, r.organization_id, a.issue_id, r.annotation_id, r.author_kind <> 'person', r.body, r.created_by, r.created_at,
  r.mentions, r.addresses_agent, r.edited_at, r.source_comment_guid, r.import_id, r.imported_by, r.source_author,
  r.source_date
  FROM document_annotation_replies r
  JOIN document_annotations a ON a.id = r.annotation_id AND a.organization_id = r.organization_id
ON CONFLICT (id) DO NOTHING;

UPDATE project_issue_replies r
   SET issue_id = a.issue_id
  FROM document_annotations a
 WHERE a.id = r.annotation_id AND a.organization_id = r.organization_id AND r.issue_id IS DISTINCT FROM a.issue_id;

COMMIT;
