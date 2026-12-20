-- Reverse 0304. ORDER: roll the frontend back first; the newer builds write
-- marks on models and import BCF files.
--
-- LOSSY: every viewpoint and every import record is deleted, and every mark on
-- a model with them (a mark anchored to a view means nothing without it). The
-- snapshot objects stay in the document buckets, unreferenced, until their
-- document is erased.
DELETE FROM "document_annotations" WHERE "anchor" = 'view';
--> statement-breakpoint
DROP TABLE IF EXISTS "annotation_viewpoints";
--> statement-breakpoint
DROP INDEX IF EXISTS "uniq_document_annotation_replies_source_comment";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_import_fk";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_source_author_length";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP CONSTRAINT IF EXISTS "document_annotation_replies_import_complete";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP COLUMN IF EXISTS "source_date";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP COLUMN IF EXISTS "source_author";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP COLUMN IF EXISTS "imported_by";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP COLUMN IF EXISTS "import_id";
--> statement-breakpoint
ALTER TABLE "document_annotation_replies" DROP COLUMN IF EXISTS "source_comment_guid";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_document_annotations_import";
--> statement-breakpoint
DROP INDEX IF EXISTS "uniq_document_annotations_source_topic";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_import_fk";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_import_complete";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_view_is_a_pin";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_anchor_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_source_words_list";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_source_author_length";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "source_words";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "source_date";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "source_author";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "import_id";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "source_topic_guid";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "anchor";
--> statement-breakpoint
DROP TABLE IF EXISTS "bcf_imports";
