-- 0289: a site photo as evidence on an open mark (ADR-0064, use 17).
--
-- An architect photographs something on site and files the photo in the
-- project. The site photo check says which open marks the photo shows and
-- whether each looks fixed; this table keeps that link, so the mark shows the
-- photo as its evidence and offers to resolve it. The check never resolves a
-- mark: a person does, through the mark's own update.
--
-- One row per mark and photo, nothing copied: the photo's name is the
-- document's, the mark's text and state are the annotation's. A recheck of the
-- same photo replaces its verdict. Either side's deletion takes the link.
CREATE TABLE IF NOT EXISTS "mark_site_photos" (
  "annotation_id" uuid NOT NULL,
  "photo_document_id" uuid NOT NULL,
  "organization_id" text NOT NULL,
  "verdict" text NOT NULL,
  "checked_by" text NOT NULL,
  "checked_by_kind" text NOT NULL,
  "checked_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mark_site_photos_pkey PRIMARY KEY ("annotation_id", "photo_document_id"),
  CONSTRAINT mark_site_photos_annotation_fkey
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations" ("id") ON DELETE CASCADE,
  CONSTRAINT mark_site_photos_photo_fkey
    FOREIGN KEY ("photo_document_id") REFERENCES "documents" ("id") ON DELETE CASCADE,
  CONSTRAINT mark_site_photos_verdict_known
    CHECK ("verdict" IN ('fixed', 'still', 'unclear')),
  CONSTRAINT mark_site_photos_checked_by_kind_known
    CHECK ("checked_by_kind" IN ('person', 'agent'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mark_site_photos_photo_idx"
  ON "mark_site_photos" ("organization_id", "photo_document_id");
--> statement-breakpoint
COMMENT ON TABLE "mark_site_photos" IS
  'A site photo as evidence on a mark: which open mark the photo shows and whether it looked fixed, still there or unclear. Written by the site photo check; never resolves the mark.';
--> statement-breakpoint
SELECT grid_secure_table('mark_site_photos', 'organization_id = grid_current_org()');
