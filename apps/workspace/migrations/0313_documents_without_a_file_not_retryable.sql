-- 0313: a document that failed as `bytes_missing` because it names no file
-- is not offered for reading again: reading it again cannot find bytes.
--
-- ## Why
--
-- 0312 and the copy job failed such rows with `ingest_retryable` NULL, which
-- the retry policy (`bff/documents/retry-policy.ts`) reads as "may retry". The
-- shelf then offered "read again", and every try failed the same way. The web
-- app now writes `deterministic` and `false` for them; this migration does the
-- same for the rows failed before. Uploading the file again gives the row new
-- bytes, which the policy reads again.
--
-- ## Rollout and rollback
--
-- Data only, idempotent: a second run finds nothing to write. The down leaves
-- the rows as they are; the build of before reads `false` as "would fail again",
-- which is true.
UPDATE "documents"
   SET "ingest_failure_category" = 'deterministic',
       "ingest_retryable" = false,
       "updated_at" = now()
 WHERE "file_id" IS NULL
   AND "storage_key" IS NULL
   AND "status" = 'failed'
   AND "error_message" = 'bytes_missing'
   AND "ingest_retryable" IS DISTINCT FROM false;
