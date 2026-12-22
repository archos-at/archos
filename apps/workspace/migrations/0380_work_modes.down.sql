-- Reverse 0380. ORDER: roll the frontend back first; the newer build reads and writes all of it.
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_decided_through_known";
ALTER TABLE "cad_changes" DROP CONSTRAINT IF EXISTS "cad_changes_take_back_known";
ALTER TABLE "cad_changes" DROP COLUMN IF EXISTS "decided_through";
ALTER TABLE "cad_changes" DROP COLUMN IF EXISTS "take_back";
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_mode_states_facts";
ALTER TABLE "proposed_changes" DROP CONSTRAINT IF EXISTS "proposed_changes_decision_source_known";
ALTER TABLE "proposed_changes" DROP COLUMN IF EXISTS "decision_facts";
ALTER TABLE "proposed_changes" DROP COLUMN IF EXISTS "decision_source";
DROP TABLE IF EXISTS "work_modes";
