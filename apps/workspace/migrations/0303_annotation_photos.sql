-- 0303: annotation_photos, a photo on an annotation or on a reply (ADR-0211).
--
-- ## Why
--
-- Whoever writes on a drawing, or answers there, often has the better proof in
-- a photo: the site as it is, a sketch on paper, a screenshot of a schedule. The
-- photo belongs to the message it came with, and it is seen by exactly who sees
-- that annotation: the office, and the guests in `shared_with`. A project
-- document would be filed, ingested, searched and shown to every project member,
-- and never to a guest; so a photo here is the message's own attachment.
--
-- ## The rows
--
-- One per photo. It is uploaded first, as a draft of its adder on one document
-- (`annotation_id` NULL), and attached when the annotation or the reply it goes
-- with is written (`annotation_id`, and `reply_id` for a reply). Only its adder
-- reads a draft. The bytes sit in the document's bucket under
-- `org/<org>/annotation-photos/<document>/`, which erasing the document removes;
-- `thumbnail_key` is the small copy the writer's browser made, if it made one.
--
-- `scan` says how the bytes were admitted. An office member's upload is
-- admitted like every upload, by its sniffed type and its size
-- (`not_required`); bytes a guest sends come from outside the office and need
-- a clean malware scan first (`clean`, ADR-0157), which the last constraint
-- holds for every row a guest added.
--
-- ## RLS
--
-- Tenant data of the organization the document belongs to.

CREATE TABLE IF NOT EXISTS "annotation_photos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "document_id" uuid NOT NULL,
  "annotation_id" uuid,
  "reply_id" uuid,
  "added_by" text NOT NULL,
  "added_at" timestamp with time zone DEFAULT now() NOT NULL,
  "attached_at" timestamp with time zone,
  "bucket" text NOT NULL,
  "storage_key" text NOT NULL,
  "content_type" text NOT NULL,
  "bytes" integer NOT NULL,
  "thumbnail_key" text,
  "thumbnail_content_type" text,
  "thumbnail_bytes" integer,
  "scan" text NOT NULL,
  "scan_engine" text,
  CONSTRAINT annotation_photos_document_fk
    FOREIGN KEY ("document_id", "organization_id") REFERENCES "documents"("id", "organization_id") ON DELETE CASCADE,
  CONSTRAINT annotation_photos_annotation_fk
    FOREIGN KEY ("annotation_id") REFERENCES "document_annotations"("id") ON DELETE CASCADE,
  CONSTRAINT annotation_photos_reply_fk
    FOREIGN KEY ("reply_id") REFERENCES "document_annotation_replies"("id") ON DELETE CASCADE,
  CONSTRAINT annotation_photos_reply_on_annotation CHECK ("reply_id" IS NULL OR "annotation_id" IS NOT NULL),
  CONSTRAINT annotation_photos_attached_complete CHECK (("annotation_id" IS NULL) = ("attached_at" IS NULL)),
  CONSTRAINT annotation_photos_content_type_known
    CHECK ("content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT annotation_photos_bytes_bounded CHECK ("bytes" BETWEEN 1 AND 10485760),
  CONSTRAINT annotation_photos_thumbnail_complete
    CHECK (("thumbnail_key" IS NULL) = ("thumbnail_content_type" IS NULL) AND ("thumbnail_key" IS NULL) = ("thumbnail_bytes" IS NULL)),
  CONSTRAINT annotation_photos_thumbnail_type_known
    CHECK ("thumbnail_content_type" IS NULL OR "thumbnail_content_type" IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT annotation_photos_thumbnail_bounded CHECK ("thumbnail_bytes" IS NULL OR "thumbnail_bytes" BETWEEN 1 AND 262144),
  CONSTRAINT annotation_photos_scan_known CHECK ("scan" IN ('not_required', 'clean')),
  CONSTRAINT annotation_photos_outside_scanned CHECK (left("added_by", 6) <> 'guest_' OR "scan" = 'clean')
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_photos_annotation"
  ON "annotation_photos" ("organization_id", "annotation_id", "added_at") WHERE "annotation_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_photos_drafts"
  ON "annotation_photos" ("document_id", "added_by") WHERE "annotation_id" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_annotation_photos_reply" ON "annotation_photos" ("reply_id") WHERE "reply_id" IS NOT NULL;
--> statement-breakpoint
SELECT secure_table('annotation_photos', 'organization_id = current_org()');
