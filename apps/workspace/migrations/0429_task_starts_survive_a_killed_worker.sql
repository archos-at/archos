-- 0429: a due time that was taken and whose run is not recorded yet, so that a start survives the end of its worker.
-- Null: nothing is starting.
ALTER TABLE "task_definitions" ADD COLUMN IF NOT EXISTS "starting_run" jsonb;
