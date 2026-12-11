-- Open Anmerkungen move to a newer Fassung on arrival, by themselves, and a person can take the move back (ADR-0218).
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "carry_place" text,
  ADD COLUMN IF NOT EXISTS "carry_before" jsonb,
  ADD COLUMN IF NOT EXISTS "carry_declined_to" uuid,
  ADD COLUMN IF NOT EXISTS "carry_undone" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS document_annotations_carry_place_known,
  DROP CONSTRAINT IF EXISTS document_annotations_carry_before_shape;
--> statement-breakpoint
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_carry_place_known
    CHECK ("carry_place" IS NULL OR "carry_place" IN ('placed', 'unchecked', 'sheet_gone')) NOT VALID,
  ADD CONSTRAINT document_annotations_carry_before_shape
    CHECK ("carry_before" IS NULL OR jsonb_typeof("carry_before") = 'object') NOT VALID;
--> statement-breakpoint
ALTER TABLE "document_annotations" VALIDATE CONSTRAINT document_annotations_carry_place_known;
--> statement-breakpoint
ALTER TABLE "document_annotations" VALIDATE CONSTRAINT document_annotations_carry_before_shape;
--> statement-breakpoint
-- A copy a person took back stays, dismissed with its thread, and no longer holds its source's one carry.
DROP INDEX IF EXISTS "uniq_document_annotations_carried_from";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_carried_from"
  ON "document_annotations" ("carried_from_id") WHERE "carried_from_id" IS NOT NULL AND NOT "carry_undone";
