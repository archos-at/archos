-- 0295: the site photo check runs on its own when a photo is uploaded, and a
-- person can say "Not yet" to what it proposes (docs/architecture/revisions.md,
-- "A site photo against the open marks").
--
-- A check started by the upload, not by a person or the agent, is recorded as
-- `upload`; the person who uploaded the photo stays `checked_by`.
--
-- "Not yet" belongs to one mark and one photo, the row this table already
-- keeps, so it is two columns here, no table: who said it and when. A recheck
-- of the same photo keeps them, so a proposal turned down is never asked again
-- for that photo; a newer photo asks afresh.
ALTER TABLE "mark_site_photos"
  ADD COLUMN IF NOT EXISTS "dismissed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "dismissed_by" text;
--> statement-breakpoint
ALTER TABLE "mark_site_photos" DROP CONSTRAINT IF EXISTS "mark_site_photos_dismissed_complete";
--> statement-breakpoint
ALTER TABLE "mark_site_photos" ADD CONSTRAINT "mark_site_photos_dismissed_complete"
  CHECK (("dismissed_at" IS NULL) = ("dismissed_by" IS NULL));
--> statement-breakpoint
ALTER TABLE "mark_site_photos" DROP CONSTRAINT IF EXISTS "mark_site_photos_checked_by_kind_known";
--> statement-breakpoint
ALTER TABLE "mark_site_photos" ADD CONSTRAINT "mark_site_photos_checked_by_kind_known"
  CHECK ("checked_by_kind" IN ('person', 'agent', 'upload'));
