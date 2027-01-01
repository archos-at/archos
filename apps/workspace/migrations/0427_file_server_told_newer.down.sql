-- Reverse 0427. ORDER: roll the frontend back first; the newer build reads and writes this column.
ALTER TABLE "file_server_kept_files" DROP COLUMN IF EXISTS "told_newer";
