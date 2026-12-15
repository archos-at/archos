-- 0328: an annotation on a text file (Markdown, CSV, plain text) is anchored to
-- a passage of it (docs/architecture/document-annotations.md, „Marks on a
-- passage of a text“).
--
-- A text file has no page to put a pin on. Its mark holds the words it is about
-- as they read on screen: `passage_exact`, with up to 64 characters before and
-- after it (`passage_prefix`, `passage_suffix`) to tell apart words that occur
-- twice. That is W3C Web Annotation's TextQuoteSelector, which survives a new
-- Fassung that moves the words. `anchor` becomes `passage`, and like a `view`
-- mark it is a point on page 1, so every reader of a mark (inbox, minutes,
-- Protokoll, Offene Punkte) reads it without a branch.
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "passage_exact" text;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "passage_prefix" text;
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD COLUMN IF NOT EXISTS "passage_suffix" text;
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_anchor_known";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_anchor_known"
  CHECK ("anchor" IN ('page', 'view', 'passage'));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_is_a_pin";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_passage_is_a_pin"
  CHECK ("anchor" <> 'passage' OR ("page" = 1 AND "shape" = 'point' AND "finding" IS NULL));
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_quoted";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_passage_quoted"
  CHECK (
    ("anchor" = 'passage') = ("passage_exact" IS NOT NULL)
    AND ("passage_exact" IS NOT NULL OR ("passage_prefix" IS NULL AND "passage_suffix" IS NULL))
  );
--> statement-breakpoint
ALTER TABLE "document_annotations" DROP CONSTRAINT IF EXISTS "document_annotations_passage_length";
--> statement-breakpoint
ALTER TABLE "document_annotations" ADD CONSTRAINT "document_annotations_passage_length"
  CHECK (
    ("passage_exact" IS NULL OR char_length("passage_exact") BETWEEN 1 AND 2000)
    AND ("passage_prefix" IS NULL OR char_length("passage_prefix") <= 64)
    AND ("passage_suffix" IS NULL OR char_length("passage_suffix") <= 64)
  );
