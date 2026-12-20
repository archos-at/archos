-- Reverse 0286. ORDER: roll the frontend back first; the newer build reads and
-- writes the two columns.
--
-- LOSSY in what a mark says, not in the marks: every finding stays as an
-- ordinary annotation with its body, evidence (basis) and thread, and loses its
-- state and its link to the same finding on other documents.
DROP INDEX IF EXISTS "idx_document_annotations_finding_group";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_grouped";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_not_read_is_an_area";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_on_a_place";
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_finding_known";
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "finding_group_id",
  DROP COLUMN IF EXISTS "finding";
