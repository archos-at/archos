-- Reverse 0308. ORDER: roll the frontend back first; the newer build writes the
-- column whenever the setup changes step. Lossy only for where each setup was
-- left: reopening it then picks the step from the setup's state, as before 0308.
ALTER TABLE "project_intakes" DROP CONSTRAINT IF EXISTS "project_intakes_setup_step_known";
--> statement-breakpoint
ALTER TABLE "project_intakes" DROP COLUMN IF EXISTS "setup_step";
