-- 0374: an Anmerkung is an issue with a place on a document.
--
-- Until now a row of `document_annotations` was both: the spot on a sheet, and what somebody has to settle there with
-- its person, its date, its state and its thread. `project_issues` holds the same for what stands on no document. From
-- here on `project_issues` holds the matter of both, and an annotation is a place of its issue:
--
-- - An issue has one home, a project or a document. Its readers are the readers of its home, so the policy of an issue
--   at home on a document asks for that document, as the policy of an annotation does.
-- - `issue_id` is empty for a measurement and for a change a comparison found. Nobody settles those; they keep their
--   words, their state and their replies on the annotation.
-- - A plan carried to a new file takes its issue along: the new annotation is the issue's place, the issue's home moves
--   there, and the old annotation is `carried_on`. Its own words and state then are what it said that day, never the
--   state of the issue: who reads the old plan alone does not read what is written on the new one.
-- - A reply names the place it was written at, and who reads that place reads it: the issue may be at home on a newer
--   plan by then, which they may not open.
--
-- The release before writes to `document_annotations` while this one rolls out, and this one still does. So the two are
-- kept in step by triggers, whichever build writes, and the views `annotation_items` and `annotation_item_replies` read
-- the issue where there is one and the annotation where there is none yet. This migration copies no existing row:
-- backfills/annotations-into-issues does, after a trial on a copy.
--
-- The functions run as their owner: a trigger that sees less than the row it follows would lose it. Each names the
-- organization in its queries.
--
-- Locks: ACCESS EXCLUSIVE on `project_issues`, `project_issue_replies` and `document_annotations` for catalogue changes
-- and the checks' scan; no rewrite. The new keys take SHARE ROW EXCLUSIVE on `documents`.
ALTER TABLE "project_issues"
  ALTER COLUMN "project_id" DROP NOT NULL,
  ALTER COLUMN "number" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "home_document_id" uuid,
  ADD COLUMN IF NOT EXISTS "kind" text,
  ADD COLUMN IF NOT EXISTS "title" text,
  ADD COLUMN IF NOT EXISTS "mentions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "basis" text,
  ADD COLUMN IF NOT EXISTS "finding" text,
  ADD COLUMN IF NOT EXISTS "finding_group_id" uuid,
  ADD COLUMN IF NOT EXISTS "finding_subject" text,
  ADD COLUMN IF NOT EXISTS "set_aside_reason" text,
  ADD COLUMN IF NOT EXISTS "set_aside_note" text,
  ADD COLUMN IF NOT EXISTS "author_kind" text DEFAULT 'person' NOT NULL,
  ADD COLUMN IF NOT EXISTS "accepted_by" text,
  ADD COLUMN IF NOT EXISTS "accepted_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "delegated_by" text,
  ADD COLUMN IF NOT EXISTS "delegated_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "done_by" text,
  ADD COLUMN IF NOT EXISTS "done_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "done_how" text,
  ADD COLUMN IF NOT EXISTS "done_in" text,
  ADD COLUMN IF NOT EXISTS "sent_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "source_author" text,
  ADD COLUMN IF NOT EXISTS "source_date" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "source_words" jsonb;
