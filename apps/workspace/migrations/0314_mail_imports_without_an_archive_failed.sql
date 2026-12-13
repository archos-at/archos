-- 0314: an import whose archive the switch's copy job found gone ends `failed`
-- with `archive_missing`, so the person sees that the archive is missing and
-- that it has to be imported again.
--
-- ## Why
--
-- `files-adopt-stored-objects` (`bff/files/adopt-stored.ts`) clears
-- `staging_key` when its object is gone and leaves `part_file_ids` empty. An
-- import still `queued` or `importing` then named no part to the archive
-- reader, which refused the request, and the import ended `unreadable`:
-- "export it again from Outlook", which is not what went wrong. The job now
-- ends such an import `archive_missing` when its slice starts
-- (`startSlice` in `bff/mail-import/job.ts`); this migration does the same for
-- the rows the copy job settled before, without waiting for their next slice.
--
-- ## Which rows
--
-- `queued` or `importing`, no `staging_key` and no part file: no file of the
-- service and no old key. A row the copy job has not reached keeps its key and
-- is left alone, as is every row written since 0309, which names its parts
-- before it can be queued. An `uploading` row is left as it is: it lists no
-- part as sent, so resuming it sends the archive again. Nothing is held, so
-- `staging_deleted_at` is set and the sweep has nothing to forget.
--
-- ## Rollout and rollback
--
-- The check on `error_code` takes `archive_missing` before the update writes
-- it. The build of before reads the code as text and words it as an unknown
-- failure. Applied twice, the second run finds no open row to fail. The down
-- names those rows `stopped`, the code the build of before has, and leaves them
-- failed.
ALTER TABLE "mail_imports" DROP CONSTRAINT IF EXISTS "mail_imports_error_code";
--> statement-breakpoint
ALTER TABLE "mail_imports" ADD CONSTRAINT "mail_imports_error_code"
  CHECK ("error_code" IS NULL OR "error_code" IN
    ('unreadable', 'quota', 'access', 'requester_left', 'stopped', 'stalled', 'upload_expired', 'archive_missing'));
--> statement-breakpoint
UPDATE "mail_imports"
   SET "status" = 'failed',
       "error_code" = 'archive_missing',
       "last_error" = 'The archive is missing from storage; it has to be imported again.',
       "completed_at" = now(),
       "inflight_position" = NULL,
       "inflight_folder_id" = NULL,
       "staging_deleted_at" = now(),
       "updated_at" = now()
 WHERE "status" IN ('queued', 'importing')
   AND "staging_key" IS NULL
   AND cardinality("part_file_ids") = 0;
