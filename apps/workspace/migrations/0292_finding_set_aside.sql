-- 0292: a finding set aside with its reason, and not raised again (see
-- docs/architecture/plan-checks.md, "Set aside, not raised again").
--
-- Setting a finding aside closes it as `dismissed` with a reason. Who set it
-- aside and when are the close every mark already records (`closed_by`,
-- `closed_at`, held complete by document_annotations_closing_complete), so the
-- reason is the only new fact, and it depends on the mark alone: two columns
-- here, no table. Undoing it reopens the mark, and the CHECK below makes the
-- undo clear the reason with it.
--
-- `finding_subject`: what a finding is about (a room number, a schedule row),
-- one part of the match key a later check compares with (set-aside-match.ts).
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "set_aside_reason" text,
  ADD COLUMN IF NOT EXISTS "set_aside_note" text,
  ADD COLUMN IF NOT EXISTS "finding_subject" text;
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_reason_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_set_aside_reason_known"
  CHECK ("set_aside_reason" IS NULL OR "set_aside_reason" IN ('intended', 'agreed_with_client', 'not_relevant'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_closes_a_finding";
--> statement-breakpoint
-- Only a finding is set aside, and only while it is closed as dismissed.
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_set_aside_closes_a_finding"
  CHECK ("set_aside_reason" IS NULL OR ("status" = 'dismissed' AND "finding" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_note_with_reason";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_set_aside_note_with_reason"
  CHECK ("set_aside_note" IS NULL OR ("set_aside_reason" IS NOT NULL AND char_length(btrim("set_aside_note")) BETWEEN 1 AND 200));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_subject_on_a_finding";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_subject_on_a_finding"
  CHECK ("finding_subject" IS NULL OR ("finding" IS NOT NULL AND char_length(btrim("finding_subject")) BETWEEN 1 AND 120));
--> statement-breakpoint
-- What a later check reads before it raises a finding on a document or its next revision.
CREATE INDEX IF NOT EXISTS "idx_document_annotations_set_aside"
  ON "document_annotations" ("organization_id", "document_id")
  WHERE "set_aside_reason" IS NOT NULL;
--> statement-breakpoint
-- A plan check that met a finding set aside earlier and did not raise it again.
-- Written when a finding is held back on a file of a running check; the check's
-- page lists them. The reason and who set it aside are read from the mark,
-- never copied.
CREATE TABLE IF NOT EXISTS "plan_check_not_raised" (
  "check_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "annotation_id" uuid NOT NULL,
  CONSTRAINT plan_check_not_raised_pkey PRIMARY KEY ("check_id", "annotation_id"),
  CONSTRAINT plan_check_not_raised_check_fkey
    FOREIGN KEY ("check_id", "organization_id")
    REFERENCES "plan_checks" ("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT plan_check_not_raised_annotation_fkey
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE CASCADE
);
--> statement-breakpoint
SELECT grid_secure_table('plan_check_not_raised', 'organization_id = grid_current_org()');