--> statement-breakpoint
ALTER TABLE "project_issues"
  DROP CONSTRAINT IF EXISTS "project_issues_one_home",
  DROP CONSTRAINT IF EXISTS "project_issues_numbered_in_its_project",
  DROP CONSTRAINT IF EXISTS "project_issues_status_known",
  DROP CONSTRAINT IF EXISTS "project_issues_closing_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_kind_known",
  DROP CONSTRAINT IF EXISTS "project_issues_kind_on_a_document",
  DROP CONSTRAINT IF EXISTS "project_issues_author_known",
  DROP CONSTRAINT IF EXISTS "project_issues_only_agent_proposes",
  DROP CONSTRAINT IF EXISTS "project_issues_agent_needs_a_person",
  DROP CONSTRAINT IF EXISTS "project_issues_acceptance_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_delegation_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_delegated_while_open",
  DROP CONSTRAINT IF EXISTS "project_issues_done_complete",
  DROP CONSTRAINT IF EXISTS "project_issues_done_while_open",
  DROP CONSTRAINT IF EXISTS "project_issues_sent_after_done",
  DROP CONSTRAINT IF EXISTS "project_issues_finding_grouped",
  DROP CONSTRAINT IF EXISTS "project_issues_finding_known",
  DROP CONSTRAINT IF EXISTS "project_issues_subject_on_a_finding",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_reason_known",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_note_with_reason",
  DROP CONSTRAINT IF EXISTS "project_issues_done_how_known",
  DROP CONSTRAINT IF EXISTS "project_issues_done_in_bounded",
  DROP CONSTRAINT IF EXISTS "project_issues_title_length",
  DROP CONSTRAINT IF EXISTS "project_issues_basis_length",
  DROP CONSTRAINT IF EXISTS "project_issues_mentions_bounded",
  DROP CONSTRAINT IF EXISTS "project_issues_source_author_length",
  DROP CONSTRAINT IF EXISTS "project_issues_source_words_list",
  DROP CONSTRAINT IF EXISTS "project_issues_set_aside_closes_a_finding",
  DROP CONSTRAINT IF EXISTS "project_issues_home_document_fk";
