-- 0362: what a running call waits for on the person's screen: `question`, `drawing`, or nothing.
--
-- Locks: ACCESS EXCLUSIVE for the catalog update; the column is nullable, so no row is rewritten.
ALTER TABLE "cad_instances" ADD COLUMN IF NOT EXISTS "waiting" text;
