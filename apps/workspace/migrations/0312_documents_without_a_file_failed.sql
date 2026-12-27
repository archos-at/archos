-- 0312: a document whose stored object the switch's copy job found gone fails
-- its reading as `bytes_missing`, so the person sees that the file is missing
-- and that it has to be uploaded again.
--
-- ## Why
--
-- `files-adopt-stored-objects` (`bff/files/adopt-stored.ts`) clears a row's
-- old key when its object is gone and leaves `file_id` NULL. Until #2354 the
-- web app treated such a row as stored: reading it again answered 503, a
-- download asked the file service for `/v1/files/null/link`. The copy job now
-- fails the row in the same UPDATE that clears its key; this migration does the
-- same for the rows it settled before.
--
-- ## Which rows
--
-- `file_id IS NULL AND storage_key IS NULL`: no file of the service and no old
-- key. A row the copy job has not reached yet keeps its key and is left alone,
-- so a database that has not run the copy (prod, 2026-12-09) changes nothing
-- here. Every row written since 0308 names its file. A quarantined row stays
-- with its reviewer: the reading lifecycle (`bff/documents/reading-lifecycle.ts`)
-- lets every other status fail.
--
-- ## Rollout and rollback
--
-- Data only: no column, constraint or function changes, so the build of before
-- reads every row it writes. Applied twice, the second run finds the rows
-- already failed as `bytes_missing` and writes nothing. The down leaves them
-- failed: the status they had before was not true either.
UPDATE "documents"
   SET "status" = 'failed',
       "error_message" = 'bytes_missing',
       "ingest_failure_category" = NULL,
       "ingest_retryable" = NULL,
       "updated_at" = now()
 WHERE "file_id" IS NULL
   AND "storage_key" IS NULL
   AND "status" IN ('uploaded', 'pending', 'processing', 'completed', 'stored', 'cancelled', 'failed')
   AND ("status" <> 'failed' OR "error_message" IS DISTINCT FROM 'bytes_missing');