--> statement-breakpoint
ALTER TABLE "project_issues"
  ADD CONSTRAINT "project_issues_one_home" CHECK (("project_id" IS NULL) <> ("home_document_id" IS NULL)),
  ADD CONSTRAINT "project_issues_numbered_in_its_project" CHECK (("project_id" IS NULL) = ("number" IS NULL)),
  ADD CONSTRAINT "project_issues_status_known" CHECK ("status" IN ('proposed', 'open', 'resolved', 'dismissed')),
  ADD CONSTRAINT "project_issues_closing_complete" CHECK (("status" IN ('resolved', 'dismissed')) = ("closed_by" IS NOT NULL) AND ("closed_by" IS NULL) = ("closed_at" IS NULL)),
  ADD CONSTRAINT "project_issues_kind_known" CHECK ("kind" IS NULL OR "kind" IN ('hint', 'question', 'defect')),
  ADD CONSTRAINT "project_issues_kind_on_a_document" CHECK ("home_document_id" IS NULL OR "kind" IS NOT NULL),
  ADD CONSTRAINT "project_issues_author_known" CHECK ("author_kind" IN ('person', 'agent', 'piloti')),
  ADD CONSTRAINT "project_issues_only_agent_proposes" CHECK ("status" <> 'proposed' OR "author_kind" <> 'person'),
  ADD CONSTRAINT "project_issues_agent_needs_a_person" CHECK ("author_kind" = 'person' OR "status" IN ('proposed', 'dismissed') OR "accepted_by" IS NOT NULL),
  ADD CONSTRAINT "project_issues_acceptance_complete" CHECK (("accepted_by" IS NULL) = ("accepted_at" IS NULL)),
  ADD CONSTRAINT "project_issues_delegation_complete" CHECK (("delegated_by" IS NULL) = ("delegated_at" IS NULL)),
  ADD CONSTRAINT "project_issues_delegated_while_open" CHECK ("delegated_by" IS NULL OR "status" = 'open'),
  ADD CONSTRAINT "project_issues_done_complete" CHECK (("done_by" IS NULL) = ("done_at" IS NULL)),
  ADD CONSTRAINT "project_issues_done_while_open" CHECK ("done_at" IS NULL OR "status" IN ('open', 'resolved')),
  ADD CONSTRAINT "project_issues_sent_after_done" CHECK ("sent_at" IS NULL OR "done_at" IS NOT NULL),
  ADD CONSTRAINT "project_issues_finding_grouped" CHECK (("finding" IS NULL) = ("finding_group_id" IS NULL)),
  ADD CONSTRAINT "project_issues_finding_known" CHECK ("finding" IS NULL OR "finding" IN ('deviation', 'undecidable', 'met', 'not_read')),
  ADD CONSTRAINT "project_issues_subject_on_a_finding" CHECK ("finding_subject" IS NULL OR ("finding" IS NOT NULL AND char_length(btrim("finding_subject")) BETWEEN 1 AND 120)),
  ADD CONSTRAINT "project_issues_set_aside_reason_known" CHECK ("set_aside_reason" IS NULL OR "set_aside_reason" IN ('intended', 'agreed_with_client', 'not_relevant')),
  ADD CONSTRAINT "project_issues_set_aside_note_with_reason" CHECK ("set_aside_note" IS NULL OR ("set_aside_reason" IS NOT NULL AND char_length(btrim("set_aside_note")) BETWEEN 1 AND 200)),
  ADD CONSTRAINT "project_issues_done_how_known" CHECK ("done_how" IS NULL OR ("done_at" IS NOT NULL AND "done_how" IN ('changed', 'no_change'))),
  ADD CONSTRAINT "project_issues_done_in_bounded" CHECK ("done_in" IS NULL OR ("done_at" IS NOT NULL AND char_length(btrim("done_in")) BETWEEN 1 AND 120)),
  ADD CONSTRAINT "project_issues_title_length" CHECK ("title" IS NULL OR char_length(btrim("title")) BETWEEN 1 AND 120),
  ADD CONSTRAINT "project_issues_basis_length" CHECK ("basis" IS NULL OR char_length("basis") BETWEEN 1 AND 300),
  ADD CONSTRAINT "project_issues_mentions_bounded" CHECK (CASE WHEN jsonb_typeof("mentions") = 'array' THEN jsonb_array_length("mentions") <= 10 ELSE false END),
  ADD CONSTRAINT "project_issues_source_author_length" CHECK ("source_author" IS NULL OR char_length("source_author") BETWEEN 1 AND 255),
  ADD CONSTRAINT "project_issues_source_words_list" CHECK ("source_words" IS NULL OR jsonb_typeof("source_words") = 'array' ),
  ADD CONSTRAINT "project_issues_set_aside_closes_a_finding" CHECK ("set_aside_reason" IS NULL OR ("status" = 'dismissed' AND "finding" IS NOT NULL)),
  ADD CONSTRAINT "project_issues_home_document_fk" FOREIGN KEY ("home_document_id") REFERENCES "documents" ("id") ON DELETE CASCADE;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issues_home_document" ON "project_issues" ("home_document_id") WHERE "home_document_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('project_issues',
  'organization_id = current_org() AND (home_document_id IS NULL OR EXISTS (SELECT 1 FROM documents d WHERE d.id = home_document_id AND d.organization_id = current_org()))');
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "issue_id" uuid,
  ADD COLUMN IF NOT EXISTS "carried_on" boolean DEFAULT false NOT NULL,
  DROP CONSTRAINT IF EXISTS "document_annotations_issue_fk",
  DROP CONSTRAINT IF EXISTS "document_annotations_nobody_settles";
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT "document_annotations_issue_fk" FOREIGN KEY ("issue_id") REFERENCES "project_issues" ("id") ON DELETE SET NULL,
  ADD CONSTRAINT "document_annotations_nobody_settles"
    CHECK ("issue_id" IS NULL OR ("kind" <> 'change' AND "shape" NOT IN ('line', 'path', 'polygon')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_document_annotations_issue" ON "document_annotations" ("issue_id") WHERE "issue_id" IS NOT NULL;
--> statement-breakpoint
-- One place an issue is at. The rest of its annotations are where it was.
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_issue_place" ON "document_annotations" ("issue_id")
  WHERE "issue_id" IS NOT NULL AND NOT "carried_on";
--> statement-breakpoint
ALTER TABLE "project_issue_replies"
  ALTER COLUMN "issue_id" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "annotation_id" uuid,
  ADD COLUMN IF NOT EXISTS "mentions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  ADD COLUMN IF NOT EXISTS "addresses_agent" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "edited_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "source_comment_guid" uuid,
  ADD COLUMN IF NOT EXISTS "import_id" uuid,
  ADD COLUMN IF NOT EXISTS "imported_by" text,
  ADD COLUMN IF NOT EXISTS "source_author" text,
  ADD COLUMN IF NOT EXISTS "source_date" timestamp with time zone,
  DROP CONSTRAINT IF EXISTS "project_issue_replies_annotation_fk",
  DROP CONSTRAINT IF EXISTS "project_issue_replies_import_fk",
  DROP CONSTRAINT IF EXISTS "project_issue_replies_somewhere";
--> statement-breakpoint
ALTER TABLE "project_issue_replies"
  ADD CONSTRAINT "project_issue_replies_annotation_fk" FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE CASCADE,
  ADD CONSTRAINT "project_issue_replies_import_fk" FOREIGN KEY ("import_id") REFERENCES "bcf_imports" ("id"),
  ADD CONSTRAINT "project_issue_replies_somewhere" CHECK ("issue_id" IS NOT NULL OR "annotation_id" IS NOT NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_project_issue_replies_annotation" ON "project_issue_replies" ("annotation_id", "created_at") WHERE "annotation_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('project_issue_replies',
  'organization_id = current_org()
   AND CASE WHEN annotation_id IS NULL
         THEN EXISTS (SELECT 1 FROM project_issues i WHERE i.id = issue_id AND i.organization_id = current_org())
         ELSE EXISTS (SELECT 1 FROM document_annotations a WHERE a.id = annotation_id AND a.organization_id = current_org()) END');
--> statement-breakpoint
-- The issue as its place says it. The date it was raised is that of the first annotation it had.
CREATE OR REPLACE FUNCTION issue_follows_annotation(issue uuid, a document_annotations) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO project_issues AS i (
    id, organization_id, home_document_id, created_at,
    body, status, assignee_user_id, due_on, kind, title, mentions, basis, finding, finding_group_id,
    finding_subject, set_aside_reason, set_aside_note, author_kind, accepted_by, accepted_at, delegated_by,
    delegated_at, done_by, done_at, done_how, done_in, sent_at, source_author, source_date, source_words,
    created_by, updated_at, closed_by, closed_at)
  VALUES (
    issue, a.organization_id, a.document_id, a.created_at,
    a.body, a.status, a.assignee_user_id, a.due_on, a.kind, a.title, a.mentions, a.basis, a.finding,
    a.finding_group_id, a.finding_subject, a.set_aside_reason, a.set_aside_note, a.author_kind, a.accepted_by,
    a.accepted_at, a.delegated_by, a.delegated_at, a.done_by, a.done_at, a.done_how, a.done_in, a.sent_at,
    a.source_author, a.source_date, a.source_words, a.created_by, a.updated_at, a.closed_by, a.closed_at)
  ON CONFLICT (id) DO UPDATE SET
    home_document_id = excluded.home_document_id,
    created_at = least(i.created_at, excluded.created_at),
    body = excluded.body, status = excluded.status, assignee_user_id = excluded.assignee_user_id,
    due_on = excluded.due_on, kind = excluded.kind, title = excluded.title, mentions = excluded.mentions,
    basis = excluded.basis, finding = excluded.finding, finding_group_id = excluded.finding_group_id,
    finding_subject = excluded.finding_subject, set_aside_reason = excluded.set_aside_reason,
    set_aside_note = excluded.set_aside_note, author_kind = excluded.author_kind,
    accepted_by = excluded.accepted_by, accepted_at = excluded.accepted_at,
    delegated_by = excluded.delegated_by, delegated_at = excluded.delegated_at, done_by = excluded.done_by,
    done_at = excluded.done_at, done_how = excluded.done_how, done_in = excluded.done_in,
    sent_at = excluded.sent_at, source_author = excluded.source_author, source_date = excluded.source_date,
    source_words = excluded.source_words, created_by = excluded.created_by, updated_at = excluded.updated_at,
    closed_by = excluded.closed_by, closed_at = excluded.closed_at
  WHERE i.organization_id = excluded.organization_id AND i.home_document_id IS NOT NULL;
END
$$;
--> statement-breakpoint
-- The place an issue is at is gone: it is back at the place it was carried on from, as that one was left, or gone too.
CREATE OR REPLACE FUNCTION issue_loses_its_place(issue uuid, org text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE document_annotations SET carried_on = false
   WHERE id = (SELECT a.id FROM document_annotations a
                WHERE a.issue_id = issue AND a.organization_id = org AND a.carried_on
                ORDER BY a.created_at DESC, a.id LIMIT 1);
  IF NOT FOUND THEN
    DELETE FROM project_issues i WHERE i.id = issue AND i.organization_id = org AND i.home_document_id IS NOT NULL;
  END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION annotation_finds_its_issue() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.kind = 'change' OR NEW.shape IN ('line', 'path', 'polygon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.carried_from_id IS NOT NULL AND NOT NEW.carry_undone THEN
      UPDATE document_annotations SET carried_on = true
       WHERE id = NEW.carried_from_id AND organization_id = NEW.organization_id
         AND issue_id IS NOT NULL AND NOT carried_on AND status IN ('resolved', 'dismissed')
      RETURNING issue_id INTO NEW.issue_id;
    END IF;
    NEW.issue_id := coalesce(NEW.issue_id, NEW.id);
    PERFORM issue_follows_annotation(NEW.issue_id, NEW);
    RETURN NEW;
  END IF;

  -- The backfill gives an annotation of before its issue.
  IF OLD.issue_id IS NULL AND NEW.issue_id IS NOT NULL THEN
    IF NEW.carried_on THEN
      UPDATE project_issues SET created_at = least(created_at, NEW.created_at)
       WHERE id = NEW.issue_id AND organization_id = NEW.organization_id;
    ELSE
      PERFORM issue_follows_annotation(NEW.issue_id, NEW);
    END IF;
    RETURN NEW;
  END IF;

  -- One matter becomes two: a carry is taken back while the issue stays with the plan it came from, or somebody opens
  -- again what the issue has left behind.
  IF NEW.issue_id = OLD.issue_id AND (
    (NEW.carry_undone AND NOT OLD.carry_undone AND NOT NEW.carried_on AND EXISTS (
      SELECT 1 FROM document_annotations a
       WHERE a.issue_id = NEW.issue_id AND a.organization_id = NEW.organization_id AND a.carried_on))
    OR (OLD.carried_on AND NEW.carried_on AND OLD.status IN ('resolved', 'dismissed') AND NEW.status IN ('proposed', 'open'))
  ) THEN
    NEW.carried_on := false;
    NEW.issue_id := CASE WHEN EXISTS (SELECT 1 FROM project_issues i WHERE i.id = NEW.id) THEN gen_random_uuid() ELSE NEW.id END;
    PERFORM issue_follows_annotation(NEW.issue_id, NEW);
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION annotation_tells_its_issue() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.issue_id IS NOT NULL AND NOT OLD.carried_on THEN
      PERFORM issue_loses_its_place(OLD.issue_id, OLD.organization_id);
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.issue_id IS DISTINCT FROM OLD.issue_id THEN
    UPDATE project_issue_replies SET issue_id = NEW.issue_id
     WHERE annotation_id = NEW.id AND organization_id = NEW.organization_id;
    IF OLD.issue_id IS NOT NULL AND NEW.issue_id IS NOT NULL AND NOT OLD.carried_on THEN
      PERFORM issue_loses_its_place(OLD.issue_id, OLD.organization_id);
    END IF;
  ELSIF NEW.issue_id IS NOT NULL AND NOT NEW.carried_on THEN
    PERFORM issue_follows_annotation(NEW.issue_id, NEW);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- Before the keys cascade: an issue at home here that was carried from another plan goes back to that one.
CREATE OR REPLACE FUNCTION document_takes_its_annotations() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM document_annotations WHERE document_id = OLD.id AND organization_id = OLD.organization_id AND issue_id IS NOT NULL;
  RETURN OLD;
END
$$;
--> statement-breakpoint
-- A reply waits for whoever moves its annotation to another issue, and they for it. The lock is the one the writer's own
-- update of the annotation takes next, so two of them never hold it at once and wait for each other.
CREATE OR REPLACE FUNCTION issue_reply_follows_annotation_reply() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM project_issue_replies WHERE id = OLD.id AND organization_id = OLD.organization_id;
    RETURN NULL;
  END IF;
  INSERT INTO project_issue_replies AS r (
    id, annotation_id, issue_id, by_agent,
    organization_id, body, created_by, created_at, mentions, addresses_agent, edited_at, source_comment_guid,
    import_id, imported_by, source_author, source_date)
  SELECT
    NEW.id, a.id, a.issue_id, NEW.author_kind <> 'person',
    NEW.organization_id, NEW.body, NEW.created_by, NEW.created_at, NEW.mentions, NEW.addresses_agent,
    NEW.edited_at, NEW.source_comment_guid, NEW.import_id, NEW.imported_by, NEW.source_author, NEW.source_date
    FROM document_annotations a WHERE a.id = NEW.annotation_id AND a.organization_id = NEW.organization_id
     FOR NO KEY UPDATE OF a
  ON CONFLICT (id) DO UPDATE SET
    by_agent = excluded.by_agent, body = excluded.body, created_by = excluded.created_by,
    created_at = excluded.created_at, mentions = excluded.mentions, addresses_agent = excluded.addresses_agent,
    edited_at = excluded.edited_at, source_comment_guid = excluded.source_comment_guid,
    import_id = excluded.import_id, imported_by = excluded.imported_by, source_author = excluded.source_author,
    source_date = excluded.source_date
  WHERE r.organization_id = excluded.organization_id AND r.annotation_id = excluded.annotation_id;
  RETURN NULL;
END
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION issue_follows_annotation(uuid, document_annotations), issue_loses_its_place(uuid, text) FROM PUBLIC;
--> statement-breakpoint
DROP TRIGGER IF EXISTS annotation_finds_its_issue ON "document_annotations";
--> statement-breakpoint
CREATE TRIGGER annotation_finds_its_issue BEFORE INSERT OR UPDATE ON "document_annotations"
  FOR EACH ROW EXECUTE FUNCTION annotation_finds_its_issue();
--> statement-breakpoint
DROP TRIGGER IF EXISTS annotation_tells_its_issue ON "document_annotations";
--> statement-breakpoint
CREATE TRIGGER annotation_tells_its_issue AFTER UPDATE OR DELETE ON "document_annotations"
  FOR EACH ROW EXECUTE FUNCTION annotation_tells_its_issue();
--> statement-breakpoint
DROP TRIGGER IF EXISTS document_takes_its_annotations ON "documents";
--> statement-breakpoint
CREATE TRIGGER document_takes_its_annotations BEFORE DELETE ON "documents"
  FOR EACH ROW EXECUTE FUNCTION document_takes_its_annotations();
--> statement-breakpoint
DROP TRIGGER IF EXISTS issue_reply_follows_annotation_reply ON "document_annotation_replies";
--> statement-breakpoint
CREATE TRIGGER issue_reply_follows_annotation_reply AFTER INSERT OR UPDATE OR DELETE ON "document_annotation_replies"
  FOR EACH ROW EXECUTE FUNCTION issue_reply_follows_annotation_reply();
--> statement-breakpoint
-- An annotation as people read it: its place, and what its issue says there. Where the issue has gone on to another
-- plan, what it said when it was carried.
CREATE OR REPLACE VIEW annotation_items WITH (security_invoker = true) AS
SELECT
  a.id, a.organization_id, a.document_id, a.version_id, a.number, a.page, a.shape, a.x, a.y, a.w, a.h, a.points,
  a.reading,
  CASE WHEN i.id IS NULL THEN a.kind ELSE i.kind END AS kind,
  CASE WHEN i.id IS NULL THEN a.body ELSE i.body END AS body,
  CASE WHEN i.id IS NULL THEN a.mentions ELSE i.mentions END AS mentions,
  CASE WHEN i.id IS NULL THEN a.basis ELSE i.basis END AS basis,
  CASE WHEN i.id IS NULL THEN a.finding ELSE i.finding END AS finding,
  CASE WHEN i.id IS NULL THEN a.finding_group_id ELSE i.finding_group_id END AS finding_group_id,
  CASE WHEN i.id IS NULL THEN a.finding_subject ELSE i.finding_subject END AS finding_subject,
  CASE WHEN i.id IS NULL THEN a.set_aside_reason ELSE i.set_aside_reason END AS set_aside_reason,
  CASE WHEN i.id IS NULL THEN a.set_aside_note ELSE i.set_aside_note END AS set_aside_note,
  CASE WHEN i.id IS NULL THEN a.author_kind ELSE i.author_kind END AS author_kind,
  CASE WHEN i.id IS NULL THEN a.status ELSE i.status END AS status,
  CASE WHEN i.id IS NULL THEN a.assignee_user_id ELSE i.assignee_user_id END AS assignee_user_id,
  CASE WHEN i.id IS NULL THEN a.due_on ELSE i.due_on END AS due_on,
  CASE WHEN i.id IS NULL THEN a.created_by ELSE i.created_by END AS created_by,
  a.created_at,
  CASE WHEN i.id IS NULL THEN a.updated_at ELSE i.updated_at END AS updated_at,
  CASE WHEN i.id IS NULL THEN a.accepted_by ELSE i.accepted_by END AS accepted_by,
  CASE WHEN i.id IS NULL THEN a.accepted_at ELSE i.accepted_at END AS accepted_at,
  CASE WHEN i.id IS NULL THEN a.closed_by ELSE i.closed_by END AS closed_by,
  CASE WHEN i.id IS NULL THEN a.closed_at ELSE i.closed_at END AS closed_at,
  CASE WHEN i.id IS NULL THEN a.delegated_by ELSE i.delegated_by END AS delegated_by,
  CASE WHEN i.id IS NULL THEN a.delegated_at ELSE i.delegated_at END AS delegated_at,
  a.carried_from_id, a.answer_message_id,
  CASE WHEN i.id IS NULL THEN a.title ELSE i.title END AS title,
  a.shared_with,
  CASE WHEN i.id IS NULL THEN a.done_by ELSE i.done_by END AS done_by,
  CASE WHEN i.id IS NULL THEN a.done_at ELSE i.done_at END AS done_at,
  CASE WHEN i.id IS NULL THEN a.done_how ELSE i.done_how END AS done_how,
  CASE WHEN i.id IS NULL THEN a.done_in ELSE i.done_in END AS done_in,
  CASE WHEN i.id IS NULL THEN a.sent_at ELSE i.sent_at END AS sent_at,
  a.change, a.found_in, a.found_at, a.carry_place, a.carry_before, a.carry_declined_to, a.carry_undone, a.anchor,
  a.passage_exact, a.passage_prefix, a.passage_suffix, a.source_topic_guid, a.import_id,
  CASE WHEN i.id IS NULL THEN a.source_author ELSE i.source_author END AS source_author,
  CASE WHEN i.id IS NULL THEN a.source_date ELSE i.source_date END AS source_date,
  CASE WHEN i.id IS NULL THEN a.source_words ELSE i.source_words END AS source_words,
  a.issue_id, a.carried_on
  FROM document_annotations a
  LEFT JOIN project_issues i ON i.id = a.issue_id AND i.organization_id = a.organization_id AND NOT a.carried_on;
--> statement-breakpoint
CREATE OR REPLACE VIEW annotation_item_replies WITH (security_invoker = true) AS
SELECT
  r.id, r.organization_id, r.annotation_id, CASE WHEN r.by_agent THEN 'agent' ELSE 'person' END AS author_kind,
  r.body, r.created_by, r.created_at, r.addresses_agent, r.mentions, r.edited_at, r.source_comment_guid,
  r.import_id, r.imported_by, r.source_author, r.source_date
  FROM project_issue_replies r WHERE r.annotation_id IS NOT NULL
UNION ALL
SELECT
  o.id, o.organization_id, o.annotation_id,
  CASE WHEN o.author_kind = 'person' THEN 'person' ELSE 'agent' END AS author_kind, o.body, o.created_by,
  o.created_at, o.addresses_agent, o.mentions, o.edited_at, o.source_comment_guid, o.import_id, o.imported_by,
  o.source_author, o.source_date
  FROM document_annotation_replies o WHERE NOT EXISTS (SELECT 1 FROM project_issue_replies r WHERE r.id = o.id);
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT SELECT ON annotation_items, annotation_item_replies TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
