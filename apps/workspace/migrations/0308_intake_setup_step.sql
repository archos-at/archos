-- 0308: `project_intakes.setup_step` — the step of the setup the project was
-- last on (KAN-82). The setup is a sheet over the project that can be closed at
-- any time; reopening it, on any device, lands on this step. NULL: nobody has
-- moved through the setup yet, and the setup opens on the step its state picks.
--
-- Adding a nullable column is a catalog update, so no row is rewritten.
ALTER TABLE "project_intakes" ADD COLUMN IF NOT EXISTS "setup_step" text;
--> statement-breakpoint
-- Dropped first so the migration re-applies cleanly.
ALTER TABLE "project_intakes" DROP CONSTRAINT IF EXISTS "project_intakes_setup_step_known";
--> statement-breakpoint
ALTER TABLE "project_intakes"
  ADD CONSTRAINT "project_intakes_setup_step_known"
  CHECK ("setup_step" IS NULL OR "setup_step" IN ('project', 'filing', 'reading', 'questions', 'profile'));
--> statement-breakpoint
COMMENT ON COLUMN "project_intakes"."setup_step" IS
  'The setup step the project was last on (migration 0308); reopening the setup sheet lands here. NULL: the setup picks its step from its state.';
