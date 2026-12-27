-- 0304: an annotation on a 3D model is anchored to a viewpoint, and BCF files
-- come in and go out (docs/roadmap/bcf.md).
--
-- ## The anchor
--
-- A mark on a drawing is a point or a box on a page. A mark on a model is a
-- view of it: a camera, section planes, the elements selected, hidden and
-- coloured by IFC GlobalId, and a snapshot of what was on screen, BCF's
-- viewpoint. `document_annotations.anchor` says which: `page` or `view`.
-- A `view` mark is a point on page 1, its snapshot: `x`, `y` are where its pin
-- sits on that picture. So every reader of a mark (inbox, minutes, Protokoll,
-- Offene Punkte) reads a model mark as it reads a drawing mark.
--
-- ## annotation_viewpoints
--
-- Immutable, as BCF has it: a new picture is a new row. A mark has one or more;
-- its current one is the newest. Coordinates are IFC world coordinates, Z up,
-- metres, never the viewer's frame. The snapshot is an object in the document's
-- bucket under `org/<org>/annotation-viewpoints/<document>/`, written once
-- after the row (`snapshot_key` goes from null to set, never back); erasing the
-- document removes it. `source_guid` is the BCF viewpoint's Guid when it came
-- from a file, so the same file twice adds no second view.
--
-- ## BCF imports
--
-- `bcf_imports` is one import of one file onto one model document, with what
-- became of its topics. A mark it brought keeps the topic's Guid
-- (`source_topic_guid`, unique per document) and the import; a reply it
-- brought keeps the comment's Guid, the import, who imported it and the
-- comment's own date. An import is never deleted on its own; it goes with its
-- document, in the statement that takes the marks. A topic or comment we wrote ourselves carries our id as
-- its Guid, so a file that comes back finds the mark or the reply by its id.
--
-- ## RLS
--
-- Both new tables are tenant data of the document's organization.

CREATE TABLE IF NOT EXISTS "bcf_imports" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "imported_by" text NOT NULL,
  "imported_at" timestamp with time zone DEFAULT now() NOT NULL,
  "filename" text NOT NULL,
  "bcf_version" text,
  "counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
  CONSTRAINT bcf_imports_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT bcf_imports_filename_length CHECK (char_length("filename") BETWEEN 1 AND 255),
  CONSTRAINT bcf_imports_version_known CHECK ("bcf_version" IS NULL OR "bcf_version" IN ('2.0', '2.1', '3.0')),
  CONSTRAINT bcf_imports_counts_object CHECK (jsonb_typeof("counts") = 'object')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_bcf_imports_document" ON "bcf_imports" ("organization_id", "document_id", "imported_at");
