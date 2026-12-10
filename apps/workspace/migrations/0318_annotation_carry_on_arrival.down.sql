ALTER TABLE "document_annotations"
  DROP CONSTRAINT IF EXISTS document_annotations_carry_before_shape,
  DROP CONSTRAINT IF EXISTS document_annotations_carry_place_known;
ALTER TABLE "document_annotations"
  DROP COLUMN IF EXISTS "carry_declined_to",
  DROP COLUMN IF EXISTS "carry_before",
  DROP COLUMN IF EXISTS "carry_place";
