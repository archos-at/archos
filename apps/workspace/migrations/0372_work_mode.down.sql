-- Reverse 0372. ORDER: roll the frontend back first; the newer build reads and writes all of it.
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_mode_states_facts";
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_decision_source_known";
ALTER TABLE "proposed_changes" DROP COLUMN IF EXISTS "decision_facts";
ALTER TABLE "proposed_changes" DROP COLUMN IF EXISTS "decision_source";
ALTER TABLE "user_preferences" DROP CONSTRAINT IF EXISTS "user_preferences_work_mode_known";
ALTER TABLE "user_preferences" DROP COLUMN IF EXISTS "work_mode";
