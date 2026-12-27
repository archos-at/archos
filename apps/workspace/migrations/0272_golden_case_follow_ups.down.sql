\set ON_ERROR_STOP on
-- Reverse 0272: every golden case one question again. Refused while a case
-- holds follow-ups: dropping them would turn a conversation into its first
-- question under the same record and the same verdicts.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM knowledge_golden_case_revisions WHERE jsonb_array_length("follow_ups") > 0) THEN
    RAISE EXCEPTION 'golden cases with follow-ups exist; withdraw them before reversing 0272';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_run_cases" DROP CONSTRAINT IF EXISTS knowledge_golden_run_cases_turns_array;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_run_cases" DROP COLUMN IF EXISTS "turns";
--> statement-breakpoint
ALTER TABLE "knowledge_golden_case_revisions" DROP CONSTRAINT IF EXISTS knowledge_golden_case_revisions_follow_ups_array;
--> statement-breakpoint
ALTER TABLE "knowledge_golden_case_revisions" DROP COLUMN IF EXISTS "follow_ups";
