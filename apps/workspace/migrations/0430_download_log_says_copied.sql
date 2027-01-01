-- 0429: the download log tells a copy into a project from a download, and the first
-- words shown on a project's page from a file that was read for an answer.
--
-- Locks: a CHECK swapped on `document_access_log`. NOT VALID first, so that no scan
-- runs under the exclusive lock; the validation lets reads and writes go on.
ALTER TABLE "document_access_log" DROP CONSTRAINT IF EXISTS "document_access_log_kind_check";
--> statement-breakpoint
ALTER TABLE "document_access_log" ADD CONSTRAINT "document_access_log_kind_check"
  CHECK ("kind" IN ('download', 'preview', 'pdf', 'text', 'version', 'model', 'copy', 'beginning')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "document_access_log" VALIDATE CONSTRAINT "document_access_log_kind_check";
