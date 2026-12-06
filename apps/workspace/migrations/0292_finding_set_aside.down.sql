-- Reverse 0292. ORDER: roll the frontend back first; the newer build reads and
-- writes these columns and the table.
--
-- LOSSY: every set-aside finding stays dismissed but loses its reason and note,
-- a finding loses its subject, and a later check raises it again. A plan check
-- forgets which earlier set-aside findings it did not raise.
DROP TABLE IF EXISTS "plan_check_not_raised";
DROP INDEX IF EXISTS "idx_document_annotations_set_aside";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_subject_on_a_finding";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_note_with_reason";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_closes_a_finding";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_set_aside_reason_known";
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "finding_subject",
  DROP COLUMN IF EXISTS "set_aside_note",
  DROP COLUMN IF EXISTS "set_aside_reason";
