-- Reverse 0306. ORDER: roll the frontend back first; the newer builds read and
-- write these columns. Lossless: the boxes are read again from each model's
-- source when the columns come back. Cameras framed on them stay on their views.
ALTER TABLE "bim_models" DROP COLUMN IF EXISTS "bounds_read";
--> statement-breakpoint
ALTER TABLE "bim_elements" DROP COLUMN IF EXISTS "bounds";
