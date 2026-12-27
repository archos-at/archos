-- A new revision's unasked differences become review items (ADR-0215).
--
-- revision_comparisons: one row per page of a newer revision laid on the one it
-- replaces. Either aligned (how, how well, what it found) or failed (why), and
-- until a person picks two grid points on each revision, a failed page writes
-- no item. The same pair is compared once: a retry or a second announcement
-- finds the row and goes on from it.
CREATE TABLE IF NOT EXISTS "revision_comparisons" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "version_id" uuid,
  "older_document_id" uuid NOT NULL,
  "older_version_id" uuid,
  "revision_number" integer,
  "page" integer NOT NULL,
  "state" text DEFAULT 'pending' NOT NULL,
  "reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "aligned_by" text,
  "points" jsonb,
  "points_by" text,
  "matrix" jsonb,
  "anchors" integer,
  "grid" text[] DEFAULT '{}'::text[] NOT NULL,
  "max_deviation_mm" real,
  "detects_from_mm" real,
  "scale" integer,
  "title_block_excluded" boolean DEFAULT false NOT NULL,
  "not_compared" text[] DEFAULT '{}'::text[] NOT NULL,
  "differences" integer DEFAULT 0 NOT NULL,
  "left_out" integer DEFAULT 0 NOT NULL,
  "answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "compared_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT revision_comparisons_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT revision_comparisons_older_document_fk
    FOREIGN KEY ("older_document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT revision_comparisons_version_fk
    FOREIGN KEY ("version_id") REFERENCES "document_versions"("id") ON DELETE CASCADE,
  CONSTRAINT revision_comparisons_older_version_fk
    FOREIGN KEY ("older_version_id") REFERENCES "document_versions"("id") ON DELETE CASCADE,
  CONSTRAINT revision_comparisons_tenant_key UNIQUE ("id", "organization_id"),
  CONSTRAINT revision_comparisons_state_known CHECK ("state" IN ('pending', 'aligned', 'failed')),
  CONSTRAINT revision_comparisons_page_positive CHECK ("page" >= 1),
  CONSTRAINT revision_comparisons_aligned_how
    CHECK ("state" <> 'aligned' OR ("aligned_by" IS NOT NULL AND "matrix" IS NOT NULL)),
  CONSTRAINT revision_comparisons_aligned_by_known
    CHECK ("aligned_by" IS NULL OR "aligned_by" IN ('texts', 'same_page', 'points')),
  CONSTRAINT revision_comparisons_points_complete CHECK (("points" IS NULL) = ("points_by" IS NULL)),
  CONSTRAINT revision_comparisons_reasons_shape CHECK (jsonb_typeof("reasons") = 'array'),
  CONSTRAINT revision_comparisons_answers_shape CHECK (jsonb_typeof("answers") = 'array'),
  CONSTRAINT revision_comparisons_counts_bounded CHECK ("differences" >= 0 AND "left_out" >= 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_revision_comparisons_pair_page" ON "revision_comparisons" (
  "document_id",
  COALESCE("version_id", '00000000-0000-0000-0000-000000000000'::uuid),
  "older_document_id",
  COALESCE("older_version_id", '00000000-0000-0000-0000-000000000000'::uuid),
  "page"
);
CREATE INDEX IF NOT EXISTS "idx_revision_comparisons_document" ON "revision_comparisons" ("organization_id", "document_id");
SELECT secure_table('revision_comparisons', 'organization_id = current_org()');

-- The change item a difference became: written once per difference, whatever reruns.
ALTER TABLE "document_annotations"
  ADD COLUMN IF NOT EXISTS "found_in" uuid,
  ADD COLUMN IF NOT EXISTS "found_at" integer;
ALTER TABLE "document_annotations"
  ADD CONSTRAINT document_annotations_found_in_fk
    FOREIGN KEY ("found_in") REFERENCES "revision_comparisons"("id") ON DELETE SET NULL,
  ADD CONSTRAINT document_annotations_found_at_needs_kind
    CHECK ("found_at" IS NULL OR ("kind" = 'change' AND "found_at" >= 0));
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_found"
  ON "document_annotations" ("found_in", "found_at") WHERE "found_in" IS NOT NULL;

-- "noted 10 in Unit 4 · 13 Jan": one record for a person noting many changes at once, by area or by kind.
CREATE TABLE IF NOT EXISTS "annotation_bulk_notes" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "person_id" text NOT NULL,
  "grouped_by" text NOT NULL,
  "label" text,
  "noted" integer NOT NULL,
  "skipped" integer DEFAULT 0 NOT NULL,
  "noted_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT annotation_bulk_notes_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT annotation_bulk_notes_grouped_by_known CHECK ("grouped_by" IN ('all', 'area', 'kind')),
  CONSTRAINT annotation_bulk_notes_label_bounded
    CHECK ("label" IS NULL OR char_length(btrim("label")) BETWEEN 1 AND 60),
  CONSTRAINT annotation_bulk_notes_label_with_group CHECK (("grouped_by" = 'all') = ("label" IS NULL)),
  CONSTRAINT annotation_bulk_notes_counts CHECK ("noted" >= 1 AND "skipped" >= 0)
);
CREATE INDEX IF NOT EXISTS "idx_annotation_bulk_notes_document" ON "annotation_bulk_notes" ("organization_id", "document_id");
SELECT secure_table('annotation_bulk_notes', 'organization_id = current_org()');

ALTER TABLE "annotation_notes" ADD COLUMN IF NOT EXISTS "bulk_note_id" uuid;
ALTER TABLE "annotation_notes"
  ADD CONSTRAINT annotation_notes_bulk_note_fk
    FOREIGN KEY ("bulk_note_id") REFERENCES "annotation_bulk_notes"("id") ON DELETE SET NULL;
