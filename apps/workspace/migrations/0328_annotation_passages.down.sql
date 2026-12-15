-- Reverse 0328. ORDER: roll the frontend back first; the newer builds write
-- marks on passages of text files.
--
-- LOSSY: every mark on a passage is deleted with its thread (a mark anchored to
-- words means nothing without them).
DELETE FROM "document_annotations" WHERE "anchor" = 'passage';
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_length";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_quoted";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_is_a_pin";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_anchor_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_anchor_known" CHECK ("anchor" IN ('page', 'view'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "passage_suffix";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "passage_prefix";
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP COLUMN IF EXISTS "passage_exact";
