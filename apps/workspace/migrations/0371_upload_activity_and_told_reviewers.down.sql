-- Reverse 0371.
--
-- LOSSY: an open upload loses when it last took a file in, so the sweep judges it by its documents alone.
ALTER TABLE "upload_batches" DROP COLUMN IF EXISTS "last_activity_at";
