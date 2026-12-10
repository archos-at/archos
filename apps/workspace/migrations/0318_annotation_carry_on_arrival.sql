-- Open Anmerkungen move to a newer Fassung on arrival, by themselves, and a person can take the move back (ADR-0218).
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "carry_place" text,
  ADD COLUMN IF NOT EXISTS "carry_before" jsonb,
  ADD COLUMN IF NOT EXISTS "carry_declined_to" uuid;
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_carry_place_known
    CHECK ("carry_place" IS NULL OR "carry_place" IN ('placed', 'unchecked', 'sheet_gone')),
  ADD CONSTRAINT document_annotations_carry_before_shape
    CHECK ("carry_before" IS NULL OR jsonb_typeof("carry_before") = 'object');
