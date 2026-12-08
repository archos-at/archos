-- A document and each of its versions name their bytes by the id of a file in the
-- file service (apps/files), which owns the object store. `file_id` is NULL only
-- on a row written before the switch, until the switch's copy job has stored that
-- row's object in the service; a later migration, run once that job has filled
-- every row, makes it NOT NULL and drops the key columns.
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "file_id" uuid;
--> statement-breakpoint
ALTER TABLE "document_versions" ADD COLUMN IF NOT EXISTS "file_id" uuid;
--> statement-breakpoint
-- The revision of the newest state the file service told us for this document.
-- A push with a lower one arrived late and is ignored.
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "files_revision" bigint NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "storage_key" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_versions" ALTER COLUMN "storage_key" DROP NOT NULL;
