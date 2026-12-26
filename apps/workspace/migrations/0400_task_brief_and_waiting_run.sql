-- 0400: a run can wait for a person's answer and its result for their approval; an office
-- template keeps how its result has to look. `result_message_id` is the chat message that holds
-- the result when the run ended with an answer in its chat instead of its own message.
ALTER TABLE "task_runs"
  DROP CONSTRAINT IF EXISTS task_runs_status_known,
  ADD CONSTRAINT task_runs_status_known
    CHECK ("status" IN ('queued', 'running', 'waiting', 'succeeded', 'failed', 'interrupted', 'skipped', 'error')),
  DROP CONSTRAINT IF EXISTS task_runs_filing_status_known,
  ADD CONSTRAINT task_runs_filing_status_known
    CHECK ("filing_status" IS NULL OR "filing_status" IN ('queued', 'awaiting_approval', 'filed', 'refused', 'failed')),
  ADD COLUMN IF NOT EXISTS "result_message_id" uuid;
--> statement-breakpoint
ALTER TABLE "task_templates" ADD COLUMN IF NOT EXISTS "brief" jsonb;
