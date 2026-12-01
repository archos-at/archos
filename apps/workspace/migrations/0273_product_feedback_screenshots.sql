-- 0273: a feedback report can carry screenshots.
--
-- ## What was missing
--
-- A bug report said in words what the member saw on screen, and the team asked
-- back for a picture. The member can now attach up to three images (pasted,
-- dropped or picked) when sending.
--
-- ## The shape
--
-- `product_feedback.screenshots`: one entry per image, in the order attached,
-- each `{bucket, key, contentType, bytes}`. The image sits in the reporting
-- organization's object store, never in PostHog: an image cannot be masked
-- against the office's „Sensible Daten" policy the way the text is, so the
-- Support ticket only names how many there are and links Platform -> Feedback.
--
-- Expand-only: one column with a default; every earlier report has none.

ALTER TABLE "product_feedback" ADD COLUMN IF NOT EXISTS "screenshots" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "product_feedback" DROP CONSTRAINT IF EXISTS product_feedback_screenshots_array;
--> statement-breakpoint
ALTER TABLE "product_feedback" ADD CONSTRAINT product_feedback_screenshots_array
  CHECK (jsonb_typeof("screenshots") = 'array' AND jsonb_array_length("screenshots") <= 3);
