-- Reverse 0295. ORDER: roll the frontend back first; the newer build writes
-- `upload` checks and reads and writes the "Not yet" columns.
--
-- LOSSY: every "Not yet" is forgotten, so the review asks again about each
-- proposal a person turned down; a check started by an upload reads as one a
-- person started.
UPDATE "mark_site_photos" SET "checked_by_kind" = 'person' WHERE "checked_by_kind" = 'upload';
ALTER TABLE "mark_site_photos" DROP CONSTRAINT IF EXISTS "mark_site_photos_checked_by_kind_known";
ALTER TABLE "mark_site_photos" ADD CONSTRAINT "mark_site_photos_checked_by_kind_known"
  CHECK ("checked_by_kind" IN ('person', 'agent'));
ALTER TABLE "mark_site_photos" DROP CONSTRAINT IF EXISTS "mark_site_photos_dismissed_complete";
ALTER TABLE "mark_site_photos"
  DROP COLUMN IF EXISTS "dismissed_by",
  DROP COLUMN IF EXISTS "dismissed_at";
