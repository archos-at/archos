-- Reverse 0402. Lossy: waiting runs end as interrupted, open approvals and result messages go, and templates lose their brief.
UPDATE "task_runs" SET "status" = 'interrupted', "finished_at" = now() WHERE "status" = 'waiting';
--> statement-breakpoint
UPDATE "task_runs" SET "filing_status" = NULL WHERE "filing_status" = 'awaiting_approval';
--> statement-breakpoint
ALTER TABLE "task_runs"
  DROP CONSTRAINT IF EXISTS task_runs_status_known,
  ADD CONSTRAINT task_runs_status_known
    CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed', 'interrupted', 'skipped', 'error')),
  DROP CONSTRAINT IF EXISTS task_runs_filing_status_known,
  ADD CONSTRAINT task_runs_filing_status_known
    CHECK ("filing_status" IS NULL OR "filing_status" IN ('queued', 'filed', 'refused', 'failed')),
  DROP COLUMN IF EXISTS "result_message_id";
--> statement-breakpoint
ALTER TABLE "task_templates" DROP COLUMN IF EXISTS "brief";
