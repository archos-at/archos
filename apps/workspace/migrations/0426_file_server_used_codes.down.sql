-- Reverse 0426. ORDER: roll the frontend back first; the newer build reads and writes this column.
-- The used codes go first: the older build would take each of them once more.
DELETE FROM "file_server_codes" WHERE "used_at" IS NOT NULL;
ALTER TABLE "file_server_codes" DROP COLUMN IF EXISTS "used_at";
