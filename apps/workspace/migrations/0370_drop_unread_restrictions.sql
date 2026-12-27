-- Contract half: the release before has to run everywhere before this is applied.
-- Kept apart from 0369 so it can be reverted alone.
-- Locks: brief ACCESS EXCLUSIVE on each altered table; a column drop rewrites nothing.
ALTER TABLE "permit_records" DROP CONSTRAINT IF EXISTS "permit_records_restricted_folders_check";
--> statement-breakpoint
ALTER TABLE "permit_records" DROP COLUMN IF EXISTS "restricted_folder_ids";
--> statement-breakpoint
ALTER TABLE "permit_requirements" DROP CONSTRAINT IF EXISTS "permit_requirements_restricted_folders_check";
--> statement-breakpoint
ALTER TABLE "permit_requirements" DROP COLUMN IF EXISTS "restricted_folder_ids";
--> statement-breakpoint
ALTER TABLE "mail_threads"
  DROP CONSTRAINT IF EXISTS "mail_threads_continues_fkey",
  DROP CONSTRAINT IF EXISTS "mail_threads_continues_another";
--> statement-breakpoint
ALTER TABLE "mail_threads" DROP COLUMN IF EXISTS "continues_thread_id";
