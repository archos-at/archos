-- Reverse 0429. ORDER: roll the frontend back first; the newer build writes the two kinds.
--
-- Entries written as `copy` or `beginning` stay, since the log is never changed; the
-- restored CHECK is NOT VALID and holds only new rows.
ALTER TABLE "document_access_log" DROP CONSTRAINT IF EXISTS "document_access_log_kind_check";
--> statement-breakpoint
ALTER TABLE "document_access_log" ADD CONSTRAINT "document_access_log_kind_check"
  CHECK ("kind" IN ('download', 'preview', 'pdf', 'text', 'version', 'model')) NOT VALID;
