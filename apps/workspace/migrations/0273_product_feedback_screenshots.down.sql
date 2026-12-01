-- Reverse 0273: reports without screenshots. The images stay in the object
-- store, unreferenced; the column only pointed at them.

ALTER TABLE "product_feedback" DROP CONSTRAINT IF EXISTS product_feedback_screenshots_array;
--> statement-breakpoint
ALTER TABLE "product_feedback" DROP COLUMN IF EXISTS "screenshots";
