-- 0423: what the program on an office's server last said of an update it was offered.
-- Null: it said nothing, or it runs the latest version.
ALTER TABLE "file_servers" ADD COLUMN IF NOT EXISTS "reported_update" jsonb;
