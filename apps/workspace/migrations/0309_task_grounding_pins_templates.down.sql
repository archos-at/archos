-- Reverse 0309. ORDER: roll the frontend back first; the newer builds pin tasks
-- and read and write office templates.
--
-- LOSSY: every office template and every pin is dropped. The basis of a task
-- and the versions a run read stay in the plan JSONB, which older builds ignore.
DROP TABLE IF EXISTS "task_templates";
--> statement-breakpoint
DROP INDEX IF EXISTS "idx_task_definitions_project_pinned";
--> statement-breakpoint
ALTER TABLE "task_definitions" DROP COLUMN IF EXISTS "pinned_at";
