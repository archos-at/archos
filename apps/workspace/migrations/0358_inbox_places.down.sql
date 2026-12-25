-- Undo 0358. ORDER: roll the frontend back first; the newer build reads the columns.
UPDATE "inbox_items" SET "actionable" = false WHERE "type" IN ('document.quarantined', 'document.release_requested');
--> statement-breakpoint
ALTER TABLE "inbox_items" DROP COLUMN IF EXISTS "snoozed_until";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_inbox_items_asked";
--> statement-breakpoint
ALTER TABLE "inbox_items"
  DROP COLUMN IF EXISTS "asked_at",
  DROP COLUMN IF EXISTS "asked_by",
  DROP COLUMN IF EXISTS "matter_key";
