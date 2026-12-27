-- 0358: an inbox item is in one of four places: to do, news, later, done.
--
-- "Later" is new: the person postpones an item and it comes back at
-- `snoozed_until`. The other three follow from the columns that were there.
--
-- A file held in quarantine and a colleague's request to release one ask for a
-- decision, and were filed as news. They are requests from here on; the rows
-- already told move along where the file is still held.
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "snoozed_until" timestamp with time zone;
--> statement-breakpoint
COMMENT ON COLUMN "inbox_items"."snoozed_until" IS
  'Set while the person has postponed the item: the moment it comes back (migration 0358). Anything new on the item clears it.';
--> statement-breakpoint
UPDATE "inbox_items" i
   SET "actionable" = true
 WHERE i."archived_at" IS NULL AND i."resolved_at" IS NULL AND i."inert_at" IS NULL
   AND (
     (i."type" = 'document.quarantined' AND EXISTS (
        SELECT 1 FROM "documents" d WHERE d."organization_id" = i."organization_id" AND d."status" = 'quarantined'))
     OR (i."type" = 'document.release_requested' AND EXISTS (
        SELECT 1 FROM "documents" d
         WHERE d."organization_id" = i."organization_id" AND d."id"::text = i."anchor_id" AND d."status" = 'quarantined'))
   );
--> statement-breakpoint
-- What an item is about, whatever happened to it: one plan, one recurring task.
-- Items of one matter are one entry for the person. `matterKeyOf` in
-- inbox-matter.ts writes it; a row without one stands alone under its group key.
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "matter_key" text;
--> statement-breakpoint
-- Who asked, kept when a reminder of the system comes on top, so that the one
-- who asked can see what is still open.
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "asked_by" text;
--> statement-breakpoint
ALTER TABLE "inbox_items" ADD COLUMN IF NOT EXISTS "asked_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "inbox_items"
   SET "matter_key" = CASE
         WHEN "type" LIKE 'task_run.%' OR "type" LIKE 'job.%' THEN 'task:' || COALESCE("payload"->>'jobId', "anchor_id", "resource_id")
         WHEN "resource_type" = 'document' THEN 'document:' || "resource_id"
         WHEN "type" LIKE 'inbound_mail.%' THEN 'mail:' || "resource_id"
         WHEN "type" IN ('document.quarantined', 'document.release_requested') THEN 'quarantine:' || "resource_id"
         WHEN "type" LIKE 'annotation.%' AND "anchor_id" IS NOT NULL THEN 'issue:' || "anchor_id"
         WHEN "resource_type" = 'conversation' THEN 'conversation:' || "resource_id"
         WHEN "resource_type" = 'upload_batch' THEN 'upload:' || "resource_id"
         ELSE "group_key" END,
       "asked_by" = CASE WHEN "actionable" THEN "actor_user_id" END,
       "asked_at" = CASE WHEN "actionable" AND "actor_user_id" IS NOT NULL THEN "created_at" END;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_inbox_items_asked"
    ON "inbox_items" ("organization_id", "asked_by")
    WHERE "asked_by" IS NOT NULL AND "resolved_at" IS NULL AND "inert_at" IS NULL;
