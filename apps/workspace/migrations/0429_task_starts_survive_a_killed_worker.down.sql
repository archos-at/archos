-- Reverse 0429. ORDER: roll the frontend back first; the newer build reads and writes this column.
ALTER TABLE "task_definitions" DROP COLUMN IF EXISTS "starting_run";
