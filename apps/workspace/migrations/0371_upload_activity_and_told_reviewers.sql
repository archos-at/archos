-- 0371: things that were kept in the shared cache alone become columns.
--
-- `upload_batches.last_activity_at`: when the batch last took a file in, whatever became of the file. The upload sweep
-- reads it before it closes a batch as abandoned.
--
-- Locks: ACCESS EXCLUSIVE for the catalogue change alone, no rewrite.
ALTER TABLE "upload_batches" ADD COLUMN IF NOT EXISTS "last_activity_at" timestamp with time zone;
