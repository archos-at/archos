-- What a newer Fassung changed, found once by the one engine and kept per page pair (ADR-0218).
-- Expand only: today's change items are still written beside these rows until the review panel reads them.
CREATE TABLE IF NOT EXISTS "revision_changes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "comparison_id" uuid NOT NULL,
  "found_at" integer NOT NULL,
  "newer_box" jsonb NOT NULL,
  "older_box" jsonb,
  "kind" text NOT NULL,
  "figures" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "guard" text,
  "area" text,
  "words" text NOT NULL,
  "words_by" text DEFAULT 'rule' NOT NULL,
  "move" jsonb,
  "ink_before" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "annotation_id" uuid,
  "declared_row" integer,
  "from_annotation_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT revision_changes_comparison_fk
    FOREIGN KEY ("comparison_id", "organization_id")
    REFERENCES "revision_comparisons"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT revision_changes_annotation_fk
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations"("id") ON DELETE SET NULL,
  CONSTRAINT revision_changes_kind_known CHECK ("kind" IN ('added', 'removed', 'changed', 'moved', 'markup')),
  CONSTRAINT revision_changes_guard_known CHECK ("guard" IS NULL OR "guard" IN ('fire_rating', 'level', 'dimension')),
  CONSTRAINT revision_changes_words_by_known CHECK ("words_by" IN ('rule', 'model')),
  CONSTRAINT revision_changes_words_bounded CHECK (char_length("words") BETWEEN 1 AND 400),
  CONSTRAINT revision_changes_found_at_positive CHECK ("found_at" >= 0),
  CONSTRAINT revision_changes_figures_shape CHECK (jsonb_typeof("figures") = 'array'),
  CONSTRAINT revision_changes_ink_shape CHECK (jsonb_typeof("ink_before") = 'array')
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_revision_changes_found" ON "revision_changes" ("comparison_id", "found_at");
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_revision_changes_from_annotation"
  ON "revision_changes" ("from_annotation_id") WHERE "from_annotation_id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "idx_revision_changes_comparison" ON "revision_changes" ("organization_id", "comparison_id");
SELECT secure_table('revision_changes', 'organization_id = current_org()');

-- Sheets pair by drawing number, so the older page may differ from the newer one; the title block is read, not dropped.
ALTER TABLE "revision_comparisons"
  ADD COLUMN IF NOT EXISTS "older_page" integer,
  ADD COLUMN IF NOT EXISTS "declared" jsonb;
ALTER TABLE "revision_comparisons" DROP CONSTRAINT IF EXISTS revision_comparisons_older_page_positive;
ALTER TABLE "revision_comparisons"
  ADD CONSTRAINT revision_comparisons_older_page_positive CHECK ("older_page" IS NULL OR "older_page" >= 1) NOT VALID;
