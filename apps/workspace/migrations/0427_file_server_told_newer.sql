-- 0427: the latest state on the office's server that whoever copied the file was told of, so that each is told once.
-- Null: nobody was told of a later one yet.
ALTER TABLE "file_server_kept_files" ADD COLUMN IF NOT EXISTS "told_newer" timestamptz;
