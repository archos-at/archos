-- Reverse 0422. ORDER: roll the frontend back first; the newer build reads both columns.
--
-- A folder renamed after this has to be linked again by hand. Every link stays.
ALTER TABLE "file_server_links" DROP COLUMN IF EXISTS "missing_since";
--> statement-breakpoint
ALTER TABLE "file_server_links" DROP COLUMN IF EXISTS "folder_id";
