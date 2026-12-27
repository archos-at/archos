-- A hand-run rollback only: it sets carried_from_id to NULL on every copy a person took back (carry_undone),
-- so those dismissed copies lose the link to their source and the one-carry-per-mark index can return.
UPDATE "document_annotations" SET "carried_from_id" = NULL WHERE "carry_undone";
DROP INDEX IF EXISTS "uniq_document_annotations_carried_from";
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_carried_from"
  ON "document_annotations" ("carried_from_id") WHERE "carried_from_id" IS NOT NULL;
ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS document_annotations_carry_before_shape,
  DROP CONSTRAINT IF EXISTS document_annotations_carry_place_known;
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "carry_undone",
  DROP COLUMN IF EXISTS "carry_declined_to",
  DROP COLUMN IF EXISTS "carry_before",
  DROP COLUMN IF EXISTS "carry_place";
