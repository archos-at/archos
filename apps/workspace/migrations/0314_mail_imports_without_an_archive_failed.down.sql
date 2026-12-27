-- Reverse 0314: the imports it failed stay failed, named `stopped`, which the
-- build of before words; their archive is gone either way.
UPDATE "mail_imports" SET "error_code" = 'stopped' WHERE "error_code" = 'archive_missing';
--> statement-breakpoint
ALTER TABLE "mail_imports" DROP CONSTRAINT IF EXISTS "mail_imports_error_code";
--> statement-breakpoint
ALTER TABLE "mail_imports" ADD CONSTRAINT "mail_imports_error_code"
  CHECK ("error_code" IS NULL OR "error_code" IN
    ('unreadable', 'quota', 'access', 'requester_left', 'stopped', 'stalled', 'upload_expired'));
