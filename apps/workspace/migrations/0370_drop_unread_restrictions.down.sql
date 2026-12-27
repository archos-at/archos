-- Reverse 0370: the old shape, empty. LOSSY: the dropped values stay gone.
ALTER TABLE "permit_records" ADD COLUMN IF NOT EXISTS "restricted_folder_ids" uuid[];
--> statement-breakpoint
ALTER TABLE "permit_records" DROP CONSTRAINT IF EXISTS "permit_records_restricted_folders_check";
--> statement-breakpoint
ALTER TABLE "permit_records" ADD CONSTRAINT "permit_records_restricted_folders_check"
  CHECK ("restricted_folder_ids" IS NULL OR cardinality("restricted_folder_ids") BETWEEN 1 AND 20);
--> statement-breakpoint
ALTER TABLE "permit_requirements" ADD COLUMN IF NOT EXISTS "restricted_folder_ids" uuid[];
--> statement-breakpoint
ALTER TABLE "permit_requirements" DROP CONSTRAINT IF EXISTS "permit_requirements_restricted_folders_check";
--> statement-breakpoint
ALTER TABLE "permit_requirements" ADD CONSTRAINT "permit_requirements_restricted_folders_check"
  CHECK ("restricted_folder_ids" IS NULL OR cardinality("restricted_folder_ids") BETWEEN 1 AND 20);
--> statement-breakpoint
ALTER TABLE "mail_threads" ADD COLUMN IF NOT EXISTS "continues_thread_id" uuid;
--> statement-breakpoint
ALTER TABLE "mail_threads"
  DROP CONSTRAINT IF EXISTS "mail_threads_continues_fkey",
  DROP CONSTRAINT IF EXISTS "mail_threads_continues_another";
--> statement-breakpoint
ALTER TABLE "mail_threads"
  ADD CONSTRAINT "mail_threads_continues_fkey" FOREIGN KEY ("continues_thread_id", "project_id", "organization_id")
    REFERENCES "mail_threads" ("id", "project_id", "organization_id") ON DELETE SET NULL ("continues_thread_id"),
  ADD CONSTRAINT "mail_threads_continues_another" CHECK ("continues_thread_id" <> "id");
