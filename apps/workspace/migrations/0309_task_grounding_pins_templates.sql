-- 0309: pinned tasks and office task templates (KAN-49).
--
-- ## Why
--
-- An office repeats the same checks: compare two room lists, check the plan
-- list against the title blocks. A task that is run again and again is pinned
-- to the top of the automation list (`task_definitions.pinned_at`, the moment
-- it was pinned, which also orders the pinned ones). A task that works can be
-- saved for every project of the office as a template (`task_templates`).
--
-- The basis a task works on (`plan.grounding`) and the versions one run read
-- (`plan.groundingSnapshot` on the run) live in the plan JSONB and need no column.
--
-- ## The rows
--
-- A template carries no project files: those differ per project. It keeps the
-- prompt, the skill, how many files it needs and the guidelines it offers
-- (`grounding`), and how it usually runs (`cadence`, `schedule_cron`).
-- `source_project_id` names the project the task came from, and is cleared
-- when that project goes.
--
-- ## RLS
--
-- Tenant data of the organization that saved it.

ALTER TABLE "task_definitions" ADD COLUMN IF NOT EXISTS "pinned_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_task_definitions_project_pinned"
  ON "task_definitions" ("project_id", "pinned_at") WHERE "pinned_at" IS NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "task_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" text NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "category" text NOT NULL,
  "prompt" text NOT NULL,
  "skill_name" text,
  "grounding" jsonb NOT NULL,
  "cadence" text NOT NULL,
  "schedule_cron" text,
  "created_by" text NOT NULL,
  "source_project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT task_templates_name_bounded CHECK (char_length(btrim("name")) BETWEEN 1 AND 200),
  CONSTRAINT task_templates_description_bounded CHECK ("description" IS NULL OR char_length("description") <= 400),
  CONSTRAINT task_templates_category_known
    CHECK ("category" IN ('compare', 'check', 'plan-status', 'submission', 'report')),
  CONSTRAINT task_templates_cadence_known CHECK ("cadence" IN ('manual', 'once', 'recurring', 'new-files')),
  CONSTRAINT task_templates_cron_with_recurring CHECK (("schedule_cron" IS NOT NULL) = ("cadence" = 'recurring'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_task_templates_org_created" ON "task_templates" ("organization_id", "created_at");
--> statement-breakpoint
SELECT secure_table('task_templates', 'organization_id = current_org()');
