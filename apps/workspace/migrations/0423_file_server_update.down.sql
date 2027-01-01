-- Reverse 0423. ORDER: roll the frontend back first; the newer build reads and writes this column.
-- Nothing is lost: every connected program says it again within half a minute.
ALTER TABLE "file_servers" DROP COLUMN IF EXISTS "reported_update";
