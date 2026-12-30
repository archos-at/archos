-- 0422: a linked folder is found again after somebody renamed or moved it on the server.
--
-- `folder_id` is what the program on the server knows the folder by, whatever it is called
-- and wherever it lies. Null for one linked before, until it is listed the next time.
-- `missing_since` is when it was first not to be found any more.
SET LOCAL lock_timeout = '5s';
--> statement-breakpoint
ALTER TABLE "file_server_links" ADD COLUMN IF NOT EXISTS "folder_id" text;
--> statement-breakpoint
ALTER TABLE "file_server_links" ADD COLUMN IF NOT EXISTS "missing_since" timestamp with time zone;
