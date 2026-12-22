-- Undo 0354. ORDER: roll the frontend back first; the newer build reads the column.
ALTER TABLE "conversations" DROP COLUMN IF EXISTS "started_by_agent";
