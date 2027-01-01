-- 0426: when a server took a code. It is kept until it would have run out, so that whoever opens its link again hears that the server is connected.
-- Null: nobody used it yet.
ALTER TABLE "file_server_codes" ADD COLUMN IF NOT EXISTS "used_at" timestamptz;