--> statement-breakpoint
SELECT secure_table('bcf_imports', 'organization_id = current_org()');
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "anchor" text DEFAULT 'page' NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "source_topic_guid" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "import_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "source_author" text;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "source_date" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "source_words" jsonb;
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_source_author_length";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_source_author_length"
  CHECK ("source_author" IS NULL OR char_length("source_author") BETWEEN 1 AND 255);
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_source_words_list";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_source_words_list"
  CHECK ("source_words" IS NULL OR jsonb_typeof("source_words") = 'array');
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_anchor_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_anchor_known" CHECK ("anchor" IN ('page', 'view'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_view_is_a_pin";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_view_is_a_pin"
  CHECK ("anchor" <> 'view' OR ("page" = 1 AND "shape" = 'point'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_import_complete";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_import_complete"
  CHECK (("source_topic_guid" IS NULL) = ("import_id" IS NULL));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_import_fk";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_import_fk"
  FOREIGN KEY ("import_id") REFERENCES "bcf_imports"("id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotations_source_topic"
  ON "document_annotations" ("document_id", "source_topic_guid") WHERE "source_topic_guid" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_document_annotations_import" ON "document_annotations" ("import_id") WHERE "import_id" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD COLUMN IF NOT EXISTS "source_comment_guid" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD COLUMN IF NOT EXISTS "import_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD COLUMN IF NOT EXISTS "imported_by" text;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD COLUMN IF NOT EXISTS "source_author" text;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD COLUMN IF NOT EXISTS "source_date" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_import_complete";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD CONSTRAINT "document_annotation_replies_import_complete"
  CHECK (
    ("source_comment_guid" IS NULL) = ("imported_by" IS NULL)
    AND ("import_id" IS NULL OR "imported_by" IS NOT NULL)
    AND ("source_date" IS NULL OR "imported_by" IS NOT NULL)
    AND ("source_author" IS NULL OR "imported_by" IS NOT NULL)
  );
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_source_author_length";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD CONSTRAINT "document_annotation_replies_source_author_length"
  CHECK ("source_author" IS NULL OR char_length("source_author") BETWEEN 1 AND 255);
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_import_fk";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" ADD CONSTRAINT "document_annotation_replies_import_fk"
  FOREIGN KEY ("import_id") REFERENCES "bcf_imports"("id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_document_annotation_replies_source_comment"
  ON "document_annotation_replies" ("annotation_id", "source_comment_guid") WHERE "source_comment_guid" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "annotation_viewpoints" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "annotation_id" uuid NOT NULL,
  "version_id" uuid,
  "origin" text NOT NULL,
  "camera" jsonb NOT NULL,
  "clipping_planes" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "selection_ids" text[] DEFAULT '{}'::text[] NOT NULL,
  "default_visibility" boolean DEFAULT true NOT NULL,
  "exception_ids" text[] DEFAULT '{}'::text[] NOT NULL,
  "coloring" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "pin" jsonb,
  "source_guid" uuid,
  "carried_from_id" uuid,
  "bucket" text,
  "snapshot_key" text,
  "snapshot_type" text,
  "snapshot_bytes" integer,
  "created_by" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT annotation_viewpoints_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT annotation_viewpoints_annotation_fk
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations"("id") ON DELETE CASCADE,
  CONSTRAINT annotation_viewpoints_version_fk
    FOREIGN KEY ("version_id") REFERENCES "document_versions"("id") ON DELETE SET NULL,
  CONSTRAINT annotation_viewpoints_carried_from_fk
    FOREIGN KEY ("carried_from_id") REFERENCES "annotation_viewpoints"("id") ON DELETE SET NULL,
  CONSTRAINT annotation_viewpoints_origin_known CHECK ("origin" IN ('captured', 'imported', 'carried')),
  CONSTRAINT annotation_viewpoints_camera_known
    CHECK (jsonb_typeof("camera") = 'object' AND "camera"->>'type' IN ('perspective', 'orthographic')),
  CONSTRAINT annotation_viewpoints_planes_bounded
    CHECK (jsonb_typeof("clipping_planes") = 'array' AND jsonb_array_length("clipping_planes") <= 6),
  CONSTRAINT annotation_viewpoints_selection_bounded
    CHECK (cardinality("selection_ids") <= 500 AND array_position("selection_ids", NULL) IS NULL),
  CONSTRAINT annotation_viewpoints_exceptions_bounded
    CHECK (cardinality("exception_ids") <= 2000 AND array_position("exception_ids", NULL) IS NULL),
  CONSTRAINT annotation_viewpoints_coloring_bounded
    CHECK (jsonb_typeof("coloring") = 'array' AND jsonb_array_length("coloring") <= 16),
  CONSTRAINT annotation_viewpoints_pin_object CHECK ("pin" IS NULL OR jsonb_typeof("pin") = 'object'),
  CONSTRAINT annotation_viewpoints_carried_from_other CHECK ("carried_from_id" IS NULL OR "carried_from_id" <> "id"),
  CONSTRAINT annotation_viewpoints_carried_from_on_carry CHECK ("carried_from_id" IS NULL OR "origin" = 'carried'),
  CONSTRAINT annotation_viewpoints_imported_has_guid CHECK ("source_guid" IS NULL OR "origin" = 'imported'),
  CONSTRAINT annotation_viewpoints_snapshot_complete
    CHECK (
      ("snapshot_key" IS NULL) = ("snapshot_type" IS NULL)
      AND ("snapshot_key" IS NULL) = ("snapshot_bytes" IS NULL)
      AND ("snapshot_key" IS NULL OR "bucket" IS NOT NULL)
    ),
  CONSTRAINT annotation_viewpoints_snapshot_type_known CHECK ("snapshot_type" IS NULL OR "snapshot_type" IN ('image/jpeg', 'image/png')),
  CONSTRAINT annotation_viewpoints_snapshot_bounded CHECK ("snapshot_bytes" IS NULL OR "snapshot_bytes" BETWEEN 1 AND 1500000)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_viewpoints_annotation"
  ON "annotation_viewpoints" ("organization_id", "annotation_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_viewpoints_document" ON "annotation_viewpoints" ("document_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_annotation_viewpoints_source"
  ON "annotation_viewpoints" ("annotation_id", "source_guid") WHERE "source_guid" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('annotation_viewpoints', 'organization_id = current_org()');
